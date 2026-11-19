import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Languages } from 'lucide-react';
import { Async, errorText } from './ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { LANG, LANGUAGES, saveLanguage } from '../lib/i18n';
import { useToast } from '../lib/toast';

const labelOf = (code) => LANGUAGES.find((l) => l.code === code)?.label ?? code;

/**
 * «Maktab va sozlamalar» → «Tillar»: which interface languages the school offers. Each student, teacher,
 * parent and administrator then picks one in their own profile (website, app, bots). A language that is not
 * translated yet cannot be turned on — the server refuses it too.
 */
export function SchoolLanguages() {
  const qc = useQueryClient();
  const toast = useToast();
  const { refresh } = useAuth();
  const q = useQuery({ queryKey: ['admin-languages'], queryFn: () => api.get('/api/admin/settings/languages') });
  // The box changes at once (while saving); if the server refuses, it goes back.
  const [draft, setDraft] = useState(null);
  const m = useMutation({
    mutationFn: (languages) => api.put('/api/admin/settings/languages', { languages }),
    onSuccess: (d) => {
      qc.setQueryData(['admin-languages'], d);
      setDraft(null);
      void qc.invalidateQueries({ queryKey: ['public-info'] });
      void refresh();
      toast('Tillar saqlandi');
    },
    onError: (e) => {
      setDraft(null);
      toast(errorText(e), 'error');
    },
  });
  return (
    <section className="card enter enter-2" style={{ maxWidth: 860, marginTop: 16 }} aria-labelledby="languages-title">
      <h2 id="languages-title" className="icon-text">
        <Languages size={18} aria-hidden /> Tillar
      </h2>
      <p className="small muted">
        O‘quvchi, o‘qituvchi va ota-onalar tanlay oladigan interfeys tillari. Har kim o‘z profilida («Profil», ilovada «Til», botlarda /til) o‘zi xohlaganini tanlaydi — sayt, ilova va botlar shu tilda
        ishlaydi.
      </p>
      <Async q={q}>
        {(d) => (
          <div className="stack" style={{ gap: 8 }} data-testid="school-languages">
            {d.available.map((l) => {
              const enabled = draft ?? d.enabled;
              const on = enabled.includes(l.code);
              const fixed = l.code === 'uz-Latn';
              return (
                <label key={l.code} className="row small" style={{ gap: 8 }}>
                  <input
                    type="checkbox"
                    checked={on}
                    disabled={fixed || !l.ready || m.isPending}
                    onChange={(e) => {
                      const next = e.target.checked ? [...enabled, l.code] : enabled.filter((c) => c !== l.code);
                      setDraft(next);
                      m.mutate(next);
                    }}
                  />
                  <strong translate="no">{l.label}</strong>
                  {fixed && <span className="badge">doim yoqilgan</span>}
                  {!l.ready && <span className="badge badge-orange">tarjima tayyorlanmoqda — tez orada</span>}
                </label>
              );
            })}
            <p className="tiny muted" style={{ margin: 0 }}>
              Ўзбекча (кирилл) — butun interfeys kirill yozuvida (loginlar, parollar, kodlar va fayl nomlari o‘zgarmaydi). Til o‘chirilsa, uni tanlaganlar O‘zbekcha (lotin)da ko‘radi; qayta yoqilsa —
              tanlovi qaytadi.
            </p>
          </div>
        )}
      </Async>
    </section>
  );
}

/** «Profil» → «Til»: one's own interface language, from those the school offers. */
export function MyLanguage() {
  const { user, refresh } = useAuth();
  const toast = useToast();
  // The chosen option is marked at once; the page then opens in that language.
  const [picked, setPicked] = useState(null);
  const m = useMutation({
    mutationFn: saveLanguage,
    onSuccess: async (code) => {
      await refresh();
      toast(`Til: ${labelOf(code)}`);
      if (code !== LANG) {
        try {
          localStorage.setItem('m28-lang', code);
          window.location.reload();
        } catch {
          // private mode: the next page load follows the profile
        }
      }
    },
    onError: (e) => {
      setPicked(null);
      toast(errorText(e), 'error');
    },
  });
  if (!user) return null;
  const offered = user.languages ?? ['uz-Latn'];
  return (
    <section className="card stack" aria-labelledby="my-language-title">
      <div>
        <strong id="my-language-title">Til</strong>
        <p className="small muted">Sayt, ilova va botlar shu tilda ishlaydi. Tillarni maktab ma’muriyati yoqadi.</p>
      </div>
      <div className="stack" style={{ gap: 8 }} role="radiogroup" aria-labelledby="my-language-title" data-testid="my-language">
        {LANGUAGES.filter((l) => offered.includes(l.code)).map((l) => (
          <label key={l.code} className="row small" style={{ gap: 8 }}>
            <input
              type="radio"
              name="my-language"
              checked={(picked ?? user.language) === l.code}
              disabled={m.isPending}
              onChange={() => {
                setPicked(l.code);
                m.mutate(l.code);
              }}
            />
            <span translate="no">{l.label}</span>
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
