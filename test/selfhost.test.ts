import { spawnSync } from 'node:child_process';
import type { Server } from 'node:http';
import { exportPKCS8, generateKeyPair } from 'jose';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { held, metricsServer, relayServer } from '../selfhost/app.js';
import { checkConfig } from '../selfhost/check.js';
import { log, onLog } from '../src/log.js';
import { Metrics } from '../src/metrics.js';
import { postAccounts } from '../src/routes/accounts.js';
import { postGmail } from '../src/routes/gmail.js';
import { registerDevice, registerGmail } from './flows.js';
import { ADDRESS, GMAIL_TOKEN, deviceRequest, gmailRequest, makeDeps, pubsubBody } from './helpers.js';

const servers: Server[] = [];

async function start(server: Server): Promise<string> {
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(server.address() as { port: number }).port}`;
}

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
});
afterEach(async () => {
  onLog(undefined);
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});

describe('the public server', () => {
  it('says it is alive, and whether it is ready', async () => {
    let up = true;
    const base = await start(relayServer(async () => up));
    expect((await fetch(`${base}/healthz`)).status).toBe(204);
    expect((await fetch(`${base}/readyz`)).status).toBe(204);
    up = false;
    const response = await fetch(`${base}/readyz`);
    expect(response.status).toBe(503);
    expect(await response.text()).toBe('');
    expect((await fetch(`${base}/healthz`)).status).toBe(204);
  });

  it('never serves the metrics', async () => {
    const base = await start(relayServer(async () => true));
    for (const path of ['/metrics', '/metrics/', '//metrics', '/v1/metrics']) {
      const response = await fetch(`${base}${path}`);
      expect(response.status).toBe(404);
      expect(await response.text()).toBe('');
    }
  });

  it('keeps the routes, methods, headers and body limit', async () => {
    const base = await start(relayServer(async () => true));
    const response = await fetch(`${base}/v1/devices`);
    expect(response.status).toBe(405);
    expect(response.headers.get('allow')).toBe('POST, DELETE');
    expect(response.headers.get('content-security-policy')).toContain("default-src 'none'");
    expect((await fetch(`${base}/v1/graph`, { method: 'POST', body: 'x'.repeat(1024 * 1024 + 1) })).status).toBe(413);
  });
});

describe('held', () => {
  it('asks the store once per window', async () => {
    const clock = { now: 0 };
    const check = vi.fn(async () => true);
    const ready = held(check, 5_000, () => clock.now);
    await Promise.all([ready(), ready(), ready()]);
    clock.now = 4_999;
    await ready();
    expect(check).toHaveBeenCalledTimes(1);
    clock.now = 5_000;
    await ready();
    expect(check).toHaveBeenCalledTimes(2);
  });
});

describe('metrics', () => {
  it('answers GET /metrics only', async () => {
    const base = await start(metricsServer(new Metrics('1.1.0'), async () => false));
    const response = await fetch(`${base}/metrics`);
    expect(response.headers.get('content-type')).toContain('version=0.0.4');
    const text = await response.text();
    expect(text).toContain('hitechcloud_mail_push_info{version="1.1.0"} 1');
    expect(text).toContain('hitechcloud_mail_push_ready 0');
    expect((await fetch(`${base}/`)).status).toBe(404);
    expect((await fetch(`${base}/metrics`, { method: 'POST' })).status).toBe(404);
  });

  it('counts what happened without any address, token, id, hint or IP', async () => {
    const metrics = new Metrics('1.1.0');
    onLog((line) => metrics.record(line));
    const deps = makeDeps();
    const phone = await registerDevice(deps);
    await registerGmail(deps, phone, 'hint-one');
    await postAccounts(deviceRequest('POST', '/v1/accounts', phone, { provider: 'gmail', email: ADDRESS, accessToken: GMAIL_TOKEN }, { ip: '203.0.113.7' }), deps);
    await postGmail(await gmailRequest(deps, pubsubBody(ADDRESS, 10)), deps);
    await deps.settle();
    await postGmail(await gmailRequest(deps, pubsubBody(ADDRESS, 9)), deps);
    deps.clock.now += 60_000;
    deps.apns.queue.push({ status: 410, reason: 'Unregistered' });
    await postGmail(await gmailRequest(deps, pubsubBody(ADDRESS, 11)), deps);
    await deps.settle();

    const text = metrics.render(true);
    expect(text).toContain('hitechcloud_mail_push_requests_total{route="devices.post",outcome="status.204"} 1');
    expect(text).toContain('hitechcloud_mail_push_requests_total{route="accounts.post",outcome="status.400"} 1');
    expect(text).toContain('hitechcloud_mail_push_requests_total{route="gmail",outcome="status.204"} 3');
    expect(text).toContain('hitechcloud_mail_push_pushes_sent_total{provider="gmail"} 1');
    expect(text).toContain('hitechcloud_mail_push_signals_total{provider="gmail",outcome="stale"} 1');
    expect(text).toContain('hitechcloud_mail_push_push_failures_total{service="apns",reason="Unregistered"} 1');
    expect(text).toContain('hitechcloud_mail_push_devices_forgotten_total{provider="gmail"} 1');
    expect(text).toContain('hitechcloud_mail_push_request_duration_milliseconds_count{route="gmail"} 3');
    for (const secret of [ADDRESS, ADDRESS.toLowerCase(), '@', GMAIL_TOKEN, phone.id, phone.secret, phone.apnsToken, 'hint-one', '203.0.113.7']) {
      expect(text).not.toContain(secret);
    }
    // Every line is a comment or a well-formed sample, and each name is described once.
    for (const line of text.trimEnd().split('\n')) {
      expect(line).toMatch(/^(# (HELP|TYPE) \w+ .+|\w+(\{\w+="[\w.:/-]*"(,\w+="[\w.:/-]*")*\})? \d+)$/);
    }
    const types = text.match(/^# TYPE \w+/gm) ?? [];
    expect(new Set(types).size).toBe(types.length);
  });

  it('sees only what the log allows', () => {
    const metrics = new Metrics('x');
    onLog((line) => metrics.record(line));
    log({ event: 'request', route: 'someone@example.com', outcome: 'a"b', ...({ email: 'someone@example.com' } as object) });
    expect(metrics.render(true)).toContain('requests_total{route="unknown",outcome="unknown"} 1');
  });

  it('stops growing at a thousand series', () => {
    const metrics = new Metrics('x');
    for (let i = 0; i < 1500; i += 1) metrics.record({ event: 'request', route: `r${i}`, outcome: 'ok' });
    expect(metrics.render(true).match(/requests_total\{/g)).toHaveLength(1000);
  });
});

describe('checkConfig', async () => {
  const apns = await exportPKCS8((await generateKeyPair('ES256', { extractable: true })).privateKey);
  const fcm = await exportPKCS8((await generateKeyPair('RS256', { extractable: true })).privateKey);
  const env = {
    APNS_KEY_ID: 'KEYID12345',
    APNS_TEAM_ID: 'TEAMID1234',
    APNS_TOPIC: 'vn.hitechcloud.mail',
    APNS_PRIVATE_KEY: apns,
    ADDRESS_HMAC_KEY: 'x'.repeat(48),
    GOOGLE_CLIENT_IDS: 'a.apps.googleusercontent.com',
    PUBSUB_AUDIENCE: 'https://push.example.com/v1/gmail',
    PUBSUB_SERVICE_ACCOUNT: 'invoker@project.iam.gserviceaccount.com',
    PUBLIC_BASE_URL: 'https://push.example.com',
    REDIS_URL: 'unix:///nonexistent/redis.sock',
  };
  const fcmEnv = { FCM_PROJECT_ID: 'example-project', FCM_CLIENT_EMAIL: 'push@example-project.iam.gserviceaccount.com', FCM_PRIVATE_KEY: fcm };

  it('passes a good configuration', async () => {
    expect(await checkConfig({ ...env, ...fcmEnv }, { offline: true })).toEqual({ problems: [], notes: [] });
  });

  it('lists everything missing at once', async () => {
    const { problems } = await checkConfig({ APNS_TOPIC: 'vn.hitechcloud.mail', PUBLIC_BASE_URL: ' ' });
    expect(problems).toContain('missing APNS_KEY_ID');
    expect(problems).toContain('missing PUBLIC_BASE_URL');
    expect(problems).toContain('missing APNS_PRIVATE_KEY_FILE (or APNS_PRIVATE_KEY)');
    expect(problems).not.toContain('missing APNS_TOPIC');
  });

  it('names wrong keys and a silent store, never their values', async () => {
    const wrong = { ...env, ...fcmEnv, APNS_PRIVATE_KEY: fcm, FCM_PRIVATE_KEY: 'hunter2' };
    const { problems } = await checkConfig(wrong);
    expect(problems).toEqual(['the APNs key is not a .p8 private key', 'the FCM private key does not read', 'the store (Redis) does not answer']);
  });

  it('notes an audience that will not match, and Android being off', async () => {
    const { problems, notes } = await checkConfig({ ...env, PUBSUB_AUDIENCE: 'https://other.example.com/v1/gmail' }, { offline: true });
    expect(problems).toEqual([]);
    expect(notes.some((n) => n.startsWith('PUBSUB_AUDIENCE'))).toBe(true);
    expect(notes.some((n) => n.startsWith('Firebase'))).toBe(true);
  });
});

describe('the install script', () => {
  const script = new URL('../selfhost/install.sh', import.meta.url).pathname;

  it('is valid bash and explains itself', () => {
    expect(spawnSync('bash', ['-n', script]).status).toBe(0);
    const help = spawnSync('bash', [script, '--help'], { encoding: 'utf8' });
    expect(help.status).toBe(0);
    for (const command of ['install', 'check', 'rollback', 'backup', 'restore', 'uninstall']) expect(help.stdout).toContain(command);
  });

  it('refuses an unknown command and a domain that is not one', () => {
    expect(spawnSync('bash', [script, 'explode']).status).toBe(2);
    expect(spawnSync('bash', [script, 'install', '--domain', 'x;rm -rf']).status).toBe(2);
  });
});
