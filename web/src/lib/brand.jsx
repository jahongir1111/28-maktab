import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from './api';

/**
 * The site's name and logo: what the school's administrator set in «Maktab va sozlamalar» («Qisqa nom» and
 * «Sayt nomi va logotip»), otherwise «28-Global maktab» and the built-in 3D crest. Shown in every header, on the
 * sign-in page, in the page title and as the browser tab's icon.
 */
export const BRAND_NAME = '28-Global maktab';

export function usePublicInfo() {
  return useQuery({ queryKey: ['public-info'], queryFn: () => api.get('/api/public/info'), staleTime: 5 * 60_000 });
}

export function useBrand() {
  const s = usePublicInfo().data?.school;
  return { name: s?.name?.trim() || BRAND_NAME, logoUrl: s?.logoUrl ?? null };
}

const DEFAULT_ICONS = new Map();

/** The tab icon (and the icon a phone saves) follows the school's own logo. */
export function BrandSync() {
  const { logoUrl } = useBrand();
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
