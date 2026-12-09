import { Fragment, type ReactNode } from 'react';
import { Linking, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { T, useAppTheme } from '../lib/theme';
import { Txt } from './ui';
import { Exact } from '../lib/language';

/**
 * Minimal, safe Markdown renderer for assistant replies (React Native port of
 * web/src/lib/markdown.tsx — keep the two parsers in sync).
 * Builds native elements only; links open externally and only for http(s).
 * Supports paragraphs, headings, bullet/numbered lists, quotes, fenced code,
 * simple tables, **bold**, *italic*, `code` and links.
 */
type Block =
  | { kind: 'p'; lines: string[] }
  | { kind: 'h'; level: number; text: string }
  | { kind: 'ul' | 'ol'; items: string[]; start: number }
  | { kind: 'quote'; lines: string[] }
  | { kind: 'code'; code: string }
  | { kind: 'table'; head: string[]; rows: string[][] };

const TABLE_SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
const splitRow = (line: string) =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());

export function parseMarkdown(text: string): Block[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (!line.trim()) {
      i++;
      continue;
    }
    if (/^\s*```(\w*)\s*$/.test(line)) {
      const code: string[] = [];
      i++;
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i]!)) code.push(lines[i++]!);
      i++; // closing fence (or end of text while streaming)
      blocks.push({ kind: 'code', code: code.join('\n') });
      continue;
    }
    const heading = /^\s*(#{1,4})\s+(.+)$/.exec(line);
    if (heading) {
      blocks.push({ kind: 'h', level: heading[1]!.length, text: heading[2]! });
      i++;
      continue;
    }
    if (line.includes('|') && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1]!)) {
      const head = splitRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i]!.includes('|') && lines[i]!.trim()) rows.push(splitRow(lines[i++]!));
      blocks.push({ kind: 'table', head, rows });
      continue;
    }
    const bullet = /^\s*[-*•]\s+(.*)$/;
    const numbered = /^\s*(\d{1,3})[.)]\s+(.*)$/;
    if (bullet.test(line) || numbered.test(line)) {
      const isOl = numbered.test(line) && !bullet.test(line);
      const start = isOl ? Number(numbered.exec(line)![1]) : 1;
      const items: string[] = [];
      while (i < lines.length) {
        const l = lines[i]!;
        const m = isOl ? numbered.exec(l) : bullet.exec(l);
        if (m) {
          items.push((isOl ? m[2] : m[1]) ?? '');
          i++;
        } else if (l.trim() && /^\s{2,}\S/.test(l) && items.length) {
          items[items.length - 1] += ` ${l.trim()}`;
          i++;
        } else break;
      }
      blocks.push({ kind: isOl ? 'ol' : 'ul', items, start });
      continue;
    }
    if (/^\s*>/.test(line)) {
      const q: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i]!)) q.push(lines[i++]!.replace(/^\s*>\s?/, ''));
      blocks.push({ kind: 'quote', lines: q });
      continue;
    }
    const p: string[] = [];
    while (i < lines.length && lines[i]!.trim() && !/^\s*(```|#{1,4}\s|[-*•]\s|\d{1,3}[.)]\s|>)/.test(lines[i]!)) p.push(lines[i++]!);
    if (p.length === 0) p.push(lines[i++]!);
    blocks.push({ kind: 'p', lines: p });
  }
  return blocks;
}

