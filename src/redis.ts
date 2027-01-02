import { connect, type NetConnectOpts, type Socket } from 'node:net';

/**
 * A small client for a plain Redis or Valkey server (RESP2), for a relay that runs on its own
 * machine without Upstash. One connection, opened on first use and again after it drops, with
 * commands pipelined on it in order. Only what `kv-redis.ts` needs: no cluster, no TLS, no
 * subscriptions. Added by HiTechCloud (see CHANGES-HITECHCLOUD.md).
 */

/** A refused command or a lost connection. Its `code` is the server's first word (NOAUTH, WRONGTYPE, ...). */
export class RedisError extends Error {
  override name = 'RedisError';
  constructor(readonly code: string) {
    super(code);
  }
}

export type Reply = string | number | null | RedisError | Reply[];

export interface RedisOptions {
  connection: NetConnectOpts;
  username?: string;
  password?: string;
  db?: number;
}

/**
 * Reads `redis://[user][:password]@host[:port][/db]` or `unix:///path/to/redis.sock[?db=n]`.
 * Throws (without quoting the URL, which may hold a password) on anything else.
 */
export function parseRedisUrl(value: string): RedisOptions {
  const url = URL.canParse(value) ? new URL(value) : undefined;
  if (!url || (url.protocol !== 'redis:' && url.protocol !== 'unix:')) throw new RedisError('BADURL');
  const unix = url.protocol === 'unix:';
  const dbText = unix ? (url.searchParams.get('db') ?? '') : url.pathname.replace(/^\//, '');
  if (!/^\d{0,4}$/.test(dbText)) throw new RedisError('BADURL');
  if (unix ? !url.pathname || url.host !== '' : !url.hostname) throw new RedisError('BADURL');
  const options: RedisOptions = {
    connection: unix
      ? { path: decodeURIComponent(url.pathname) }
      : { host: url.hostname.replace(/^\[|\]$/g, ''), port: Number(url.port || 6379) },
  };
  if (url.username) options.username = decodeURIComponent(url.username);
  if (url.password) options.password = decodeURIComponent(url.password);
  if (dbText && Number(dbText) > 0) options.db = Number(dbText);
  return options;
}

/** One command as RESP: an array of bulk strings. */
export function encodeCommand(args: readonly string[]): string {
  let out = `*${args.length}\r\n`;
  for (const arg of args) out += `$${Buffer.byteLength(arg, 'utf8')}\r\n${arg}\r\n`;
  return out;
}

/** Cuts a byte stream into replies, however the network split it. */
export class ReplyParser {
  private buffer: Buffer = Buffer.alloc(0);
  private at = 0;

  push(chunk: Buffer): Reply[] {
    this.buffer = this.buffer.length === 0 ? chunk : Buffer.concat([this.buffer, chunk]);
    const replies: Reply[] = [];
    for (;;) {
      this.at = 0;
      const reply = this.read();
      if (reply === undefined) return replies;
      replies.push(reply);
      this.buffer = this.buffer.subarray(this.at);
    }
  }

  /** The next whole reply, or undefined when more bytes are needed. */
  private read(): Reply | undefined {
    const end = this.buffer.indexOf('\r\n', this.at);
    if (end < 0) return undefined;
    const type = String.fromCharCode(this.buffer[this.at] ?? 0);
    const text = this.buffer.toString('utf8', this.at + 1, end);
    this.at = end + 2;
    switch (type) {
      case '+':
        return text;
      case '-':
        return new RedisError(/^[A-Z]{1,40}/.exec(text)?.[0] ?? 'ERR');
      case ':':
        return Number(text);
      case '$': {
        const length = Number(text);
        if (length < 0) return null;
        if (this.buffer.length < this.at + length + 2) return undefined;
        const value = this.buffer.toString('utf8', this.at, this.at + length);
        this.at += length + 2;
        return value;
      }
      case '*': {
        const count = Number(text);
        if (count < 0) return null;
        const items: Reply[] = [];
        for (let i = 0; i < count; i += 1) {
          const item = this.read();
          if (item === undefined) return undefined;
          items.push(item);
        }
        return items;
      }
      default:
        throw new RedisError('PROTOCOL');
    }
  }
}

interface Waiting {
  resolve: (reply: Reply) => void;
  reject: (error: Error) => void;
}

interface Connection {
  socket: Socket;
  waiting: Waiting[];
}

export class RedisClient {
  private readonly options: RedisOptions;
  private current: Connection | undefined;

  constructor(
    url: string,
    private readonly timeoutMs = 5_000,
  ) {
    this.options = parseRedisUrl(url);
  }

  /** Sends one command. Rejects with RedisError when it is refused, times out or the connection drops. */
  async command(...args: string[]): Promise<Reply> {
    const reply = await this.send(this.connection(), args);
    if (reply instanceof RedisError) throw reply;
    return reply;
  }

  close(): void {
    this.current?.socket.destroy();
  }

  private connection(): Connection {
    if (this.current) return this.current;
    const socket = connect(this.options.connection);
    const connection: Connection = { socket, waiting: [] };
    const parser = new ReplyParser();
    const drop = (code: string): void => {
      if (this.current === connection) this.current = undefined;
      for (const { reject } of connection.waiting.splice(0)) reject(new RedisError(code));
      socket.destroy();
    };
    socket.setNoDelay(true);
    socket.on('data', (chunk: Buffer) => {
      try {
        for (const reply of parser.push(chunk)) connection.waiting.shift()?.resolve(reply);
      } catch {
        drop('PROTOCOL');
      }
    });
    socket.on('error', () => drop('CONNECTION'));
    socket.on('close', () => drop('CONNECTION'));
    this.current = connection;

    const { username, password, db } = this.options;
    const setUp: string[][] = [];
    if (password !== undefined) setUp.push(username ? ['AUTH', username, password] : ['AUTH', password]);
    if (db !== undefined) setUp.push(['SELECT', String(db)]);
    for (const args of setUp) {
      // Refused: nothing sent after it may run, above all not on the wrong database.
      this.send(connection, args).then(
        (reply) => {
          if (reply instanceof RedisError) drop(reply.code);
        },
        () => undefined,
      );
    }
    return connection;
  }

  private send(connection: Connection, args: string[]): Promise<Reply> {
    return new Promise<Reply>((resolve, reject) => {
      const timer = setTimeout(() => {
        // Replies come in order, so a late one would answer the next command: start again.
        if (this.current === connection) this.current = undefined;
        for (const waiting of connection.waiting.splice(0)) waiting.reject(new RedisError('TIMEOUT'));
        connection.socket.destroy();
      }, this.timeoutMs);
      connection.waiting.push({
        resolve: (reply) => {
          clearTimeout(timer);
          resolve(reply);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
      connection.socket.write(encodeCommand(args));
    });
  }
}
