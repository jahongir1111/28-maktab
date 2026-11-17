import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CheckCircle2, Inbox, Undo2 } from 'lucide-react';
import { SubmissionView } from '../../components/Homework';
import { Async, Button, Empty, Field, PageHeader, errorText } from '../../components/ui';
import { api } from '../../lib/api';
import { classLabel, fmtDate, SUBMISSION_BADGE, SUBMISSION_LABEL } from '../../lib/format';
import { useToast } from '../../lib/toast';

/** All students of the class for one homework: who answered, and review with grade and feedback. */
export default function TeacherReview() {
  const { id = '' } = useParams();
  const q = useQuery({ queryKey: ['roster', id], queryFn: () => api.get(`/api/homework/${id}/submissions`) });
  const [selected, setSelected] = useState(null);
  useEffect(() => {
    // Open the first answer waiting for review.
    if (!selected && q.data) setSelected(q.data.items.find((i) => i.submission?.status === 'submitted')?.submission?.id ?? q.data.items.find((i) => i.submission)?.submission?.id ?? null);
  }, [q.data, selected]);
  const current = q.data?.items.find((i) => i.submission?.id === selected);

  return (
    <>
      <div>
        <Link to="/app/homework" className="btn btn-ghost btn-sm">
          <ArrowLeft size={16} /> Uy vazifalari
        </Link>
      </div>
      <PageHeader
        eyebrow={q.data ? `${classLabel(q.data.homework)} · ${q.data.homework.subjectName}` : 'Javoblar'}
        title={q.data?.homework.title ?? '…'}
        subtitle={
          q.data
            ? `Muddat: ${fmtDate(q.data.homework.dueDate)} · topshirdi ${q.data.items.filter((i) => i.submission).length}/${q.data.summary.students} · tekshirildi ${q.data.summary.reviewed} · qaytarildi ${q.data.summary.returned}`
            : undefined
        }
      />
      <Async q={q}>
        {(d) =>
          d.items.length === 0 ? (
            <section className="card">
              <Empty icon={<Inbox size={26} />} title="Sinfda o‘quvchilar yo‘q" />
            </section>
          ) : (
            <div className="review-layout enter">
              <section className="card stack" aria-label="O‘quvchilar">
                <div className="roster">
                  {d.items.map((i) =>
                    i.submission ? (
                      <button key={i.student.id} type="button" className="roster-row" aria-current={i.submission.id === selected} onClick={() => setSelected(i.submission.id)}>
                        <span className="name">{i.student.fullName}</span>
                        {i.submission.gradeValue && <span className="badge">{i.submission.gradeValue}</span>}
                        <span className={`badge ${SUBMISSION_BADGE[i.submission.status]}`}>{SUBMISSION_LABEL[i.submission.status]}</span>
                      </button>
                    ) : (
                      <div key={i.student.id} className="roster-row" style={{ opacity: 0.75 }}>
                        <span className="name">{i.student.fullName}</span>
                        <span className="badge">Topshirmagan</span>
                      </div>
                    ),
                  )}
                </div>
              </section>
              <section className="card stack">
                {current?.submission ? (
                  <>
                    <div className="card-head">
                      <h2>{current.student.fullName}</h2>
                    </div>
                    <SubmissionView s={current.submission} />
                    <ReviewForm key={`${current.submission.id}-${current.submission.version}-${current.submission.status}`} s={current.submission} homeworkId={id} />
                  </>
                ) : (
                  <Empty icon={<Inbox size={26} />} title="Hali javob kelmagan" text="O‘quvchilar topshirganda shu yerda ko‘rinadi va sizga bildirishnoma keladi." />
                )}
              </section>
            </div>
          )
        }
      </Async>
    </>
  );
}

function ReviewForm({ s, homeworkId }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [value, setValue] = useState(s.gradeValue);
  const [feedback, setFeedback] = useState(s.feedback ?? '');
  const m = useMutation({
    mutationFn: (action) => api.post(`/api/submissions/${s.id}/review`, { action, value: action === 'review' ? value : null, feedback: feedback.trim() || null }),
    onSuccess: (_d, action) => {
      void qc.invalidateQueries({ queryKey: ['roster', homeworkId] });
      void qc.invalidateQueries({ queryKey: ['pending-reviews'] });
      toast(action === 'return' ? 'Qaytarildi — o‘quvchi va ota-onasiga xabar yuborildi' : 'Saqlandi — o‘quvchi va ota-onasiga xabar yuborildi');
    },
  });
  return (
    <div className="form-grid" style={{ borderTop: '1px solid var(--line)', paddingTop: 14 }}>
      {m.error && (
        <div className="alert alert-error" role="alert">
          {errorText(m.error)}
        </div>
      )}
      <Field label="Baho" htmlFor="rv-grade">
        <div className="seg" id="rv-grade" role="group" aria-label="Baho">
          {[5, 4, 3, 2, 1].map((v) => (
            <button key={v} type="button" data-tone={v} aria-pressed={value === v} onClick={() => setValue(value === v ? null : v)}>
              {v}
            </button>
          ))}
        </div>
      </Field>
      <Field label="Izoh (o‘quvchi va ota-onasiga ko‘rinadi)" htmlFor="rv-fb" hint="Qaytarishda izoh majburiy">
        <textarea id="rv-fb" className="textarea" value={feedback} onChange={(e) => setFeedback(e.target.value)} maxLength={2000} />
      </Field>
      <div className="row" style={{ gap: 8 }}>
        <Button variant="primary" icon={<CheckCircle2 size={16} />} loading={m.isPending && m.variables === 'review'} onClick={() => m.mutate('review')}>
          {s.status === 'reviewed' ? 'Yangilash' : 'Tekshirildi'}
        </Button>
        {s.status !== 'returned' && (
          <Button icon={<Undo2 size={16} />} disabled={feedback.trim().length < 3} loading={m.isPending && m.variables === 'return'} onClick={() => m.mutate('return')}>
            Qayta ishlashga qaytarish
          </Button>
        )}
      </div>
    </div>
  );
}
