/**
 * Counts FAILED attempts per key in a sliding window and locks the key once the limit is hit.
 * Successful attempts are not counted, so many users behind one school NAT IP are not locked out.
 * In-memory: correct for a single server instance. For multiple instances, back this with Redis.
 */
export class FailureThrottle {
  private hits = new Map<string, number[]>();
  constructor(
    private readonly max: number,
    private readonly windowMs: number,
  ) {}

  private recent(key: string, now: number): number[] {
    const list = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
    if (list.length) this.hits.set(key, list);
    else this.hits.delete(key);
    return list;
  }

  /** Milliseconds until the key may try again, or 0 if allowed. */
  retryAfter(key: string, now = Date.now()): number {
    const list = this.recent(key, now);
    if (list.length < this.max) return 0;
    return this.windowMs - (now - list[0]!);
  }

  fail(key: string, now = Date.now()): void {
    const list = this.recent(key, now);
    list.push(now);
    this.hits.set(key, list);
    if (this.hits.size > 50_000) this.hits.delete(this.hits.keys().next().value!); // memory bound
  }

  reset(key: string): void {
    this.hits.delete(key);
  }
}
