import { useState } from 'react';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, History } from 'lucide-react';
import { Async, Button, Empty, Field, PageHeader } from '../../components/ui';
import { api } from '../../lib/api';
import { fmtDateTime } from '../../lib/format';

const PAGE = 30;

const GROUPS = [
  { value: '', label: 'Hammasi' },
  { value: 'import', label: 'Import' },
  { value: 'auth', label: 'Kirish' },
  { value: 'user', label: 'Hisoblar' },
  { value: 'grade', label: 'Baholar' },
  { value: 'attendance', label: 'Davomat' },
  { value: 'homework', label: 'Vazifalar' },
  { value: 'submission', label: 'Topshiriqlar' },
  { value: 'topic', label: 'Mavzular' },
  { value: 'material', label: 'Materiallar' },
  { value: 'certificate', label: 'Sertifikatlar' },
  { value: 'schedule', label: 'Jadval' },
  { value: 'announcement', label: 'E’lonlar' },
  { value: 'payment', label: 'To‘lovlar' },
  { value: 'plan', label: 'Tariflar' },
  { value: 'location', label: 'Joylashuv' },
];

function metaText(r) {
  const m = r.meta;
  if (!m) return '';
  if (r.action === 'grade.update') return `${String(m.from)} → ${String(m.to)}`;
  if (r.action === 'auth.login') return m.client === 'mobile' ? 'ilova' : 'sayt';
  if (r.action === 'auth.login_failed') return [m.login, m.reason === 'inactive' ? 'hisob o‘chirilgan' : 'noto‘g‘ri parol', m.ip].filter((v) => typeof v === 'string').join(' · ');
  if (r.action === 'plan.update') return m.from !== undefined ? `${String(m.from)} → ${String(m.to)} so‘m` : m.active ? 'yoqildi' : 'o‘chirildi';
  if (r.action.startsWith('payment.') && typeof m.amount === 'number') return `${m.amount.toLocaleString('ru-RU')} so‘m${m.provider ? ` · ${String(m.provider)}` : ''}`;
  if (typeof m.phone === 'string') return m.phone;
  if (typeof m.name === 'string') return m.name;
  if (typeof m.login === 'string') return m.login;
  if (typeof m.count === 'number') return `${m.count} ta yozuv`;
  if (typeof m.recipients === 'number') return `${m.recipients} qabul qiluvchi`;
  if (typeof m.value === 'number') return `baho: ${m.value}`;
  if (typeof m.title === 'string') return m.title;
  if (typeof m.files === 'number') return `${m.files} ta fayl${m.late ? ', kech' : ''}`;
  if (typeof m.kind === 'string') return m.kind;
  return '';
}

export default function AdminAudit() {
  const [page, setPage] = useState(0);
  const [group, setGroup] = useState('');
  const q = useQuery({
    queryKey: ['audit', page, group],
    queryFn: () => api.get(`/api/admin/audit?limit=${PAGE}&offset=${page * PAGE}${group ? `&group=${group}` : ''}`),
    placeholderData: keepPreviousData,
  });
  return (
    <>
      <PageHeader eyebrow="Ma’muriyat" title="Audit jurnali" subtitle="Faoliyat tarixi: kim, qachon va qanday muhim amal bajargani (import, baholar, sertifikatlar, hisoblar…)." />
      <section className="card stack enter enter-1">
        <Field label="Bo‘lim" htmlFor="au-group">
          <select
            id="au-group"
            className="select"
            value={group}
            onChange={(e) => {
              setGroup(e.target.value);
              setPage(0);
            }}
            style={{ maxWidth: 240 }}
          >
            {GROUPS.map((g) => (
              <option key={g.value} value={g.value}>
                {g.label}
              </option>
            ))}
          </select>
        </Field>
        <Async q={q}>
          {(d) =>
            d.items.length === 0 ? (
              <Empty icon={<History size={26} />} title="Hali amallar yo‘q" />
            ) : (
              <>
                <div className="table-wrap">
                  <table className="table table-responsive">
                    <thead>
                      <tr>
                        <th>Vaqt</th>
                        <th>Amal</th>
                        <th>Kim</th>
                        <th>Tafsilot</th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.items.map((r) => (
                        <tr key={r.id}>
                          <td data-label="Vaqt" className="small num">
                            {fmtDateTime(r.createdAt)}
                          </td>
                          <td data-label="Amal">{r.label}</td>
                          <td data-label="Kim">{r.actorName ?? (r.action === 'auth.login_failed' ? 'noma’lum' : 'tizim')}</td>
                          <td data-label="Tafsilot" className="small muted">
                            {metaText(r) || '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="row-between">
                  <span className="small muted">Jami: {d.total}</span>
                  <div className="row" style={{ gap: 6 }}>
                    <Button size="sm" className="btn-icon" aria-label="Oldingi sahifa" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
                      <ChevronLeft size={16} />
                    </Button>
                    <Button size="sm" className="btn-icon" aria-label="Keyingi sahifa" disabled={(page + 1) * PAGE >= d.total} onClick={() => setPage((p) => p + 1)}>
                      <ChevronRight size={16} />
                    </Button>
                  </div>
                </div>
              </>
            )
          }
        </Async>
      </section>
    </>
  );
}
