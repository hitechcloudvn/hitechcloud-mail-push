import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { RedisKv, RedisRateLimiter } from '../src/kv-redis.js';
import { LIMITS } from '../src/ratelimit.js';
import { RedisClient, RedisError, ReplyParser, encodeCommand, parseRedisUrl } from '../src/redis.js';

describe('parseRedisUrl', () => {
  it('reads hosts, sockets, passwords and database numbers', () => {
    expect(parseRedisUrl('redis://localhost')).toEqual({ connection: { host: 'localhost', port: 6379 } });
    expect(parseRedisUrl('redis://me:p%40ss@[::1]:7000/2')).toEqual({
      connection: { host: '::1', port: 7000 }, username: 'me', password: 'p@ss', db: 2,
    });
    expect(parseRedisUrl('unix:///run/relay/redis.sock?db=3')).toEqual({ connection: { path: '/run/relay/redis.sock' }, db: 3 });
  });

  it('refuses anything else without quoting it', () => {
    for (const url of ['', 'localhost', 'rediss://:secret@host', 'https://host', 'redis://host/x', 'unix://host/a']) {
      expect(() => parseRedisUrl(url)).toThrow(/^BADURL$/);
    }
  });
});

describe('ReplyParser', () => {
  const bytes = Buffer.from('+OK\r\n:42\r\n$-1\r\n$5\r\nh\u00e9\r\n\r\n*3\r\n$1\r\na\r\n*0\r\n:-1\r\n-WRONGTYPE secret@example.com\r\n');

  it('reads the same replies however the bytes arrive', () => {
    for (const size of [1, 2, 3, 7, bytes.length]) {
      const parser = new ReplyParser();
      const replies = [];
      for (let i = 0; i < bytes.length; i += size) replies.push(...parser.push(bytes.subarray(i, i + size)));
      expect(replies.slice(0, 5)).toEqual(['OK', 42, null, 'h\u00e9\r\n', ['a', [], -1]]);
      const error = replies[5] as RedisError;
      expect(error).toBeInstanceOf(RedisError);
      expect(error.message).toBe('WRONGTYPE');
      expect(replies).toHaveLength(6);
    }
  });

  it('counts bytes, not characters, in a command', () => {
    expect(encodeCommand(['GET', 'h\u00e9'])).toBe('*2\r\n$3\r\nGET\r\n$3\r\nh\u00e9\r\n');
  });
});

describe('RedisClient against a server that misbehaves', () => {
  let server: Server | undefined;
  const sockets: Socket[] = [];
  const clients: RedisClient[] = [];

  async function start(onData: (socket: Socket, text: string, connection: number) => void): Promise<number> {
    let connections = 0;
    server = createServer((socket) => {
      connections += 1;
      const mine = connections;
      sockets.push(socket);
      socket.on('error', () => undefined);
      socket.on('data', (chunk) => onData(socket, chunk.toString(), mine));
    });
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
    return (server.address() as { port: number }).port;
  }
  function client(url: string, timeoutMs?: number): RedisClient {
    const made = new RedisClient(url, timeoutMs);
    clients.push(made);
    return made;
  }

  afterEach(async () => {
    for (const c of clients.splice(0)) c.close();
    for (const s of sockets.splice(0)) s.destroy();
    await new Promise((resolve) => (server ? server.close(resolve) : resolve(undefined)));
    server = undefined;
  });

  it('opens a new connection after the old one drops', async () => {
    const port = await start((socket, _text, connection) => {
      if (connection === 1) socket.destroy();
      else socket.write('+PONG\r\n');
    });
    const redis = client(`redis://127.0.0.1:${port}`);
    await expect(redis.command('PING')).rejects.toThrow('CONNECTION');
    await expect(redis.command('PING')).resolves.toBe('PONG');
  });

  it('gives up on a silent server, and a late reply answers nothing', async () => {
    const port = await start((socket, _text, connection) => {
      if (connection === 1) setTimeout(() => socket.write('+LATE\r\n'), 80);
      else socket.write('+NOW\r\n');
    });
    const redis = client(`redis://127.0.0.1:${port}`, 40);
    await expect(redis.command('PING')).rejects.toThrow('TIMEOUT');
    await expect(redis.command('PING')).resolves.toBe('NOW');
  });

  it('runs nothing when the password is refused', async () => {
    const port = await start((socket) => {
      socket.write('-WRONGPASS invalid username-password pair\r\n');
    });
    const redis = client(`redis://:nope@127.0.0.1:${port}`);
    await expect(redis.command('GET', 'a')).rejects.toThrow('WRONGPASS');
  });

  it('fails when nothing listens', async () => {
    await expect(client('unix:///nonexistent/redis.sock').command('PING')).rejects.toBeInstanceOf(RedisError);
  });
});

// A real server: the ones in REDIS_TEST_URL (comma separated, CI gives Redis and Valkey), else a
// redis-server or valkey-server on this machine, started here on a socket of its own.
const given = process.env.REDIS_TEST_URL?.split(',').map((url) => url.trim()).filter(Boolean) ?? [];
const local = given.length > 0 ? undefined : ['redis-server', 'valkey-server'].find((name) => spawnSync(name, ['--version']).status === 0);
const LOCAL = 'local server';

