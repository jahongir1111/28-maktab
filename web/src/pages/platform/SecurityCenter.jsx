import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Camera, CheckCircle2, ShieldAlert } from 'lucide-react';
import { Button, Empty, Modal, errorText } from '../../components/ui';
import { api } from '../../lib/api';
import { fmtDateTime } from '../../lib/format';
import { useToast } from '../../lib/toast';

const KIND = { wrong_password: 'Noto‘g‘ri kod', locked: 'Papka vaqtincha yopildi', reset: 'Kod tiklandi' };
const ROLE = { admin: 'Ma’muriyat', teacher: 'O‘qituvchi', parent: 'Ota-ona', student: 'O‘quvchi' };

/** A short, readable device from the browser's user agent (the full text on hover). */
function device(ua = '') {
  const os = /iPhone|iPad/.test(ua) ? 'iPhone/iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : null;
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : null;
  return [browser, os].filter(Boolean).join(' · ') || (ua ? ua.slice(0, 40) : '—');
}

/**
 * «Xavfsizlik markazi» — the private folder's security events (platform owner only, services/chat-security.ts): wrong
 * passwords, locks and resets; who, which school, which device. A photo only if the person at the device agreed; each
 * view is logged; photos are deleted after 30 days. What is inside anyone's folder is never here.
 */
