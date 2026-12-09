import { useEffect } from 'react';
import { useLocation } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { api } from './api';
import { useAuth } from './auth';

/**
 * Two names and logos (packages/core/src/services/branding.ts):
 *
 * - the main site's — «28-Global Maktab» and the built-in 3D crest unless the platform owner changed them: the home
 *   page, every public page, the sign-in page, the platform owner's own pages;
 * - the signed-in person's school's — its name and logo, set by that school's administration (the director) in
 *   «Maktab va sozlamalar» → «Maktab nomi va logotipi»: every page inside the cabinet of everyone in that school.
 *
 * A change reaches open pages at once (a live «brand» event, lib/live.js) — nobody has to reload.
 */
export const BRAND_NAME = '28-Global Maktab';

export function usePublicInfo() {
  return useQuery({ queryKey: ['public-info'], queryFn: () => api.get('/api/public/info'), staleTime: 5 * 60_000 });
}

/** The main site's name and logo — the same for everyone, whoever is signed in. */
export function usePlatformBrand() {
  const p = usePublicInfo().data?.platform;
  return { name: p?.name?.trim() || BRAND_NAME, logoUrl: p?.logoUrl ?? null };
}

/** Inside the cabinet: the person's own school (from their session); visitors and the platform owner: the main site. */
export function useBrand() {
  const { user } = useAuth();
  const platform = usePlatformBrand();
  if (user?.schoolId && user.schoolName?.trim()) return { name: user.schoolName.trim(), logoUrl: user.schoolLogoUrl ?? null, color: user.schoolColor ?? null };
  return { ...platform, color: null };
}

const DEFAULT_ICONS = new Map();

/**
 * The tab icon (and the icon a phone saves) follows the page: the school's logo in the cabinet, the main site's
 * elsewhere. The school's own colour (set by its director) colours the cabinet only — buttons, links, the active
 * menu item (styles/app.css, [data-school-color]); public pages keep the platform's blue.
 */
export function BrandSync() {
  const inCabinet = useLocation().pathname.startsWith('/app');
  const school = useBrand();
  const platform = usePlatformBrand();
  const logoUrl = inCabinet ? school.logoUrl : platform.logoUrl;
  const color = inCabinet && /^#[0-9A-F]{6}$/i.test(school.color ?? '') ? school.color : null;
  useEffect(() => {
    const root = document.documentElement;
    if (color) {
      root.style.setProperty('--school-color', color);
      root.setAttribute('data-school-color', '');
    } else {
      root.style.removeProperty('--school-color');
      root.removeAttribute('data-school-color');
    }
  }, [color]);
  useEffect(() => {
    for (const link of document.querySelectorAll('link[rel="icon"], link[rel="apple-touch-icon"]')) {
      if (!DEFAULT_ICONS.has(link)) DEFAULT_ICONS.set(link, { href: link.getAttribute('href'), type: link.getAttribute('type') });
      const d = DEFAULT_ICONS.get(link);
      if (logoUrl) {
        link.setAttribute('href', logoUrl);
        link.removeAttribute('type');
      } else {
        link.setAttribute('href', d.href);
        if (d.type) link.setAttribute('type', d.type);
      }
    }
  }, [logoUrl]);
  return null;
}
