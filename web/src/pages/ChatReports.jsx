import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, EyeOff, FileText, ShieldCheck, X } from 'lucide-react';
import { Button, Empty, ErrorState, ListSkeleton, Modal, PageHeader, Tabs, errorText } from '../components/ui';
import { api, qs } from '../lib/api';
import { fmtDateTime } from '../lib/format';
import { useToast } from '../lib/toast';

const STATUS = [
  { value: 'open', label: 'Yangi' },
  { value: 'resolved', label: 'Hal qilingan' },
  { value: 'dismissed', label: 'Rad etilgan' },
  { value: 'all', label: 'Hammasi' },
];
const ACTION = { hidden: 'Xabar o‘chirildi', banned: 'Yozish cheklandi', none: 'Chora ko‘rilmadi' };
const ROLE = { admin: 'Ma’muriyat', teacher: 'O‘qituvchi', student: 'O‘quvchi', parent: 'Ota-ona' };

/**
 * Chat reports: the school's administration (`/api/admin/chat/reports`) or the platform owner for every school
 * (`/api/platform/chat/reports`). Only the reported message is shown — never the rest of the conversation.
 */
export default function ChatReports({ platform = false }) {
  const base = platform ? '/api/platform/chat/reports' : '/api/admin/chat/reports';
  const [status, setStatus] = useState('open');
  const [deciding, setDeciding] = useState(null);
  const q = useQuery({ queryKey: ['chat-reports', platform, status], queryFn: () => api.get(`${base}${qs({ status })}`) });
  return (
    <div className="stack enter">
      <PageHeader
        eyebrow={platform ? 'Platforma' : 'Ma’muriyat'}
        title={platform ? 'Chat moderatsiyasi' : 'Chat shikoyatlari'}
        subtitle="Faqat shikoyat qilingan xabar ko‘rinadi — butun suhbat emas. Har bir qaror audit jurnaliga yoziladi."
      />
      <Tabs value={status} onChange={setStatus} items={STATUS.map((s) => ({ ...s, badge: s.value === 'open' ? q.data?.openCount || undefined : undefined }))} label="Holat" />
      {q.isLoading ? (
        <ListSkeleton rows={4} />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={q.refetch} />
      ) : q.data.items.length === 0 ? (
        <Empty icon={<ShieldCheck size={28} />} title="Shikoyat yo‘q" text={status === 'open' ? 'Yangi shikoyatlar shu yerda ko‘rinadi.' : 'Bu bo‘limda yozuv yo‘q.'} />
      ) : (
        <ul className="stack" style={{ listStyle: 'none', padding: 0, margin: 0, gap: 12 }}>
          {q.data.items.map((r) => (
            <li key={r.id} className="card" style={{ padding: 16 }}>
              <div className="row" style={{ justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                <div className="stack" style={{ gap: 4, minWidth: 0 }}>
                  <strong>
                    {r.senderName ?? 'Noma’lum'} <span className="muted small">({ROLE[r.senderRole] ?? '—'})</span>
                    {platform && r.schoolName && (
                      <span className="badge" style={{ marginLeft: 8 }}>
                        {r.schoolName}
                      </span>
                    )}
                  </strong>
                  <span className="muted small">
                    {r.conversationKind === 'direct' ? 'Shaxsiy suhbat' : r.conversationKind === 'class' ? `Sinf chati — ${r.conversationTitle}` : `Guruh — ${r.conversationTitle}`} · xabar{' '}
                    {fmtDateTime(r.messageAt)} · shikoyat {fmtDateTime(r.createdAt)} ({r.reporterName ?? '—'})
                  </span>
                </div>
                {r.status === 'open' ? (
                  <Button size="sm" variant="primary" onClick={() => setDeciding(r)}>
                    Qaror qabul qilish
                  </Button>
                ) : (
                  <span className="badge">
                    {ACTION[r.action] ?? r.status} · {r.resolverName ?? '—'}
                  </span>
                )}
              </div>
              <blockquote
                className="chat-report-text"
                style={{ margin: '10px 0 0', padding: '10px 12px', borderLeft: '3px solid var(--danger)', background: 'var(--surface-2)', borderRadius: 8, whiteSpace: 'pre-wrap' }}
              >
                {r.text ?? (r.file ? '' : '[matnsiz xabar]')}
                {r.file && (
                  <a href={`${base}/${r.id}/file`} target="_blank" rel="noopener noreferrer" className="row small" style={{ gap: 6, marginTop: r.text ? 8 : 0 }}>
                    <FileText size={16} /> {r.file.name}
                  </a>
                )}
              </blockquote>
              {r.editHistory?.length > 0 && (
                <details className="small" style={{ marginTop: 6 }}>
                  <summary>Oldingi tahrirlar ({r.editHistory.length})</summary>
                  <ul>
                    {r.editHistory.map((h) => (
                      <li key={h.at}>
                        {fmtDateTime(h.at)}: «{h.body}»
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              {r.reason && (
                <p className="small" style={{ margin: '8px 0 0' }}>
                  Sabab: {r.reason}
                </p>
              )}
              {r.senderBannedUntil && (
                <p className="small" style={{ margin: '6px 0 0', color: 'var(--danger)' }}>
                  Yozish {fmtDateTime(r.senderBannedUntil)} gacha cheklangan
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      {deciding && <Decide report={deciding} base={base} onClose={() => setDeciding(null)} />}
    </div>
  );
}

function Decide({ report, base, onClose }) {
  const [days, setDays] = useState(3);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(null);
  const qc = useQueryClient();
  const toast = useToast();
  const act = async (action) => {
    setBusy(action);
    try {
      await api.post(`${base}/${report.id}/resolve`, { action, days: action === 'ban' ? days : undefined, note: note.trim() || undefined });
      toast({ hide: 'Xabar hamma uchun o‘chirildi', ban: `Xabar o‘chirildi, yozish ${days} kunga cheklandi`, dismiss: 'Shikoyat rad etildi' }[action]);
      void qc.invalidateQueries({ queryKey: ['chat-reports'] });
      onClose();
    } catch (e) {
      toast(errorText(e), 'error');
    } finally {
      setBusy(null);
    }
  };
  return (
    <Modal title="Shikoyat bo‘yicha qaror" onClose={onClose}>
      <div className="stack" style={{ gap: 12 }}>
        <p className="small">
          <b>{report.senderName}</b>: «{report.text ?? '[matnsiz xabar]'}»
        </p>
        <label className="field">
          <span className="field-label">Izoh (audit uchun, ixtiyoriy)</span>
          <input className="input" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        <Button icon={<EyeOff size={16} />} loading={busy === 'hide'} onClick={() => act('hide')}>
          Xabarni hamma uchun o‘chirish
        </Button>
        <div className="row" style={{ gap: 8, alignItems: 'center' }}>
          <Button variant="danger" icon={<Ban size={16} />} loading={busy === 'ban'} onClick={() => act('ban')}>
            O‘chirish va yozishni cheklash
          </Button>
          <select className="input" style={{ width: 120 }} value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Necha kunga">
            {[1, 3, 7, 14, 30].map((d) => (
              <option key={d} value={d}>
                {d} kun
              </option>
            ))}
          </select>
        </div>
        <Button variant="ghost" icon={<X size={16} />} loading={busy === 'dismiss'} onClick={() => act('dismiss')}>
          Shikoyatni rad etish (qoidabuzarlik yo‘q)
        </Button>
      </div>
    </Modal>
  );
}
