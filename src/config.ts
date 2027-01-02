import { readFileSync } from 'node:fs';
import { parseRedisUrl } from './redis.js';

/** Server configuration, read once from the environment. */
export interface Config {
  apnsKeyId: string;
  apnsTeamId: string;
  apnsTopic: string;
  apnsPrivateKey: string;
  /** Upstash's REST store; absent when `redisUrl` is used instead. */
  upstashUrl?: string;
  upstashToken?: string;
  /** A plain Redis or Valkey server (`REDIS_URL`), only when no Upstash variable is set. */
  redisUrl?: string;
  addressHmacKey: string;
  googleClientIds: string[];
  pubsubAudience: string;
  pubsubServiceAccount: string;
  publicBaseUrl: string;
  /** Firebase Cloud Messaging for Android, when its three variables are set; else Android devices are refused. */
  fcm?: FcmConfig;
}

export interface FcmConfig {
  projectId: string;
  clientEmail: string;
  privateKey: string;
}

export class ConfigError extends Error {
  override name = 'ConfigError';
}

function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name]?.trim();
  if (!value) throw new ConfigError(`missing ${name}`);
  return value;
}

/** The first of `names` that is set: the Vercel Upstash integration names its variables `KV_*`. */
function oneOf(env: NodeJS.ProcessEnv, ...names: string[]): string {
  for (const name of names) {
    const value = env[name]?.trim();
    if (value) return value;
  }
  throw new ConfigError(`missing ${names.join(' or ')}`);
}

function isSet(env: NodeJS.ProcessEnv, ...names: string[]): boolean {
  return names.some((name) => env[name]?.trim());
}

/** A file named by a variable. The error names the variable, never the path or what is in it. */
function fileOf(env: NodeJS.ProcessEnv, name: string): string {
  try {
    return readFileSync(required(env, name), 'utf8').trim();
  } catch {
    throw new ConfigError(`cannot read the file in ${name}`);
  }
}

const UPSTASH_VARS = ['KV_REST_API_URL', 'UPSTASH_REDIS_REST_URL', 'KV_REST_API_TOKEN', 'UPSTASH_REDIS_REST_TOKEN'];

/** Upstash when any of its variables is set (Vercel's integration may add REDIS_URL too), else REDIS_URL. */
function storeConfig(env: NodeJS.ProcessEnv): Pick<Config, 'upstashUrl' | 'upstashToken' | 'redisUrl'> {
  const redisUrl = env.REDIS_URL?.trim();
  if (!isSet(env, ...UPSTASH_VARS) && redisUrl) {
    try {
      parseRedisUrl(redisUrl);
    } catch {
      throw new ConfigError('REDIS_URL must be redis://host:port or unix:///path');
    }
    return { redisUrl };
  }
  if (!isSet(env, ...UPSTASH_VARS)) throw new ConfigError('missing KV_REST_API_URL and KV_REST_API_TOKEN, or REDIS_URL');
  return {
    upstashUrl: oneOf(env, 'KV_REST_API_URL', 'UPSTASH_REDIS_REST_URL'),
    upstashToken: oneOf(env, 'KV_REST_API_TOKEN', 'UPSTASH_REDIS_REST_TOKEN'),
  };
}

const FCM_VARS = ['FCM_PROJECT_ID', 'FCM_CLIENT_EMAIL', 'FCM_PRIVATE_KEY'] as const;

/** The JSON key Google gives for a service account holds all three FCM variables. */
function serviceAccount(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  if (isSet(env, ...FCM_VARS)) throw new ConfigError(`set FCM_SERVICE_ACCOUNT_FILE or ${FCM_VARS.join(', ')}, not both`);
  let key: Record<string, unknown>;
  try {
    key = Object(JSON.parse(fileOf(env, 'FCM_SERVICE_ACCOUNT_FILE'))) as Record<string, unknown>;
  } catch (error) {
    if (error instanceof ConfigError) throw error;
    throw new ConfigError('FCM_SERVICE_ACCOUNT_FILE is not a JSON key');
  }
  const { project_id: projectId, client_email: clientEmail, private_key: privateKey } = key;
  if (typeof projectId !== 'string' || typeof clientEmail !== 'string' || typeof privateKey !== 'string') {
    throw new ConfigError('FCM_SERVICE_ACCOUNT_FILE is not a service account key');
  }
  return { FCM_PROJECT_ID: projectId, FCM_CLIENT_EMAIL: clientEmail, FCM_PRIVATE_KEY: privateKey };
}

/** The .p8 key, from the variable or from the file APNS_PRIVATE_KEY_FILE names. */
function apnsPrivateKey(env: NodeJS.ProcessEnv): string {
  if (!isSet(env, 'APNS_PRIVATE_KEY') && isSet(env, 'APNS_PRIVATE_KEY_FILE')) return fileOf(env, 'APNS_PRIVATE_KEY_FILE');
  // Vercel env values often carry the PEM with escaped newlines.
  return required(env, 'APNS_PRIVATE_KEY').replace(/\\n/g, '\n');
}

/** FCM's service account: all three variables or none (then FCM is off). */
function fcmConfig(variables: NodeJS.ProcessEnv): FcmConfig | undefined {
  const env = isSet(variables, 'FCM_SERVICE_ACCOUNT_FILE') ? serviceAccount(variables) : variables;
  const set = FCM_VARS.filter((name) => env[name]?.trim());
  if (set.length === 0) return undefined;
  if (set.length < FCM_VARS.length) throw new ConfigError(`set all of ${FCM_VARS.join(', ')} or none`);
  const projectId = required(env, 'FCM_PROJECT_ID');
  if (!/^[a-z][a-z0-9-]{4,29}$/.test(projectId)) throw new ConfigError('FCM_PROJECT_ID is not a project id');
  const clientEmail = required(env, 'FCM_CLIENT_EMAIL').toLowerCase();
  if (!/^[a-z0-9-]+@[a-z0-9-]+\.iam\.gserviceaccount\.com$/.test(clientEmail)) {
    throw new ConfigError('FCM_CLIENT_EMAIL is not a service account');
  }
  return { projectId, clientEmail, privateKey: required(env, 'FCM_PRIVATE_KEY').replace(/\\n/g, '\n') };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const addressHmacKey = required(env, 'ADDRESS_HMAC_KEY');
  if (addressHmacKey.length < 32) throw new ConfigError('ADDRESS_HMAC_KEY is too short');
  const googleClientIds = required(env, 'GOOGLE_CLIENT_IDS')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);
  if (googleClientIds.length === 0) throw new ConfigError('GOOGLE_CLIENT_IDS is empty');
  const publicBaseUrl = required(env, 'PUBLIC_BASE_URL').replace(/\/+$/, '');
  if (!publicBaseUrl.startsWith('https://')) throw new ConfigError('PUBLIC_BASE_URL must be https');
  return {
    apnsKeyId: required(env, 'APNS_KEY_ID'),
    apnsTeamId: required(env, 'APNS_TEAM_ID'),
    apnsTopic: required(env, 'APNS_TOPIC'),
    apnsPrivateKey: apnsPrivateKey(env),
    ...storeConfig(env),
    addressHmacKey,
    googleClientIds,
    pubsubAudience: required(env, 'PUBSUB_AUDIENCE'),
    pubsubServiceAccount: required(env, 'PUBSUB_SERVICE_ACCOUNT').toLowerCase(),
    publicBaseUrl,
    fcm: fcmConfig(env),
  };
}
