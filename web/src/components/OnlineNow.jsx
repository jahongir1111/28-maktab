import { useState } from 'react';
import { Globe, Smartphone } from 'lucide-react';
import { Async, Modal, Skeleton } from './ui';
import { fmtCount, ONLINE_ROLE_LABEL, usePresence, usePublicOnline } from '../lib/presence';

/**
 * «Hozir onlayn» everywhere it is shown: the top bar (every signed-in person, their school's number), the
 * administrator's panel and the platform owner's (with the breakdown), and the public pages (one number).
 * Only real counts from the server's open live streams; nothing is shown until the first answer arrives.
 */

const RIGHTS_NOTE = 'Sayt yoki ilovani hozir ochib turgan, tizimga kirgan foydalanuvchilar (bir kishi bir nechta oynada ham — bitta). Ilova orqa fonda bo‘lsa, hisoblanmaydi.';

/** The top bar: «● 12 onlayn»; administrators and the platform owner open the breakdown. */
export function OnlinePill({ role }) {
  const q = usePresence();
  const [open, setOpen] = useState(false);
  const n = q.data?.online;
  if (n === undefined) return null;
  const label = `Hozir onlayn: ${fmtCount(n)} kishi`;
  const body = (
    <>
      <span className="online-dot" aria-hidden />
      <span className="num">{fmtCount(n)}</span>
      <span className="online-word">onlayn</span>
    </>
  );
  if (role !== 'admin' && role !== 'super_admin')
    return (
      <span className="online-pill" title={label} aria-label={label} role="img" data-testid="online-pill">
        {body}
      </span>
    );
  return (
    <>
      <button type="button" className="online-pill" title={label} aria-label={`${label} — batafsil`} onClick={() => setOpen(true)} data-testid="online-pill">
        {body}
      </button>
      {open && (
        <Modal title="Hozir onlayn" onClose={() => setOpen(false)}>
          <OnlineBreakdown q={q} />
        </Modal>
      )}
    </>
  );
}

/** The panel card: the number, by role and website / app (the platform owner: per school too). Live. */
export function OnlineCard({ className = '' }) {
  const q = usePresence();
  return (
    <section className={`card online-card ${className}`} aria-labelledby="online-card-title" data-testid="online-card">
      <div className="card-head">
        <h2 id="online-card-title" className="row" style={{ gap: 10 }}>
          <span className="online-dot online-dot-lg" aria-hidden /> Hozir onlayn
        </h2>
        <span className="tiny muted">jonli yangilanadi</span>
      </div>
      <OnlineBreakdown q={q} />
    </section>
  );
}

export function OnlineBreakdown({ q }) {
  return (
    <Async q={q} skeleton={<Skeleton h={120} />}>
      {(d) => (
        <div className="stack" style={{ gap: 14 }}>
          <div className="online-total">
            <strong className="num" data-testid="online-total">
              {fmtCount(d.online)}
            </strong>
            <span className="muted">{d.scope === 'platform' ? 'kishi platformada (barcha maktablar)' : 'kishi hozir saytda yoki ilovada'}</span>
          </div>
          {d.byRole && (
            <ul className="online-roles" aria-label="Rollar bo‘yicha">
              {Object.entries(ONLINE_ROLE_LABEL).map(([k, label]) => (
                <li key={k}>
                  <span className="muted small">{label}</span>
                  <strong className="num">{fmtCount(d.byRole[k])}</strong>
                </li>
              ))}
            </ul>
          )}
          {d.byClient && (
            <div className="row" style={{ gap: 8 }}>
              <span className="badge badge-blue">
                <Globe size={14} aria-hidden /> Saytda: {fmtCount(d.byClient.web)}
              </span>
              <span className="badge badge-cyan">
                <Smartphone size={14} aria-hidden /> Ilovada: {fmtCount(d.byClient.app)}
              </span>
            </div>
          )}
          {d.schools && (
            <div className="stack" style={{ gap: 6 }}>
              <span className="label">Maktablar bo‘yicha</span>
              {d.schools.length === 0 ? (
                <p className="small muted">Hozir hech bir maktabdan onlayn foydalanuvchi yo‘q.</p>
              ) : (
                <ul className="lesson-list">
                  {d.schools.map((s) => (
                    <li key={s.schoolId} className="lesson">
                      <span style={{ flex: 1 }}>{s.name}</span>
                      <strong className="num">{fmtCount(s.online)}</strong>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <p className="tiny muted">{RIGHTS_NOTE}</p>
        </div>
      )}
    </Async>
  );
}

/** Public pages: «● Hozir onlayn: 37» — hidden when the number cannot be had (no guessing). */
export function PublicOnline({ className = '' }) {
  const q = usePublicOnline();
  const n = q.data?.online;
  if (n === undefined) return null;
  return (
    <span className={`online-pill online-pill-public ${className}`} title="Platformaga hozir kirgan foydalanuvchilar (sayt va ilova)" data-testid="public-online">
      <span className="online-dot" aria-hidden />
      Hozir onlayn: <span className="num">{fmtCount(n)}</span>
    </span>
  );
}
