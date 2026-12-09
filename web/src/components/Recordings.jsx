import { useRef, useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookMarked, CheckCircle2, Clock, Crown, Download, Eye, Film, Loader2, Pencil, Trash2, TriangleAlert } from 'lucide-react';
import { VideoPlayer } from './VideoPlayer';
import { Button, Modal, errorText } from './ui';
import { api } from '../lib/api';
import { fmtDateTime, fmtSize } from '../lib/format';
import { useToast } from '../lib/toast';

const QUALITY_LABEL = { hq: 'Yuqori sifat', sd: 'Standart (360p)' };
const dur = (s) => {
  if (!s && s !== 0) return '—';
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h} soat ${m} daq.` : `${Math.max(1, m)} daq.`;
};

/** Sends a player's report; at the end of the page the request is allowed to finish (keepalive). */
function sendProgress(id, body) {
  return fetch(`/api/recordings/${id}/progress`, {
    method: 'POST',
    credentials: 'same-origin',
    keepalive: true,
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'x-m28-csrf': '1' },
    body: JSON.stringify(body),
  })
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);
}

function Views({ id, onClose }) {
  const q = useQuery({ queryKey: ['recording-views', id], queryFn: () => api.get(`/api/recordings/${id}/views`) });
  return (
    <Modal title="Yozuvni ko‘rganlar" onClose={onClose} footer={<Button onClick={onClose}>Yopish</Button>}>
      {q.isPending ? (
        <span className="spinner" role="status" aria-label="Yuklanmoqda" />
      ) : q.isError ? (
        <p className="field-error">{errorText(q.error)}</p>
      ) : q.data.items.length === 0 ? (
        <p className="small muted">Hali hech kim ko‘rmagan.</p>
      ) : (
        <table className="invite-table">
          <thead>
            <tr>
              <th>Kim</th>
              <th>Ko‘rgan vaqti</th>
              <th>Davomiyligi</th>
            </tr>
          </thead>
          <tbody>
            {q.data.items.map((v) => (
              <tr key={v.userId}>
                <td>{v.fullName}</td>
                <td className="small">
                  {fmtDateTime(v.firstAt)}
                  {v.lastAt && v.lastAt !== v.firstAt ? ` — ${fmtDateTime(v.lastAt)}` : ''}
                </td>
                <td className="small">
                  {dur(v.watchedSec)}
                  {v.completed ? ' · oxirigacha' : ''}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Modal>
  );
}

/** The teacher's form: a name, «Asosiy material», which of the lesson's classes or groups may watch it. */
function EditRecording({ rec, queryKey, onClose }) {
  const qc = useQueryClient();
  const toast = useToast();
  const audience = useQuery({ queryKey: ['recording-audience', rec.id], queryFn: () => api.get(`/api/recordings/${rec.id}/audience`) });
  const [title, setTitle] = useState(rec.title ?? '');
  const [essential, setEssential] = useState(Boolean(rec.essential));
  const [picked, setPicked] = useState(null);
  const options = audience.data?.options ?? [];
  const selected = picked ?? (audience.data ? (audience.data.selected.length ? audience.data.selected : options.map((o) => o.assignmentId)) : []);
  const save = useMutation({
    mutationFn: () => api.patch(`/api/recordings/${rec.id}`, { title: title.trim() || null, essential, ...(audience.data ? { assignmentIds: selected } : {}) }),
    onSuccess: () => {
      toast('Yozuv saqlandi');
      void qc.invalidateQueries({ queryKey });
      onClose();
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  const toggle = (id) => setPicked(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  return (
    <Modal
      title="Yozuvni tahrirlash"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Bekor qilish</Button>
          <Button variant="primary" loading={save.isPending} disabled={audience.data && selected.length === 0} onClick={() => save.mutate()}>
            Saqlash
          </Button>
        </>
      }
    >
      <div className="stack">
        <label className="field">
          <span className="label">Nomi</span>
          <input className="input" maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={fmtDateTime(rec.startedAt)} />
          <span className="hint">Bo‘sh qolsa — sana va vaqt ko‘rsatiladi.</span>
        </label>
        <label className="row" style={{ gap: 10, alignItems: 'flex-start' }}>
          <input type="checkbox" checked={essential} onChange={(e) => setEssential(e.target.checked)} style={{ marginTop: 4 }} />
          <span>
            <strong>Asosiy material</strong>
            <span className="small muted" style={{ display: 'block' }}>
              Hamma o‘quvchi (va ota-onasi) uni Premiumsiz ham, saqlanish muddati tugaguncha standart sifatda ko‘ra oladi. Premium — yuqori sifat va saqlab olish.
            </span>
          </span>
        </label>
        <fieldset className="stack" style={{ gap: 6, border: 0, padding: 0, margin: 0 }}>
          <legend className="label">Kimlar ko‘ra oladi</legend>
          {audience.isPending ? (
            <span className="spinner" role="status" aria-label="Yuklanmoqda" />
          ) : audience.isError ? (
            <p className="field-error">{errorText(audience.error)}</p>
          ) : (
            options.map((o) => (
              <label key={o.assignmentId} className="row" style={{ gap: 8 }}>
                <input type="checkbox" checked={selected.includes(o.assignmentId)} onChange={() => toggle(o.assignmentId)} />
                <span>{o.label}</span>
              </label>
            ))
          )}
          {audience.data && selected.length === 0 && <span className="field-error">Kamida bitta sinf yoki guruhni tanlang.</span>}
          <span className="hint">Faqat shu dars mo‘ljallangan sinf va guruhlardan. Belgilanmaganlar (va ularning ota-onalari) yozuvni ko‘rmaydi.</span>
        </fieldset>
      </div>
    </Modal>
  );
}

/**
 * A lesson's or meeting's recordings: the player in the quality this person may watch (the server
 * decides — Premium for a lesson's high quality and saving; a meeting's parents need no Premium), the
 * reason and the way to Premium when something is closed, and for the host who watched and deleting.
 * Every watching is reported, so the host sees it and a meeting's reminders stop.
 */
export function Recordings({ items, queryKey, empty, lesson = false }) {
  const qc = useQueryClient();
  const toast = useToast();
  const ready = items.filter((r) => r.status === 'ready');
  const [current, setCurrent] = useState(ready[0]?.id ?? null);
  const [quality, setQuality] = useState(null);
  const [views, setViews] = useState(null);
  const [editing, setEditing] = useState(null);
  const viewIds = useRef({});
  const sel = items.find((r) => r.id === current) ?? ready[0] ?? null;
  const q = sel ? (quality && sel.access.qualities.includes(quality) ? quality : sel.access.qualities[0]) : null;

  const remove = useMutation({
    mutationFn: (id) => api.del(`/api/recordings/${id}`),
    onSuccess: () => {
      toast('Yozuv o‘chirildi');
      void qc.invalidateQueries({ queryKey });
    },
    onError: (e) => toast(errorText(e), 'error'),
  });

  const onReport = (r, qual) => (p) => {
    void sendProgress(r.id, { ...p, quality: qual, viewId: viewIds.current[r.id] ?? null }).then((res) => {
      if (res?.viewId) viewIds.current[r.id] = res.viewId;
    });
  };

  if (items.length === 0) return empty ?? null;
  return (
    <div className="stack">
      {sel && sel.status === 'ready' && q && <VideoPlayer key={`${sel.id}-${q}`} src={`/api/recordings/${sel.id}/file?q=${q}`} title={sel.title ?? 'Efir yozuvi'} onReport={onReport(sel, q)} />}
      {sel && sel.status === 'ready' && !q && (
        <div className="premium-hint" role="status">
          <Crown size={18} aria-hidden />
          <span className="small">{sel.access.reason}</span>
          {sel.access.premiumNeeded && (
            <Link className="btn btn-gold btn-sm" to="/app/premium">
              Premium va bepul sinov
            </Link>
          )}
        </div>
      )}
      {sel && q && sel.access.qualities.length > 1 && (
        <div className="seg" role="group" aria-label="Video sifati">
          {sel.access.qualities.map((x) => (
            <button key={x} type="button" aria-pressed={q === x} onClick={() => setQuality(x)}>
              {QUALITY_LABEL[x]}
            </button>
          ))}
        </div>
      )}
      {sel && q === 'sd' && !sel.access.qualities.includes('hq') && (
        <div className="premium-hint" role="note">
          <Crown size={18} aria-hidden />
          <span className="small">Standart sifatda ko‘ryapsiz{sel.access.freeUntil ? ` (bepul — ${fmtDateTime(sel.access.freeUntil)} gacha)` : ''}. Yuqori sifat va saqlab olish — Premium bilan.</span>
          <Link className="btn btn-gold btn-sm" to="/app/premium">
            Premium
          </Link>
        </div>
      )}
      <ul className="rec-list">
        {items.map((r) => (
          <li key={r.id} className="rec-item" data-active={sel?.id === r.id || undefined}>
            <Film size={16} aria-hidden />
            <span className="small" style={{ flex: '1 1 220px' }}>
              <strong>{r.title ?? fmtDateTime(r.startedAt)}</strong>
              {r.title ? <span className="muted"> · {fmtDateTime(r.startedAt)}</span> : null} · {dur(r.durationSec)}
              {r.height ? ` · ${r.height}p` : ''}
              {r.hasSd ? ' (+360p)' : ''}
              {r.sizeBytes ? ` · ${fmtSize(r.sizeBytes)}` : ''}
              {r.retainUntil ? <span className="muted"> · {fmtDateTime(r.retainUntil)} gacha saqlanadi</span> : null}
              {r.essential && (
                <span className="badge badge-gold" style={{ marginInlineStart: 6 }}>
                  <BookMarked size={11} aria-hidden /> Asosiy material
                </span>
              )}
            </span>
            {r.status === 'ready' ? (
              <>
                <span className="badge badge-green">
                  <CheckCircle2 size={12} aria-hidden /> Tayyor
                </span>
                {sel?.id !== r.id && (
                  <Button size="sm" onClick={() => setCurrent(r.id)}>
                    Ko‘rish
                  </Button>
                )}
                {r.access.download && (
                  <a className="btn btn-sm btn-ghost" href={`/api/recordings/${r.id}/file?q=hq&download=1`} download>
                    <Download size={14} aria-hidden /> Saqlab olish
                  </a>
                )}
              </>
            ) : r.status === 'processing' || r.status === 'recording' ? (
              <span className="badge badge-blue">
                <Loader2 size={12} className="spin" aria-hidden /> {r.status === 'recording' ? 'Yozilmoqda' : 'Tayyorlanmoqda…'}
              </span>
            ) : (
              <span className="badge badge-red" title={r.error ?? ''}>
                <TriangleAlert size={12} aria-hidden /> Xato{r.error ? `: ${r.error}` : ''}
              </span>
            )}
            {r.access.manage && (
              <>
                {r.status === 'ready' && (
                  <Button size="sm" variant="ghost" icon={<Eye size={14} />} onClick={() => setViews(r.id)}>
                    Ko‘rganlar
                  </Button>
                )}
                {lesson && r.status !== 'recording' && (
                  <Button size="sm" variant="ghost" icon={<Pencil size={14} />} onClick={() => setEditing(r)}>
                    Tahrirlash
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  className="btn-icon"
                  aria-label="Yozuvni o‘chirish"
                  loading={remove.isPending && remove.variables === r.id}
                  onClick={() => confirm('Yozuv butunlay o‘chiriladi. Davom etasizmi?') && remove.mutate(r.id)}
                >
                  <Trash2 size={14} />
                </Button>
              </>
            )}
          </li>
        ))}
      </ul>
      {items.some((r) => r.status === 'processing') && (
        <p className="tiny muted" role="status">
          <Clock size={12} aria-hidden /> Yozuv serverda barcha qurilmalarda ochiladigan qilinmoqda — uzunligiga qarab bir necha daqiqa. Sahifa o‘zi yangilanadi.
        </p>
      )}
      {views && <Views id={views} onClose={() => setViews(null)} />}
      {editing && <EditRecording rec={editing} queryKey={queryKey} onClose={() => setEditing(null)} />}
    </div>
  );
}
