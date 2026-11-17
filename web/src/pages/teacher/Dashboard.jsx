import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, BookOpen, CalendarDays, ClipboardList, Inbox, NotebookPen } from 'lucide-react';
import { Crest } from '../../components/Crest';
import { Async, Empty, PageHeader } from '../../components/ui';
import { WelcomeHero } from '../../components/WelcomeHero';
import { useTeacherTimetable } from '../../components/Timetable';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { classLabel, daysUntil, dueLabel, schoolWeekday } from '../../lib/format';
import { useMyAssignments } from '../../lib/queries';

export default function TeacherDashboard() {
  const { user } = useAuth();
  const wd = schoolWeekday();
  const sched = useQuery({ queryKey: ['teacher-schedule'], queryFn: () => api.get('/api/teacher/schedule').then((r) => r.items) });
  const mine = useMyAssignments();
  const hw = useQuery({ queryKey: ['teacher-homework'], queryFn: () => api.get('/api/teacher/homework').then((r) => r.items) });
  const tt = useTeacherTimetable(user?.id);
  const pending = useQuery({ queryKey: ['pending-reviews'], queryFn: () => api.get('/api/teacher/pending-reviews').then((r) => r.items) });

  return (
    <>
      <PageHeader eyebrow="O‘qituvchi" title="Bosh sahifa" />
      <WelcomeHero
        name={user?.fullName}
        text="Bugungi darslar, sinflaringiz va bergan vazifalaringiz bir joyda."
        chips={[
          ...(sched.data ? [{ icon: <CalendarDays size={15} />, text: `Bugun ${sched.data.filter((l) => l.weekday === wd).length} ta dars` }] : []),
          ...(mine.data ? [{ icon: <BookOpen size={15} />, text: `${mine.data.length} ta sinf-fan` }] : []),
          ...(hw.data ? [{ icon: <NotebookPen size={15} />, text: `${hw.data.filter((h) => daysUntil(h.dueDate) >= 0 && daysUntil(h.dueDate) <= 3).length} ta vazifa muddati yaqin` }] : []),
        ]}
        actions={
          <>
            <Link to="/app/journal" className="btn btn-gold btn-sm">
              <ClipboardList size={16} aria-hidden /> Jurnalni ochish
            </Link>
            <Link to="/app/homework" className="btn btn-glass btn-sm">
              <NotebookPen size={16} aria-hidden /> Vazifa berish
            </Link>
          </>
        }
        art={<Crest size={118} />}
      />

      <div className="grid-2 enter enter-2" style={{ alignItems: 'start' }}>
        <section className="card">
          <div className="card-head">
            <h2>Bugungi darslar</h2>
          </div>
          <Async q={tt}>
            {(t) => {
              const today = t.days.find((d) => d.weekday === wd)?.lessons ?? [];
              return today.length === 0 ? (
                <p className="muted small">Bugun darslaringiz yo‘q.</p>
              ) : (
                <ol className="lesson-list">
                  {today.map((l) => (
                    <li key={l.id} className="lesson">
                      <span className="lesson-num">{l.lessonNumber}</span>
                      <div className="lesson-body">
                        <strong>
                          {classLabel(l)} — {l.subjectName}
                        </strong>
                        <span className="tiny muted">
                          {l.startsAt ? `${l.startsAt}–${l.endsAt}` : ''}
                          {l.room ? `${l.startsAt ? ' · ' : ''}${l.room}-xona` : ''}
                        </span>
                      </div>
                    </li>
                  ))}
                </ol>
              );
            }}
          </Async>
        </section>
        <section className="card">
          <div className="card-head">
            <h2>Sinflarim</h2>
          </div>
          <Async q={mine}>
            {(items) =>
              items.length === 0 ? (
                <Empty title="Hali biriktirilmagan" text="Ma’muriyat sizga sinf va fan biriktirgach, ular shu yerda chiqadi." />
              ) : (
                <ul className="lesson-list">
                  {items.map((a) => (
                    <li key={a.id}>
                      <Link to={`/app/journal?a=${a.id}`} className="lesson" style={{ textDecoration: 'none', color: 'inherit' }}>
                        <span className="lesson-num" style={{ width: 'auto', padding: '0 10px' }}>
                          {classLabel(a)}
                        </span>
                        <strong style={{ flex: 1 }}>{a.subjectName}</strong>
                        <ArrowRight size={16} aria-hidden />
                      </Link>
                    </li>
                  ))}
                </ul>
              )
            }
          </Async>
        </section>
      </div>

      {(pending.data?.length ?? 0) > 0 && (
        <section className="card enter enter-3">
          <div className="card-head">
            <h2>Tekshirilmagan javoblar</h2>
            <span className="badge badge-gold">{pending.data.reduce((a, p) => a + Number(p.waiting), 0)}</span>
          </div>
          <ul className="lesson-list">
            {pending.data.slice(0, 6).map((p) => (
              <li key={p.homeworkId}>
                <Link to={`/app/homework/${p.homeworkId}`} className="lesson" style={{ textDecoration: 'none', color: 'inherit' }}>
                  <Inbox size={18} aria-hidden />
                  <strong style={{ flex: 1 }}>
                    {p.className} · {p.subjectName}: {p.title}
                  </strong>
                  <span className="badge badge-gold">{p.waiting}</span>
                  <ArrowRight size={16} aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card enter enter-3">
        <div className="card-head">
          <h2>Yaqin muddatli vazifalar</h2>
          <Link to="/app/homework" className="small">
            Hammasi
          </Link>
        </div>
        <Async q={hw}>
          {(items) => {
            const upcoming = items.filter((h) => dueLabel(h.dueDate).tone !== 'badge-red').slice(0, 5);
            return upcoming.length === 0 ? (
              <p className="muted small">Muddati kelmagan vazifalar yo‘q.</p>
            ) : (
              <div>
                {upcoming.map((h) => (
                  <div key={h.id} className="hw-item">
                    <div className="row-between">
                      <strong>
                        {h.className} · {h.subjectName}: {h.title}
                      </strong>
                      <span className={`badge ${dueLabel(h.dueDate).tone}`}>{dueLabel(h.dueDate).text}</span>
                    </div>
                  </div>
                ))}
              </div>
            );
          }}
        </Async>
      </section>
    </>
  );
}
