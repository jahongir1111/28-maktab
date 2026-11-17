import { Platform } from 'react-native';

/**
 * Server origin, baked in at build time: EXPO_PUBLIC_API_URL=https://28maktab.uz
 * Empty is only valid for the web preview, which is served from the same origin as the API.
 */
export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? '').replace(/\/+$/, '');
export const API_CONFIGURED = API_URL !== '' || Platform.OS === 'web';
export const APP_VERSION = '0.1.0';
