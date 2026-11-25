import { createContext, useContext, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from './api';
import { dropAllLocal } from './exam-offline';

const Ctx = createContext(null);

export function AuthProvider({ children }) {
  const qc = useQueryClient();
  const [loggingOut, setLoggingOut] = useState(false);
  const me = useQuery({
    queryKey: ['me'],
    queryFn: async () => {
      try {
        return (await api.get('/api/auth/session')).user;
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null;
        throw e;
      }
    },
    staleTime: 60_000,
    // Retried a little when the server is unreachable or restarting (status 0 / 5xx), never for «signed out».
    retry: (count, e) => e instanceof ApiError && (e.status === 0 || e.status >= 500) && count < 2,
  });

  const signedIn = (d) => {
    if (!d.user) return;
    qc.clear();
    qc.setQueryData(['me'], d.user);
  };
  const loginM = useMutation({ mutationFn: (v) => api.post('/api/auth/login', v), onSuccess: signedIn });
  const secondM = useMutation({ mutationFn: (v) => api.post('/api/auth/2fa', v), onSuccess: signedIn });

  const value = {
    user: me.data ?? null,
    loading: me.isPending,
    /** The session could not be checked (server down, network): not the same as «signed out». */
    unavailable: me.isError ? me.error : null,
    recheck: me.refetch,
    rechecking: me.isFetching,
    loggingOut,
    /** The user, or `{ twoFactor: true, challenge }` when the account asks for its authenticator code next. */
    login: async (login, password) => {
      const d = await loginM.mutateAsync({ login, password });
      return d.user ?? { twoFactor: true, challenge: d.challenge };
    },
    /** The second step: the 6-digit code (or a recovery code) for that challenge. */
    secondStep: async (challenge, code) => (await secondM.mutateAsync({ challenge, code })).user,
    logout: async () => {
      // 1) Unmount protected screens so nothing refetches with a session that is going away.
      setLoggingOut(true);
      await qc.cancelQueries();
      // 2) Destroy the session on the server. If that fails (offline), stay signed in and say so —
      //    pretending to be logged out while the cookie still works would be unsafe on shared devices.
      try {
        await api.post('/api/auth/logout');
      } catch (e) {
        if (!(e instanceof ApiError && e.status === 401)) {
          setLoggingOut(false);
          throw e;
        }
      }
      // 3) Only now forget the user and every cached private record (test answers kept offline too).
      qc.setQueryData(['me'], null);
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'me' });
      dropAllLocal();
      setLoggingOut(false);
    },
    refresh: () => qc.invalidateQueries({ queryKey: ['me'] }),
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth outside AuthProvider');
  return v;
}
