import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ImageUp, RotateCcw, Save, Sparkles } from 'lucide-react';
import { Async, Button, Field, errorText } from './ui';
import { api } from '../lib/api';
import { BRAND_NAME } from '../lib/brand';
import { useToast } from '../lib/toast';

/**
 * «Sayt nomi va logotip»: the school's administrator names the site and puts their own logo on it — the website
 * (headers, sign-in page, tab icon), the app and the public pages show them. Without a logo: the built-in 3D crest.
 * The picture is fitted into a 512×512 square in the browser (any shape is kept whole) and checked again by the server.
 */
export function SiteBrand() {
  const qc = useQueryClient();
  const toast = useToast();
  const input = useRef(null);
  const q = useQuery({ queryKey: ['admin-school'], queryFn: () => api.get('/api/admin/school').then((r) => r.school) });
  const [name, setName] = useState('');
  useEffect(() => {
    if (q.data) setName(q.data.name);
  }, [q.data]);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['admin-school'] });
    void qc.invalidateQueries({ queryKey: ['public-info'] });
  };
  const saveName = useMutation({
    mutationFn: () => api.put('/api/admin/school', { name: name.trim() }),
    onSuccess: (d) => {
      qc.setQueryData(['admin-school'], d.school);
      void qc.invalidateQueries({ queryKey: ['public-info'] });
      toast('Sayt nomi saqlandi');
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  const upload = useMutation({
    mutationFn: async (file) => {
      const png = await squarePng(file);
      const form = new FormData();
      form.append('file', png, 'logo.png');
      return api.upload('/api/admin/school/logo', form);
    },
    onSuccess: () => {
      refresh();
      toast('Logotip yangilandi — sayt va ilovada ko‘rinadi');
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  const remove = useMutation({
    mutationFn: () => api.del('/api/admin/school/logo'),
    onSuccess: () => {
      refresh();
      toast('Standart 3D logotip qaytarildi');
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  const trimmed = name.trim();
  return (
    <section className="card enter enter-1" style={{ maxWidth: 860, marginBottom: 16 }} aria-labelledby="site-brand-title" data-testid="site-brand">
      <h2 id="site-brand-title" className="icon-text">
        <Sparkles size={18} aria-hidden /> Sayt nomi va logotip
      </h2>
      <Async q={q}>
        {(s) => (
          <div className="site-brand">
            <div className="site-brand-preview">
              <img src={s.logoUrl ?? '/icons/icon-192.png'} alt="" width={96} height={96} className={s.logoUrl ? 'app-icon app-icon-custom' : 'app-icon'} />
              <div>
                <strong translate="no">{s.name}</strong>
                <span className="small muted">{s.logoUrl ? 'Maktabning o‘z logotipi' : 'Standart 3D logotip'}</span>
              </div>
            </div>
            <form
              className="row"
              style={{ gap: 12, alignItems: 'flex-end', flexWrap: 'wrap' }}
              onSubmit={(e) => {
                e.preventDefault();
                if (trimmed.length >= 2 && trimmed !== s.name) saveName.mutate();
              }}
              noValidate
            >
              <Field label="Sayt nomi" htmlFor="brand-name" hint={`Sarlavhada, kirish sahifasida, ilovada va AI yordamchida. Masalan: ${BRAND_NAME}`}>
                <input id="brand-name" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required style={{ minWidth: 260 }} />
              </Field>
              <Button type="submit" variant="primary" loading={saveName.isPending} icon={<Save size={18} />} disabled={trimmed.length < 2 || trimmed === s.name}>
                Nomni saqlash
              </Button>
            </form>
            <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
              <input
                ref={input}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                hidden
                data-testid="logo-file"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) upload.mutate(file);
                }}
              />
              <Button icon={<ImageUp size={18} />} loading={upload.isPending} onClick={() => input.current?.click()}>
                Logotip yuklash
              </Button>
              {s.logoUrl && (
                <Button variant="ghost" icon={<RotateCcw size={18} />} loading={remove.isPending} onClick={() => remove.mutate()}>
                  Standart logotipga qaytarish
                </Button>
              )}
            </div>
            <p className="tiny muted" style={{ margin: 0 }}>
              PNG, JPEG yoki WebP, kamida 64×64 piksel. Rasm 512×512 kvadratga to‘liq sig‘diriladi (shakli kesilmaydi); kvadrat va shaffof fonli logotip eng chiroyli chiqadi. Telefonga o‘rnatilgan
              ilovaning belgisi (ikonkasi) APK bilan birga yangilanadi.
            </p>
          </div>
        )}
      </Async>
    </section>
  );
}

/** The picture fitted whole into a 512×512 transparent square, as PNG. */
async function squarePng(file) {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error('PNG, JPEG yoki WebP rasm tanlang');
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
    return await new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Rasmni tayyorlab bo‘lmadi'))), 'image/png'));
  } finally {
    URL.revokeObjectURL(url);
  }
}
