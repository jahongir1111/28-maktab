import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bot, Check, Download, Languages, Search, Undo2 } from 'lucide-react';
import { LanguageStatus } from '../../components/Languages';
import { Async, Empty, PageHeader, errorText } from '../../components/ui';
import { api, qs } from '../../lib/api';
import { coveragePct } from '../../lib/i18n';
import { useToast } from '../../lib/toast';

const FILTERS = [
  ['all', 'Hammasi'],
  ['missing', 'Tarjima qilinmagan'],
  ['auto', 'Avtomatik'],
  ['reviewed', 'Tekshirilgan'],
];
const AREAS = [
  ['', 'Hamma joyda'],
  ['web', 'Sayt'],
  ['mobile', 'Ilova'],
  ['bot', 'Botlar'],
  ['server', 'Server xabarlari'],
  ['shared', 'Umumiy'],
];
const PAGE = 50;

/**
 * «Tarjimalar» (the platform owner): the interface texts of the website, the app, the bots and the server with
 * one language's translations. Write or correct a translation, mark it «tekshirildi» (a person checked it), fill
 * untranslated ones with the platform's AI (saved as «avtomatik»), export the package as a file for the code.
 * What is not translated is shown to people in Uzbek (Latin), and every language says how much is translated.
 */
export function PlatformTranslations() {
  const langs = useQuery({ queryKey: ['platform-translations'], queryFn: () => api.get('/api/platform/translations') });
  const catalog = useQuery({ queryKey: ['i18n-catalog'], queryFn: () => api.get('/api/i18n/catalog'), staleTime: 5 * 60_000 });
  const [tag, setTag] = useState(null);
  const [find, setFind] = useState('');
  const translatable = (langs.data?.languages ?? []).filter((l) => l.tag !== 'uz-Latn' && l.tag !== 'uz-Cyrl');
  useEffect(() => {
    if (!tag && translatable[0]) setTag(translatable[0].tag);
  }, [tag, translatable]);
  const others = useMemo(() => {
    const q = find.trim().toLocaleLowerCase();
    if (!q || !catalog.data) return [];
    return catalog.data.languages.filter((l) => !l.tag.startsWith('uz-') && [l.tag, l.name, l.autonym, l.uz].some((v) => v?.toLocaleLowerCase().includes(q))).slice(0, 12);
  }, [find, catalog.data]);
  return (
    <>
      <PageHeader
        eyebrow="Platforma egasi"
        title="Tarjimalar"
        subtitle="Sayt, ilova, botlar va server matnlari tarjimalari. Tarjima qilinmagan matnlar foydalanuvchiga o‘zbek tilida (lotin) ko‘rsatiladi; har til qancha tarjima qilingani yoziladi."
      />
      <Async q={langs}>
        {(d) => (
          <section className="card enter enter-1" aria-label="Tillar">
            <div className="row wrap" style={{ gap: 8 }} data-testid="translation-languages">
              {translatable.map((l) => (
                <button key={l.tag} type="button" className={`btn btn-sm ${l.tag === tag ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setTag(l.tag)} aria-pressed={l.tag === tag}>
                  <span translate="no">{l.autonym ?? l.name}</span> · {coveragePct(l)} %
                </button>
              ))}
            </div>
            <label className="field" style={{ marginTop: 12 }}>
              <span className="label">Boshqa tilni ochish (jami {d.total} ta matn)</span>
              <input className="input" type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Til nomi yoki kodi: Deutsch, fa-AF, kaa…" />
            </label>
            {others.length > 0 && (
              <div className="row wrap" style={{ gap: 6, marginTop: 8 }}>
                {others.map((l) => (
                  <button
                    key={l.tag}
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => {
                      setTag(l.tag);
                      setFind('');
                    }}
                  >
                    <span translate="no">{l.autonym ?? l.name}</span> ({l.tag})
                  </button>
                ))}
              </div>
            )}
          </section>
        )}
      </Async>
      {tag ? <LanguageTexts key={tag} tag={tag} info={catalog.data?.languages.find((l) => l.tag === tag)} /> : null}
    </>
  );
}

function LanguageTexts({ tag, info }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [filter, setFilter] = useState('missing');
  const [area, setArea] = useState('');
  const [search, setSearch] = useState('');
  const [offset, setOffset] = useState(0);
  const params = { filter, area: area || undefined, q: search.trim() || undefined, offset, limit: PAGE };
  const q = useQuery({ queryKey: ['translations', tag, params], queryFn: () => api.get(`/api/platform/translations/${tag}${qs(params)}`), placeholderData: (prev) => prev });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['translations', tag] });
    void qc.invalidateQueries({ queryKey: ['platform-translations'] });
  };
  const ai = useMutation({
    mutationFn: () => api.post(`/api/platform/translations/${tag}/ai`, {}),
    onSuccess: (r) => {
      toast(r.added ? `AI ${r.added} ta matnni tarjima qildi (avtomatik). Qolgani: ${r.missing}` : 'Tarjima qilinmagan matn qolmadi');
      refresh();
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  const download = async () => {
    try {
      const pack = await api.get(`/api/platform/translations/${tag}/export`);
      const url = URL.createObjectURL(new Blob([`${JSON.stringify(pack, null, 1)}\n`], { type: 'application/json' }));
      const a = Object.assign(document.createElement('a'), { href: url, download: `${tag}.json` });
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      toast(errorText(e), 'error');
    }
  };
  const change = (fn) => (v) => {
    fn(v);
    setOffset(0);
  };
  return (
    <section className="card enter enter-2" style={{ marginTop: 16 }} aria-labelledby="tr-title" data-testid="translation-texts">
      <div className="row wrap" style={{ justifyContent: 'space-between', gap: 8 }}>
        <h2 id="tr-title" className="icon-text" style={{ margin: 0 }}>
          <Languages size={18} aria-hidden /> <span translate="no">{info ? `${info.autonym ?? info.name} (${tag})` : tag}</span>
        </h2>
        <div className="row wrap" style={{ gap: 8 }}>
          <button type="button" className="btn btn-secondary btn-sm icon-text" disabled={ai.isPending} onClick={() => ai.mutate()} data-testid="translation-ai">
            <Bot size={16} aria-hidden /> {ai.isPending ? 'AI tarjima qilmoqda…' : 'AI bilan 40 tasini to‘ldirish'}
          </button>
          <button type="button" className="btn btn-ghost btn-sm icon-text" onClick={download}>
            <Download size={16} aria-hidden /> JSON paket
          </button>
        </div>
      </div>
      {q.data && (
        <p className="small" style={{ margin: '8px 0' }} data-testid="translation-stats">
          <LanguageStatus lang={{ tag, ...q.data.stats }} /> {q.data.stats.translated} / {q.data.stats.total} ta matn tarjima qilingan, {q.data.stats.reviewed} tasi tekshirilgan.
        </p>
      )}
      <div className="row wrap" style={{ gap: 8, margin: '8px 0' }}>
        <div className="seg" role="group" aria-label="Saralash">
          {FILTERS.map(([v, label]) => (
            <button key={v} type="button" className={`btn btn-sm ${filter === v ? 'btn-primary' : 'btn-ghost'}`} aria-pressed={filter === v} onClick={() => change(setFilter)(v)}>
              {label}
            </button>
          ))}
        </div>
        <select className="select" value={area} onChange={(e) => change(setArea)(e.target.value)} aria-label="Qayerdagi matnlar">
          {AREAS.map(([v, label]) => (
            <option key={v} value={v}>
              {label}
            </option>
          ))}
        </select>
        <label className="search-input" style={{ flex: '1 1 220px' }}>
          <Search size={16} aria-hidden />
          <input className="input" type="search" value={search} onChange={(e) => change(setSearch)(e.target.value)} placeholder="Matn bo‘yicha qidirish" aria-label="Matn bo‘yicha qidirish" />
        </label>
      </div>
      <Async q={q}>
        {(d) =>
          d.rows.length === 0 ? (
            <Empty title="Matn topilmadi" text="Boshqa saralash yoki qidiruvni tanlang." />
          ) : (
            <>
              <ul className="tr-list">
                {d.rows.map((r) => (
                  <TranslationRow key={r.key} tag={tag} dir={info?.dir ?? 'ltr'} row={r} onSaved={refresh} />
                ))}
              </ul>
              <div className="row" style={{ justifyContent: 'space-between', marginTop: 8 }}>
                <span className="small muted">
                  {offset + 1}–{Math.min(offset + PAGE, d.total)} / {d.total}
                </span>
                <span className="row" style={{ gap: 8 }}>
                  <button type="button" className="btn btn-ghost btn-sm" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>
                    Oldingi
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm" disabled={offset + PAGE >= d.total} onClick={() => setOffset(offset + PAGE)}>
                    Keyingi
                  </button>
                </span>
              </div>
            </>
          )
        }
      </Async>
    </section>
  );
}

const AREA_LABEL = Object.fromEntries(AREAS.filter(([v]) => v));

function TranslationRow({ tag, dir, row, onSaved }) {
  const toast = useToast();
  const [text, setText] = useState(row.text ?? '');
  const save = useMutation({
    mutationFn: (status) => api.put(`/api/platform/translations/${tag}/${row.key}`, { text, status }),
    onSuccess: (_r, status) => {
      toast(status === 'reviewed' ? 'Tekshirildi va saqlandi' : 'Saqlandi');
      onSaved();
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  const clear = useMutation({
    mutationFn: () => api.del(`/api/platform/translations/${tag}/${row.key}`),
    onSuccess: () => {
      toast('Tahrir olib tashlandi');
      onSaved();
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  const busy = save.isPending || clear.isPending;
  return (
    <li className="tr-row">
      <div className="tr-source">
        <span translate="no">{row.source}</span>
        <span className="tiny muted">
          {row.areas.map((a) => AREA_LABEL[a] ?? a).join(', ')}
          {row.status ? ` · ${row.status === 'reviewed' ? 'tekshirilgan' : 'avtomatik'}` : row.fallbackText ? ' · asosiy til tarjimasi' : ' · tarjima yo‘q'}
        </span>
      </div>
      <textarea
        className="input"
        rows={Math.min(4, Math.max(1, Math.ceil(row.source.length / 70)))}
        value={text}
        onChange={(e) => setText(e.target.value)}
        lang={tag}
        dir={dir}
        translate="no"
        placeholder={row.fallbackText ?? 'Tarjimani yozing'}
        aria-label={`Tarjima: ${row.source.slice(0, 60)}`}
      />
      <div className="row" style={{ gap: 6 }}>
        <button type="button" className="btn btn-secondary btn-sm" disabled={busy || !text.trim()} onClick={() => save.mutate('auto')}>
          Saqlash
        </button>
        <button type="button" className="btn btn-primary btn-sm icon-text" disabled={busy || !text.trim()} onClick={() => save.mutate('reviewed')} title="Inson tekshirdi">
          <Check size={14} aria-hidden /> Tekshirildi
        </button>
        {row.origin === 'db' && (
          <button type="button" className="btn btn-ghost btn-sm icon-text" disabled={busy} onClick={() => clear.mutate()} title="Koddagi paket tarjimasiga qaytish">
            <Undo2 size={14} aria-hidden /> Qaytarish
          </button>
        )}
      </div>
    </li>
  );
}
