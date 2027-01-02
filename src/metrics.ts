/**
 * Prometheus metrics, counted from the log's own allowlisted fields (`onLog` in `log.ts`), so no
 * address, token, id, IP or mailbox can become a label. Used by the self-hosted server only.
 */
type Labels = Record<string, string>;

const PREFIX = 'hitechcloud_mail_push';

const HELP = {
  requests_total: ['counter', 'Calls answered, by route and outcome.'],
  request_duration_milliseconds: ['summary', 'Time taken to answer, by route.'],
  pushes_sent_total: ['counter', 'Pushes Apple or Google accepted, by mail provider.'],
  push_failures_total: ['counter', 'Pushes refused or not sent, by push service and reason.'],
  signals_total: ['counter', 'Mailbox signals dropped or held back, by mail provider and outcome.'],
  devices_forgotten_total: ['counter', 'Devices deleted because their push token is dead.'],
  errors_total: ['counter', 'Configuration and store checks that failed, by event.'],
} as const;

type Name = keyof typeof HELP;

/** More series than this means something is wrong: new ones are not kept. */
const MAX_SERIES = 1000;

export class Metrics {
  private readonly series = new Map<string, number>();
  private readonly started = Date.now();

  constructor(private readonly version: string) {}

  /** Counts one log line. */
  record(line: Readonly<Record<string, string | number>>): void {
    const text = (key: string) => String(line[key] ?? 'unknown');
    const count = typeof line.count === 'number' ? line.count : 1;
    switch (line.event) {
      case 'request':
        this.add('requests_total', { route: text('route'), outcome: text('outcome') });
        if (typeof line.ms === 'number') {
          this.add('request_duration_milliseconds', { route: text('route') }, line.ms, '_sum');
          this.add('request_duration_milliseconds', { route: text('route') }, 1, '_count');
        }
        break;
      case 'push':
        this.add('pushes_sent_total', { provider: text('provider') }, count);
        break;
      case 'apns':
      case 'fcm':
        this.add('push_failures_total', {
          service: text('event'),
          reason: String(line.apnsReason ?? line.fcmError ?? line.outcome ?? 'unknown'),
        });
        break;
      case 'gmail':
      case 'graph':
        this.add('signals_total', { provider: text('provider'), outcome: text('outcome') }, count);
        break;
      case 'device_forgotten':
        this.add('devices_forgotten_total', { provider: text('provider') });
        break;
      case 'config':
      case 'ready':
        this.add('errors_total', { event: text('event') });
        break;
    }
  }

  /** The text Prometheus reads. */
  render(ready: boolean): string {
    const out: string[] = [];
    const gauge = (name: string, help: string, value: string | number, labels = '') => {
      out.push(`# HELP ${PREFIX}_${name} ${help}`, `# TYPE ${PREFIX}_${name} gauge`, `${PREFIX}_${name}${labels} ${value}`);
    };
    gauge('info', 'The running version.', 1, `{version="${this.version}"}`);
    gauge('ready', '1 when the configuration reads and the store answers.', ready ? 1 : 0);
    gauge('start_time_seconds', 'When the process started, in Unix time.', Math.floor(this.started / 1000));
    gauge('resident_memory_bytes', 'Memory the process holds.', process.memoryUsage.rss());
    for (const [name, [type, help]] of Object.entries(HELP)) {
      const lines = [...this.series].filter(([key]) => new RegExp(`^${name}(_sum|_count)?\\{`).test(key)).sort();
      if (lines.length === 0) continue;
      out.push(`# HELP ${PREFIX}_${name} ${help}`, `# TYPE ${PREFIX}_${name} ${type}`);
      for (const [key, value] of lines) out.push(`${PREFIX}_${key} ${value}`);
    }
    return `${out.join('\n')}\n`;
  }

  private add(name: Name, labels: Labels, by = 1, suffix = ''): void {
    // Values went through log.ts: letters, digits and _.:/- only, so they need no escaping.
    const key = `${name}${suffix}{${Object.entries(labels).map(([k, v]) => `${k}="${v}"`).join(',')}}`;
    if (!this.series.has(key) && this.series.size >= MAX_SERIES) return;
    this.series.set(key, (this.series.get(key) ?? 0) + by);
  }
}
