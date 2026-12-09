import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Globe, LogIn, Search, ShieldAlert, Smartphone, UserCheck, Users } from 'lucide-react';
import { Async, Button, Empty, PageHeader, Skeleton } from '../../components/ui';
import { api, qs } from '../../lib/api';
import { fmtDateTime, ROLE_LABEL } from '../../lib/format';
import { fmtCount, usePresence } from '../../lib/presence';

/**
 * «Kirishlar» — the platform owner sees who signed in (website or app) and the failed attempts on real
 * accounts, across every school, and who has the website or the app open right now. From the audit log and
 * the server's live streams only — nothing estimated. Passwords are never stored, so never shown.
 */

const PAGE = 50;
const ROLES = ['admin', 'teacher', 'student', 'parent', 'super_admin'];

function Stat({ icon, label, value, tone }) {
  return (
    <div className="stat">
      <span className="stat-label">
        <span className="stat-icon" aria-hidden>
          {icon}
        </span>
        {label}
      </span>
      <span className="stat-value" data-tone={tone}>
        {value}
      </span>
    </div>
  );
}

const sinceText = (iso) => {
  const min = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  return min < 60 ? `${min} daqiqa` : `${Math.floor(min / 60)} soat ${min % 60} daqiqa`;
};

const Client = ({ c }) =>
  c === 'app' ? (
    <span className="row tiny" style={{ gap: 4 }}>
      <Smartphone size={13} aria-hidden /> Ilova
    </span>
  ) : c === 'web' ? (
    <span className="row tiny" style={{ gap: 4 }}>
      <Globe size={13} aria-hidden /> Sayt
    </span>
  ) : (
    <span className="tiny muted">—</span>
  );

