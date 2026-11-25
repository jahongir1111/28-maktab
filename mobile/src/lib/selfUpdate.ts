import Constants from 'expo-constants';
import * as FileSystem from 'expo-file-system/legacy';
import * as IntentLauncher from 'expo-intent-launcher';
import { Platform } from 'react-native';
import { apiUrl } from './config';

/**
 * The app's own updates (docs/ILOVA.md): the server says which APK it has (the administration put it there);
 * a newer one is downloaded into the app's cache, checked (size and MD5 against the server's numbers) and
 * handed to Android's installer. Android checks that it is signed with the same key as this app and asks the
 * person for one tap — no app may install itself silently. Not in Google Play builds (Play updates those).
 */
export type AppRelease = { versionCode: number; versionName: string | null; size: number; md5?: string; notes: string | null; url: string };

const extra = (Constants.expoConfig?.extra ?? {}) as { selfUpdate?: boolean };
export const SELF_UPDATE = Platform.OS === 'android' && extra.selfUpdate !== false;
export const installedVersionCode = () => Number(Constants.expoConfig?.android?.versionCode ?? 0);
export const installedVersionName = () => Constants.expoConfig?.version ?? '';

/** The server's APK, if it is newer than this app; otherwise (or with no answer) null. */
export async function newerRelease(): Promise<AppRelease | null> {
  if (!SELF_UPDATE || !apiUrl()) return null;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(`${apiUrl()}/api/public/app/android`, { headers: { Accept: 'application/json' }, signal: ctrl.signal });
    if (!res.ok) return null;
    const r = (await res.json()) as AppRelease;
    return Number.isInteger(r.versionCode) && r.versionCode > installedVersionCode() && typeof r.url === 'string' && r.url.startsWith('/api/public/app/') ? r : null;
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

/** Downloads, checks and opens Android's installer. `onProgress` hears 0…1. */
export async function downloadAndInstall(r: AppRelease, onProgress: (share: number) => void): Promise<void> {
  const target = `${FileSystem.cacheDirectory}28-global-maktab-${r.versionCode}.apk`;
  await FileSystem.deleteAsync(target, { idempotent: true });
  const task = FileSystem.createDownloadResumable(`${apiUrl()}${r.url}`, target, {}, (p) => onProgress(p.totalBytesExpectedToWrite > 0 ? p.totalBytesWritten / p.totalBytesExpectedToWrite : 0));
  const out = await task.downloadAsync();
  if (!out || out.status !== 200) throw new Error('Yangilanishni yuklab bo‘lmadi — Wi-Fi yoki serverni tekshiring.');
  const info = await FileSystem.getInfoAsync(target, { md5: true });
  if (!info.exists || info.size !== r.size || (r.md5 && info.md5 !== r.md5)) {
    await FileSystem.deleteAsync(target, { idempotent: true });
    throw new Error('Yuklangan fayl buzilgan (hajmi yoki nazorat summasi mos emas) — qayta urinib ko‘ring.');
  }
  const uri = await FileSystem.getContentUriAsync(target);
  await IntentLauncher.startActivityAsync('android.intent.action.VIEW', { data: uri, type: 'application/vnd.android.package-archive', flags: 1 });
}
