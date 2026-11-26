import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Smartphone, Trash2, Upload } from 'lucide-react';
import { api } from '../lib/api';
import { fmtDateTime } from '../lib/format';
import { useToast } from '../lib/toast';
import { Button, Field, errorText } from './ui';

const mb = (n) => `${(n / 1024 / 1024).toFixed(1)} MB`;

/**
 * «Mobil ilova yangilanishi» (docs/ILOVA.md): the APK put here is offered to every installed app when it
 * opens — the version is read from inside the file; only this app, only a newer one. Android asks the person
 * for one tap to install (no app updates itself silently).
 */
export default function AppReleaseCard() {
  const qc = useQueryClient();
  const toast = useToast();
  const input = useRef(null);
  const [file, setFile] = useState(null);
  const [notes, setNotes] = useState('');
  const q = useQuery({ queryKey: ['admin-app-release'], queryFn: () => api.get('/api/admin/app/android') });
  const publish = useMutation({
    mutationFn: () => {
      const form = new FormData();
      form.append('notes', notes);
      form.append('file', file);
      return api.upload('/api/admin/app/android', form);
    },
    onSuccess: (d) => {
      qc.setQueryData(['admin-app-release'], (old) => ({ ...old, ...d }));
      setFile(null);
      setNotes('');
      if (input.current) input.current.value = '';
      toast(`Ilova ${d.release.versionName ?? d.release.versionCode} serverga qo‘yildi — telefonlar ochilganda yangilashni taklif qiladi`);
    },
  });
  const remove = useMutation({
    mutationFn: () => api.del('/api/admin/app/android'),
    onSuccess: (d) => qc.setQueryData(['admin-app-release'], (old) => ({ ...old, ...d })),
  });
  if (!q.data) return null;
  const { release, canPublish, maxMb } = q.data;
  return (
    <section className="card enter enter-3" style={{ maxWidth: 860, marginTop: 16 }} aria-labelledby="app-release-title">
      <div className="card-head">
        <h2 id="app-release-title">
          <Smartphone size={18} aria-hidden /> Mobil ilova (Android) yangilanishi
        </h2>
      </div>
      <p className="small" style={{ marginTop: 0 }} data-testid="app-release-state">
        {release
          ? `Serverda: ${release.versionName ?? '—'} (raqami ${release.versionCode}), ${mb(release.size)}, ${fmtDateTime(release.publishedAt)}. Eskiroq ilovasi bor telefonlar ochilganda yangilashni taklif qiladi.`
          : 'Serverda yangilanish yo‘q. Yangi APK’ni shu yerga qo‘ysangiz, o‘rnatilgan ilovalar o‘zi topib, yangilashni taklif qiladi.'}
      </p>
      {release?.publicDebugKey && (
        <div className="alert alert-gold" role="note" data-testid="app-release-debug-key">
          Bu APK hammaga ochiq <b>sinov (debug) kaliti</b> bilan imzolangan: shu kalit bilan istalgan kishi soxta «yangilanish» yasay oladi va telefon uni o‘rnatadi. O‘quvchilarga tarqatishdan oldin
          o‘z imzo kalitingizni qo‘shing (GitHub → Settings → Secrets: ANDROID_KEYSTORE_…, docs/ILOVA.md). Kalit almashgach ilova telefonlarga bir marta qaytadan o‘rnatiladi.
        </div>
      )}
      {canPublish ? (
        <div className="stack" style={{ gap: 8 }}>
          <Field label="Yangi APK" htmlFor="app-apk" hint={`GitHub → Actions → «Ilova — yig‘ish» → 28-maktab-android-… faylidagi APK (ko‘pi bilan ${maxMb} MB). Versiya fayl ichidan o‘qiladi.`}>
            <input id="app-apk" ref={input} className="input" type="file" accept=".apk,application/vnd.android.package-archive" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </Field>
          <Field label="Nima yangi (ixtiyoriy)" htmlFor="app-notes">
            <input id="app-notes" className="input" maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Masalan: jonli efirda qurilma tanlash" />
          </Field>
          {(publish.error || remove.error) && (
            <div className="alert alert-error" role="alert">
              {errorText(publish.error || remove.error)}
            </div>
          )}
          <div className="row">
            <Button variant="primary" icon={<Upload size={16} aria-hidden />} disabled={!file} loading={publish.isPending} onClick={() => publish.mutate()}>
              Serverga qo‘yish
            </Button>
            {release && (
              <Button
                variant="ghost"
                icon={<Trash2 size={16} aria-hidden />}
                loading={remove.isPending}
                onClick={() => confirm('Serverdagi yangilanish olib tashlansinmi? O‘rnatilgan ilovalarga ta’sir qilmaydi.') && remove.mutate()}
              >
                Olib tashlash
              </Button>
            )}
          </div>
        </div>
      ) : (
        <p className="tiny muted">Ilovani platformaning asosiy maktabi ma’muriyati yangilaydi.</p>
      )}
    </section>
  );
}
