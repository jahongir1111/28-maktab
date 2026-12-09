import * as Network from 'expo-network';
import { Platform } from 'react-native';
import { apiUrl } from './config';
import { isLocalHost, probeServer, saveServer } from './server';

/**
 * «Serverni avtomatik topish»: until the school has its own server, the computer running `npm run telefon`
 * (or `npm run hammasi`) in the same Wi-Fi is the server. Instead of typing «http://192.168.1.5:4000», the app
 * asks its neighbours in the Wi-Fi (the phone's own /24 network) on the ports that command uses, and keeps
 * the first address that answers as a 28-Global maktab server (its /api/health). Only private addresses,
 * only this Wi-Fi; nothing is sent but that one question.
 */
const PORTS = [4000, 4001, 4002];
const BATCH = 48;
const TIMEOUT_MS = 1500;

export type Progress = { done: number; total: number };

/** The phone's network part in the Wi-Fi («192.168.1»), or null (no Wi-Fi, mobile data, the web preview). */
export async function wifiPrefix(): Promise<{ prefix: string; own: number } | null> {
  if (Platform.OS === 'web') return null;
  const ip = await Network.getIpAddressAsync().catch(() => '0.0.0.0');
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!m || ip === '0.0.0.0' || !isLocalHost(ip) || m[1] === '127') return null;
  return { prefix: `${m[1]}.${m[2]}.${m[3]}`, own: Number(m[4]) };
}

/** The first of these addresses that answers as a 28-Global maktab server (the others are left to time out). */
function firstAnswer(urls: string[]): Promise<string | null> {
  return new Promise((resolve) => {
    let left = urls.length;
    if (!left) resolve(null);
    for (const url of urls) {
      void probeServer(url, TIMEOUT_MS).then((a) => {
        if (a.ok) resolve(url);
        else if (--left === 0) resolve(null);
      });
    }
  });
}

/** Looks for the school's computer in this Wi-Fi. `cancel.current = true` stops between steps. */
export async function findServerOnWifi(onProgress?: (p: Progress) => void, cancel?: { current: boolean }): Promise<string | null> {
  const net = await wifiPrefix();
  if (!net) return null;
  // Likely addresses first: the ones next to the phone's own, then the rest.
  const hosts = Array.from({ length: 254 }, (_, i) => i + 1)
    .filter((h) => h !== net.own)
    .sort((a, b) => Math.abs(a - net.own) - Math.abs(b - net.own));
  const total = hosts.length * PORTS.length;
  let done = 0;
  for (const port of PORTS) {
    for (let i = 0; i < hosts.length; i += BATCH) {
      if (cancel?.current) return null;
      const found = await firstAnswer(hosts.slice(i, i + BATCH).map((h) => `http://${net.prefix}.${h}:${port}`));
      done += Math.min(BATCH, hosts.length - i);
      onProgress?.({ done, total });
      if (found) return found;
    }
  }
  return null;
}

/**
 * When the app opens: a saved Wi-Fi computer that no longer answers (its address changed — routers hand out
 * new ones) is looked for again and the new address kept, so the app keeps going straight to the server.
 */
export async function refindIfMoved(): Promise<string | null> {
  const url = apiUrl();
  if (!/^http:\/\//.test(url)) return null;
  if ((await probeServer(url, 2500)).ok) return null;
  const found = await findServerOnWifi();
  if (found && found !== url) {
    await saveServer(found);
    return found;
  }
  return null;
}
