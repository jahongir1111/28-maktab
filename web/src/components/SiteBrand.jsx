import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Globe2, ImageUp, Palette, RotateCcw, Save, School, X } from 'lucide-react';
import { Async, Button, Field, errorText } from './ui';
import { api } from '../lib/api';
import { useToast } from '../lib/toast';

/**
 * Names and logos (packages/core/src/services/branding.ts):
 *
 * - «Maktab nomi va logotipi» — the school's administration (the director) names its own school and puts its own
 *   logo on it: everyone of this school sees them after signing in (the cabinet's menus and pages, the app,
 *   notifications, PDF documents). No other school, and not the main site, is touched.
 * - «Platforma nomi va logotipi» — the platform owner only: the main site (home page, public pages, sign-in).
 *
 * A chosen picture is fitted whole into a 512×512 square in the browser (any shape is kept, nothing is cut or
 * stretched), shown as a preview, and stored only when «Saqlash» is pressed; the server checks it again.
 */
function BrandEditor({ testId, title, icon, queryKey, load, saveName, uploadLogo, removeLogo, nameLabel, nameHint, scope, after }) {
  const qc = useQueryClient();
  const toast = useToast();
  const input = useRef(null);
  const q = useQuery({ queryKey, queryFn: load });
  const [name, setName] = useState('');
  const [preview, setPreview] = useState(null); // { blob, url } — chosen, not saved yet
  useEffect(() => {
    if (q.data) setName(q.data.name);
  }, [q.data]);
  useEffect(() => () => preview && URL.revokeObjectURL(preview.url), [preview]);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey });
    for (const k of after) void qc.invalidateQueries({ queryKey: k });
  };
  const nameM = useMutation({
    mutationFn: () => saveName(name.trim()),
    onSuccess: () => {
      refresh();
      toast('Nom saqlandi — hamma joyda yangilandi');
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  const pick = useMutation({
    mutationFn: squarePng,
    onSuccess: (blob) => setPreview({ blob, url: URL.createObjectURL(blob) }),
    onError: (e) => toast(errorText(e), 'error'),
  });
  const save = useMutation({
    mutationFn: () => {
      const form = new FormData();
      form.append('file', preview.blob, preview.blob.type === 'image/webp' ? 'logo.webp' : 'logo.png');
      return uploadLogo(form);
    },
    onSuccess: () => {
      setPreview(null);
      refresh();
      toast('Logotip saqlandi — hamma joyda yangilandi');
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  const remove = useMutation({
    mutationFn: removeLogo,
    onSuccess: () => {
      refresh();
      toast('Standart 3D logotip qaytarildi');
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  const trimmed = name.trim();
  return (
    <section className="card enter enter-1 brand-editor" style={{ maxWidth: 860, marginBottom: 16 }} aria-labelledby={`${testId}-title`} data-testid={testId}>
      <h2 id={`${testId}-title`} className="icon-text">
        {icon} {title}
      </h2>
      <p className="small muted" style={{ marginTop: 0 }}>
        {scope}
      </p>
      <Async q={q}>
        {(s) => {
          const shown = preview?.url ?? s.logoUrl;
          return (
            <div className="site-brand">
              <div className="site-brand-preview" data-testid={`${testId}-preview`}>
                <div className={`brand-tile${preview ? ' brand-tile-new' : ''}`}>
                  <img src={shown ?? '/icon.svg'} alt="" width={96} height={96} className={shown ? 'app-icon app-icon-custom' : 'app-icon'} />
                </div>
                <div className="stack" style={{ gap: 2, minWidth: 0 }}>
                  <strong translate="no" className="brand-preview-name">
                    {trimmed.length >= 2 ? trimmed : s.name}
                  </strong>
                  <span className="small muted">{preview ? 'Oldindan ko‘rish — hali saqlanmagan' : s.logoUrl ? 'O‘z logotipi' : 'Standart 3D logotip'}</span>
                </div>
              </div>
              <form
                className="row"
                style={{ gap: 12, alignItems: 'flex-end', flexWrap: 'wrap' }}
                onSubmit={(e) => {
                  e.preventDefault();
                  if (trimmed.length >= 2 && trimmed !== s.name) nameM.mutate();
                }}
                noValidate
              >
                <Field label={nameLabel} htmlFor={`${testId}-name`} hint={nameHint}>
                  <input id={`${testId}-name`} className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required style={{ minWidth: 260 }} />
                </Field>
                <Button type="submit" variant="primary" loading={nameM.isPending} icon={<Save size={18} />} disabled={trimmed.length < 2 || trimmed === s.name}>
                  Nomni saqlash
                </Button>
              </form>
              <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
                <input
                  ref={input}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  hidden
                  data-testid={`${testId}-file`}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file) pick.mutate(file);
                  }}
                />
                {preview ? (
                  <>
                    <Button variant="primary" icon={<Check size={18} />} loading={save.isPending} onClick={() => save.mutate()} data-testid={`${testId}-save`}>
                      Logotipni saqlash
                    </Button>
                    <Button variant="ghost" icon={<X size={18} />} disabled={save.isPending} onClick={() => setPreview(null)}>
                      Bekor qilish
                    </Button>
                  </>
                ) : (
                  <>
                    <Button icon={<ImageUp size={18} />} loading={pick.isPending} onClick={() => input.current?.click()}>
                      {s.logoUrl ? 'Logotipni almashtirish' : 'Logotip tanlash'}
                    </Button>
                    {s.logoUrl && (
                      <Button variant="ghost" icon={<RotateCcw size={18} />} loading={remove.isPending} onClick={() => remove.mutate()}>
                        Standart logotipga qaytarish
                      </Button>
                    )}
                  </>
                )}
              </div>
              <p className="tiny muted" style={{ margin: 0 }}>
                PNG, JPEG yoki WebP, kamida 64×64 piksel, ko‘pi 1 MB. Rasm 512×512 kvadratga to‘liq sig‘diriladi — shakli kesilmaydi va cho‘zilmaydi; kvadrat, shaffof fonli logotip eng chiroyli
                chiqadi. Telefonga o‘rnatilgan ilovaning belgisi (ikonkasi) APK bilan birga yangilanadi.
              </p>
            </div>
          );
        }}
      </Async>
    </section>
  );
}

/**
 * «Maktab rangi» — the cabinet's colour for everyone of this school (buttons, links, the active menu item; see
 * styles/app.css). One of the offered colours (all readable with white text) or the platform's standard blue.
 */
function SchoolColorPicker() {
  const qc = useQueryClient();
  const toast = useToast();
  const school = useQuery({ queryKey: ['admin-school'], queryFn: () => api.get('/api/admin/school').then((r) => r.school) });
  const colors = useQuery({ queryKey: ['school-colors'], queryFn: () => api.get('/api/admin/school/colors').then((r) => r.items), staleTime: Number.POSITIVE_INFINITY });
  const save = useMutation({
    mutationFn: (color) => api.put('/api/admin/school/color', { color }),
    onSuccess: (r) => {
      qc.setQueryData(['admin-school'], (old) => (old ? { ...old, color: r.color } : old));
      void qc.invalidateQueries({ queryKey: ['me'] });
      toast(r.color ? 'Maktab rangi saqlandi — barcha kabinetlarda yangilandi' : 'Standart rang qaytarildi');
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  const current = school.data?.color ?? null;
  const options = [{ value: null, name: 'Standart' }, ...(colors.data ?? [])];
  return (
    <section className="card enter enter-2" style={{ maxWidth: 860, marginBottom: 16 }} aria-labelledby="school-color-title" data-testid="school-color">
      <h2 id="school-color-title" className="icon-text">
        <Palette size={18} aria-hidden /> Maktab rangi
      </h2>
      <p className="small muted" style={{ marginTop: 0 }}>
        Kabinetdagi tugmalar, havolalar va tanlangan menyu shu rangda ko‘rinadi — direktor, o‘qituvchi, o‘quvchi va ota-onalar uchun (kunduzgi va tungi rejimda). Bosh sahifa va boshqa maktablarga
        ta’sir qilmaydi.
      </p>
      {colors.error ? (
        <div className="alert alert-error small">{errorText(colors.error)}</div>
      ) : (
        <div className="color-swatches" role="radiogroup" aria-label="Maktab rangi">
          {options.map((c) => {
            const on = (c.value ?? null) === current;
            return (
              <button
                key={c.value ?? 'standard'}
                type="button"
                role="radio"
                aria-checked={on}
                className="color-swatch"
                style={{ '--sw': c.value ?? '#115CEB' }}
                disabled={save.isPending || school.isPending}
                onClick={() => {
                  if (!on) save.mutate(c.value);
                }}
                data-testid={`school-color-${c.value ? c.value.slice(1).toLowerCase() : 'standard'}`}
              >
                <span className="color-dot" aria-hidden>
                  {on && <Check size={14} />}
                </span>
                <span>{c.name}</span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}

/** «Maktab nomi va logotipi» — the school's administration, for its own school only; then «Maktab rangi». */
export function SiteBrand() {
  return (
    <>
      <SiteBrandEditor />
      <SchoolColorPicker />
    </>
  );
}

function SiteBrandEditor() {
  return (
    <BrandEditor
      testId="site-brand"
      title="Maktab nomi va logotipi"
      icon={<School size={18} aria-hidden />}
      queryKey={['admin-school']}
      load={() => api.get('/api/admin/school').then((r) => r.school)}
      saveName={(name) => api.put('/api/admin/school', { name })}
      uploadLogo={(form) => api.upload('/api/admin/school/logo', form)}
      removeLogo={() => api.del('/api/admin/school/logo')}
      nameLabel="Maktab nomi"
      nameHint="Masalan: Chinoz tumani 28-umumta’lim maktabi"
      scope="Faqat shu maktab uchun: direktor, ma’muriyat, o‘qituvchi, o‘quvchi va ota-ona kabinetlarida, mobil ilovada, bildirishnomalar va PDF hujjatlarda ko‘rinadi. Boshqa maktablarga ta’sir qilmaydi. Asosiy sayt (28-globalmaktab.uz bosh sahifasi) nomi — «28-Global Maktab» — o‘zgarmaydi: uni faqat platforma egasi boshqaradi."
      after={[['me'], ['public-info']]}
    />
  );
}

/** «Platforma nomi va logotipi» — the platform owner only: the main site's home page, public pages and sign-in. */
export function PlatformBrand() {
  return (
    <BrandEditor
      testId="platform-brand"
      title="Platforma (asosiy sayt) nomi va logotipi"
      icon={<Globe2 size={18} aria-hidden />}
      queryKey={['platform-brand']}
      load={() => api.get('/api/platform/branding').then((r) => r.brand)}
      saveName={(name) => api.put('/api/platform/branding', { name })}
      uploadLogo={(form) => api.upload('/api/platform/branding/logo', form)}
      removeLogo={() => api.del('/api/platform/branding/logo')}
      nameLabel="Platforma nomi"
      nameHint="Bosh sahifa, ochiq sahifalar, kirish sahifasi va ilovaning kirish ekrani. Standart: 28-Global Maktab"
      scope="Faqat siz (platforma egasi) o‘zgartira olasiz. Maktablarning o‘z nomi va logotipi bunga ta’sir qilmaydi — har maktab ichida o‘z nomi ko‘rinadi."
      after={[['public-info']]}
    />
  );
}

/** The picture fitted whole into a 512×512 transparent square, as PNG. */
async function squarePng(file) {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error('PNG, JPEG yoki WebP rasm tanlang');
  if (file.size > 8 * 1024 * 1024) throw new Error('Rasm juda katta — 8 MB dan kichik fayl tanlang');
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('Rasm ochilmadi — boshqa faylni tanlang'));
      i.src = url;
    });
    if (img.naturalWidth < 64 || img.naturalHeight < 64) throw new Error('Rasm juda kichik — kamida 64×64 piksel');
    const S = 512;
    const canvas = document.createElement('canvas');
    canvas.width = S;
    canvas.height = S;
    const ctx = canvas.getContext('2d');
    const k = Math.min(S / img.naturalWidth, S / img.naturalHeight);
    const w = Math.round(img.naturalWidth * k);
    const h = Math.round(img.naturalHeight * k);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, Math.round((S - w) / 2), Math.round((S - h) / 2), w, h);
    const blob = (type, quality) => new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Rasmni tayyorlab bo‘lmadi'))), type, quality));
    const png = await blob('image/png');
    // A photo-like logo can make a PNG over the 1 MB limit: WebP keeps the transparency at a fraction of it.
    return png.size <= 950 * 1024 ? png : await blob('image/webp', 0.9);
  } finally {
    URL.revokeObjectURL(url);
  }
}
