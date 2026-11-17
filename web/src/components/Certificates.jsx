import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Award, Copy, Plus, QrCode, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { CERT_BADGE, CERT_LABEL, fmtDate, fmtDateTime, ROLE_LABEL, todayIso } from '../lib/format';
import { useToast } from '../lib/toast';

import { FilePicker, FilePreview, FileThumb } from './Files';
import { Async, Button, Empty, Field, Modal, errorText } from './ui';

export function CertificateCard({ c, showOwner, actions }) {
  const [open, setOpen] = useState(false);
  return (
    <article className="cert">
      <FileThumb file={c.file} onOpen={() => setOpen(true)} />
      <div className="cert-body">
        <div className="row-between" style={{ gap: 8 }}>
          <span className={`badge ${CERT_BADGE[c.status]}`}>{CERT_LABEL[c.status]}</span>
          <span className="tiny muted">{fmtDateTime(c.createdAt)}</span>
        </div>
        <strong>{c.title}</strong>
        {showOwner && (
          <span className="small">
            {c.ownerName} <span className="muted">· {ROLE_LABEL[c.ownerRole]}</span>
          </span>
        )}
        {(c.issuer || c.issuedOn) && (
          <span className="small muted">
            {c.issuer ?? ''}
            {c.issuer && c.issuedOn ? ' · ' : ''}
            {c.issuedOn ? fmtDate(c.issuedOn) : ''}
          </span>
        )}
        {c.reviewNote && (
          <span className="small" style={{ color: c.status === 'rejected' ? 'var(--danger)' : undefined }}>
            Izoh: {c.reviewNote}
          </span>
        )}
        {actions && (
          <div className="row" style={{ gap: 6 }}>
            {actions}
          </div>
        )}
      </div>
      {open && <FilePreview file={c.file} title={c.title} onClose={() => setOpen(false)} />}
    </article>
  );
}

/** Certificates of one person (own, or a parent's linked child) with upload and deletion. */
export function CertificateList({ ownerId, who }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const [sharing, setSharing] = useState(null);
  const key = ['certificates', ownerId ?? 'me'];
  const q = useQuery({ queryKey: key, queryFn: () => api.get(`/api/certificates${ownerId ? `?ownerId=${ownerId}` : ''}`).then((r) => r.items) });
  const del = useMutation({
    mutationFn: (id) => api.del(`/api/certificates/${id}`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: key });
      toast('Sertifikat o‘chirildi');
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  return (
    <section className="card stack">
      <div className="card-head">
        <h2>Sertifikatlar{who ? ` — ${who}` : ''}</h2>
        <Button size="sm" variant="primary" icon={<Plus size={16} />} onClick={() => setAdding(true)}>
          Qo‘shish
        </Button>
      </div>
      <Async q={q}>
        {(items) =>
          items.length === 0 ? (
            <Empty
              icon={<Award size={26} />}
              title="Sertifikatlar hali yuklanmagan"
              text="Diplom, sertifikat yoki yorliq rasmini yoki PDF faylini yuklang. Ma’muriyat tekshirgach «tasdiqlangan» bo‘ladi."
            />
          ) : (
            <div className="cert-grid">
              {items.map((c) => (
                <CertificateCard
                  key={c.id}
                  c={c}
                  actions={
                    c.status !== 'verified' && (c.ownerId === user?.id || c.uploadedBy === user?.id) ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        icon={<Trash2 size={15} />}
                        loading={del.isPending && del.variables === c.id}
                        onClick={() => confirm(`«${c.title}» o‘chirilsinmi?`) && del.mutate(c.id)}
                      >
                        O‘chirish
                      </Button>
                    ) : c.status === 'verified' && (c.ownerId === user?.id || user?.role === 'parent' || user?.role === 'admin') ? (
                      <Button size="sm" variant="ghost" icon={<QrCode size={15} />} onClick={() => setSharing(c)}>
                        QR · tekshirish
                      </Button>
                    ) : undefined
                  }
                />
              ))}
            </div>
          )
        }
      </Async>
      {adding && <CertificateForm ownerId={ownerId} onClose={() => setAdding(false)} queryKey={key} />}
      {sharing && <ShareCertificate cert={sharing} queryKey={key} onClose={() => setSharing(null)} />}
    </section>
  );
}

