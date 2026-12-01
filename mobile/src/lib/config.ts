import { Platform } from 'react-native';

/**
 * Server origin. Built in when the app is made (EXPO_PUBLIC_API_URL=https://28maktab.uz); on the sign-in
 * screen a person can point the app at another 28-Global maktab server (lib/server.ts) — the school's own
 * address, or a computer in the same Wi-Fi while the school has no server yet. Empty is only valid for the
 * web preview, which is served from the same origin as the API.
 */
export const BUILT_IN_API_URL = (process.env.EXPO_PUBLIC_API_URL ?? '').replace(/\/+$/, '');
let current = BUILT_IN_API_URL;

/** The server the app talks to now. */
export function apiUrl(): string {
  return current;
}

/** Is there a server to talk to? */
export function apiConfigured(): boolean {
  return current !== '' || Platform.OS === 'web';
}

/** For lib/server.ts only: the address this run of the app uses (already checked and normalised there). */
export function setRunApiUrl(url: string) {
  current = url;
}

export const APP_VERSION = '0.1.0';
