import { useQuery } from '@tanstack/react-query';
import { api } from './api';

/**
 * «Hozir onlayn» — people with the website or the app open right now (server/src/realtime.ts): the
 * signed-in person's school (the whole platform for its owner). Loaded once; after that the live
 * «presence» events (lib/live.js) keep the number current without a request; a slow refetch covers a
 * dropped stream. Administrators also get the breakdown (by role, website / app).
 */
export const usePresence = (enabled = true) =>
  useQuery({
    queryKey: ['presence'],
    queryFn: () => api.get('/api/presence'),
    enabled,
    staleTime: 20_000,
    refetchInterval: 60_000,
  });

/** Public pages: one number — the signed-in people using the platform now; asked again each minute while visible. */
export const usePublicOnline = () =>
  useQuery({
    queryKey: ['public-online'],
    queryFn: () => api.get('/api/public/online'),
    staleTime: 30_000,
    refetchInterval: 60_000,
    retry: false,
  });

/** Role names in the breakdown (plural, as counted). */
export const ONLINE_ROLE_LABEL = { student: 'O‘quvchilar', teacher: 'O‘qituvchilar', parent: 'Ota-onalar', admin: 'Ma’muriyat' };

export const fmtCount = (n) => Number(n ?? 0).toLocaleString('uz-UZ');
