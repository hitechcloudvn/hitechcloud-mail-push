/**
 * The only way this server logs. A fixed allowlist of fields, each with a fixed shape, so an
 * address, token, id, body or upstream message can never reach a log line, even by mistake.
 */
export interface LogFields {
  event: string;
  route?: string;
  outcome?: string;
  provider?: 'gmail' | 'graph';
  count?: number;
  apnsReason?: string;
  /** FCM's error code (UNREGISTERED, INVALID_ARGUMENT, ...). */
  fcmError?: string;
  ms?: number;
}

const WORD = /^[A-Za-z][A-Za-z0-9_.:/-]{0,47}$/;
const REASON = /^[A-Za-z]{1,48}$/;
const FCM_ERROR = /^[A-Z][A-Z_]{0,47}$/;

function word(value: unknown): string | undefined {
  return typeof value === 'string' && WORD.test(value) ? value : undefined;
}

function num(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : undefined;
}

/** What a line may hold: only allowlisted fields, only safe values. */
function safeFields(fields: LogFields): Record<string, string | number> {
  const line: Record<string, string | number> = {};
  const event = word(fields.event);
  line.event = event ?? 'invalid';
  const route = word(fields.route);
  if (route) line.route = route;
  const outcome = word(fields.outcome);
  if (outcome) line.outcome = outcome;
  if (fields.provider === 'gmail' || fields.provider === 'graph') line.provider = fields.provider;
  const count = num(fields.count);
  if (count !== undefined) line.count = count;
  if (typeof fields.apnsReason === 'string' && REASON.test(fields.apnsReason)) {
    line.apnsReason = fields.apnsReason;
  }
  if (typeof fields.fcmError === 'string' && FCM_ERROR.test(fields.fcmError)) line.fcmError = fields.fcmError;
  const ms = num(fields.ms);
  if (ms !== undefined) line.ms = ms;
  return line;
}

/** Builds the line that would be written. */
export function logLine(fields: LogFields): string {
  return JSON.stringify(safeFields(fields));
}

/** Receives what was logged, after the same allowlist: the metrics can never know more than the log. */
export type LogListener = (line: Readonly<Record<string, string | number>>) => void;
let listener: LogListener | undefined;

export function onLog(next: LogListener | undefined): void {
  listener = next;
}

export function log(fields: LogFields): void {
  const line = safeFields(fields);
  console.log(JSON.stringify(line));
  listener?.(line);
}

/** An error's name only (never its message, which may quote upstream data). */
export function errorOutcome(error: unknown): string {
  const name = error instanceof Error ? error.name : 'unknown';
  return `error.${/^[A-Za-z]{1,40}$/.test(name) ? name : 'Error'}`;
}
