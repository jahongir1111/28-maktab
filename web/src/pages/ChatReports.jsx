import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, Check, EyeOff, FileText, ShieldCheck, Users, X } from 'lucide-react';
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
  const [params, setParams] = useSearchParams();
  const tab = !platform && params.get('tab') === 'requests' ? 'requests' : 'reports';
  return (
    <div className="stack enter">
      <PageHeader
        eyebrow={platform ? 'Platforma' : 'Ma’muriyat'}
        title={platform ? 'Chat moderatsiyasi' : 'Chat nazorati'}
        subtitle={
          tab === 'requests'
            ? 'O‘quvchilar boshqa sinf o‘quvchilari bilan guruhni faqat sizning ruxsatingiz bilan ochadi. Har bir qaror audit jurnaliga yoziladi.'
            : 'Faqat shikoyat qilingan xabar ko‘rinadi — butun suhbat emas. Har bir qaror audit jurnaliga yoziladi.'
        }
      />
      {!platform && (
        <Tabs
          value={tab}
          onChange={(v) => setParams(v === 'requests' ? { tab: 'requests' } : {})}
          items={[
            { value: 'reports', label: 'Shikoyatlar' },
            { value: 'requests', label: 'Guruh so‘rovlari' },
          ]}
          label="Bo‘lim"
        />
      )}
      {tab === 'requests' ? <GroupRequests /> : <Reports platform={platform} />}
    </div>
  );
}

const REQ_STATUS = [
  { value: 'pending', label: 'Yangi' },
  { value: 'approved', label: 'Ruxsat berilgan' },
  { value: 'rejected', label: 'Rad etilgan' },
  { value: 'all', label: 'Hammasi' },
];
const REQ_LABEL = { pending: 'ko‘rib chiqilmoqda', approved: 'ruxsat berildi', rejected: 'rad etildi', cancelled: 'o‘quvchi bekor qildi' };

/** Pupils' requests for groups with other classes: the members (with classes) and the decision. */
function GroupRequests() {
  const [status, setStatus] = useState('pending');
  const [rejecting, setRejecting] = useState(null);
  const [busy, setBusy] = useState(null);
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['chat-group-requests', status], queryFn: () => api.get(`/api/admin/chat/group-requests${qs({ status })}`) });
  const decide = async (r, approve, reason) => {
    setBusy(r.id);
    try {
      await api.post(`/api/admin/chat/group-requests/${r.id}/decide`, { approve, reason: reason || null });
      toast(approve ? 'Ruxsat berildi — guruh ochildi' : 'So‘rov rad etildi');
      void qc.invalidateQueries({ queryKey: ['chat-group-requests'] });
      setRejecting(null);
    } catch (e) {
      toast(errorText(e), 'error');
    } finally {
      setBusy(null);
    }
  };
  return (
    <>
      <Tabs value={status} onChange={setStatus} items={REQ_STATUS} label="Holat" />
      {q.isLoading ? (
        <ListSkeleton rows={3} />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={q.refetch} />
      ) : q.data.items.length === 0 ? (
        <Empty icon={<Users size={28} />} title="So‘rov yo‘q" text={status === 'pending' ? 'O‘quvchilarning yangi so‘rovlari shu yerda ko‘rinadi.' : 'Bu bo‘limda yozuv yo‘q.'} />
      ) : (
        <ul className="stack" style={{ listStyle: 'none', padding: 0, margin: 0, gap: 12 }}>
          {q.data.items.map((r) => (
            <li key={r.id} className="card" style={{ padding: 16 }}>
              <div className="row" style={{ justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                <div className="stack" style={{ gap: 4, minWidth: 0 }}>
                  <strong>«{r.title}»</strong>
                  <span className="muted small">
                    {r.requesterName}
                    {r.requesterClass ? ` (${r.requesterClass})` : ''} · {fmtDateTime(r.createdAt)} · {r.members.length + 1} kishi
                  </span>
                </div>
                {r.status === 'pending' ? (
                  <div className="row" style={{ gap: 8 }}>
                    <Button size="sm" variant="primary" icon={<Check size={16} />} loading={busy === r.id} onClick={() => void decide(r, true)}>
                      Ruxsat berish
                    </Button>
                    <Button size="sm" variant="ghost" icon={<X size={16} />} onClick={() => setRejecting(r)}>
                      Rad etish
                    </Button>
                  </div>
                ) : (
                  <span className="badge">
                    {REQ_LABEL[r.status] ?? r.status}
                    {r.deciderName ? ` · ${r.deciderName}` : ''}
                  </span>
                )}
              </div>
              {r.about && (
                <p className="small" style={{ margin: '8px 0 0' }}>
                  {r.about}
                </p>
              )}
              <p className="small" style={{ margin: '8px 0 0' }}>
                A’zolar: {r.members.map((m) => `${m.fullName}${m.className ? ` (${m.className})` : ''}`).join(', ')}
              </p>
              {r.reason && (
                <p className="small" style={{ margin: '6px 0 0' }}>
                  Sabab: {r.reason}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      {rejecting && <RejectRequest request={rejecting} busy={busy === rejecting.id} onClose={() => setRejecting(null)} onReject={(reason) => void decide(rejecting, false, reason)} />}
    </>
  );
}

function RejectRequest({ request, busy, onClose, onReject }) {
  const [reason, setReason] = useState('');
  return (
    <Modal
      title="So‘rovni rad etish"
      onClose={onClose}
      footer={
        <Button variant="danger" loading={busy} onClick={() => onReject(reason.trim())}>
          Rad etish
        </Button>
      }
    >
      <p className="small">
        «{request.title}» — {request.requesterName}. O‘quvchiga sabab bilan xabar boradi.
      </p>
      <label className="field">
        <span className="field-label">Sabab (ixtiyoriy)</span>
        <input className="input" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
      </label>
    </Modal>
  );
}

function Reports({ platform }) {
  const base = platform ? '/api/platform/chat/reports' : '/api/admin/chat/reports';
  const [status, setStatus] = useState('open');
  const [deciding, setDeciding] = useState(null);
  const q = useQuery({ queryKey: ['chat-reports', platform, status], queryFn: () => api.get(`${base}${qs({ status })}`) });
  return (
    <>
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
    </>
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
