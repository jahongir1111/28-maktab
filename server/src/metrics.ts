/**
 * How fast the server answers, measured on real requests of this process: the last 2 000 answers
 * (a ring buffer, so memory stays flat). Nothing about the request is kept except its route
 * pattern (`GET /api/students/:id/overview`), the time and the status code. Live streams
 * (/api/events) are not counted: they stay open by design.
 */
const SIZE = 2000;
/** Requests per minute are counted over the last 5 minutes (separately from the buffer, so a busy minute is not cut). */
const RATE_MINUTES = 5;

type Sample = { route: string; ms: number; status: number; at: number };

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round((sorted[i] ?? 0) * 10) / 10;
}

export class RequestMetrics {
  private buf: Sample[] = [];
  private next = 0;
  private perMin = new Map<number, number>();
  total = 0;
  serverErrors = 0;
  readonly since = Date.now();

  record(route: string, ms: number, status: number, at = Date.now()) {
    const s: Sample = { route, ms, status, at };
    if (this.buf.length < SIZE) this.buf.push(s);
    else this.buf[this.next] = s;
    this.next = (this.next + 1) % SIZE;
    this.total++;
    if (status >= 500) this.serverErrors++;
    const minute = Math.floor(at / 60_000);
    this.perMin.set(minute, (this.perMin.get(minute) ?? 0) + 1);
    for (const m of this.perMin.keys()) if (m < minute - RATE_MINUTES) this.perMin.delete(m);
  }

  snapshot(now = Date.now()) {
    const all = this.buf;
    const times = all.map((s) => s.ms).sort((a, b) => a - b);
    const nowMin = Math.floor(now / 60_000);
    let recent = 0;
    for (const [m, n] of this.perMin) if (m > nowMin - RATE_MINUTES) recent += n;
    const minutes = Math.min(RATE_MINUTES, Math.max(1, (now - this.since) / 60_000));
    const byRoute = new Map<string, number[]>();
    for (const s of all) {
      const list = byRoute.get(s.route) ?? [];
      list.push(s.ms);
      byRoute.set(s.route, list);
    }
    const slowest = [...byRoute.entries()]
      .filter(([, list]) => list.length >= 3)
      .map(([route, list]) => {
        const sorted = [...list].sort((a, b) => a - b);
        return { route, count: list.length, p50: percentile(sorted, 50), p95: percentile(sorted, 95) };
      })
      .sort((a, b) => b.p95 - a.p95)
      .slice(0, 6);
    return {
      sinceStart: { total: this.total, serverErrors: this.serverErrors, since: new Date(this.since).toISOString() },
      sample: all.length,
      p50: percentile(times, 50),
      p95: percentile(times, 95),
      p99: percentile(times, 99),
      max: percentile(times, 100),
      perMinute: Math.round((recent / minutes) * 10) / 10,
      slowest,
    };
  }
}

export const requestMetrics = new RequestMetrics();
