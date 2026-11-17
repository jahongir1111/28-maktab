import { useId, useMemo } from 'react';
import { MASCOT_SVG } from '@m28/tokens';

/**
 * "Ziyo", the AI assistant mascot (shared artwork from @m28/tokens).
 * Gradient ids are made unique per instance so several mascots can share a page.
 * Purely decorative — always hidden from assistive technology.
 */
export function Mascot({ size = 64, float = false, className = '' }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const html = useMemo(() => MASCOT_SVG.replace(/(id="|url\(#)zy([a-z])/g, `$1zy$2${uid}`), [uid]);
  return (
    <span
      className={`mascot ${float ? 'mascot-float' : ''} ${className}`.trim()}
      style={{ width: size, height: size }}
      aria-hidden="true"
      // biome-ignore lint/security/noDangerouslySetInnerHtml: static, trusted artwork bundled with the app — never user content
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
