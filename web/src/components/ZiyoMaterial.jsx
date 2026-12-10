import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { CheckCircle2, ClipboardCopy, NotebookPen, Sparkles } from 'lucide-react';
import { Button, Field, Modal, errorText } from './ui';
import { api } from '../lib/api';
import { useMyAssignments } from '../lib/queries';
import { useToast } from '../lib/toast';
import { classLabel } from '../lib/format';
import { SpeakButton } from './SpeakButton';

const LETTERS = ['A', 'B', 'C', 'D'];

/**
 * Ziyo for teachers: a draft test or assignment for one of the teacher's classes. The draft is
 * shown with the answer key (for the teacher only); «Vazifa sifatida berish» opens the homework
 * form with the students' text — without the answers — for the teacher to check and send.
 */
export function ZiyoMaterialModal({ onClose, onUse }) {
  const toast = useToast();
  const mine = useMyAssignments();
  const [f, setF] = useState({ assignmentId: '', topicId: '', topicText: '', kind: 'test', count: 5, difficulty: 'medium' });
  const assignment = mine.data?.find((a) => a.id === f.assignmentId);
  const topics = useQuery({
    queryKey: ['topics', assignment?.subjectId, assignment?.gradeLevel],
    queryFn: () => api.get(`/api/topics?subjectId=${assignment.subjectId}&gradeLevel=${assignment.gradeLevel}`).then((r) => r.items),
    enabled: Boolean(assignment),
  });
  const [text, setText] = useState('');
  const gen = useMutation({
    mutationFn: () =>
      api.post('/api/ai/teacher/material', {
        assignmentId: f.assignmentId,
        topicId: f.topicId || null,
        topicText: f.topicId ? null : f.topicText.trim() || null,
        kind: f.kind,
        count: Number(f.count),
        difficulty: f.difficulty,
      }),
    onSuccess: (d) => setText(d.studentText),
  });
  const d = gen.data;
  const copy = () =>
    navigator.clipboard?.writeText(d?.kind === 'test' ? `${text}\n\nJavoblar: ${d.answerKey}` : text).then(
      () => toast('Nusxa olindi'),
      () => toast('Nusxa olib bo‘lmadi', 'error'),
    );

  return (
    <Modal
      wide
      title="Ziyo bilan test yoki topshiriq tayyorlash"
      onClose={onClose}
      footer={
        d ? (
          <>
            <Button icon={<ClipboardCopy size={16} aria-hidden />} onClick={copy}>
              Nusxa olish
            </Button>
            <Button
              variant="primary"
              icon={<NotebookPen size={16} aria-hidden />}
              disabled={!text.trim()}
              onClick={() => onUse({ assignmentId: f.assignmentId, topicId: f.topicId, title: d.title, description: text.trim() })}
            >
              Vazifa sifatida berish
            </Button>
          </>
        ) : (
          <>
            <Button onClick={onClose}>Bekor qilish</Button>
            <Button variant="primary" type="submit" form="ziyo-form" icon={<Sparkles size={16} aria-hidden />} loading={gen.isPending} disabled={!f.assignmentId}>
              Tayyorlash
            </Button>
          </>
        )
      }
    >
      {!d ? (
        <form
          id="ziyo-form"
          className="form-grid"
          onSubmit={(e) => {
            e.preventDefault();
            if (f.assignmentId) gen.mutate();
          }}
        >
          <p className="small muted" style={{ margin: 0 }}>
            Ziyo’ga faqat fan, sinf darajasi va mavzu yuboriladi — o‘quvchilar ismi va baholari yuborilmaydi. Natija — qoralama: tekshirib, tahrirlab, keyin berasiz.
          </p>
          <Field label="Sinf va fan" htmlFor="zm-a">
            <select id="zm-a" className="select" value={f.assignmentId} onChange={(e) => setF({ ...f, assignmentId: e.target.value, topicId: '' })}>
              <option value="">Tanlang…</option>
              {mine.data?.map((a) => (
                <option key={a.id} value={a.id}>
                  {classLabel(a)} — {a.subjectName}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Mavzu" htmlFor="zm-topic" hint={assignment && topics.data?.length === 0 ? 'Rejada mavzu yo‘q — pastga mavzuni yozing.' : undefined}>
            <select id="zm-topic" className="select" value={f.topicId} onChange={(e) => setF({ ...f, topicId: e.target.value })} disabled={!assignment || !topics.data?.length}>
              <option value="">Rejadan tanlanmagan</option>
              {topics.data?.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.position}. {t.title}
                </option>
              ))}
            </select>
          </Field>
          {!f.topicId && (
            <Field label="Yoki mavzuni yozing" htmlFor="zm-tt">
              <input id="zm-tt" className="input" value={f.topicText} onChange={(e) => setF({ ...f, topicText: e.target.value })} maxLength={300} placeholder="Masalan: Kasrlarni qo‘shish" />
            </Field>
          )}
          <div className="row" style={{ alignItems: 'flex-end' }}>
            <Field label="Turi" htmlFor="zm-kind">
              <select id="zm-kind" className="select" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>
                <option value="test">Test (4 variantli)</option>
                <option value="assignment">Topshiriqlar</option>
              </select>
            </Field>
            <Field label="Soni" htmlFor="zm-n">
              <input id="zm-n" className="input num" type="number" min={1} max={20} value={f.count} onChange={(e) => setF({ ...f, count: e.target.value })} style={{ maxWidth: 110 }} />
            </Field>
            <Field label="Qiyinligi" htmlFor="zm-d">
              <select id="zm-d" className="select" value={f.difficulty} onChange={(e) => setF({ ...f, difficulty: e.target.value })}>
                <option value="easy">Oson</option>
                <option value="medium">O‘rtacha</option>
                <option value="hard">Qiyin</option>
              </select>
            </Field>
          </div>
          {gen.isPending && <p className="small muted">Ziyo tayyorlamoqda — bu 10–60 soniya olishi mumkin…</p>}
          {gen.error && (
            <div className="alert alert-error" role="alert">
              {errorText(gen.error)}
            </div>
          )}
        </form>
      ) : (
        <div className="stack">
          <div className="speak-title">
            <h3 style={{ margin: 0 }}>{d.title}</h3>
            <SpeakButton id="ziyo-material" text={text} ready={!gen.isPending && Boolean(text.trim())} />
          </div>
          {d.kind === 'test' && (
            <>
              <ol className="ziyo-test">
                {d.questions.map((q) => (
                  <li key={q.question}>
                    <p>{q.question}</p>
                    <ul>
                      {q.options.map((o, j) => (
                        <li key={o} data-correct={j === q.answer || undefined}>
                          {LETTERS[j]}) {o} {j === q.answer && <CheckCircle2 size={14} aria-label="to‘g‘ri javob" />}
                        </li>
                      ))}
                    </ul>
                    {q.explanation && <p className="tiny muted">{q.explanation}</p>}
                  </li>
                ))}
              </ol>
              <p className="small">
                <strong>Javoblar kaliti (faqat sizga):</strong> {d.answerKey}
              </p>
            </>
          )}
          <Field label="O‘quvchilar ko‘radigan matn (tahrirlashingiz mumkin)" htmlFor="zm-text" hint={d.kind === 'test' ? 'Javoblar bu matnga kirmaydi.' : undefined}>
            <textarea id="zm-text" className="textarea" rows={10} value={text} onChange={(e) => setText(e.target.value)} maxLength={4000} />
          </Field>
          <div>
            <Button size="sm" variant="ghost" onClick={() => gen.reset()}>
              Boshqa variant tayyorlash
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
