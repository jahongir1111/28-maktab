import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BarChart3 } from 'lucide-react';
import { Kpis, PdfLink, PeriodPicker, periodQs, schoolYear, StudentsTable } from '../../components/Reports';
import { Async, Button, Empty, PageHeader } from '../../components/ui';
import { api } from '../../lib/api';
import { fmtNum, fmtPct } from '../../lib/format';

/** School summary and per-class reports — computed from real grades, attendance and homework only. */
export default function AdminReports() {
  const [period, setPeriod] = useState(schoolYear);
  const [classId, setClassId] = useState(null);
  const school = useQuery({ queryKey: ['report', 'school', period], queryFn: () => api.get(`/api/reports/school${periodQs(period)}`) });
  return (
    <>
      <PageHeader eyebrow="Ma’muriyat" title="Hisobotlar" subtitle="Baholar, davomat va uy vazifalari bo‘yicha haqiqiy ko‘rsatkichlar. Ma’lumot bo‘lmasa — «—»." />
      <section className="card stack enter enter-1">
        <div className="card-head">
          <h2>Maktab bo‘yicha</h2>
          <PdfLink href={`/api/reports/school${periodQs(period, true)}`} />
        </div>
        <PeriodPicker value={period} onChange={setPeriod} />
        <Async q={school}>
          {(r) =>
            r.classes.length === 0 ? (
              <Empty icon={<BarChart3 size={26} />} title="Sinflar hali kiritilmagan" />
            ) : (
              <div className="table-wrap">
                <table className="table table-responsive">
                  <thead>
                    <tr>
                      <th>Sinf</th>
                      <th>O‘quvchilar</th>
                      <th>O‘rtacha baho</th>
                      <th>Davomat</th>
                      <th>Vazifalar bajarilishi</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {r.classes.map((c) => (
                      <tr key={c.classId}>
                        <td data-label="Sinf">
                          <strong>{c.className}</strong>
                        </td>
                        <td data-label="O‘quvchilar" className="num">
                          {c.students}
                        </td>
                        <td data-label="O‘rtacha baho" className="num">
                          {fmtNum(c.average)}
                        </td>
                        <td data-label="Davomat" className="num">
                          {fmtPct(c.attendanceRate)}
                        </td>
                        <td data-label="Vazifalar bajarilishi" className="num">
                          {fmtPct(c.homeworkRate)}
                        </td>
                        <td data-label="" className="cell-actions">
                          <Button size="sm" variant={classId === c.classId ? 'primary' : 'ghost'} onClick={() => setClassId(c.classId)}>
                            Batafsil
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          }
        </Async>
      </section>
      {classId && <ClassReportCard classId={classId} period={period} />}
    </>
  );
}

export function ClassReportCard({ classId, period }) {
  const q = useQuery({ queryKey: ['report', 'class', classId, period], queryFn: () => api.get(`/api/reports/class/${classId}${periodQs(period)}`) });
  return (
    <section className="card stack enter">
      <Async q={q}>
        {(r) => (
          <>
            <div className="card-head">
              <h2>{r.class.name} sinf</h2>
              <PdfLink href={`/api/reports/class/${classId}${periodQs(period, true)}`} />
            </div>
            <Kpis
              items={[
                { label: 'O‘quvchilar', value: String(r.summary.students) },
                { label: 'O‘rtacha baho', value: fmtNum(r.summary.average) },
                { label: 'Davomat', value: fmtPct(r.summary.attendanceRate) },
                { label: 'Vazifalar', value: fmtPct(r.summary.homeworkRate) },
              ]}
            />
            {r.subjects.length > 0 && (
              <div className="table-wrap">
                <table className="table table-responsive">
                  <thead>
                    <tr>
                      <th>Fan</th>
                      <th>O‘qituvchi</th>
                      <th>O‘rtacha</th>
                      <th>Baholar</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.subjects.map((s) => (
                      <tr key={`${s.subjectName}-${s.teacherName}`}>
                        <td data-label="Fan">{s.subjectName}</td>
                        <td data-label="O‘qituvchi">{s.teacherName}</td>
                        <td data-label="O‘rtacha" className="num">
                          {fmtNum(s.average)}
                        </td>
                        <td data-label="Baholar" className="num">
                          {s.gradesCount}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <h3 style={{ fontSize: 17 }}>O‘quvchilar</h3>
            <StudentsTable rows={r.students} />
          </>
        )}
      </Async>
    </section>
  );
}
