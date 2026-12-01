import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { ArrowLeft, Sparkles } from 'lucide-react';
import { CertificateList } from '../../components/Certificates';
import { ParentLocation } from '../../components/Location';
import { ChildHomework } from '../../components/Homework';
import { StudentReportCard } from '../../components/Reports';
import { TopicsBrowser } from '../../components/Topics';
import { Async, PageHeader, Skeleton, Tabs } from '../../components/ui';
import { ChildExams } from '../Exams';
import { ChildLessons } from '../Lessons';
import { AttendanceView, GradesView, HistoryPeriod, OverviewSummary, ScheduleView } from '../../components/StudentViews';
import { useStudentOverview } from '../../lib/queries';

/** Everything about one verified child; the server re-checks the parent–child link on every request. */
export default function ParentChild() {
  const { id = '' } = useParams();
  // A notification (the homeroom teacher's HA / YO‘Q, a silent phone, a pause) opens the «Joylashuv» tab directly.
  const [params] = useSearchParams();
  const [tab, setTab] = useState(params.get('tab') === 'location' ? 'location' : 'overview');
  const [period, setPeriod] = useState(null);
  const q = useStudentOverview(id, tab === 'grades' || tab === 'attendance' ? period : null);
  const periodPicker = (o) => <HistoryPeriod o={o} onChange={setPeriod} />;
  return (
    <>
      <div>
        <Link to="/app" className="btn btn-ghost btn-sm">
          <ArrowLeft size={16} /> Farzandlarim
        </Link>
      </div>
      <PageHeader
        eyebrow={q.data?.profile.className ? `${q.data.profile.className} sinf` : 'Farzand'}
        title={q.data?.profile.fullName ?? '…'}
        actions={
          <Link
            className="btn btn-gold"
            to={`/app/assistant?${new URLSearchParams({
              ask: 'Farzandimning oxirgi natijalarini sodda tilda tushuntirib bering: qaysi fanlarda yaxshi, qayerda yordam kerak, davomat qanday va uyda qanday yordam bera olaman?',
              data: '1',
              child: id,
            }).toString()}`}
          >
            <Sparkles size={16} aria-hidden /> Ziyo natijalarni tushuntirsin
          </Link>
        }
      />
      <Tabs
        label="Bo‘limlar"
        value={tab}
        onChange={setTab}
        items={[
          { value: 'overview', label: 'Umumiy' },
          { value: 'schedule', label: 'Jadval' },
          { value: 'homework', label: 'Vazifalar' },
          { value: 'grades', label: 'Baholar' },
          { value: 'attendance', label: 'Davomat' },
          { value: 'exams', label: 'Testlar' },
          { value: 'lessons', label: 'Onlayn darslar' },
          { value: 'topics', label: 'Mavzular' },
          { value: 'certificates', label: 'Sertifikatlar' },
          { value: 'report', label: 'Hisobot' },
          { value: 'location', label: 'Joylashuv' },
        ]}
      />
      <div className="enter stack" key={tab}>
        {tab === 'homework' ? (
          <section className="card stack">
            <p className="small muted">Vazifani bosing: topshirilgan javob, o‘qituvchi bahosi va izohi ko‘rinadi.</p>
            <ChildHomework studentId={id} />
          </section>
        ) : tab === 'exams' ? (
          <section className="card">
            <ChildExams studentId={id} />
          </section>
        ) : tab === 'lessons' ? (
          <section className="card">
            <ChildLessons studentId={id} />
          </section>
        ) : tab === 'topics' ? (
          <TopicsBrowser studentId={id} />
        ) : tab === 'certificates' ? (
          <CertificateList ownerId={id} who={q.data?.profile.fullName} />
        ) : tab === 'report' ? (
          <StudentReportCard studentId={id} />
        ) : tab === 'location' ? (
          <ParentLocation studentId={id} childName={q.data?.profile.fullName} />
        ) : (
          <Async
            q={q}
            skeleton={
              <div className="grid-2">
                <Skeleton h={220} />
                <Skeleton h={220} />
              </div>
            }
          >
            {(o) =>
              tab === 'overview' ? (
                <OverviewSummary o={o} />
              ) : tab === 'schedule' ? (
                <ScheduleView o={o} />
              ) : tab === 'grades' ? (
                <GradesView o={o} period={periodPicker(o)} />
              ) : (
                <AttendanceView o={o} period={periodPicker(o)} />
              )
            }
          </Async>
        )}
      </div>
    </>
  );
}
