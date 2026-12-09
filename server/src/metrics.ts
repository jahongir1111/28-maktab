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
    // Routes answering 5xx (in the same window): a «button that does not work» shows up here.
    const errorsByRoute = new Map<string, number>();
    for (const s of all) if (s.status >= 500) errorsByRoute.set(s.route, (errorsByRoute.get(s.route) ?? 0) + 1);
    const failing = [...errorsByRoute.entries()]
      .map(([route, errors]) => {
        const n = byRoute.get(route)?.length ?? errors;
        return { route, count: n, errors, rate: Math.round((errors / n) * 1000) / 1000 };
      })
      .sort((a, b) => b.errors - a.errors)
      .slice(0, 10);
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
      failing,
    };
  }
}

export const requestMetrics = new RequestMetrics();

/**
 * How fast pages open in people's browsers (the website reports it after loading, lib/vitals.js): the page's
 * path pattern (ids replaced), the largest contentful paint, the full load and the server's first byte — no
 * person, no address. The last 1 500 reports of this process; at most 200 different paths are kept.
 */
type PageSample = { path: string; lcp: number; load: number; ttfb: number; at: number };
const PAGE_SIZE = 1500;
const MAX_PATHS = 200;

export class PageMetrics {
  private buf: PageSample[] = [];
  private next = 0;
  private paths = new Set<string>();

  record(path: string, lcp: number, load: number, ttfb: number, at = Date.now()): boolean {
    if (!this.paths.has(path)) {
      if (this.paths.size >= MAX_PATHS) return false;
      this.paths.add(path);
    }
    const s: PageSample = { path, lcp, load, ttfb, at };
    if (this.buf.length < PAGE_SIZE) this.buf.push(s);
    else this.buf[this.next] = s;
    this.next = (this.next + 1) % PAGE_SIZE;
    return true;
  }

  snapshot() {
    const byPath = new Map<string, PageSample[]>();
    for (const s of this.buf) {
      const list = byPath.get(s.path) ?? [];
      list.push(s);
      byPath.set(s.path, list);
    }
    const p75 = (list: number[]) =>
      percentile(
        [...list].sort((a, b) => a - b),
        75,
      );
    const slowest = [...byPath.entries()]
      .map(([path, list]) => ({ path, count: list.length, lcp75: p75(list.map((x) => x.lcp)), load75: p75(list.map((x) => x.load)), ttfb75: p75(list.map((x) => x.ttfb)) }))
      .sort((a, b) => b.lcp75 - a.lcp75)
      .slice(0, 10);
    return { sample: this.buf.length, slowest };
  }
}

export const pageMetrics = new PageMetrics();