describe.skipIf(given.length === 0 && !local).each(given.length > 0 ? given : [LOCAL])('a real Redis: %s', (target) => {
  let child: ChildProcess | undefined;
  let dir: string | undefined;
  let redis: RedisClient;
  let kv: RedisKv;
  const run = `test:${process.pid}:${Date.now()}`;
  const soon = () => Date.now() + 60_000;

  beforeAll(async () => {
    let url = target;
    if (target === LOCAL) {
      dir = mkdtempSync(join(tmpdir(), 'push-redis-'));
      const socket = join(dir, 's');
      child = spawn(local!, ['--port', '0', '--unixsocket', socket, '--save', '', '--dir', dir], { stdio: 'ignore' });
      url = `unix://${socket}`;
    }
    redis = new RedisClient(url);
    for (let i = 0; ; i += 1) {
      try {
        await redis.command('PING');
        break;
      } catch (error) {
        if (i >= 50) throw error;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }
    kv = new RedisKv(redis);
  });
  afterAll(() => {
    redis.close();
    child?.kill();
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  it('stores strings with an expiry, and only once with nx', async () => {
    const key = `${run}:s`;
    expect(await kv.get(key)).toBeNull();
    expect(await kv.set(key, 'one \u00e9\r\n', { pxat: soon(), nx: true })).toBe(true);
    expect(await kv.set(key, 'two', { pxat: soon(), nx: true })).toBe(false);
    expect(await kv.get(key)).toBe('one \u00e9\r\n');
    expect(Number(await redis.command('PTTL', key))).toBeGreaterThan(50_000);
    await kv.pexpireat(key, Date.now() - 1);
    expect(await kv.get(key)).toBeNull();
    await kv.del();
  });

  it('stores hashes and sets', async () => {
    const h = `${run}:h`;
    const s = `${run}:set`;
    expect(await kv.hgetall(h)).toEqual({});
    await kv.hset(h, 'a', '1');
    await kv.hset(h, 'b', '{"hint":"x"}');
    expect(await kv.hgetall(h)).toEqual({ a: '1', b: '{"hint":"x"}' });
    await kv.hdel(h, 'a');
    expect(await kv.hgetall(h)).toEqual({ b: '{"hint":"x"}' });
    await kv.sadd(s, 'x');
    await kv.sadd(s, 'y');
    await kv.srem(s, 'x');
    expect(await kv.smembers(s)).toEqual(['y']);
    await kv.del(h, s);
    expect(await kv.smembers(s)).toEqual([]);
  });

  it('keeps only a greater history id, exactly past 2^53', async () => {
    const key = `${run}:g`;
    expect(await kv.setIfGreater(key, '9007199254740993', soon())).toBe(true);
    expect(await kv.setIfGreater(key, '9007199254740993', soon())).toBe(false);
    expect(await kv.setIfGreater(key, '9007199254740992', soon())).toBe(false);
    expect(await kv.setIfGreater(key, '9007199254740994', soon())).toBe(true);
    expect(await kv.setIfGreater(key, '999', soon())).toBe(false);
    await kv.del(key);
  });

  it('answers many commands at once in order', async () => {
    const replies = await Promise.all(Array.from({ length: 500 }, (_, i) => redis.command('ECHO', String(i))));
    expect(replies).toEqual(Array.from({ length: 500 }, (_, i) => String(i)));
  });

  it('names the refusal and carries on', async () => {
    await kv.sadd(`${run}:wrong`, 'x');
    await expect(kv.get(`${run}:wrong`)).rejects.toThrow(/^WRONGTYPE$/);
    await expect(redis.command('PING')).resolves.toBe('PONG');
    await kv.del(`${run}:wrong`);
  });

  it('counts each limit, apart per name and id, and lets every key expire', async () => {
    const clock = { now: Math.floor(Date.now() / 86_400_000) * 86_400_000 };
    const limiter = new RedisRateLimiter(redis, () => clock.now);
    for (const name of ['registerIp', 'registerDevice', 'push'] as const) {
      const id = `${run}:${name}`;
      const hits = [];
      for (let i = 0; i < LIMITS[name].tokens + 2; i += 1) hits.push(await limiter.allow(name, id));
      expect(hits.filter(Boolean)).toHaveLength(LIMITS[name].tokens);
      expect(hits.slice(-2)).toEqual([false, false]);
      expect(await limiter.allow(name, `${id}:other`)).toBe(true);
    }
    const keys = (await redis.command('KEYS', `rl:*${run}*`)) as string[];
    expect(keys).toHaveLength(6);
    for (const key of keys) expect(Number(await redis.command('PTTL', key))).toBeGreaterThan(0);

    // Halfway into the next minute, half of the last one still counts: 5 of 10 are left.
    clock.now += 90_000;
    let allowed = 0;
    for (let i = 0; i < 10; i += 1) if (await limiter.allow('registerIp', `${run}:registerIp`)) allowed += 1;
    expect(allowed).toBe(5);
    // The device's limit is a whole day.
    expect(await limiter.allow('registerDevice', `${run}:registerDevice`)).toBe(false);
    clock.now += 86_400_000;
    expect(await limiter.allow('registerDevice', `${run}:registerDevice`)).toBe(true);
    await kv.del(...((await redis.command('KEYS', `rl:*${run}*`)) as string[]));
  });
});
