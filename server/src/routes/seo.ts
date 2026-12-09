import type { FastifyInstance } from 'fastify';
import { env } from '../config.js';

/**
 * robots.txt and sitemap.xml for search engines, with absolute addresses from PUBLIC_ORIGIN (the
 * website's public address). Only real public pages are listed — keep PUBLIC_PAGES in step with the
 * public routes of web/src/App.jsx. Signed-in areas, the API and first-run setup are not for indexing.
 */
export const PUBLIC_PAGES = ['/', '/about', '/features', '/pricing', '/faq', '/contact', '/apply', '/register', '/privacy', '/terms', '/login'] as const;
const NOT_INDEXED = ['/app/', '/api/', '/setup', '/change-password', '/verify/', '/ariza/', '/taklif/'];

const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const origin = () => env.PUBLIC_ORIGIN.replace(/\/+$/, '');

export function robotsTxt(): string {
  return ['User-agent: *', 'Allow: /', ...NOT_INDEXED.map((p) => `Disallow: ${p}`), '', `Sitemap: ${origin()}/sitemap.xml`, ''].join('\n');
}

export function sitemapXml(): string {
  const urls = PUBLIC_PAGES.map((p) => `  <url><loc>${xml(origin() + p)}</loc></url>`);
  return ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">', ...urls, '</urlset>', ''].join('\n');
}

export async function seoRoutes(app: FastifyInstance) {
  app.get('/robots.txt', async (_request, reply) => reply.type('text/plain; charset=utf-8').header('cache-control', 'public, max-age=3600').send(robotsTxt()));
  app.get('/sitemap.xml', async (_request, reply) => reply.type('application/xml; charset=utf-8').header('cache-control', 'public, max-age=3600').send(sitemapXml()));
}
