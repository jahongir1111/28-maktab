import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, ApiError, setApiToken, setUnauthorizedHandler } from './api';
import { dropAllExams } from './exam-offline';
import { getItem, KEYS, removeItem, setItem } from './storage';
import { stopBackgroundSharing } from './backgroundLocation';
import type { SessionUser } from './types';

type Status = 'loading' | 'signedOut' | 'signedIn';

type AuthState = {
  status: Status;
  user: SessionUser | null;
  login: (login: string, password: string) => Promise<SessionUser | SecondStep>;
  secondStep: (challenge: string, code: string) => Promise<SessionUser>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  logout: () => Promise<void>;
  /** Reloads the signed-in user from the server (e.g. after verifying the account). */
  refresh: () => Promise<void>;
};

const Ctx = createContext<AuthState | null>(null);
const USER_KEY = 'm28.user';

/** The password was right; the account asks for its authenticator code next (two-step sign-in). */
export type SecondStep = { twoFactor: true; challenge: string };

/**
 * Bearer-token session for the mobile app.
 * - The token lives in the device keychain/keystore; the server stores only its hash.
 * - The signed-in user is cached next to it so the app opens offline (data screens then show
 *   the offline state) and is re-validated with the server in the background.
 * - Logout destroys the session on the server first and refuses to fake it when offline.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [status, setStatus] = useState<Status>('loading');
  const [user, setUser] = useState<SessionUser | null>(null);

  const remember = useCallback(async (u: SessionUser) => {
    setUser(u);
    await setItem(USER_KEY, JSON.stringify(u));
  }, []);

  const forget = useCallback(async () => {
    // Nothing is sent from this phone once signed out (closed-app location sharing included).
    await stopBackgroundSharing();
    setApiToken(null);
    await Promise.all([removeItem(KEYS.token), removeItem(USER_KEY)]);
    // Nothing of a test (answers, questions) stays on the phone after sign-out.
    dropAllExams();
    qc.clear();
    setUser(null);
    setStatus('signedOut');
  }, [qc]);

  // Restore the saved session on launch.
  useEffect(() => {
    let alive = true;
    void (async () => {
      const [saved, cached] = await Promise.all([getItem(KEYS.token), getItem(USER_KEY)]);
      if (!saved) {
        if (alive) setStatus('signedOut');
        return;
      }
      setApiToken(saved);
      let cachedUser: SessionUser | null = null;
      try {
        cachedUser = cached ? (JSON.parse(cached) as SessionUser) : null;
      } catch {
        cachedUser = null;
      }
      if (cachedUser && alive) {
        setUser(cachedUser);
        setStatus('signedIn');
      }
      try {
        const me = await api.get<{ user: SessionUser }>('/api/auth/me');
        if (!alive) return;
        await remember(me.user);
        setStatus('signedIn');
      } catch (e) {
        if (!alive) return;
        if (e instanceof ApiError && e.status === 401) await forget();
        else if (!cachedUser) setStatus('signedOut'); // offline and nothing cached: sign in again later
      }
    })();
    return () => {
      alive = false;
    };
  }, [forget, remember]);

  useEffect(() => {
    setUnauthorizedHandler(() => void forget());
    return () => setUnauthorizedHandler(null);
  }, [forget]);

  const signedIn = useCallback(
    async (res: { user: SessionUser; token: string }) => {
      setApiToken(res.token);
      await setItem(KEYS.token, res.token);
      qc.clear();
      await remember(res.user);
      setStatus('signedIn');
      return res.user;
    },
    [qc, remember],
  );

  /** The user — or `{ twoFactor, challenge }` when the account asks for its authenticator code next. */
  const login = useCallback(
    async (loginName: string, password: string): Promise<SessionUser | SecondStep> => {
      const res = await api.post<{ user?: SessionUser; token?: string; twoFactor?: boolean; challenge?: string }>('/api/auth/login', { login: loginName, password, client: 'mobile' });
      if (res.twoFactor && res.challenge) return { twoFactor: true, challenge: res.challenge };
      return signedIn(res as { user: SessionUser; token: string });
    },
    [signedIn],
  );

  /** Two-step sign-in: the 6-digit code (or a recovery code) for the challenge. */
  const secondStep = useCallback(async (challenge: string, code: string) => signedIn(await api.post<{ user: SessionUser; token: string }>('/api/auth/2fa', { challenge, code })), [signedIn]);

  const changePassword = useCallback(
    async (currentPassword: string, newPassword: string) => {
      const res = await api.post<{ ok: true; token?: string }>('/api/auth/change-password', { currentPassword, newPassword });
      // The server rotates the session: keep using the new token from now on.
      if (res.token) {
        setApiToken(res.token);
        await setItem(KEYS.token, res.token);
      }
      if (user) await remember({ ...user, mustChangePassword: false });
    },
    [user, remember],
  );

  const logout = useCallback(async () => {
    // While still signed in: the closed-app sharing token is cancelled on the server too.
    await stopBackgroundSharing();
    try {
      await api.post('/api/auth/logout');
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 401)) throw e;
    }
    await forget();
  }, [forget]);

  const refresh = useCallback(async () => {
    const me = await api.get<{ user: SessionUser }>('/api/auth/me');
    await remember(me.user);
  }, [remember]);

  const value = useMemo(() => ({ status, user, login, secondStep, changePassword, logout, refresh }), [status, user, login, secondStep, changePassword, logout, refresh]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** The interface language in use (outside the signed-in area: O‘zbekcha (lotin)). Never throws. */
export function useLanguage(): NonNullable<SessionUser['language']> {
  return useContext(Ctx)?.user?.language ?? 'uz-Latn';
}

export function useAuth(): AuthState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth outside AuthProvider');
  return v;
}
