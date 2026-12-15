import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bestFix } from './fixes.ts';

const fix = (lat: number, accuracy: number | null, timestamp: number) => ({ coords: { latitude: lat, longitude: 69.24, accuracy }, timestamp });

test('bestFix: the most precise fix of the batch’s last minute, never an older one', () => {
  const t = 1_765_000_000_000;
  assert.equal(bestFix([]), null);
  // A GPS fix (±8 m) and a Wi-Fi / cell fix (±600 m) 20 s later: the GPS one.
  const gps = fix(41.311081, 8, t);
  const cell = fix(41.315, 600, t + 20_000);
  assert.equal(bestFix([gps, cell]), gps);
  // A precise fix from 5 minutes before the batch's newest is too old to stand for now.
  const old = fix(41.2, 3, t - 5 * 60_000);
  assert.equal(bestFix([old, cell]), cell);
  // Without accuracy: the newest of the minute.
  const a = fix(41.31, null, t);
  const b = fix(41.32, null, t + 10_000);
  assert.equal(bestFix([a, b]), b);
  // Equal accuracy: the newer one.
  const c = fix(41.33, 10, t + 30_000);
  assert.equal(bestFix([fix(41.3, 10, t), c]), c);
});
