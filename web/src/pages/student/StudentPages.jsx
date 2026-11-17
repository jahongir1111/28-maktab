import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { ArrowLeft, CalendarDays, NotebookPen, School, Sparkles } from 'lucide-react';
import { CertificateList } from '../../components/Certificates';
import { Crest } from '../../components/Crest';
import { HomeworkDetailView, StudentHomeworkList } from '../../components/Homework';
import { StudentReportCard } from '../../components/Reports';
import { TopicsBrowser } from '../../components/Topics';
import { WelcomeHero } from '../../components/WelcomeHero';
import { daysUntil, schoolWeekday } from '../../lib/format';
import { Async, PageHeader, Skeleton } from '../../components/ui';
import { AttendanceView, GradesView, HistoryPeriod, OverviewSummary, ScheduleView } from '../../components/StudentViews';
import { useAuth } from '../../lib/auth';
import { useMyOverview } from '../../lib/queries';

const Loading = () => (
  <div className="grid-2">
    <Skeleton h={220} />
    <Skeleton h={220} />
  </div>
);

export default function StudentHome() {
  const { user } = useAuth();
  const q = useMyOverview();
  return (
    <>
      <PageHeader eyebrow="O‘quvchi" title="Bosh sahifa" />
      <WelcomeHero
        name={user?.fullName}
        text="Bugungi darslar, vazifalar va natijalaringiz shu yerda."
        chips={
          q.data
            ? [
                ...(q.data.profile.className ? [{ icon: <School size={15} />, text: `${q.data.profile.className} sinf` }] : []),
                { icon: <CalendarDays size={15} />, text: `Bugun ${q.data.schedule.filter((l) => l.weekday === schoolWeekday()).length} ta dars` },
                { icon: <NotebookPen size={15} />, text: `${q.data.homework.filter((h) => daysUntil(h.dueDate) >= 0 && daysUntil(h.dueDate) <= 3).length} ta vazifa muddati yaqin` },
              ]
            : []
        }
        actions={
          <>
            <Link to="/app/homework" className="btn btn-gold btn-sm">
              <NotebookPen size={16} aria-hidden /> Vazifalarim
            </Link>
            <Link to="/app/assistant" className="btn btn-glass btn-sm">
              <Sparkles size={16} aria-hidden /> Ziyo’dan so‘rash
            </Link>
          </>
        }
        art={<Crest size={118} />}
      />
      <div className="enter enter-2">
        <Async q={q} skeleton={<Loading />}>
          {(o) => <OverviewSummary o={o} linkHomework />}
        </Async>
      </div>
    </>
  );
}

const TITLES = {
  schedule: 'Dars jadvali',
  homework: 'Uy vazifalari',
  grades: 'Baholar va hisobot',
  attendance: 'Davomat',
  topics: 'Mavzular va materiallar',
  certificates: 'Sertifikatlar',
};

export function StudentSection({ section }) {
  const { user } = useAuth();
  const [period, setPeriod] = useState(null);
  const q = useMyOverview(section === 'grades' || section === 'attendance' ? period : null);
  const subtitle =
    section === 'homework'
      ? 'Vazifani ochib, javobingizni matn, rasm yoki PDF ko‘rinishida topshiring.'
      : section === 'topics'
        ? 'Fanlar bo‘yicha mavzular va o‘qituvchilar yuklagan PDF materiallar.'
        : section === 'certificates'
          ? 'Diplom va sertifikatlaringiz. Ma’muriyat tekshirgach «tasdiqlangan» bo‘ladi.'
          : undefined;
  return (
    <>
      <PageHeader eyebrow="O‘quvchi" title={TITLES[section]} subtitle={subtitle} />
      <div className="enter enter-1 stack">
        {section === 'homework' && user ? (
          <section className="card">
            <StudentHomeworkList studentId={user.id} />
          </section>
        ) : section === 'topics' ? (
          <TopicsBrowser />
        ) : section === 'certificates' ? (
          <CertificateList />
        ) : (
          <Async q={q} skeleton={<Loading />}>
            {(o) =>
              section === 'schedule' ? (
                <ScheduleView o={o} />
              ) : section === 'grades' ? (
                <>
                  <GradesView o={o} period={<HistoryPeriod o={o} onChange={setPeriod} />} />
                  <StudentReportCard studentId={o.profile.id} />
                </>
              ) : (
                <AttendanceView o={o} period={<HistoryPeriod o={o} onChange={setPeriod} />} />
              )
            }
          </Async>
        )}
      </div>
    </>
  );
}

export function StudentHomeworkPage() {
  const { id = '' } = useParams();
  return (
    <>
      <div>
        <Link to="/app/homework" className="btn btn-ghost btn-sm">
          <ArrowLeft size={16} /> Uy vazifalari
        </Link>
      </div>
      <div className="enter">
        <HomeworkDetailView homeworkId={id} canSubmit />
      </div>
    </>
  );
}
