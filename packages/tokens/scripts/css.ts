import { easingCss, fonts, glass, layout, motion, radius, shadows, space, themes, type SemanticColors, type ThemeName } from '../src/index.ts';

const kebab = (s: string) =>
  s
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/([a-z])([0-9])/g, '$1-$2')
    .toLowerCase();

/** Semantic color → CSS custom property name. Kept identical to the names the web CSS already uses. */
const NAMES: Record<keyof SemanticColors, string> = {
  bg: '--bg',
  bgGradA: '--bg-grad-a',
  bgGradB: '--bg-grad-b',
  surface: '--surface',
  surface2: '--surface-2',
  surface3: '--surface-3',
  ink: '--ink',
  ink2: '--ink-2',
  ink3: '--ink-3',
  line: '--line',
  lineStrong: '--line-strong',
  lineInput: '--line-input',
  primary: '--primary',
  primaryHover: '--primary-hover',
  primaryInk: '--primary-ink',
  primarySoft: '--primary-soft',
  primaryText: '--primary-text',
  accent: '--accent',
  accentSoft: '--accent-soft',
  gold: '--gold',
  goldBright: '--gold-bright',
  goldSoft: '--gold-soft',
  goldInk: '--gold-ink',
  success: '--success',
  successSoft: '--success-soft',
  danger: '--danger',
  dangerSoft: '--danger-soft',
  warning: '--warning',
  warningSoft: '--warning-soft',
  focus: '--focus',
  scrim: '--scrim',
  navy: '--navy',
  navy2: '--navy-2',
  navyInk: '--navy-ink',
  navyMuted: '--navy-muted',
  sky: '--sky',
};

function themeBlock(name: ThemeName): string {
  const t = themes[name];
  const lines = (Object.keys(NAMES) as (keyof SemanticColors)[]).map((k) => `  ${NAMES[k]}: ${t[k]};`);
  const s = shadows[name];
  lines.push(`  --shadow-1: ${s.e1};`, `  --shadow-2: ${s.e2};`, `  --shadow-pop: ${s.e3};`, `  --glow: ${s.glow};`);
  const g = glass[name];
  lines.push(
    `  --glass: ${g.surface};`,
    `  --glass-strong: ${g.surfaceStrong};`,
    `  --glass-chrome: ${g.chrome};`,
    `  --glass-border: ${g.border};`,
    `  --glass-highlight: ${g.highlight};`,
    `  --glass-blur: ${g.blur}px;`,
    `  --glass-shadow: ${g.shadow};`,
    `  --glass-fallback: ${g.fallback};`,
    `  --mesh-a: ${g.meshA};`,
    `  --mesh-b: ${g.meshB};`,
    `  --mesh-c: ${g.meshC};`,
  );
  return lines.join('\n');
}

export function renderCss(): string {
  const base: string[] = [`  --font-display: ${fonts.web.display};`, `  --font-sans: ${fonts.web.sans};`, `  --font-mono: ${fonts.web.mono};`];
  for (const [k, v] of Object.entries(space)) base.push(`  --s-${k}: ${v}px;`);
  for (const [k, v] of Object.entries(radius)) base.push(`  --r-${kebab(k)}: ${v}px;`);
  base.push(
    `  --dur-1: ${motion.duration.fast}ms;`,
    `  --dur-2: ${motion.duration.base}ms;`,
    `  --dur-3: ${motion.duration.slower}ms;`,
    `  --dur-slow: ${motion.duration.slow}ms;`,
    `  --ease-standard: ${easingCss('standard')};`,
    `  --ease-out: ${easingCss('out')};`,
    `  --ease-in: ${easingCss('in')};`,
    `  --ease-spring: ${easingCss('spring')};`,
    `  --sidebar-w: ${layout.sidebarWidth}px;`,
    `  --content-max: ${layout.contentMaxWidth}px;`,
    `  --touch: ${layout.touchTarget}px;`,
  );
  return [
    '/* AUTO-GENERATED from packages/tokens/src/index.ts — do not edit by hand.',
    '   Regenerate with: npm run tokens:build   (verified by: npm run tokens:check) */',
    '',
    ':root {',
    ...base,
    '}',
    '',
    ":root,\n:root[data-theme='light'] {",
    '  color-scheme: light;',
    themeBlock('light'),
    '}',
    '',
    ":root[data-theme='dark'] {",
    '  color-scheme: dark;',
    themeBlock('dark'),
    '}',
    '',
  ].join('\n');
}
