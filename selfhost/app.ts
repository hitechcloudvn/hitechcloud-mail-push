// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The self-hosted relay's two HTTP servers: the public one, with the same routes as on Vercel
// (vercel.json) plus /healthz and /readyz, and the private one with /metrics. Added by
// HiTechCloud (see CHANGES-HITECHCLOUD.md).

import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import * as accounts from '../api/accounts.js';
import * as devices from '../api/devices.js';
import * as gmail from '../api/gmail.js';
import * as graphLifecycle from '../api/graph-lifecycle.js';
import * as graph from '../api/graph.js';
import type { Metrics } from '../src/metrics.js';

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

/** A readiness check that asks the store at most once every `holdMs`, however often it is called. */
export function held(check: () => Promise<boolean>, holdMs = 5_000, now: () => number = Date.now): () => Promise<boolean> {
  let last: { at: number; result: Promise<boolean> } | undefined;
  return () => {
    if (!last || now() - last.at >= holdMs) last = { at: now(), result: check() };
    return last.result;
  };
}

async function handle(req: IncomingMessage, res: ServerResponse, ready: () => Promise<boolean>): Promise<void> {
  const base = process.env.PUBLIC_BASE_URL ?? 'http://localhost';
  const url = new URL(req.url ?? '/', base);
  for (const [key, value] of Object.entries(HEADERS)) res.setHeader(key, value);
  if (url.pathname === '/healthz') {
    res.writeHead(204).end();
    return;
  }
  if (url.pathname === '/readyz') {
    res.writeHead((await ready()) ? 204 : 503, { 'Cache-Control': 'no-store' }).end();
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

/** The public server. It knows nothing of /metrics: that path is a 404 like any other. */
export function relayServer(ready: () => Promise<boolean>): Server {
  return createServer((req, res) => {
    handle(req, res, ready).catch(() => {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  });
}

/** The private server: GET /metrics and nothing else. */
export function metricsServer(metrics: Metrics, ready: () => Promise<boolean>): Server {
  return createServer((req, res) => {
    if (req.method !== 'GET' || req.url !== '/metrics') {
      res.writeHead(404).end();
      return;
    }
    ready().then(
      (ok) => {
        res.writeHead(200, { 'Content-Type': 'text/plain; version=0.0.4; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(metrics.render(ok));
      },
      () => res.writeHead(500).end(),
    );
  });
}