export function ChatSecurityCenter() {
  const [status, setStatus] = useState('open');
  const [photoOf, setPhotoOf] = useState(null);
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['platform-chat-security', status], queryFn: () => api.get(`/api/platform/security/chat-events?status=${status}`), refetchInterval: 60_000 });
  const review = async (id) => {
    try {
      await api.post(`/api/platform/security/chat-events/${id}/review`, {});
      toast('Ko‘rib chiqildi');
      void qc.invalidateQueries({ queryKey: ['platform-chat-security'] });
    } catch (e) {
      toast(errorText(e), 'error');
    }
  };
  const items = q.data?.items ?? [];
  return (
    <section className="card enter enter-3">
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <h2 className="card-head">Xavfsizlik markazi — maxfiy papka</h2>
        <div className="tabs" role="tablist" aria-label="Hodisalar">
          {[
            ['open', `Yangi (${q.data?.open ?? 0})`],
            ['all', 'Hammasi'],
          ].map(([k, label]) => (
            <button type="button" key={k} role="tab" aria-selected={status === k} className="tab" onClick={() => setStatus(k)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <p className="muted small">
        Faqat xavfsizlik hodisalari: noto‘g‘ri kodlar, yopilish, tiklash, qurilma. Maxfiy suhbatlar mazmuni bu yerda yo‘q va hech kimga ko‘rinmaydi. Surat faqat qurilmadagi shaxs rozilik berganda
        olinadi; har ko‘rish jurnalga yoziladi; 30 kundan keyin o‘chadi.
      </p>
      {q.isError ? (
        <p className="alert alert-error small">{errorText(q.error)}</p>
      ) : items.length === 0 ? (
        <Empty icon={<CheckCircle2 size={26} />} title={q.isLoading ? 'Yuklanmoqda…' : status === 'open' ? 'Yangi hodisa yo‘q' : 'Hodisa yo‘q'} />
      ) : (
        <div className="table-wrap">
          <table className="table table-responsive">
            <thead>
              <tr>
                <th>Vaqt</th>
                <th>Kim</th>
                <th>Hodisa</th>
                <th>Qurilma</th>
                <th>Surat</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {items.map((e) => (
                <tr key={e.id}>
                  <td data-label="Vaqt" className="small">
                    {fmtDateTime(e.createdAt)}
                  </td>
                  <td data-label="Kim">
                    <b>{e.fullName}</b>
                    <div className="muted small" translate="no">
                      {e.login} · {ROLE[e.role] ?? e.role}
                      {e.school ? ` · ${e.school}` : ''} · ID {String(e.userId).slice(0, 8)}
                    </div>
                  </td>
                  <td data-label="Hodisa">
                    {e.kind !== 'reset' && <ShieldAlert size={14} aria-hidden />} {KIND[e.kind] ?? e.kind}
                    {e.attempt ? ` · ${e.attempt}-urinish` : ''}
                  </td>
                  <td data-label="Qurilma" className="small" title={e.userAgent ?? ''}>
                    {device(e.userAgent ?? '')}
                    {e.ip ? <div className="muted">{e.ip}</div> : null}
                  </td>
                  <td data-label="Surat" className="small">
                    {e.hasPhoto ? (
                      <Button size="sm" icon={<Camera size={14} />} onClick={() => setPhotoOf(e.id)}>
                        Ko‘rish
                      </Button>
                    ) : e.photoDeclinedAt ? (
                      'rozilik berilmadi'
                    ) : (
                      '—'
                    )}
                  </td>
                  <td>
                    {!e.reviewedAt ? (
                      <Button size="sm" variant="ghost" onClick={() => void review(e.id)}>
                        Ko‘rib chiqildi
                      </Button>
                    ) : (
                      <span className="badge">ko‘rilgan</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {photoOf && (
        <Modal title="Xavfsizlik surati" onClose={() => setPhotoOf(null)}>
          <img src={`/api/platform/security/chat-events/${photoOf}/photo`} alt="Xavfsizlik surati (qurilmadagi shaxs roziligi bilan olingan)" style={{ maxWidth: '100%', borderRadius: 14 }} />
          <p className="muted small">Bu ko‘rish audit jurnaliga yozildi.</p>
        </Modal>
      )}
    </section>
  );
}

/** Pupils' private folders: whose chats with whom are there — names only, never a message (platform owner only). */
export function PupilFolders() {
  // Every look is audited on the server, so it is fetched once per visit, not on every focus.
  const q = useQuery({ queryKey: ['platform-pupil-folders'], queryFn: () => api.get('/api/platform/security/pupil-folders'), staleTime: 5 * 60_000, refetchOnWindowFocus: false });
  const items = q.data?.items ?? [];
  return (
    <section className="card enter enter-3">
      <h2 className="card-head">O‘quvchilar maxfiy papkalari</h2>
      <p className="muted small">
        Qaysi o‘quvchi kim bilan suhbatini maxfiy papkaga qo‘ygani — faqat ismlar, xabarlar matni yo‘q. Papkaga faqat o‘quvchilarning o‘zaro suhbati tushadi (o‘qituvchi yoki katta odam qatnashgan
        suhbat — hech qachon). Shikoyat qilingan xabar — «Chat moderatsiyasi»da. Har ko‘rish jurnalga yoziladi.
      </p>
      {q.isError ? (
        <p className="alert alert-error small">{errorText(q.error)}</p>
      ) : items.length === 0 ? (
        <Empty icon={<CheckCircle2 size={26} />} title={q.isLoading ? 'Yuklanmoqda…' : 'O‘quvchilarning maxfiy papkalarida suhbat yo‘q'} />
      ) : (
        <div className="table-wrap">
          <table className="table table-responsive">
            <thead>
              <tr>
                <th>Qachon</th>
                <th>O‘quvchi</th>
                <th>Suhbat</th>
              </tr>
            </thead>
            <tbody>
              {items.map((r) => (
                <tr key={`${r.pupilId}:${r.conversationId}`}>
                  <td data-label="Qachon" className="small">
                    {fmtDateTime(r.hiddenAt)}
                  </td>
                  <td data-label="O‘quvchi">
                    <strong>{r.pupilName}</strong>
                    <div className="muted small">{[r.login, r.className, r.school].filter(Boolean).join(' · ')}</div>
                  </td>
                  <td data-label="Suhbat">
                    {r.kind === 'group' ? <strong>{r.title || 'Guruh'}</strong> : null}
                    <div className={r.kind === 'group' ? 'muted small' : undefined}>{r.others || '—'}</div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
