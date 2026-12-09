import * as Battery from 'expo-battery';

/** What is sent with a position: the phone's own reading. */
export type BatteryReading = { levelPct: number; charging: boolean | null };

/**
 * The phone's battery as the phone itself reports it (Android BatteryManager / iOS UIDevice via
 * expo-battery) — never estimated or remembered. Null when the phone gives no reading (then the parent sees
 * «Batareya holati mavjud emas»). Used by the open app and by the closed-app task alike.
 */
export async function readBattery(): Promise<BatteryReading | null> {
  try {
    const [level, state] = await Promise.all([Battery.getBatteryLevelAsync(), Battery.getBatteryStateAsync()]);
    if (typeof level !== 'number' || !Number.isFinite(level) || level < 0 || level > 1) return null;
    const charging = state === Battery.BatteryState.CHARGING || state === Battery.BatteryState.FULL ? true : state === Battery.BatteryState.UNPLUGGED ? false : null;
    return { levelPct: Math.round(level * 100), charging };
  } catch {
    return null;
  }
}
