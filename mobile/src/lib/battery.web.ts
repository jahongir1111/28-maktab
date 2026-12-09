/** What is sent with a position: the device's own reading. */
export type BatteryReading = { levelPct: number; charging: boolean | null };

type BatteryManagerLike = { level: number; charging: boolean; chargingTime: number; dischargingTime: number };

/**
 * The web build: the browser's Battery Status API (Chrome/Edge/Android only; Safari and Firefox give none →
 * null, «Batareya holati mavjud emas»). A device without a battery reports «100%, charging, full now, never
 * empties» — that is not a phone's charge, so it is not sent either.
 */
export async function readBattery(): Promise<BatteryReading | null> {
  try {
    const nav = globalThis.navigator as (Navigator & { getBattery?: () => Promise<BatteryManagerLike> }) | undefined;
    if (!nav || typeof nav.getBattery !== 'function') return null;
    const b = await nav.getBattery();
    if (!b || typeof b.level !== 'number') return null;
    if (b.level === 1 && b.charging && b.chargingTime === 0 && b.dischargingTime === Number.POSITIVE_INFINITY) return null;
    return { levelPct: Math.round(b.level * 100), charging: Boolean(b.charging) };
  } catch {
    return null;
  }
}