const MONO = Platform.select({ ios: 'Menlo', android: 'monospace', default: 'ui-monospace, Menlo, Consolas, monospace' });
const INLINE = /(\*\*[^*\n]+\*\*|__[^_\n]+__|`[^`\n]+`|\[[^\]\n]+\]\((https?:\/\/[^\s)]+)\)|\*[^*\n]+\*|_[^_\n]+_)/g;

export function Markdown({ text, color }: { text: string; color?: string }) {
  const { c } = useAppTheme();
  const ink = color ?? c.ink;

  function inline(s: string): ReactNode[] {
    const out: ReactNode[] = [];
    let last = 0;
    let key = 0;
    for (const m of s.matchAll(INLINE)) {
      const idx = m.index ?? 0;
      if (idx > last) out.push(s.slice(last, idx));
      const tok = m[0];
      if (tok.startsWith('**') || tok.startsWith('__')) {
        out.push(
          <Text key={key++} style={{ fontFamily: T.fonts.sans[800] }}>
            {inline(tok.slice(2, -2))}
          </Text>,
        );
      } else if (tok.startsWith('`')) {
        out.push(
          <Text key={key++} style={[styles.inlineCode, { backgroundColor: c.surface3, color: ink }]}>
            <Exact>{tok.slice(1, -1)}</Exact>
          </Text>,
        );
      } else if (tok.startsWith('[')) {
        const label = tok.slice(1, tok.indexOf(']('));
        const url = m[2] ?? '';
        out.push(
          <Text key={key++} accessibilityRole="link" onPress={() => void Linking.openURL(url)} style={{ color: c.primaryText, textDecorationLine: 'underline' }}>
            {label}
          </Text>,
        );
      } else {
        out.push(
          <Text key={key++} style={{ fontStyle: 'italic' }}>
            {inline(tok.slice(1, -1))}
          </Text>,
        );
      }
      last = idx + tok.length;
    }
    if (last < s.length) out.push(s.slice(last));
    return out;
  }

  return (
    <View style={{ gap: 10 }}>
      {parseMarkdown(text).map((b, k) => {
        switch (b.kind) {
          case 'h':
            return (
              <Txt key={k} variant={b.level <= 2 ? 'titleSm' : 'body'} weight={800} color={ink} selectable>
                {inline(b.text)}
              </Txt>
            );
          case 'ul':
          case 'ol':
            return (
              <View key={k} style={{ gap: 6 }}>
                {b.items.map((it, j) => (
                  <View key={j} style={styles.li}>
                    <Txt variant="body" color={c.primaryText} weight={800} style={styles.marker}>
                      {b.kind === 'ol' ? `${b.start + j}.` : '•'}
                    </Txt>
                    <Txt variant="body" color={ink} style={{ flex: 1 }} selectable>
                      {inline(it)}
                    </Txt>
                  </View>
                ))}
              </View>
            );
          case 'quote':
            return (
              <View key={k} style={[styles.quote, { borderColor: c.goldBright }]}>
                <Txt variant="body" color={c.ink2} selectable>
                  {b.lines.map((l, j) => (
                    <Fragment key={j}>
                      {j > 0 ? '\n' : ''}
                      {inline(l)}
                    </Fragment>
                  ))}
                </Txt>
              </View>
            );
          case 'code':
            return (
              <ScrollView key={k} horizontal showsHorizontalScrollIndicator={false} style={[styles.code, { backgroundColor: '#06152E' }]} contentContainerStyle={{ padding: 12 }}>
                <Text selectable style={{ fontFamily: MONO, fontSize: 13.5, lineHeight: 20, color: '#E6EEFA' }}>
                  {b.code}
                </Text>
              </ScrollView>
            );
          case 'table':
            return (
              <ScrollView key={k} horizontal showsHorizontalScrollIndicator={false} style={[styles.table, { borderColor: c.line }]}>
                <View>
                  {[b.head, ...b.rows].map((row, r) => (
                    <View key={r} style={[styles.tr, { borderColor: c.line, backgroundColor: r === 0 ? c.surface2 : 'transparent' }]}>
                      {row.map((cell, n) => (
                        <Txt key={n} variant="bodySm" weight={r === 0 ? 700 : 500} color={ink} style={styles.td} selectable>
                          {inline(cell)}
                        </Txt>
                      ))}
                    </View>
                  ))}
                </View>
              </ScrollView>
            );
          default:
            return (
              <Txt key={k} variant="body" color={ink} selectable>
                {b.lines.map((l, j) => (
                  <Fragment key={j}>
                    {j > 0 ? '\n' : ''}
                    {inline(l)}
                  </Fragment>
                ))}
              </Txt>
            );
        }
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  inlineCode: { fontFamily: MONO, fontSize: 14 },
  li: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
  marker: { minWidth: 18 },
  quote: { borderLeftWidth: 3, paddingLeft: 12 },
  code: { borderRadius: T.radius.md },
  table: { borderWidth: StyleSheet.hairlineWidth, borderRadius: T.radius.sm },
  tr: { flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth },
  td: { width: 140, paddingHorizontal: 10, paddingVertical: 8 },
});
