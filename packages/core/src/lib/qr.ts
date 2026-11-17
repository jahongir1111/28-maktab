import { toQR } from 'toqr';

/**
 * A QR code as a small SVG (black modules on white, 4-module quiet zone) — for the certificate
 * verification link. toqr is the encoder Expo's own command line uses (MIT, no dependencies).
 */
export function qrSvg(text: string, scale = 8): string {
  const modules = toQR(text);
  const n = Math.round(Math.sqrt(modules.length));
  const quiet = 4;
  const size = (n + quiet * 2) * scale;
  let path = '';
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) if (modules[y * n + x] === 1) path += `M${(x + quiet) * scale} ${(y + quiet) * scale}h${scale}v${scale}h-${scale}z`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="${path}" fill="#000"/></svg>`;
}
