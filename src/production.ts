import { waitUntil } from '@vercel/functions';
import { createRemoteJWKSet } from 'jose';
import { Http2ApnsSender, ProviderToken } from './apns.js';
import { loadConfig, type Config } from './config.js';
import { GoogleAccessToken, HttpFcmSender } from './fcm.js';
import type { Deps } from './deps.js';
import { empty } from './http.js';
import { RedisKv, RedisRateLimiter } from './kv-redis.js';
import { UpstashKv } from './kv-upstash.js';
import { errorOutcome, log } from './log.js';
import { UpstashRateLimiter } from './ratelimit.js';
import { RedisClient } from './redis.js';
import type { Handler } from './routes/common.js';

const GOOGLE_JWKS = new URL('https://www.googleapis.com/oauth2/v3/certs');

// Module level: reused across invocations of a warm instance (APNs JWT, HTTP/2 sessions, JWKS).
let deps: Deps | undefined;
let redis: RedisClient | undefined;
/** Pushes still being sent after their response, so a self-hosted relay can finish them before it stops. */
const background = new Set<Promise<unknown>>();

function store(config: Config): Pick<Deps, 'kv' | 'limiter'> {
  if (config.redisUrl !== undefined) {
    redis = new RedisClient(config.redisUrl);
    return { kv: new RedisKv(redis), limiter: new RedisRateLimiter(redis) };
  }
  const url = config.upstashUrl ?? '';
  const token = config.upstashToken ?? '';
  return { kv: new UpstashKv(url, token), limiter: new UpstashRateLimiter(url, token) };
}

function productionDeps(): Deps {
  if (deps) return deps;
  const config = loadConfig();
  const plainFetch: typeof fetch = (input, init) => fetch(input, init);
  deps = {
    config,
    ...store(config),
    apns: new Http2ApnsSender(
      config.apnsTopic,
      new ProviderToken(config.apnsKeyId, config.apnsTeamId, config.apnsPrivateKey),
    ),
    ...(config.fcm
      ? {
          fcm: new HttpFcmSender(
            config.fcm.projectId,
            new GoogleAccessToken(config.fcm.clientEmail, config.fcm.privateKey, plainFetch),
            plainFetch,
          ),
        }
      : {}),
    fetch: plainFetch,
    jwks: createRemoteJWKSet(GOOGLE_JWKS),
    waitUntil: (promise) => {
      waitUntil(promise);
      background.add(promise);
      const done = () => background.delete(promise);
      promise.then(done, done);
    },
    now: Date.now,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  };
  return deps;
}

/** Binds a route to the production dependencies. */
export function serve(handler: Handler): (request: Request) => Promise<Response> {
  return async (request) => {
    let current: Deps;
    try {
      current = productionDeps();
    } catch (error) {
      log({ event: 'config', outcome: errorOutcome(error) });
      return empty(500);
    }
    return handler(request, current);
  };
}

/** Whether the configuration reads and the store answers. */
export async function ready(): Promise<boolean> {
  try {
    await productionDeps().kv.get('ready');
    return true;
  } catch (error) {
    log({ event: 'ready', outcome: errorOutcome(error) });
    return false;
  }
}

/** Waits for the pushes still going out (at most `ms`), then closes the store's connection. */
export async function drain(ms: number): Promise<void> {
  const until = Date.now() + ms;
  while (background.size > 0 && Date.now() < until) {
    await Promise.race([
      Promise.allSettled([...background]),
      new Promise((resolve) => setTimeout(resolve, until - Date.now()).unref()),
    ]);
  }
  redis?.close();
}
