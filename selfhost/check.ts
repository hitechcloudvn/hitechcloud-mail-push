// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Checks a relay's configuration before it starts, and says in words what is missing. Prints
// names of variables only, never a value. Added by HiTechCloud (see CHANGES-HITECHCLOUD.md).
//
//   node --env-file=relay.env dist/selfhost/check.js [--offline]     # exit 1 on a problem

import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { importPKCS8 } from 'jose';
import { ConfigError, loadConfig, type Config } from '../src/config.js';
import { RedisKv } from '../src/kv-redis.js';
import { UpstashKv } from '../src/kv-upstash.js';
import { RedisClient } from '../src/redis.js';

const REQUIRED = [
  'APNS_KEY_ID',
  'APNS_TEAM_ID',
  'APNS_TOPIC',
  'ADDRESS_HMAC_KEY',
  'GOOGLE_CLIENT_IDS',
  'PUBSUB_AUDIENCE',
  'PUBSUB_SERVICE_ACCOUNT',
  'PUBLIC_BASE_URL',
];

export interface CheckResult {
  problems: string[];
  notes: string[];
}

async function parses(pem: string, algorithm: string): Promise<boolean> {
  try {
    await importPKCS8(pem, algorithm);
    return true;
  } catch {
    return false;
  }
}

async function storeAnswers(config: Config): Promise<boolean> {
  const redis = config.redisUrl === undefined ? undefined : new RedisClient(config.redisUrl);
  const kv = redis ? new RedisKv(redis) : new UpstashKv(config.upstashUrl ?? '', config.upstashToken ?? '');
  try {
    await kv.get('ready');
    return true;
  } catch {
    return false;
  } finally {
    redis?.close();
  }
}

export async function checkConfig(env: NodeJS.ProcessEnv, opts: { offline?: boolean } = {}): Promise<CheckResult> {
  const notes: string[] = [];
  const missing = REQUIRED.filter((name) => !env[name]?.trim());
  if (!env.APNS_PRIVATE_KEY?.trim() && !env.APNS_PRIVATE_KEY_FILE?.trim()) {
    missing.push('APNS_PRIVATE_KEY_FILE (or APNS_PRIVATE_KEY)');
  }
  if (missing.length > 0) return { problems: missing.map((name) => `missing ${name}`), notes };

  let config: Config;
  try {
    config = loadConfig(env);
  } catch (error) {
    // ConfigError's messages are ours and name variables only.
    return { problems: [error instanceof ConfigError ? error.message : 'the configuration does not read'], notes };
  }
  const problems: string[] = [];
  if (!(await parses(config.apnsPrivateKey, 'ES256'))) problems.push('the APNs key is not a .p8 private key');
  if (config.fcm && !(await parses(config.fcm.privateKey, 'RS256'))) problems.push('the FCM private key does not read');
  if (!config.fcm) notes.push('Firebase is not set: Android phones are refused (501)');
  if (!/^[A-Z0-9]{10}$/.test(config.apnsKeyId)) notes.push('APNS_KEY_ID is usually 10 capital letters and digits');
  if (!/^[A-Z0-9]{10}$/.test(config.apnsTeamId)) notes.push('APNS_TEAM_ID is usually 10 capital letters and digits');
  if (config.pubsubAudience !== `${config.publicBaseUrl}/v1/gmail`) {
    notes.push('PUBSUB_AUDIENCE is not PUBLIC_BASE_URL/v1/gmail: it must equal the audience of the Pub/Sub subscription');
  }
  if (!opts.offline && !(await storeAnswers(config))) problems.push('the store (Redis) does not answer');
  return { problems, notes };
}

// Run as a program (through a symlink such as /opt/hitechcloud-mail-push/current too), not imported.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { problems, notes } = await checkConfig(process.env, { offline: process.argv.includes('--offline') });
  for (const note of notes) console.log(`note: ${note}`);
  for (const problem of problems) console.error(`problem: ${problem}`);
  if (problems.length === 0) console.log('configuration ok');
  process.exit(problems.length === 0 ? 0 : 1);
}