function CertificateForm({ ownerId, onClose, queryKey }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = useState({ title: '', issuer: '', issuedOn: '' });
  const [files, setFiles] = useState([]);
  const m = useMutation({
    mutationFn: () => {
      const form = new FormData();
      form.append('title', f.title.trim());
      if (f.issuer.trim()) form.append('issuer', f.issuer.trim());
      if (f.issuedOn) form.append('issuedOn', f.issuedOn);
      if (ownerId) form.append('ownerId', ownerId);
      form.append('file', files[0]);
      return api.upload('/api/certificates', form);
    },
    onSuccess: (d) => {
      void qc.invalidateQueries({ queryKey });
      toast(d.item.status === 'verified' ? 'Sertifikat qo‘shildi' : 'Yuklandi — ma’muriyat tekshiradi');
      onClose();
    },
  });
  const valid = f.title.trim().length >= 2 && files.length === 1;
  const submit = (e) => {
    e.preventDefault();
    if (valid) m.mutate();
  };
  return (
    <Modal
      title="Sertifikat qo‘shish"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Bekor qilish</Button>
          <Button variant="primary" type="submit" form="cert-form" loading={m.isPending} disabled={!valid}>
            Yuklash
          </Button>
        </>
      }
    >
      <form id="cert-form" className="form-grid" onSubmit={submit}>
        {m.error && (
          <div className="alert alert-error" role="alert">
            {errorText(m.error)}
          </div>
        )}
        <Field label="Nomi" htmlFor="ce-t" hint="Masalan: «IELTS 7.0» yoki «Matematika olimpiadasi, 1-o‘rin»">
          <input id="ce-t" className="input" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} maxLength={160} />
        </Field>
        <Field label="Kim tomonidan berilgan (ixtiyoriy)" htmlFor="ce-i">
          <input id="ce-i" className="input" value={f.issuer} onChange={(e) => setF({ ...f, issuer: e.target.value })} maxLength={160} />
        </Field>
        <Field label="Berilgan sana (ixtiyoriy)" htmlFor="ce-d">
          <input id="ce-d" className="input" type="date" max={todayIso()} value={f.issuedOn} onChange={(e) => setF({ ...f, issuedOn: e.target.value })} style={{ maxWidth: 220 }} />
        </Field>
        <FilePicker files={files} onChange={setFiles} accept="pdfImage" maxMb={20} label="Rasm yoki PDF faylni tanlang" />
        <p className="tiny muted">Rasmdagi joylashuv (GPS) va boshqa metama’lumotlar saqlashdan oldin o‘chiriladi.</p>
      </form>
    </Modal>
  );
}

/**
 * Public verification of a verified certificate (§26): a random link and its QR code that anyone can
 * open to see the number, title, issuer and a short name. Off until turned on; can be turned off.
 */
function ShareCertificate({ cert, queryKey, onClose }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [code, setCode] = useState(cert.verifyCode);
  const url = code ? `${window.location.origin}/verify/${code}` : '';
  const share = useMutation({
    mutationFn: () => api.post(`/api/certificates/${cert.id}/share`),
    onSuccess: (d) => {
      setCode(d.code);
      void qc.invalidateQueries({ queryKey });
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  const stop = useMutation({
    mutationFn: () => api.del(`/api/certificates/${cert.id}/share`),
    onSuccess: () => {
      setCode(null);
      void qc.invalidateQueries({ queryKey });
      toast('Ulashish to‘xtatildi — eski havola endi ochilmaydi');
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  return (
    <Modal title={`Sertifikat №${cert.number} — tekshirish havolasi`} onClose={onClose}>
      <div className="stack">
        <p className="small muted" style={{ margin: 0 }}>
          Havola yoki QR kodni ochgan har kim sertifikat raqami, nomi, beruvchi tashkilot va qisqa ismni («Vali A.») ko‘radi. Fayl, sinf va boshqa ma’lumotlar ko‘rinmaydi.
        </p>
        {code ? (
          <>
            <img className="qr-img" src={`/api/public/certificates/${code}/qr.svg`} alt={`Sertifikat №${cert.number} QR kodi`} width={200} height={200} />
            <div className="row" style={{ gap: 8 }}>
              <input className="input" readOnly value={url} aria-label="Tekshirish havolasi" onFocus={(e) => e.target.select()} />
              <Button
                icon={<Copy size={15} />}
                onClick={() => {
                  void navigator.clipboard?.writeText(url).then(
                    () => toast('Havola nusxalandi'),
                    () => toast('Nusxalab bo‘lmadi — havolani belgilab nusxalang', 'error'),
                  );
                }}
              >
                Nusxa
              </Button>
            </div>
            <Button variant="ghost" loading={stop.isPending} onClick={() => stop.mutate()}>
              Ulashishni to‘xtatish
            </Button>
          </>
        ) : (
          <Button variant="primary" icon={<QrCode size={16} />} loading={share.isPending} onClick={() => share.mutate()}>
            Tekshirish havolasini yaratish
          </Button>
        )}
      </div>
    </Modal>
  );
}
