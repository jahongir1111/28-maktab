import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Languages, Plus } from 'lucide-react';
import { Async, errorText, Modal } from './ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { coveragePct, LANG, languageName, saveLanguage, STATUS_BADGE, STATUS_TEXT, useLanguageStats } from '../lib/i18n';
import { rememberLanguage } from '../lib/locale';
import { useToast } from '../lib/toast';

/** «to‘liq emas · 5,5 %», «avtomatik», «tekshirilgan», «manba til». */
export function LanguageStatus({ lang }) {
  if (!lang?.status) return null;
  return (
    <span className={`badge ${STATUS_BADGE[lang.status] ?? ''}`} data-testid={`language-status-${lang.tag}`}>
      {/* Separate texts, so «to‘liq emas» is translated like any other text. */}
      {lang.status === 'incomplete' ? (
        <>
          {STATUS_TEXT.incomplete} · {coveragePct(lang)} %
        </>
      ) : (
        STATUS_TEXT[lang.status]
      )}
    </span>
  );
}

const matches = (l, q) => [l.tag, l.name, l.autonym, l.uz].some((v) => v?.toLocaleLowerCase().includes(q));

/**
 * «Maktab va sozlamalar» → «Tillar»: which interface languages the school offers — any language of the world
 * catalog (BCP 47: script and regional variants are separate languages). Each student, teacher, parent and
 * administrator then picks one in their own profile (website, app, bots). How much of each language is
 * translated is shown; a language not fully translated can be turned on after a warning — its untranslated
 * texts are shown in Uzbek (Latin).
 */
