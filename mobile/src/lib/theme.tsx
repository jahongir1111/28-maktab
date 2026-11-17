import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';
import { fonts, motion, nativeElevation, palette, radius, space, themes, typeScale, type SemanticColors } from '@m28/tokens';
import { getItem, KEYS, setItem } from './storage';

export type ThemePref = 'system' | 'light' | 'dark';
type Scheme = 'light' | 'dark';

type ThemeState = {
  scheme: Scheme;
  pref: ThemePref;
  setPref: (p: ThemePref) => void;
  c: SemanticColors;
};

const Ctx = createContext<ThemeState | null>(null);

/** Light/dark theme from the shared tokens; follows the OS unless the user picked one. */
export function AppThemeProvider({ children }: { children: ReactNode }) {
  const system = useColorScheme();
  const [pref, setPrefState] = useState<ThemePref>('system');

  useEffect(() => {
    void getItem(KEYS.theme).then((v) => {
      if (v === 'light' || v === 'dark' || v === 'system') setPrefState(v);
    });
  }, []);

  const setPref = useCallback((p: ThemePref) => {
    setPrefState(p);
    void setItem(KEYS.theme, p);
  }, []);

  const scheme: Scheme = pref === 'system' ? (system === 'dark' ? 'dark' : 'light') : pref;
  const value = useMemo(() => ({ scheme, pref, setPref, c: themes[scheme] }), [scheme, pref, setPref]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAppTheme(): ThemeState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAppTheme outside AppThemeProvider');
  return v;
}

/** Static design tokens (same source as the web app). */
export const T = { space, radius, type: typeScale, fonts: fonts.native, elevation: nativeElevation, palette, motion } as const;
