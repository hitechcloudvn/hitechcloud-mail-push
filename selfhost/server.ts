// SPDX-License-Identifier: AGPL-3.0-or-later
//
// HiTechCloud Mail push, self-hosted: the same routes as on Vercel (vercel.json), served by
// Node's own HTTP server. Added by HiTechCloud (see CHANGES-HITECHCLOUD.md).
//
//   node dist/selfhost/server.js        # PORT (default 8080) and HOST (default 127.0.0.1)
//
// Put it behind a TLS reverse proxy at PUBLIC_BASE_URL. The configuration is the same
// environment as on Vercel (.env.example); KV_REST_API_URL may point at a self-hosted
// Upstash-compatible REST proxy for Redis (selfhost/docker-compose.yml).

import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import * as accounts from '../api/accounts.js';
import * as devices from '../api/devices.js';
import * as gmail from '../api/gmail.js';
import * as graphLifecycle from '../api/graph-lifecycle.js';
import * as graph from '../api/graph.js';

type Route = (request: Request) => Promise<Response>;
type Methods = Partial<Record<'POST' | 'DELETE', Route>>;

/** The rewrites in vercel.json. */
const ROUTES: Record<string, Methods> = {
  '/v1/devices': devices,
  '/v1/accounts': accounts,
  '/v1/gmail': gmail,
  '/v1/graph/lifecycle': graphLifecycle,
  '/v1/graph': graph,
};

/** The headers vercel.json adds to every response. */
const HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  'X-Frame-Options': 'DENY',
};

/** Request bodies above this are refused, as a platform limit would. */
const MAX_BODY = 1024 * 1024;

async function body(req: IncomingMessage): Promise<Buffer | undefined> {
  if (req.method === 'GET' || req.method === 'HEAD') return undefined;
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = chunk as Buffer;
    size += buf.length;
    if (size > MAX_BODY) throw new Error('body too large');
    chunks.push(buf);
  }
  return Buffer.concat(chunks);
}

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const base = process.env.PUBLIC_BASE_URL ?? 'http://localhost';
  const url = new URL(req.url ?? '/', base);
  for (const [key, value] of Object.entries(HEADERS)) res.setHeader(key, value);
  if (url.pathname === '/healthz') {
    res.writeHead(204).end();
    return;
  }
  const methods = ROUTES[url.pathname];
  if (!methods) {
    res.writeHead(404).end();
    return;
  }
  const route = methods[req.method as 'POST' | 'DELETE'];
  if (!route) {
    res.writeHead(405, { Allow: Object.keys(methods).join(', ') }).end();
    return;
  }
  let payload: Buffer | undefined;
  try {
    payload = await body(req);
  } catch {
    res.writeHead(413).end();
    return;
  }
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (Array.isArray(value)) for (const v of value) headers.append(key, v);
    else if (value !== undefined) headers.set(key, value);
  }
  const init: RequestInit = { method: req.method ?? 'POST', headers };
  if (payload !== undefined) init.body = new Uint8Array(payload);
  const response = await route(new Request(url, init));
  response.headers.forEach((value, key) => res.setHeader(key, value));
  res.writeHead(response.status);
  res.end(Buffer.from(await response.arrayBuffer()));
}

const port = Number(process.env.PORT ?? 8080);
const host = process.env.HOST ?? '127.0.0.1';
createServer((req, res) => {
  handle(req, res).catch(() => {
    if (!res.headersSent) res.writeHead(500);
    res.end();
  });
}).listen(port, host, () => {
  console.log(JSON.stringify({ event: 'listening', host, port }));
});
