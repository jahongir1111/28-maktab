import { useState } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { FileDown } from 'lucide-react';
import { api, qs } from '../lib/api';
import { fmtDate, fmtNum, fmtPct, todayIso } from '../lib/format';

import { Async, Empty, Field, Skeleton } from './ui';

/** Current school year (1 September → today), like the server default. */
export function schoolYear() {
  const today = todayIso();
  const [y, m] = today.split('-').map(Number);
  return { from: `${m >= 9 ? y : y - 1}-09-01`, to: today };
}

export function PeriodPicker({ value, onChange }) {
  return (
    <div className="row" style={{ gap: 12 }}>
      <Field label="Boshlanish" htmlFor="rp-from">
        <input id="rp-from" className="input" type="date" value={value.from} max={value.to} onChange={(e) => e.target.value && onChange({ ...value, from: e.target.value })} />
      </Field>
      <Field label="Tugash" htmlFor="rp-to">
        <input id="rp-to" className="input" type="date" value={value.to} min={value.from} max={todayIso()} onChange={(e) => e.target.value && onChange({ ...value, to: e.target.value })} />
      </Field>
    </div>
  );
}

export const periodQs = (p, pdf = false) => qs({ from: p.from, to: p.to, format: pdf ? 'pdf' : undefined });

export function PdfLink({ href, label = 'PDF' }) {
  return (
    <a className="btn btn-sm" href={href} target="_blank" rel="noopener">
      <FileDown size={16} aria-hidden /> {label}
    </a>
  );
}

export function StudentsTable({ rows }) {
  if (rows.length === 0) return <Empty title="O‘quvchilar yo‘q" />;
  return (
    <div className="table-wrap">
      <table className="table table-responsive">
        <thead>
          <tr>
            <th>O‘quvchi</th>
            <th>O‘rtacha</th>
            <th>Baholar</th>
            <th>Davomat</th>
            <th>Kelmadi</th>
            <th>Vazifalar</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((s) => (
            <tr key={s.id}>
              <td data-label="O‘quvchi">{s.fullName}</td>
              <td data-label="O‘rtacha" className="num">
                <strong style={{ color: s.average !== null && s.average < 3.5 ? 'var(--danger)' : undefined }}>{fmtNum(s.average)}</strong>
              </td>
              <td data-label="Baholar" className="num">
                {s.gradesCount}
              </td>
              <td data-label="Davomat" className="num">
                {fmtPct(s.attendanceRate)}
              </td>
              <td data-label="Kelmadi" className="num">
                {s.absent}
              </td>
              <td data-label="Vazifalar" className="num">
                {s.homeworkSubmitted} / {s.homeworkTotal}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Kpis({ items }) {
  return (
    <div className="totals">
      {items.map((k) => (
        <div key={k.label} className="total">
          <span className="tiny muted">{k.label}</span>
          <b className="num">{k.value}</b>
        </div>
      ))}
    </div>
  );
}

/** A student's report card (student, linked parent, class teachers, admins) with its PDF. */
export function StudentReportCard({ studentId }) {
  const [period, setPeriod] = useState(schoolYear);
  const q = useQuery({ queryKey: ['report', 'student', studentId, period], queryFn: () => api.get(`/api/reports/student/${studentId}${periodQs(period)}`) });
  return (
    <section className="card stack">
      <div className="card-head">
        <h2>Hisobot</h2>
        <PdfLink href={`/api/reports/student/${studentId}${periodQs(period, true)}`} label="PDF hisobot" />
      </div>
      <PeriodPicker value={period} onChange={setPeriod} />
      <Async q={q} skeleton={<Skeleton h={180} />}>
        {(r) => (
          <>
            {period.from && r.period.from > period.from && (
              // Students and parents: the server shortened the period to what they may see.
              <div className="alert alert-gold small" role="status">
                Hisobot {fmtDate(r.period.from)} dan boshlab: bepul — oxirgi 3 kun, Premium bilan — 3 oy. <Link to="/app/premium">Premium</Link>
              </div>
            )}
            <Kpis
              items={[
                { label: 'Umumiy o‘rtacha', value: fmtNum(r.overallAverage) },
                { label: 'Davomat', value: fmtPct(r.attendance.rate) },
                { label: 'Kelmadi', value: String(r.attendance.absent) },
                { label: 'Vazifalar', value: `${r.homework.submitted} / ${r.homework.assigned}` },
                { label: 'Topshirilmagan', value: String(r.homework.missing) },
              ]}
            />
            {r.subjects.length === 0 ? (
              <p className="small muted">
                {fmtDate(r.period.from)} — {fmtDate(r.period.to)} oralig‘ida baholar yo‘q.
              </p>
            ) : (
              <div className="table-wrap">
                <table className="table table-responsive">
                  <thead>
                    <tr>
                      <th>Fan</th>
                      <th>O‘rtacha</th>
                      <th>Baholar soni</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.subjects.map((s) => (
                      <tr key={s.subject}>
                        <td data-label="Fan">{s.subject}</td>
                        <td data-label="O‘rtacha" className="num">
                          <strong>{fmtNum(s.average)}</strong>
                        </td>
                        <td data-label="Baholar soni" className="num">
                          {s.count}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {r.certificates.length > 0 && (
              <p className="small">
                <strong>Tasdiqlangan sertifikatlar:</strong> {r.certificates.map((c) => c.title).join(', ')}
              </p>
            )}
          </>
        )}
      </Async>
    </section>
  );
}
