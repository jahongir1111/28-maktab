import { Fragment } from 'react';
import { INLINE, parseMarkdown } from './markdown-parse';

/**
 * Minimal, safe Markdown → React renderer for assistant replies.
 * Builds React elements only (never innerHTML), so model output cannot inject markup.
 * Supports: paragraphs, headings, bullet/numbered lists, blockquotes, fenced code,
 * simple tables, **bold**, *italic*, `code` and http(s) links.
 */
export function Markdown({ text }) {
  return <div className="md">{renderBlocks(text)}</div>;
}

function renderBlocks(text) {
  return parseMarkdown(text).map((b, k) => {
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
