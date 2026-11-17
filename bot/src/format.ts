/** Escape text for Telegram HTML parse mode. */
export const esc = (s: string | number | null | undefined) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

export const STATUS_UZ: Record<string, string> = { present: '✅ Keldi', absent: '❌ Kelmadi', late: '⏰ Kechikdi', left_early: '🚪 Erta ketdi', excused: '📄 Sababli' };

/** Telegram messages are limited to 4096 characters. */
export function clip(text: string, max = 3900): string {
  return text.length > max ? `${text.slice(0, max)}\n…` : text;
}

/** Parse "DD.MM.YYYY" or "YYYY-MM-DD" into ISO date, or null. */
export function parseDateInput(input: string): string | null {
  const t = input.trim();
  let iso: string | null = null;
  const dmy = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(t);
  if (dmy) iso = `${dmy[3]}-${dmy[2]!.padStart(2, '0')}-${dmy[1]!.padStart(2, '0')}`;
  else if (/^\d{4}-\d{2}-\d{2}$/.test(t)) iso = t;
  if (!iso) return null;
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso ? iso : null;
}

/**
 * The assistant answers in Markdown; Telegram HTML supports only a few tags. Escapes everything
 * first (nothing from the model can inject markup), then turns the common Markdown into
 * <b>/<i>/<code>/<pre>/<a>; lists become "•". If Telegram still rejects it, callers send plain text.
 */
export function markdownToTelegramHtml(md: string): string {
  const blocks: string[] = [];
  let text = md.replace(/```[a-zA-Z0-9_-]*\n?([\s\S]*?)```/g, (_m, code: string) => {
    blocks.push(`<pre>${esc(code.replace(/\n$/, ''))}</pre>`);
    return `\uE000${blocks.length - 1}\uE000`;
  });
  text = esc(text)
    .replace(/^#{1,6}\s+(.+)$/gm, '<b>$1</b>')
    .replace(/^\s*[-*+•]\s+/gm, '• ')
    .replace(/`([^`\n]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>')
    .replace(/__([^_\n]+)__/g, '<b>$1</b>')
    .replace(/(^|[^*\w])\*([^*\n]+)\*(?!\w)/g, '$1<i>$2</i>')
    .replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, (_m, label: string, url: string) => `<a href="${url.replace(/"/g, '&quot;')}">${label}</a>`);
  return text.replace(/\uE000(\d+)\uE000/g, (_m, i: string) => blocks[Number(i)] ?? '');
}

/** Markdown without markup, for when Telegram rejects the HTML version. */
export function markdownToPlain(md: string): string {
  return md
    .replace(/```[a-zA-Z0-9_-]*\n?/g, '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '• ')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1');
}

/** Splits a long text at paragraph (or line) boundaries into parts Telegram accepts. */
export function splitMessage(text: string, max = 3800): string[] {
  const parts: string[] = [];
  let rest = text.trim();
  while (rest.length > max) {
    let cut = rest.lastIndexOf('\n\n', max);
    if (cut < max / 2) cut = rest.lastIndexOf('\n', max);
    if (cut < max / 2) cut = rest.lastIndexOf(' ', max);
    if (cut < max / 2) cut = max;
    parts.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) parts.push(rest);
  return parts;
}
