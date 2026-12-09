import { toCyrillicText } from '../../../packages/core/src/i18n/cyrillic.ts';

/**
 * The page in the chosen language, as it appears (lib/locale.js). «Ўзбекча (кирилл)»: the whole page is shown in Cyrillic — every text the site writes, on every page, as it
 * appears (lists, toasts, dialogs, the page title, placeholders and tooltips). The site's own texts are
 * Uzbek Latin; this changes only what is on the screen, never what is sent to the server, and leaves alone
 * what must stay exactly as written: what people type (inputs), logins, codes and passwords (`.num`,
 * `.code-box`, `translate="no"`, digits and dots inside a word), code (`code`, `pre`) and texts that are not
 * Uzbek (core i18n/cyrillic.ts → toCyrillicText).
 *
 * Another language: each text is looked up in its translations (core i18n/keys.ts); one not translated stays as
 * written, in Uzbek (Latin). The same places are left alone in both cases.
 *
 * Runs before the browser paints (a MutationObserver callback is a microtask), so the Latin text never shows.
 */
const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'CODE', 'PRE', 'KBD', 'SAMP', 'TEXTAREA', 'TITLE']);
const SKIP_SELECTOR = '[translate="no"], .notranslate, .num, .code-box, [contenteditable=""], [contenteditable="true"]';
const ATTRS = ['placeholder', 'title', 'aria-label', 'alt', 'aria-description'];

const cache = new Map();
let rule = toCyrillicText;
function convert(s) {
  let out = cache.get(s);
  if (out === undefined) {
    out = rule(s);
    if (cache.size > 20_000) cache.clear();
    cache.set(s, out);
  }
  return out;
}

function skipped(el) {
  for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
    if (SKIP_TAGS.has(e.tagName)) return true;
  }
  return Boolean(el?.closest?.(SKIP_SELECTOR));
}

function textNode(node) {
  const v = node.nodeValue;
  if (!v || !/[A-Za-z]/.test(v) || skipped(node.parentElement)) return;
  const c = convert(v);
  if (c !== v) node.nodeValue = c;
}

function attributes(el) {
  if (skipped(el)) return;
  for (const a of ATTRS) {
    const v = el.getAttribute(a);
    if (v && /[A-Za-z]/.test(v)) {
      const c = convert(v);
      if (c !== v) el.setAttribute(a, c);
    }
  }
  // A button's or an option's visible label is text, not what it sends: <input type="submit" value="…">.
  if (el.tagName === 'INPUT' && (el.type === 'submit' || el.type === 'button') && /[A-Za-z]/.test(el.value)) el.value = convert(el.value);
}

function walk(root) {
  if (root.nodeType === 3) return textNode(root);
  if (root.nodeType !== 1 || skipped(root)) return;
  attributes(root);
  const it = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.nodeType === 1 && (SKIP_TAGS.has(n.tagName) || n.matches(SKIP_SELECTOR)) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  for (let n = it.nextNode(); n; n = it.nextNode()) {
    if (n.nodeType === 3) textNode(n);
    else attributes(n);
  }
}

function title() {
  const t = document.title;
  if (/[A-Za-z]/.test(t)) {
    const c = convert(t);
    if (c !== t) document.title = c;
  }
}

/**
 * Starts showing the page in another script or language (once; the language changes with a page reload):
 * `convert(text)` gives the text to show — by default Uzbek Cyrillic.
 */
export function startDomLanguage(convertText = toCyrillicText) {
  if (typeof document === 'undefined' || startDomLanguage.started) return;
  startDomLanguage.started = true;
  rule = convertText;
  walk(document.body);
  title();
  new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === 'characterData') textNode(r.target);
      else if (r.type === 'attributes') attributes(r.target);
      else for (const n of r.addedNodes) walk(n);
    }
  }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  const head = document.querySelector('title');
  if (head) new MutationObserver(title).observe(head, { childList: true, characterData: true, subtree: true });
}

/** «Ўзбекча (кирилл)». */
export const startCyrillic = () => startDomLanguage(toCyrillicText);
