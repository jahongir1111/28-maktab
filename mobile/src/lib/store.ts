import Constants from 'expo-constants';
import { Platform } from 'react-native';

/**
 * Where this build is installed from (app.config.ts → extra.store, docs/GOOGLE_PLAY.md):
 *   «play» — Google Play (an .aab): Play updates it and the store's rules apply in it — nothing in the app sends
 *            people to pay outside Google Play for what opens in the app, and the location is shared only while
 *            the app is open (no closed-app sharing, no foreground location service);
 *   «apk»  — from the school's own server (the website): everything, and it updates itself (lib/selfUpdate.ts).
 */
const extra = (Constants.expoConfig?.extra ?? {}) as { store?: string };
export const PLAY_STORE = Platform.OS === 'android' && extra.store === 'play';
