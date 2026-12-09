/**
 * The name and logo in the app (the server decides, /api/public/info → school): signed in — the person's own school,
 * as its administration (the director) set them on the website («Maktab va sozlamalar» → «Maktab nomi va
 * logotipi»); signed out — the main site's, «28-Global Maktab» and the built-in 3D crest unless the platform owner
 * changed them. The last ones seen are kept on the phone, so the opening animation (components/Intro.tsx) shows
 * them before the network answers; a change arrives at once as a live «brand» event (lib/live.ts).
 */
import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from './api';
import { apiUrl } from './config';
import { getItem, KEYS, setItem } from './storage';

export const BRAND_NAME = '28-Global Maktab';

export type Brand = { name: string; logoUri: string | null };

type PublicInfo = { school?: { name?: string | null; logoUrl?: string | null } };

/** The school's logo as an address the phone can load (the API gives a path). */
const absolute = (path: string | null | undefined) => (path ? (/^https?:/.test(path) ? path : `${apiUrl()}${path}`) : null);

export function useBrand(): Brand {
  const q = useQuery({ queryKey: ['public-info'], queryFn: () => api.get<PublicInfo>('/api/public/info'), staleTime: 5 * 60_000, retry: 1 });
  const s = q.data?.school;
  const name = s?.name?.trim() || BRAND_NAME;
  const logoUri = absolute(s?.logoUrl);
  const known = Boolean(q.data);
  useEffect(() => {
    if (known) void setItem(KEYS.brand, JSON.stringify({ name, logoUri }));
  }, [known, name, logoUri]);
  return { name, logoUri };
}

/** The name and logo seen last time (for the opening animation), or the defaults. */
export async function lastBrand(): Promise<Brand> {
  try {
    const raw = await getItem(KEYS.brand);
    const b = raw ? (JSON.parse(raw) as Partial<Brand>) : {};
    return { name: typeof b.name === 'string' && b.name.trim() ? b.name : BRAND_NAME, logoUri: typeof b.logoUri === 'string' ? b.logoUri : null };
  } catch {
    return { name: BRAND_NAME, logoUri: null };
  }
}
