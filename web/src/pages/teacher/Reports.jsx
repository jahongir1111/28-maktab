import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BarChart3 } from 'lucide-react';
import { Kpis, PdfLink, PeriodPicker, periodQs, schoolYear, StudentsTable } from '../../components/Reports';
import { Async, Empty, Field, PageHeader } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { classLabel, fmtNum, fmtPct } from '../../lib/format';
import { useMyAssignments } from '../../lib/queries';

import { ClassReportCard } from '../admin/Reports';

/** Class + subject reports for the teacher; a homeroom teacher also gets the whole class report. */
export default function TeacherReports() {
  const { user } = useAuth();
  const mine = useMyAssignments();
  const homeroom = useQuery({ queryKey: ['homeroom', user?.id], queryFn: () => api.get('/api/teacher/homeroom').then((r) => r.items) });
  const [period, setPeriod] = useState(schoolYear);
  const [assignmentId, setAssignmentId] = useState('');
  useEffect(() => {
    if (!assignmentId && mine.data?.[0]) setAssignmentId(mine.data[0].id);
  }, [mine.data, assignmentId]);
  const report = useQuery({
    queryKey: ['report', 'assignment', assignmentId, period],
    queryFn: () => api.get(`/api/reports/assignment/${assignmentId}${periodQs(period)}`),
    enabled: Boolean(assignmentId),
  });

  return (
    <>
      <PageHeader eyebrow="O‘qituvchi" title="Hisobotlar" subtitle="Sinf va fan bo‘yicha o‘rtacha baho, davomat va vazifalar bajarilishi — faqat kiritilgan ma’lumotlardan." />
      <section className="card stack enter enter-1">
        <Async q={mine}>
          {(items) =>
            items.length === 0 ? (
              <Empty icon={<BarChart3 size={26} />} title="Sizga hali sinf/fan biriktirilmagan" />
            ) : (
              <>
                <div className="row" style={{ gap: 12, alignItems: 'flex-end' }}>
                  <Field label="Sinf va fan" htmlFor="tr-a">
                    <select id="tr-a" className="select" value={assignmentId} onChange={(e) => setAssignmentId(e.target.value)} style={{ minWidth: 200 }}>
                      {items.map((a) => (
                        <option key={a.id} value={a.id}>
                          {classLabel(a)} — {a.subjectName}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <PeriodPicker value={period} onChange={setPeriod} />
                </div>
                {assignmentId && (
                  <Async q={report}>
                    {(r) => (
                      <>
                        <div className="row-between">
                          <h2 style={{ fontSize: 19 }}>
                            {classLabel(r.assignment)} — {r.assignment.subjectName}
                          </h2>
                          <PdfLink href={`/api/reports/assignment/${assignmentId}${periodQs(period, true)}`} />
                        </div>
                        <Kpis
                          items={[
                            { label: 'O‘quvchilar', value: String(r.summary.students) },
                            { label: 'O‘rtacha baho', value: fmtNum(r.summary.average) },
                            { label: 'Baholar', value: String(r.summary.gradesCount) },
                            { label: 'Davomat', value: fmtPct(r.summary.attendanceRate) },
                            { label: 'Vazifalar', value: `${fmtPct(r.summary.homeworkRate)} (${r.summary.homeworkCount} ta)` },
                          ]}
                        />
                        <StudentsTable rows={r.students} />
                      </>
                    )}
                  </Async>
                )}
              </>
            )
          }
        </Async>
      </section>
      {homeroom.data?.map((c) => (
        <ClassReportCard key={c.id} classId={c.id} period={period} />
      ))}
    </>
  );
}
