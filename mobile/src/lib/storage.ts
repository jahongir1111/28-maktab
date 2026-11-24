import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

/**
 * Small key-value store.
 * - iOS/Android: expo-secure-store (Keychain / Android Keystore) — the session token never
 *   touches plain storage.
 * - Web preview only: localStorage (the real website uses httpOnly cookies instead).
 */
const isWeb = Platform.OS === 'web';

export const KEYS = {
  token: 'm28.session',
  theme: 'm28.theme',
  onboarded: 'm28.onboarded',
  /** Another 28-Global maktab server chosen on the sign-in screen (lib/server.ts); absent = the built-in one. */
  server: 'm28.server',
  /** The site's name and logo seen last (lib/brand.ts), for the opening animation. */
  brand: 'm28.brand',
} as const;

export async function getItem(key: string): Promise<string | null> {
  try {
    if (isWeb) return globalThis.localStorage?.getItem(key) ?? null;
    return await SecureStore.getItemAsync(key);
  } catch {
    return null;
  }
}

export async function setItem(key: string, value: string): Promise<void> {
  try {
    if (isWeb) globalThis.localStorage?.setItem(key, value);
    else await SecureStore.setItemAsync(key, value);
  } catch {
    /* storage unavailable: the app keeps working for this session */
  }
}

export async function removeItem(key: string): Promise<void> {
  try {
    if (isWeb) globalThis.localStorage?.removeItem(key);
    else await SecureStore.deleteItemAsync(key);
  } catch {
    /* ignore */
  }
}

/**
 * For what the phone reads in the background while it may be locked (iOS Keychain «after first unlock»):
 * only the closed-app location sharing's own token and its end time — never the account's sign-in.
 */
const BACKGROUND = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK } as const;

export async function getBackgroundItem(key: string): Promise<string | null> {
  try {
    if (isWeb) return globalThis.localStorage?.getItem(key) ?? null;
    return await SecureStore.getItemAsync(key, BACKGROUND);
  } catch {
    return null;
  }
}

export async function setBackgroundItem(key: string, value: string): Promise<boolean> {
  try {
    if (isWeb) globalThis.localStorage?.setItem(key, value);
    else await SecureStore.setItemAsync(key, value, BACKGROUND);
    return true;
  } catch {
    return false;
  }
}

export async function removeBackgroundItem(key: string): Promise<void> {
  try {
    if (isWeb) globalThis.localStorage?.removeItem(key);
    else await SecureStore.deleteItemAsync(key, BACKGROUND);
  } catch {
    /* ignore */
  }
}
