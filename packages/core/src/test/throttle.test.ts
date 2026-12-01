import { describe, expect, it } from 'vitest';
import { FailureThrottle } from '../lib/throttle.js';

/** Failed-attempt locks (sign-in, codes): counted per key, never lifted by a flood of other keys. */
describe('FailureThrottle', () => {
  it('locks a key after the limit for the rest of the window; a success resets it', () => {
    const t = new FailureThrottle(3, 60_000);
    const now = 1_000_000;
    for (let i = 0; i < 3; i++) t.fail('ip|ali', now + i);
    expect(t.retryAfter('ip|ali', now + 10)).toBeGreaterThan(59_000);
    expect(t.retryAfter('ip|ali', now + 60_001)).toBe(0);
    t.fail('ip|vali', now);
    t.reset('ip|vali');
    expect(t.retryAfter('ip|vali', now)).toBe(0);
  });

  it('a flood of new keys cannot lift the lock of the account under attack (penetration test, 2026-11-26)', () => {
    const t = new FailureThrottle(3, 60_000, 50);
    const now = 2_000_000;
    for (let i = 0; i < 3; i++) t.fail('direktor', now + i);
    expect(t.retryAfter('direktor', now + 5)).toBeGreaterThan(0);
    // The attacker fails once on each of 500 made-up keys to push the account out of memory.
    for (let i = 0; i < 500; i++) t.fail(`made-up-${i}`, now + 10 + i);
    expect(t.retryAfter('direktor', now + 600)).toBeGreaterThan(0);
    // The memory bound still holds.
    expect((t as unknown as { hits: Map<string, number[]> }).hits.size).toBeLessThanOrEqual(50);
  });

  it('expired keys go first when memory is short; locked keys only past twice the bound', () => {
    const t = new FailureThrottle(2, 1_000, 10);
    const now = 3_000_000;
    for (let i = 0; i < 8; i++) t.fail(`old-${i}`, now);
    for (let i = 0; i < 10; i++) t.fail(`new-${i}`, now + 5_000);
    const hits = (t as unknown as { hits: Map<string, number[]> }).hits;
    expect([...hits.keys()].some((k) => k.startsWith('old-'))).toBe(false);
    // Every key locked: kept up to twice the bound, then the oldest go.
    const all = new FailureThrottle(1, 60_000, 5);
    for (let i = 0; i < 30; i++) all.fail(`locked-${i}`, now + i);
    expect((all as unknown as { hits: Map<string, number[]> }).hits.size).toBeLessThanOrEqual(10);
    expect(all.retryAfter('locked-29', now + 40)).toBeGreaterThan(0);
  });
});
