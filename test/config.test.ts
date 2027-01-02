import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from '../src/config.js';

const BASE = {
  APNS_KEY_ID: 'KEYID12345',
  APNS_TEAM_ID: 'TEAMID1234',
  APNS_TOPIC: 'vn.hitechcloud.mail',
  APNS_PRIVATE_KEY: '-----BEGIN PRIVATE KEY-----\\nabc\\n-----END PRIVATE KEY-----',
  ADDRESS_HMAC_KEY: 'x'.repeat(48),
  GOOGLE_CLIENT_IDS: 'a.apps.googleusercontent.com, b.apps.googleusercontent.com',
  PUBSUB_AUDIENCE: 'https://push.example.com/v1/gmail',
  PUBSUB_SERVICE_ACCOUNT: 'Invoker@project.iam.gserviceaccount.com',
  PUBLIC_BASE_URL: 'https://push.example.com/',
};

describe('loadConfig', () => {
  it("reads the Vercel Upstash integration's KV_* names", () => {
    const config = loadConfig({ ...BASE, KV_REST_API_URL: 'https://kv.example.io', KV_REST_API_TOKEN: 'kv-token' });
    expect(config.upstashUrl).toBe('https://kv.example.io');
    expect(config.upstashToken).toBe('kv-token');
    expect(config.publicBaseUrl).toBe('https://push.example.com');
    expect(config.apnsPrivateKey).toContain('\nabc\n');
    expect(config.googleClientIds).toEqual(['a.apps.googleusercontent.com', 'b.apps.googleusercontent.com']);
    expect(config.pubsubServiceAccount).toBe('invoker@project.iam.gserviceaccount.com');
  });

  it('still reads the UPSTASH_REDIS_REST_* names', () => {
    const config = loadConfig({ ...BASE, UPSTASH_REDIS_REST_URL: 'https://u.example.io', UPSTASH_REDIS_REST_TOKEN: 'u-token' });
    expect(config.upstashUrl).toBe('https://u.example.io');
    expect(config.upstashToken).toBe('u-token');
  });

  it('refuses a missing store', () => {
    expect(() => loadConfig(BASE)).toThrow(ConfigError);
  });
});

describe('loadConfig on your own server', () => {
  const dir = mkdtempSync(join(tmpdir(), 'push-config-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const file = (name: string, text: string) => {
    const path = join(dir, name);
    writeFileSync(path, text);
    return path;
  };
  const LOCAL = { ...BASE, REDIS_URL: 'unix:///run/redis.sock' };

  it('takes a plain Redis from REDIS_URL', () => {
    const config = loadConfig(LOCAL);
    expect(config.redisUrl).toBe('unix:///run/redis.sock');
    expect(config.upstashUrl).toBeUndefined();
  });

  it('keeps using Upstash when both are set, as Vercel integrations may do', () => {
    const config = loadConfig({ ...LOCAL, KV_REST_API_URL: 'https://kv.example.io', KV_REST_API_TOKEN: 't' });
    expect(config.redisUrl).toBeUndefined();
    expect(config.upstashUrl).toBe('https://kv.example.io');
    expect(() => loadConfig({ ...LOCAL, KV_REST_API_URL: 'https://kv.example.io' })).toThrow('KV_REST_API_TOKEN');
  });

  it('refuses a REDIS_URL it cannot use without quoting it', () => {
    expect(() => loadConfig({ ...BASE, REDIS_URL: 'rediss://:hunter2@host' })).toThrow(/^REDIS_URL must be/);
  });

  it('reads the .p8 key from a file', () => {
    const { APNS_PRIVATE_KEY: _, ...rest } = LOCAL;
    const config = loadConfig({ ...rest, APNS_PRIVATE_KEY_FILE: file('apns.p8', 'PEM\nabc\n') });
    expect(config.apnsPrivateKey).toBe('PEM\nabc');
    const gone = join(dir, 'nothing-here');
    expect(() => loadConfig({ ...rest, APNS_PRIVATE_KEY_FILE: gone })).toThrow('cannot read the file in APNS_PRIVATE_KEY_FILE');
  });

  it("reads Firebase's JSON key from a file", () => {
    const account = { project_id: 'example-project', client_email: 'push@example-project.iam.gserviceaccount.com', private_key: 'PEM\nx' };
    const path = file('firebase.json', JSON.stringify(account));
    expect(loadConfig({ ...LOCAL, FCM_SERVICE_ACCOUNT_FILE: path }).fcm).toEqual({
      projectId: account.project_id,
      clientEmail: account.client_email,
      privateKey: account.private_key,
    });
    expect(() => loadConfig({ ...LOCAL, FCM_SERVICE_ACCOUNT_FILE: path, FCM_PROJECT_ID: 'example-project' })).toThrow('not both');
    for (const bad of ['not json', 'null', '{"project_id":"example-project"}']) {
      expect(() => loadConfig({ ...LOCAL, FCM_SERVICE_ACCOUNT_FILE: file('bad.json', bad) })).toThrow(/^FCM_SERVICE_ACCOUNT_FILE is not a/);
    }
  });
});
