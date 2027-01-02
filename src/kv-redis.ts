import type { Kv } from './kv.js';
import { SET_IF_GREATER } from './kv-upstash.js';
import { LIMITS, type LimitName, type RateLimiter } from './ratelimit.js';
import type { RedisClient, Reply } from './redis.js';

function strings(reply: Reply): string[] {
  return Array.isArray(reply) ? reply.map(String) : [];
}

/** Kv on a plain Redis or Valkey server, with the same commands and layout as on Upstash. */
export class RedisKv implements Kv {
  constructor(private readonly redis: RedisClient) {}

  async get(key: string): Promise<string | null> {
    const value = await this.redis.command('GET', key);
    return value === null ? null : String(value);
  }

  async set(key: string, value: string, opts: { pxat: number; nx?: boolean }): Promise<boolean> {
    const args = ['SET', key, value, 'PXAT', String(Math.ceil(opts.pxat))];
    if (opts.nx) args.push('NX');
    return (await this.redis.command(...args)) === 'OK';
  }

  async del(...keys: string[]): Promise<void> {
    if (keys.length > 0) await this.redis.command('DEL', ...keys);
  }

  async hset(key: string, field: string, value: string): Promise<void> {
    await this.redis.command('HSET', key, field, value);
  }

  async hgetall(key: string): Promise<Record<string, string>> {
    const flat = strings(await this.redis.command('HGETALL', key));
    const out: Record<string, string> = {};
    for (let i = 0; i + 1 < flat.length; i += 2) out[flat[i]!] = flat[i + 1]!;
    return out;
  }

  async hdel(key: string, field: string): Promise<void> {
    await this.redis.command('HDEL', key, field);
  }

  async sadd(key: string, member: string): Promise<void> {
    await this.redis.command('SADD', key, member);
  }

  async srem(key: string, member: string): Promise<void> {
    await this.redis.command('SREM', key, member);
  }

  async smembers(key: string): Promise<string[]> {
    return strings(await this.redis.command('SMEMBERS', key));
  }

  async pexpireat(key: string, at: number): Promise<void> {
    await this.redis.command('PEXPIREAT', key, String(Math.ceil(at)));
  }

  async setIfGreater(key: string, value: string, pxat: number): Promise<boolean> {
    return (await this.redis.command('EVAL', SET_IF_GREATER, '1', key, value, String(Math.ceil(pxat)))) === 1;
  }
}

// One hit against this window's counter, plus what is left of the window before (its share, ARGV[2]).
const HIT = `
local cur = tonumber(redis.call('GET', KEYS[1]) or '0')
local prev = tonumber(redis.call('GET', KEYS[2]) or '0')
if cur + math.floor(prev * tonumber(ARGV[2])) >= tonumber(ARGV[1]) then
  return 0
end
if redis.call('INCR', KEYS[1]) == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[3])
end
return 1
`;

const PREFIX: Record<LimitName, string> = { registerIp: 'rl:rip', registerDevice: 'rl:rdv', push: 'rl:push' };

/**
 * The same limits as on Upstash, counted by a script plain Redis runs (`@upstash/ratelimit`
 * sends flags only Upstash knows). Registration per device is a fixed day; the others slide.
 */
export class RedisRateLimiter implements RateLimiter {
  constructor(
    private readonly redis: RedisClient,
    private readonly now: () => number = Date.now,
  ) {}

  async allow(name: LimitName, id: string): Promise<boolean> {
    const { tokens, windowMs } = LIMITS[name];
    const now = this.now();
    const window = Math.floor(now / windowMs);
    const share = name === 'registerDevice' ? 0 : 1 - (now % windowMs) / windowMs;
    const key = (n: number) => `${PREFIX[name]}:${id}:${n}`;
    const reply = await this.redis.command(
      'EVAL', HIT, '2', key(window), key(window - 1), String(tokens), share.toFixed(6), String(windowMs * 2 + 1000),
    );
    return reply === 1;
  }
}
