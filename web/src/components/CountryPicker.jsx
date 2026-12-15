import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import '../styles/country.css';
import { COUNTRIES, COUNTRY_BY_CODE, countryName, DEFAULT_COUNTRY, flagOf, searchCountries } from '../../../packages/core/src/i18n/country.ts';
import { normalizeIntlPhone } from '../../../packages/core/src/lib/phone.ts';
import { LANG } from '../lib/locale';

export { COUNTRY_BY_CODE, DEFAULT_COUNTRY, flagOf };

/** Sorted by the name the reader sees (their language's alphabet). */
function sortedCountries() {
  const collator = new Intl.Collator(LANG.startsWith('ru') ? 'ru' : LANG.startsWith('uz') ? 'uz' : 'en', { sensitivity: 'base' });
  return [...COUNTRIES].sort((a, b) => collator.compare(countryName(a, LANG), countryName(b, LANG)));
}

/** A country's name in the reader's language, with the English one when that differs (for searching by eye). */
const second = (c) => (LANG.startsWith('en') || countryName(c, LANG) === c.en ? (LANG.startsWith('ru') ? '' : c.ru) : c.en);

/**
 * Every ISO 3166-1 country and territory (250): flag, name (Uzbek, Russian or English — the reader's language),
 * calling code; search in any of the three languages, by code («KZ») or by calling code («+7»). A list box with
 * the keyboard (↑ ↓ Enter Esc) on a computer, a sheet from the bottom on a phone.
 */
