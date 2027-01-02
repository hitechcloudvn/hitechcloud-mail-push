// SPDX-License-Identifier: AGPL-3.0-or-later
//
// HiTechCloud Mail push, self-hosted, on Node's own HTTP server. Added by HiTechCloud (see
// CHANGES-HITECHCLOUD.md).
//
//   node dist/selfhost/server.js
//
//   HOST, PORT                  the relay, 127.0.0.1:8080 unless set
//   METRICS_PORT                Prometheus metrics; off unless set
//   METRICS_HOST                127.0.0.1 unless set: keep it off the internet
//
// Put it behind a TLS reverse proxy at PUBLIC_BASE_URL. The rest of the configuration is the
// same environment as on Vercel (.env.example), with REDIS_URL for a plain Redis or Valkey.

import { readFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { onLog } from '../src/log.js';
import { Metrics } from '../src/metrics.js';
import { drain, ready } from '../src/production.js';
import { held, metricsServer, relayServer } from './app.js';

/** Pushes held back to the end of a burst go out within 8 seconds: wait for them, and a little more. */
const DRAIN_MS = 12_000;

function version(): string {
  try {
    const { version: value } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { version?: unknown };
    return typeof value === 'string' && /^[\w.+-]{1,40}$/.test(value) ? value : 'unknown';
  } catch {
    return 'unknown';
  }
}

function listen(server: Server, port: number, host: string, event: string): void {
  server.on('error', (error: NodeJS.ErrnoException) => {
    console.error(JSON.stringify({ event, outcome: 'error', code: error.code, host, port }));
    process.exit(1);
  });
  server.listen(port, host, () => {
    console.log(JSON.stringify({ event, host, port }));
  });
}

const servers: Server[] = [];
const check = held(ready);

const relay = relayServer(check);
servers.push(relay);
listen(relay, Number(process.env.PORT || 8080), process.env.HOST || '127.0.0.1', 'listening');

if (process.env.METRICS_PORT) {
  const metrics = new Metrics(version());
  onLog((line) => metrics.record(line));
  const server = metricsServer(metrics, check);
  servers.push(server);
  listen(server, Number(process.env.METRICS_PORT), process.env.METRICS_HOST || '127.0.0.1', 'metrics_listening');
}

let stopping = false;
async function stop(): Promise<void> {
  if (stopping) return;
  stopping = true;
  for (const server of servers) {
    server.close();
    server.closeIdleConnections();
  }
  await drain(DRAIN_MS);
  console.log(JSON.stringify({ event: 'stopped' }));
  process.exit(0);
}
process.on('SIGTERM', () => void stop());
process.on('SIGINT', () => void stop());
