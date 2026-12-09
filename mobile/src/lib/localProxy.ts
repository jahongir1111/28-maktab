import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';
import { isLocalHost } from './server';

type LocalProxy = { start(host: string, port: number): Promise<number>; stop(): Promise<void> };

/** The loopback forwarder (modules/m28-local-proxy, Android only); null in Expo Go, on iOS and on the web. */
const native = Platform.OS === 'android' ? requireOptionalNativeModule<LocalProxy>('M28LocalProxy') : null;

/**
 * Where the live room's web view should open the school's site so that it may use the camera and the microphone.
 * Browsers give them only to a secure page: an https server is used as it is; a computer in the same Wi-Fi
 * (http://192.168.x.y:4000) is reached through the forwarder at http://localhost:<port> — the same page, byte
 * for byte, but on this device's own address, which counts as secure. Without the forwarder (an old build)
 * the address is returned as it is (the room still opens; the camera does not).
 */
export async function secureOrigin(serverUrl: string): Promise<{ origin: string; proxied: boolean }> {
  let url: URL;
  try {
    url = new URL(serverUrl);
  } catch {
    return { origin: serverUrl, proxied: false };
  }
  const host = url.hostname;
  if (url.protocol !== 'http:' || !native || host === 'localhost' || host === '127.0.0.1' || !isLocalHost(host)) return { origin: url.origin, proxied: false };
  try {
    const port = await native.start(host, Number(url.port || 80));
    return { origin: `http://localhost:${port}`, proxied: true };
  } catch {
    return { origin: url.origin, proxied: false };
  }
}

/** Stops the forwarder (the room closed). */
export async function stopSecureOrigin(): Promise<void> {
  await native?.stop().catch(() => undefined);
}
