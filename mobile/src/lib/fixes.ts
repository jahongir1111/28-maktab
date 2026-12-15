/**
 * Choosing which of the phone's location fixes to send (no Expo imports: tested with Node, `fixes.test.mts`).
 * Shape: what expo-location delivers (`coords.accuracy` in metres, `timestamp` in ms).
 */
export type Fix = { coords: { latitude: number; longitude: number; accuracy?: number | null }; timestamp?: number; mocked?: boolean };

/**
 * Of a batch of fixes the phone delivered together, the one to send: among those from the last minute of the batch,
 * the most precise (a GPS fix beats a Wi-Fi / cell one taken seconds later); never one older than that minute.
 */
export function bestFix<T extends Fix>(list: readonly T[]): T | null {
  if (!list.length) return null;
  const newest = Math.max(...list.map((l) => l.timestamp ?? 0));
  const recent = list.filter((l) => newest - (l.timestamp ?? 0) <= 60_000);
  const acc = (l: T) => (l.coords.accuracy !== null && l.coords.accuracy !== undefined && Number.isFinite(l.coords.accuracy) ? l.coords.accuracy : Number.POSITIVE_INFINITY);
  return recent.reduce((best, l) => (acc(l) < acc(best) ? l : best), recent[recent.length - 1]!);
}
