import { useId } from 'react';
import { useBrand, usePlatformBrand } from '../lib/brand';

/**
 * The 28-Global maktab emblem (shield, graduation cap, "28" badge, open book) as inline SVG.
 * Same artwork as /public/icon.svg without the blue app tile — used for large decorative
 * marks and as the static fallback of the 3D hero crest.
 */
export function Crest({ size = 40, title = '28-Global maktab gerbi' }) {
  const id = useId().replace(/:/g, '');
  const g = `g${id}`;
  const gd = `gd${id}`;
  const si = `si${id}`;
  const pg = `pg${id}`;
  return (
    <svg width={size} height={size * 1.29} viewBox="128 100 256 330" role={title ? 'img' : undefined} aria-label={title || undefined} aria-hidden={title ? undefined : true}>
      <defs>
        <linearGradient id={g} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff0b8" />
          <stop offset="0.35" stopColor="#f2c75c" />
          <stop offset="0.75" stopColor="#d79a2b" />
          <stop offset="1" stopColor="#a86b14" />
        </linearGradient>
        <linearGradient id={gd} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#d79a2b" />
          <stop offset="1" stopColor="#8f5a10" />
        </linearGradient>
        <linearGradient id={si} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#2a5cf0" />
          <stop offset="1" stopColor="#0d2577" />
        </linearGradient>
        <linearGradient id={pg} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#fbe9c4" />
        </linearGradient>
      </defs>
      <path d="M256 168 L368 198 V272 C368 346 320 394 256 424 C192 394 144 346 144 272 V198 Z" fill={`url(#${g})`} />
      <path d="M256 186 L350 211 V272 C350 334 310 374 256 401 C202 374 162 334 162 272 V211 Z" fill={`url(#${si})`} />
      <circle cx="256" cy="270" r="50" fill={`url(#${g})`} />
      <circle cx="256" cy="270" r="42" fill="#0b1b4f" />
      <text x="256" y="289" textAnchor="middle" fontFamily="Space Grotesk Variable, Segoe UI, sans-serif" fontWeight="700" fontSize="54" fill="#ffffff">
        28
      </text>
      <path d="M256 352 C222 334 180 330 132 340 V412 C180 402 222 406 256 426 C290 406 332 402 380 412 V340 C332 330 290 334 256 352 Z" fill={`url(#${gd})`} />
      <path d="M256 342 C224 324 186 320 144 328 V398 C186 390 224 394 256 412 Z" fill={`url(#${pg})`} />
      <path d="M256 342 C288 324 326 320 368 328 V398 C326 390 288 394 256 412 Z" fill={`url(#${pg})`} />
      <path d="M256 342 V412" stroke="#c98a22" strokeWidth="3" />
      <path
        d="M166 346 C192 342 216 346 238 356 M166 364 C192 360 216 364 238 374 M274 356 C296 346 320 342 346 346 M274 374 C296 364 320 360 346 364"
        stroke="#e2b660"
        strokeWidth="3"
        fill="none"
        strokeLinecap="round"
      />
      <path d="M200 162 V194 C200 208 228 218 256 218 C284 218 312 208 312 194 V162 L256 184 Z" fill={`url(#${gd})`} />
      <path d="M256 108 L360 148 L256 188 L152 148 Z" fill={`url(#${g})`} />
      <path d="M256 148 L338 162 V206" stroke="#f2c75c" strokeWidth="5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="256" cy="148" r="7" fill="#a86b14" />
      <path d="M331 204 h14 l4 22 h-22 z" fill={`url(#${g})`} />
    </svg>
  );
}

/**
 * The app icon: inside the cabinet the person's school's own logo, on the main site's pages (`platform`) the main
 * site's — otherwise the built-in 3D crest tile (identical to the installed PWA / favicon icon). A logo is shown
 * whole in its square (object-fit: contain), never stretched.
 */
export function AppIcon({ size = 34, platform = false }) {
  const school = useBrand();
  const main = usePlatformBrand();
  const { logoUrl } = platform ? main : school;
  if (logoUrl) return <img src={logoUrl} width={size} height={size} alt="" className="app-icon app-icon-custom" draggable={false} />;
  return <img src="/icon.svg" width={size} height={size} alt="" className="app-icon" draggable={false} />;
}

/** The name and icon in a header: the school's inside the cabinet, the main site's with `platform`. */
export function Logo({ size = 34, platform = false }) {
  const school = useBrand();
  const main = usePlatformBrand();
  const { name } = platform ? main : school;
  return (
    <span className="logo">
      <AppIcon size={Math.round(size * 1.15)} platform={platform} />
      <span className="logo-text">
        <span className="logo-name" translate="no">
          {name}
        </span>
        <span className="logo-sub">Raqamli maktab</span>
      </span>
    </span>
  );
}
