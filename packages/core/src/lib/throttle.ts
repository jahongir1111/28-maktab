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
    /** Memory bound: the number of keys kept (each a few timestamps). */
    private readonly maxKeys = 50_000,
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
    if (this.hits.size > this.maxKeys) this.shed(now);
  }

  reset(key: string): void {
    this.hits.delete(key);
  }

  /**
   * Over the memory bound: keys whose window has passed go first, then keys that are not locked — never a
   * locked one, so flooding the throttle with new keys cannot lift the lock of an account under attack
   * (before the penetration test of 2026-11-26 the oldest key simply went — usually that very account).
   * Down to 90% at once, so a flood does not pay for a full pass on every new key. Only if every key is locked
   * and twice the bound is passed do the oldest go (a memory bound must stay a bound).
   */
  private shed(now: number): void {
    const target = Math.floor(this.maxKeys * 0.9);
    const live = (list: number[]) => list.filter((t) => now - t < this.windowMs).length;
    for (const [k, list] of this.hits) {
      if (this.hits.size <= target) return;
      if (live(list) === 0) this.hits.delete(k);
    }
    for (const [k, list] of this.hits) {
      if (this.hits.size <= target) return;
      if (live(list) < this.max) this.hits.delete(k);
    }
    for (const k of this.hits.keys()) {
      if (this.hits.size <= this.maxKeys * 2) return;
      this.hits.delete(k);
    }
  }
}
