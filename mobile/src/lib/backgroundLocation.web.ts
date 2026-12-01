/**
 * Web build of the app: a browser cannot send the location while the page is closed, so this option is
 * not offered there (backgroundLocation.ts is the phone's version).
 */
export const BG_TASK = 'm28-location-share';
export const BG_PREF_KEY = 'm28.share.background';
export const backgroundSupported = false;

export async function startBackgroundSharing(_untilIso: string, _persistent = false, _opts: { controlled?: boolean; ask?: boolean } = {}): Promise<'started' | 'denied' | 'unavailable'> {
  return 'unavailable';
}
export async function stopBackgroundSharing(_opts: { revoke?: boolean } = {}): Promise<void> {}
export async function backgroundSharingOn(): Promise<boolean> {
  return false;
}
