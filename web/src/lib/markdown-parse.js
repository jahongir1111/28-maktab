/**
 * The Markdown subset of the assistant's replies, parsed into blocks (no React here): lib/markdown.jsx renders them,
 * lib/speech-text.js reads the same blocks aloud — so what is spoken matches what is on screen.
 */

const TABLE_SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
const splitRow = (line) =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());

export function parseMarkdown(text) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const blocks = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    const fence = /^\s*```(\w*)\s*$/.exec(line);
    if (fence) {
      const code = [];
      i++;
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) code.push(lines[i++]);
      i++; // closing fence (or end of text while streaming)
      blocks.push({ kind: 'code', lang: fence[1] ?? '', code: code.join('\n') });
      continue;
    }
    const heading = /^\s*(#{1,4})\s+(.+)$/.exec(line);
    if (heading) {
      blocks.push({ kind: 'h', level: heading[1].length, text: heading[2] });
      i++;
      continue;
    }
    if (line.includes('|') && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1])) {
      const head = splitRow(line);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) rows.push(splitRow(lines[i++]));
      blocks.push({ kind: 'table', head, rows });
      continue;
    }
    const bullet = /^\s*[-*•]\s+(.*)$/;
    const numbered = /^\s*(\d{1,3})[.)]\s+(.*)$/;
    if (bullet.test(line) || numbered.test(line)) {
      const isOl = numbered.test(line) && !bullet.test(line);
      const start = isOl ? Number(numbered.exec(line)[1]) : 1;
      const items = [];
      while (i < lines.length) {
        const l = lines[i];
        const m = isOl ? numbered.exec(l) : bullet.exec(l);
        if (m) {
          items.push((isOl ? m[2] : m[1]) ?? '');
          i++;
        } else if (l.trim() && /^\s{2,}\S/.test(l) && items.length) {
          items[items.length - 1] += ` ${l.trim()}`; // wrapped continuation line
          i++;
        } else break;
      }
      blocks.push({ kind: isOl ? 'ol' : 'ul', items, start });
      continue;
    }
    if (/^\s*>/.test(line)) {
      const q = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) q.push(lines[i++].replace(/^\s*>\s?/, ''));
      blocks.push({ kind: 'quote', lines: q });
      continue;
    }
    const p = [];
    while (i < lines.length && lines[i].trim() && !/^\s*(```|#{1,4}\s|[-*•]\s|\d{1,3}[.)]\s|>)/.test(lines[i])) p.push(lines[i++]);
    if (p.length === 0) p.push(lines[i++]);
    blocks.push({ kind: 'p', lines: p });
  }
  return blocks;
}

/** Inline marks: **bold**, __bold__, `code`, [label](https://…), *italic*, _italic_. */
export const INLINE = /(\*\*[^*\n]+\*\*|__[^_\n]+__|`[^`\n]+`|\[[^\]\n]+\]\((https?:\/\/[^\s)]+)\)|\*[^*\n]+\*|_[^_\n]+_)/g;

/** The text an inline run shows on screen: marks removed, a link's label without its address. */
export function inlinePlain(text) {
  return text.replace(INLINE, (tok) => {
    if (tok.startsWith('**') || tok.startsWith('__')) return inlinePlain(tok.slice(2, -2));
    if (tok.startsWith('`')) return tok.slice(1, -1);
    if (tok.startsWith('[')) return tok.slice(1, tok.indexOf(']('));
    return inlinePlain(tok.slice(1, -1));
  });
}