export function SchoolLanguages() {
  const qc = useQueryClient();
  const toast = useToast();
  const { refresh } = useAuth();
  const q = useQuery({ queryKey: ['admin-languages'], queryFn: () => api.get('/api/admin/settings/languages') });
  const catalog = useQuery({ queryKey: ['i18n-catalog'], queryFn: () => api.get('/api/i18n/catalog'), staleTime: 5 * 60_000 });
  const [search, setSearch] = useState('');
  const [confirm, setConfirm] = useState(null);
  const m = useMutation({
    mutationFn: (languages) => api.put('/api/admin/settings/languages', { languages }),
    onSuccess: (d) => {
      qc.setQueryData(['admin-languages'], d);
      void qc.invalidateQueries({ queryKey: ['public-info'] });
      void refresh();
      setConfirm(null);
      toast('Tillar saqlandi');
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  const enabled = q.data?.enabled ?? ['uz-Latn'];
  const turnOn = (l) => (l.status === 'incomplete' ? setConfirm(l) : m.mutate([...enabled, l.tag]));
  const found = useMemo(() => {
    const term = search.trim().toLocaleLowerCase();
    if (!term || !catalog.data) return [];
    return catalog.data.languages.filter((l) => matches(l, term)).slice(0, 30);
  }, [search, catalog.data]);
  return (
    <section className="card enter enter-2" style={{ maxWidth: 860, marginTop: 16 }} aria-labelledby="languages-title">
      <h2 id="languages-title" className="icon-text">
        <Languages size={18} aria-hidden /> Tillar
      </h2>
      <p className="small muted">
        O‘quvchi, o‘qituvchi va ota-onalar tanlay oladigan interfeys tillari — dunyo tillari katalogidan istalgani. Har kim o‘z profilida («Profil», ilovada «Til», botlarda /til) o‘zi xohlaganini
        tanlaydi — sayt, ilova va botlar shu tilda ishlaydi.
      </p>
      <Async q={q}>
        {(d) => (
          <ul className="lang-list" data-testid="school-languages">
            {d.languages.map((l) => (
              <li key={l.tag} className="lang-row">
                <span className="lang-name">
                  <strong translate="no" lang={l.tag} dir={l.dir}>
                    {l.autonym ?? l.name}
                  </strong>
                  <span className="tiny muted" translate="no">
                    {l.uz ?? l.name} · {l.tag}
                    {l.dir === 'rtl' ? ' · RTL' : ''}
                  </span>
                </span>
                <LanguageStatus lang={l} />
                {l.tag === 'uz-Latn' ? (
                  <span className="badge">doim yoqilgan</span>
                ) : (
                  <button type="button" className="btn btn-ghost btn-sm" disabled={m.isPending} onClick={() => m.mutate(enabled.filter((c) => c !== l.tag))}>
                    O‘chirish
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Async>
      <label className="field" style={{ marginTop: 12 }}>
        <span className="label">Til qo‘shish</span>
        <input
          className="input"
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Til nomi yoki kodi: English, ruscha, العربية, kaa…"
          data-testid="language-search"
        />
      </label>
      {search.trim() && (
        <ul className="lang-list" data-testid="language-results">
          {catalog.isLoading && <li className="small muted">Yuklanmoqda…</li>}
          {catalog.data && found.length === 0 && <li className="small muted">Bunday til katalogda topilmadi.</li>}
          {found.map((l) => (
            <li key={l.tag} className="lang-row">
              <span className="lang-name">
                <strong translate="no" lang={l.tag} dir={l.dir}>
                  {l.autonym ?? l.name}
                </strong>
                <span className="tiny muted" translate="no">
                  {l.uz ?? l.name} · {l.tag}
                  {l.dir === 'rtl' ? ' · RTL' : ''}
                </span>
              </span>
              <LanguageStatus lang={l} />
              {enabled.includes(l.tag) ? (
                <span className="badge badge-green">yoqilgan</span>
              ) : (
                <button type="button" className="btn btn-secondary btn-sm icon-text" disabled={m.isPending} onClick={() => turnOn(l)}>
                  <Plus size={14} aria-hidden /> Yoqish
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="tiny muted" style={{ margin: '12px 0 0' }}>
        «Tekshirilgan» — hamma matn tarjima qilingan va inson tekshirgan. «Avtomatik» — hamma matn tarjima qilingan, bir qismini mashina (AI) yozgan. «To‘liq emas» — tarjima qilinmagan matnlar o‘zbek
        tilida (lotin) ko‘rsatiladi. Ўзбекча (кирилл) — butun interfeys imlo qoidalari bilan kirill yozuvida. Til o‘chirilsa, uni tanlaganlar O‘zbekcha (lotin)da ko‘radi.
      </p>
      {confirm && (
        <Modal
          title="Tarjima to‘liq emas"
          onClose={() => setConfirm(null)}
          footer={
            <>
              <button type="button" className="btn btn-ghost" onClick={() => setConfirm(null)}>
                Bekor qilish
              </button>
              <button type="button" className="btn btn-primary" disabled={m.isPending} onClick={() => m.mutate([...enabled, confirm.tag])} data-testid="language-confirm">
                Baribir yoqish
              </button>
            </>
          }
        >
          <p>
            <strong translate="no">{confirm.autonym ?? confirm.name}</strong> —{' '}
            {`matnlarning ${coveragePct(confirm)} % i tarjima qilingan. Yoqsangiz, tarjima qilinmagan matnlar o‘zbek tilida (lotin) ko‘rsatiladi va bu tilni tanlaganlar sahifa tepasida shu haqda ogohlantirish ko‘radi.`}
          </p>
        </Modal>
      )}
    </section>
  );
}

/** «Profil» → «Til»: one's own interface language, from those the school offers. */
export function MyLanguage() {
  const { user, refresh } = useAuth();
  const toast = useToast();
  const offered = user?.languages ?? ['uz-Latn'];
  const stats = useLanguageStats(offered);
  // The chosen option is marked at once; the page then opens in that language.
  const [picked, setPicked] = useState(null);
  const m = useMutation({
    mutationFn: saveLanguage,
    onSuccess: async (code) => {
      await refresh();
      toast(`Til: ${languageName(code)}`);
      if (code !== LANG && rememberLanguage(code)) window.location.reload();
    },
    onError: (e) => {
      setPicked(null);
      toast(errorText(e), 'error');
    },
  });
  if (!user) return null;
  return (
    <section className="card stack" aria-labelledby="my-language-title">
      <div>
        <strong id="my-language-title">Til</strong>
        <p className="small muted">Sayt, ilova va botlar shu tilda ishlaydi. Tillarni maktab ma’muriyati yoqadi.</p>
      </div>
      <div className="stack" style={{ gap: 8 }} role="radiogroup" aria-labelledby="my-language-title" data-testid="my-language">
        {offered.map((code) => (
          <label key={code} className="row small" style={{ gap: 8 }}>
            <input
              type="radio"
              name="my-language"
              checked={(picked ?? user.language) === code}
              disabled={m.isPending}
              onChange={() => {
                setPicked(code);
                m.mutate(code);
              }}
            />
            <span translate="no">{languageName(code)}</span>
            {code !== 'uz-Latn' && <LanguageStatus lang={stats.get(code)} />}
          </label>
        ))}
        {offered.length < 2 && (
          <p className="tiny muted" style={{ margin: 0 }}>
            Hozircha maktabingizda faqat O‘zbekcha (lotin) yoqilgan.
          </p>
        )}
      </div>
    </section>
  );
}