export function PlatformSignIns() {
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get('q') ?? '');
  const [typed, setTyped] = useState(params.get('q') ?? '');
  const [days, setDays] = useState(Number(params.get('days')) || 1);
  const [result, setResult] = useState(params.get('result') ?? '');
  const [role, setRole] = useState('');
  const [schoolId, setSchoolId] = useState('');
  const [offset, setOffset] = useState(0);
  // Typing settles for 300 ms before the list is asked again.
  useEffect(() => {
    const t = setTimeout(() => setQ(typed.trim()), 300);
    return () => clearTimeout(t);
  }, [typed]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a changed filter starts from the first page
  useEffect(() => setOffset(0), [q, days, result, role, schoolId]);
  useEffect(() => {
    const next = new URLSearchParams();
    if (q) next.set('q', q);
    if (result) next.set('result', result);
    if (days !== 1) next.set('days', String(days));
    setParams(next, { replace: true });
  }, [q, result, days, setParams]);

  const schools = useQuery({ queryKey: ['platform-schools'], queryFn: () => api.get('/api/platform/schools').then((r) => r.items) });
  const log = useQuery({
    queryKey: ['platform-sign-ins', q, days, result, role, schoolId, offset],
    queryFn: () => api.get(`/api/platform/sign-ins${qs({ q: q || undefined, days, result: result || undefined, role: role || undefined, schoolId: schoolId || undefined, limit: PAGE, offset })}`),
    refetchInterval: 60_000,
    placeholderData: (prev) => prev,
  });
  const today = log.data?.today;
  const presence = usePresence();

  return (
    <>
      <PageHeader
        eyebrow="Platforma egasi"
        title="Kirishlar"
        subtitle="Kim qachon kirgani (sayt yoki ilova), noto‘g‘ri urinishlar va hozir kim onlayn — barcha maktablar bo‘yicha. Parollar hech qachon saqlanmaydi; noto‘g‘ri urinish manzilining oxirgi qismi yashirilgan."
      />
      <div className="stat-grid enter enter-1">
        <Stat icon={<LogIn size={16} />} label="Bugun kirishlar" value={today ? fmtCount(today.signIns) : '…'} />
        <Stat icon={<UserCheck size={16} />} label="Bugun kirgan odamlar" value={today ? fmtCount(today.people) : '…'} />
        <Stat icon={<ShieldAlert size={16} />} label="Bugun noto‘g‘ri urinishlar" value={today ? fmtCount(today.failed) : '…'} tone={today?.failed > 20 ? 'red' : undefined} />
        <Stat icon={<Users size={16} />} label="Hozir onlayn" value={presence.data ? fmtCount(presence.data.online) : '…'} />
      </div>

      <OnlineNowList count={presence.data?.online} />

      <section className="card enter enter-2 stack" aria-labelledby="signins-title">
        <div className="card-head" style={{ marginBottom: 0 }}>
          <h2 id="signins-title">Kirishlar jurnali</h2>
          {log.data && <span className="tiny muted">{fmtCount(log.data.total)} ta yozuv</span>}
        </div>
        <div className="signin-filters">
          <div className="seg" role="group" aria-label="Davr">
            {[
              [1, 'Bugun (24 soat)'],
              [7, '7 kun'],
              [30, '30 kun'],
            ].map(([d, label]) => (
              <button type="button" key={d} aria-pressed={days === d} onClick={() => setDays(d)}>
                {label}
              </button>
            ))}
          </div>
          <div className="seg" role="group" aria-label="Natija">
            {[
              ['', 'Hammasi'],
              ['ok', 'Kirdi'],
              ['failed', 'Noto‘g‘ri urinish'],
            ].map(([r, label]) => (
              <button type="button" key={r || 'all'} aria-pressed={result === r} onClick={() => setResult(r)}>
                {label}
              </button>
            ))}
          </div>
          <select className="input input-sm" aria-label="Rol" value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="">Barcha rollar</option>
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABEL[r] ?? r}
              </option>
            ))}
          </select>
          <select className="input input-sm" aria-label="Maktab" value={schoolId} onChange={(e) => setSchoolId(e.target.value)}>
            <option value="">Barcha maktablar</option>
            <option value="platform">Platforma egasi</option>
            {(schools.data ?? []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <label className="search-field">
            <Search size={15} aria-hidden />
            <input
              className="input input-sm"
              type="search"
              placeholder="Ism yoki login"
              aria-label="Ism yoki login bo‘yicha qidirish"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              data-testid="signins-search"
            />
          </label>
        </div>
        <Async q={log} skeleton={<Skeleton h={240} />}>
          {(d) =>
            d.items.length === 0 ? (
              <Empty icon={<LogIn size={26} />} title="Yozuv yo‘q" text="Bu davr va filtrlar bo‘yicha kirish ham, noto‘g‘ri urinish ham bo‘lmagan." />
            ) : (
              <>
                <div className="table-wrap">
                  <table className="table table-responsive" data-testid="signins-table">
                    <thead>
                      <tr>
                        <th>Vaqt</th>
                        <th>Kim</th>
                        <th>Rol</th>
                        <th>Maktab</th>
                        <th>Natija</th>
                        <th>Qayerdan</th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.items.map((r) => (
                        <tr key={r.id} data-result={r.result}>
                          <td data-label="Vaqt" className="small">
                            {fmtDateTime(r.at)}
                          </td>
                          <td data-label="Kim">
                            {r.user.fullName}{' '}
                            <span className="tiny muted" translate="no">
                              {r.user.login}
                            </span>
                          </td>
                          <td data-label="Rol" className="small">
                            {ROLE_LABEL[r.user.role] ?? r.user.role}
                          </td>
                          <td data-label="Maktab" className="small">
                            {r.school?.name ?? <span className="muted">Platforma</span>}
                          </td>
                          <td data-label="Natija">
                            {r.result === 'ok' ? <span className="badge badge-green">Kirdi</span> : <span className="badge badge-red">{r.reasonLabel}</span>}
                            {r.ip && (
                              <div className="tiny muted" translate="no">
                                {r.ip}
                              </div>
                            )}
                          </td>
                          <td data-label="Qayerdan">
                            <Client c={r.client} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {d.total > PAGE && (
                  <div className="row" style={{ justifyContent: 'space-between' }}>
                    <Button size="sm" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>
                      Oldingi
                    </Button>
                    <span className="tiny muted">
                      {offset + 1}–{Math.min(offset + PAGE, d.total)} / {fmtCount(d.total)}
                    </span>
                    <Button size="sm" disabled={offset + PAGE >= d.total} onClick={() => setOffset(offset + PAGE)}>
                      Keyingi
                    </Button>
                  </div>
                )}
              </>
            )
          }
        </Async>
      </section>
    </>
  );
}

/** «Hozir kim onlayn»: refreshed when the live count changes, and every 20 s. */
function OnlineNowList({ count }) {
  const [filter, setFilter] = useState('');
  const q = useQuery({ queryKey: ['platform-online', count], queryFn: () => api.get('/api/platform/online'), refetchInterval: 20_000, placeholderData: (prev) => prev });
  return (
    <section className="card enter enter-2 stack" aria-labelledby="online-list-title" data-testid="online-list">
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2 id="online-list-title" className="row" style={{ gap: 10 }}>
          <span className="online-dot online-dot-lg" aria-hidden /> Hozir kim onlayn
        </h2>
        <input className="input input-sm" type="search" placeholder="Ism, maktab…" aria-label="Onlayn ro‘yxatdan qidirish" value={filter} onChange={(e) => setFilter(e.target.value)} />
      </div>
      <Async q={q} skeleton={<Skeleton h={120} />}>
        {(d) => {
          const f = filter.trim().toLowerCase();
          const items = f ? d.items.filter((p) => `${p.fullName} ${p.login ?? ''} ${p.schoolName ?? ''}`.toLowerCase().includes(f)) : d.items;
          return items.length === 0 ? (
            <Empty icon={<Users size={26} />} title={d.items.length ? 'Topilmadi' : 'Hozir hech kim onlayn emas'} text="Sayt yoki ilovani ochib turgan, tizimga kirgan odamlar shu yerda ko‘rinadi." />
          ) : (
            <div className="table-wrap">
              <table className="table table-responsive">
                <thead>
                  <tr>
                    <th>Kim</th>
                    <th>Rol</th>
                    <th>Maktab</th>
                    <th>Qayerdan</th>
                    <th>Qancha vaqtdan beri</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((p) => (
                    <tr key={p.userId}>
                      <td data-label="Kim">
                        {p.fullName}{' '}
                        <span className="tiny muted" translate="no">
                          {p.login}
                        </span>
                      </td>
                      <td data-label="Rol" className="small">
                        {ROLE_LABEL[p.role] ?? p.role}
                      </td>
                      <td data-label="Maktab" className="small">
                        {p.schoolName ?? '—'}
                      </td>
                      <td data-label="Qayerdan">
                        <Client c={p.client} />
                      </td>
                      <td data-label="Qancha vaqtdan beri" className="small">
                        {sinceText(p.since)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }}
      </Async>
    </section>
  );
}