export function CountryPicker({ id, value, onChange, label = 'Davlat' }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const listId = useId();
  const rootRef = useRef(null);
  const panelRef = useRef(null);
  const listRef = useRef(null);
  const searchRef = useRef(null);
  // A phone: the list is a sheet over the page (in <body>, so no card's transform or blur can move it).
  const [sheet, setSheet] = useState(() => typeof window !== 'undefined' && window.matchMedia?.('(max-width: 640px)').matches);
  useEffect(() => {
    const mq = window.matchMedia?.('(max-width: 640px)');
    if (!mq) return undefined;
    const on = () => setSheet(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  const all = useMemo(sortedCountries, []);
  const shown = useMemo(() => (q.trim() ? searchCountries(q, all) : all), [q, all]);
  const current = COUNTRY_BY_CODE.get(value) ?? COUNTRY_BY_CODE.get(DEFAULT_COUNTRY);

  // Opening: the search box gets the focus, the chosen country is in view.
  useEffect(() => {
    if (!open) return;
    setQ('');
    const i = all.findIndex((c) => c.code === value);
    setActive(Math.max(0, i));
    requestAnimationFrame(() => {
      searchRef.current?.focus({ preventScroll: true });
      listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'center' });
    });
  }, [open, all, value]);
  // A click outside closes it.
  useEffect(() => {
    if (!open) return undefined;
    const away = (e) => {
      if (!rootRef.current?.contains(e.target) && !panelRef.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);
  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const pick = (c) => {
    onChange(c.code);
    setOpen(false);
    rootRef.current?.querySelector('.cp-button')?.focus();
  };
  const onKey = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((i) => Math.min(shown.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (shown[active]) pick(shown[active]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
      rootRef.current?.querySelector('.cp-button')?.focus();
    }
  };

  return (
    <div className="cp" ref={rootRef}>
      <button
        type="button"
        id={id}
        className="cp-button input"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${label}: ${current ? countryName(current, LANG) : ''}`}
        onClick={() => setOpen((o) => !o)}
        data-testid="country-button"
      >
        <span className="cp-flag" aria-hidden>
          {current ? flagOf(current.code) : ''}
        </span>
        <span className="cp-name">{current ? countryName(current, LANG) : 'Tanlang'}</span>
        {current?.dial && (
          <span className="cp-dial" translate="no">
            +{current.dial}
          </span>
        )}
        <ChevronDown size={16} aria-hidden />
      </button>
      {open &&
        (sheet ? (
          createPortal(
            <>
              <div className="cp-backdrop" aria-hidden onClick={() => setOpen(false)} />
              <div className="cp-panel" role="dialog" aria-label={label} ref={panelRef} data-sheet={sheet || undefined}>
                <div className="cp-sheet-head">
                  <strong>{label}</strong>
                  <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={() => setOpen(false)} aria-label="Yopish">
                    <X size={18} />
                  </button>
                </div>
                <label className="cp-search">
                  <Search size={16} aria-hidden />
                  <input
                    ref={searchRef}
                    className="input"
                    type="search"
                    placeholder="Qidirish: nomi, kodi yoki +998"
                    value={q}
                    onChange={(e) => {
                      setQ(e.target.value);
                      setActive(0);
                    }}
                    onKeyDown={onKey}
                    role="combobox"
                    aria-expanded="true"
                    aria-controls={listId}
                    aria-activedescendant={shown[active] ? `${listId}-${shown[active].code}` : undefined}
                    aria-label="Davlatni qidirish"
                    autoComplete="off"
                    data-testid="country-search"
                  />
                </label>
                <div className="cp-list" role="listbox" id={listId} ref={listRef} aria-label={label}>
                  {shown.length === 0 && <p className="cp-empty">Topilmadi — boshqacha yozib ko‘ring (masalan, «Germany» yoki «+49»).</p>}
                  {shown.map((c, i) => (
                    <div
                      key={c.code}
                      id={`${listId}-${c.code}`}
                      role="option"
                      aria-selected={c.code === value}
                      data-index={i}
                      data-active={i === active || undefined}
                      className="cp-option"
                      onPointerMove={() => setActive(i)}
                      tabIndex={-1}
                      onClick={() => pick(c)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          pick(c);
                        }
                      }}
                      data-testid="country-option"
                      data-code={c.code}
                    >
                      <span className="cp-flag" aria-hidden>
                        {flagOf(c.code)}
                      </span>
                      <span className="cp-names">
                        <span className="cp-name">{countryName(c, LANG)}</span>
                        {second(c) && <span className="cp-alt">{second(c)}</span>}
                      </span>
                      <span className="cp-dial" translate="no">
                        {c.dial ? `+${c.dial}` : '—'}
                      </span>
                      {c.code === value && <Check size={16} className="cp-check" aria-hidden />}
                    </div>
                  ))}
                </div>
                <p className="cp-foot tiny muted">{COUNTRIES.length} ta davlat va hudud (ISO 3166-1). Bayroqlar: Twemoji, CC BY 4.0.</p>
              </div>
            </>,
            document.body,
          )
        ) : (
          <div className="cp-panel" role="dialog" aria-label={label} ref={panelRef} data-sheet={sheet || undefined}>
            <div className="cp-sheet-head">
              <strong>{label}</strong>
              <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={() => setOpen(false)} aria-label="Yopish">
                <X size={18} />
              </button>
            </div>
            <label className="cp-search">
              <Search size={16} aria-hidden />
              <input
                ref={searchRef}
                className="input"
                type="search"
                placeholder="Qidirish: nomi, kodi yoki +998"
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  setActive(0);
                }}
                onKeyDown={onKey}
                role="combobox"
                aria-expanded="true"
                aria-controls={listId}
                aria-activedescendant={shown[active] ? `${listId}-${shown[active].code}` : undefined}
                aria-label="Davlatni qidirish"
                autoComplete="off"
                data-testid="country-search"
              />
            </label>
            <div className="cp-list" role="listbox" id={listId} ref={listRef} aria-label={label}>
              {shown.length === 0 && <p className="cp-empty">Topilmadi — boshqacha yozib ko‘ring (masalan, «Germany» yoki «+49»).</p>}
              {shown.map((c, i) => (
                <div
                  key={c.code}
                  id={`${listId}-${c.code}`}
                  role="option"
                  aria-selected={c.code === value}
                  data-index={i}
                  data-active={i === active || undefined}
                  className="cp-option"
                  onPointerMove={() => setActive(i)}
                  tabIndex={-1}
                  onClick={() => pick(c)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      pick(c);
                    }
                  }}
                  data-testid="country-option"
                  data-code={c.code}
                >
                  <span className="cp-flag" aria-hidden>
                    {flagOf(c.code)}
                  </span>
                  <span className="cp-names">
                    <span className="cp-name">{countryName(c, LANG)}</span>
                    {second(c) && <span className="cp-alt">{second(c)}</span>}
                  </span>
                  <span className="cp-dial" translate="no">
                    {c.dial ? `+${c.dial}` : '—'}
                  </span>
                  {c.code === value && <Check size={16} className="cp-check" aria-hidden />}
                </div>
              ))}
            </div>
            <p className="cp-foot tiny muted">{COUNTRIES.length} ta davlat va hudud (ISO 3166-1). Bayroqlar: Twemoji, CC BY 4.0.</p>
          </div>
        ))}
    </div>
  );
}

/**
 * A phone number with the chosen country's calling code in front (🇺🇿 +998, 🇰🇿 +7 …): the person types the rest;
 * a number written with «+» is taken as it is (another country's). `value` is what the person typed;
 * `fullPhone(country, value)` is what is sent.
 */
export function PhoneInput({ id, country, value, onChange, required, testId }) {
  const c = COUNTRY_BY_CODE.get(country) ?? COUNTRY_BY_CODE.get(DEFAULT_COUNTRY);
  const own = value.trim().startsWith('+');
  const example = c?.example && c.dial ? c.example.replace(new RegExp(`^\\+${c.dial}\\s?`), '') : '';
  return (
    <div className="cp-phone" data-own={own || undefined}>
      {!own && c?.dial && (
        <span className="cp-phone-code" aria-hidden translate="no">
          <span className="cp-flag">{flagOf(c.code)}</span> +{c.dial}
        </span>
      )}
      <input
        id={id}
        className="input"
        type="tel"
        inputMode="tel"
        autoComplete="tel-national"
        required={required}
        maxLength={30}
        placeholder={example || 'raqam'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-describedby={`${id}-code`}
        data-testid={testId}
      />
      <span id={`${id}-code`} className="sr-only">
        {own ? 'To‘liq xalqaro raqam' : `Kod: +${c?.dial ?? ''}`}
      </span>
    </div>
  );
}

/** What the form sends: «+<calling code> <typed rest>», or the typed number when it already starts with «+». */
export function fullPhone(country, typed) {
  const v = (typed ?? '').trim();
  if (!v) return '';
  // The same rule the server uses (packages/core/src/lib/phone.ts): «998 90 …» without the plus, «00 …», the
  // national «0» (kept for Italy and San Marino) — all become «+digits».
  const digits = normalizeIntlPhone(v, COUNTRY_BY_CODE.get(country)?.dial ?? null);
  // A number the rule cannot read goes as typed; the server answers with an example of that country's number.
  return digits ? `+${digits}` : v;
}
