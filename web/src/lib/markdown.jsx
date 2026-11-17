import { Fragment } from 'react';

/**
 * Minimal, safe Markdown → React renderer for assistant replies.
 * Builds React elements only (never innerHTML), so model output cannot inject markup.
 * Supports: paragraphs, headings, bullet/numbered lists, blockquotes, fenced code,
 * simple tables, **bold**, *italic*, `code` and http(s) links.
 */
export function Markdown({ text }) {
  return <div className="md">{renderBlocks(text)}</div>;
}

const TABLE_SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
const splitRow = (line) =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());

function parse(text) {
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

function renderBlocks(text) {
  return parse(text).map((b, k) => {
    switch (b.kind) {
      case 'h':
        return b.level <= 2 ? <h3 key={k}>{inline(b.text)}</h3> : <h4 key={k}>{inline(b.text)}</h4>;
      case 'ul':
        return (
          <ul key={k}>
            {b.items.map((it, j) => (
              <li key={j}>{inline(it)}</li>
            ))}
          </ul>
        );
      case 'ol':
        return (
          <ol key={k} start={b.start}>
            {b.items.map((it, j) => (
              <li key={j}>{inline(it)}</li>
            ))}
          </ol>
        );
      case 'quote':
        return (
          <blockquote key={k}>
            {b.lines.map((l, j) => (
              <Fragment key={j}>
                {j > 0 && <br />}
                {inline(l)}
              </Fragment>
            ))}
          </blockquote>
        );
      case 'code':
        return (
          <pre key={k} data-lang={b.lang || undefined}>
            <code>{b.code}</code>
          </pre>
        );
      case 'table':
        return (
          <div key={k} className="md-table">
            <table>
              <thead>
                <tr>
                  {b.head.map((h, j) => (
                    <th key={j}>{inline(h)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {b.rows.map((r, j) => (
                  <tr key={j}>
                    {r.map((c, n) => (
                      <td key={n}>{inline(c)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      default:
        return (
          <p key={k}>
            {b.lines.map((l, j) => (
              <Fragment key={j}>
                {j > 0 && <br />}
                {inline(l)}
              </Fragment>
            ))}
          </p>
        );
    }
  });
}

const INLINE = /(\*\*[^*\n]+\*\*|__[^_\n]+__|`[^`\n]+`|\[[^\]\n]+\]\((https?:\/\/[^\s)]+)\)|\*[^*\n]+\*|_[^_\n]+_)/g;

function inline(text) {
  const out = [];
  let last = 0;
  let key = 0;
  for (const m of text.matchAll(INLINE)) {
    const idx = m.index ?? 0;
    if (idx > last) out.push(text.slice(last, idx));
    const tok = m[0];
    if (tok.startsWith('**') || tok.startsWith('__')) out.push(<strong key={key++}>{inline(tok.slice(2, -2))}</strong>);
    else if (tok.startsWith('`')) out.push(<code key={key++}>{tok.slice(1, -1)}</code>);
    else if (tok.startsWith('[')) {
      const label = tok.slice(1, tok.indexOf(']('));
      out.push(
        <a key={key++} href={m[2]} target="_blank" rel="noopener noreferrer nofollow">
          {label}
        </a>,
      );
    } else out.push(<em key={key++}>{inline(tok.slice(1, -1))}</em>);
    last = idx + tok.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}
