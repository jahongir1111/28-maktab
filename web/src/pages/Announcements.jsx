import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Globe2, Megaphone, Send } from 'lucide-react';
import { Async, Button, Empty, Field, PageHeader, errorText } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fmtDateTime } from '../lib/format';
import { useAnnouncements, useClasses, useMyAssignments } from '../lib/queries';
import { useToast } from '../lib/toast';

const AUD_LABEL = { all: 'Hammaga', students: 'O‘quvchilarga', parents: 'Ota-onalarga', teachers: 'O‘qituvchilarga', class: 'Sinfga' };

export default function Announcements() {
  const { user } = useAuth();
  const list = useAnnouncements();
  const canPost = user?.role === 'admin' || user?.role === 'teacher';
  return (
    <>
      <PageHeader eyebrow="Maktab" title="E’lonlar" />
      <div className={canPost ? 'grid-2' : 'stack'} style={{ alignItems: 'start' }}>
        {canPost && <Compose />}
        <section className="card enter enter-1">
          <div className="card-head">
            <h2>So‘nggi e’lonlar</h2>
          </div>
          <Async q={list}>
            {(items) =>
              items.length === 0 ? (
                <Empty icon={<Megaphone size={26} />} title="E’lonlar yo‘q" />
              ) : (
                <div>
                  {items.map((a) => (
                    <article key={a.id} className="hw-item">
                      <div className="row-between">
                        <strong style={{ fontSize: 17 }}>{a.title}</strong>
                        <span className="row" style={{ gap: 6 }}>
                          {a.isPublic && (
                            <span className="badge badge-cyan">
                              <Globe2 size={13} aria-hidden /> Saytda
                            </span>
                          )}
                          <span className="badge badge-gold">{a.audience === 'class' ? `${a.className ?? ''} sinf` : AUD_LABEL[a.audience]}</span>
                        </span>
                      </div>
                      <p>{a.body}</p>
                      <span className="tiny muted">
                        {a.authorName ?? 'Ma’muriyat'} · {fmtDateTime(a.createdAt)}
                      </span>
                    </article>
                  ))}
                </div>
              )
            }
          </Async>
        </section>
      </div>
    </>
  );
}

function Compose() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const qc = useQueryClient();
  const toast = useToast();
  // Each role asks only what it may: the administrator all classes, a teacher the classes they teach.
  const classes = useClasses(isAdmin);
  const mine = useMyAssignments(!isAdmin);
  const [f, setF] = useState({ title: '', body: '', audience: isAdmin ? 'all' : 'class', classId: '', isPublic: false });

  // Teachers may only target classes they teach.
  const classOptions = isAdmin ? (classes.data ?? []).map((c) => ({ id: c.id, name: c.name })) : [...new Map((mine.data ?? []).map((a) => [a.classId, { id: a.classId, name: a.className }])).values()];

  const m = useMutation({
    mutationFn: () =>
      api.post('/api/announcements', {
        title: f.title.trim(),
        body: f.body.trim(),
        audience: f.audience,
        classId: f.audience === 'class' ? f.classId : null,
        isPublic: isAdmin && f.audience !== 'class' && f.isPublic,
      }),
    onSuccess: (d) => {
      const published = isAdmin && f.audience !== 'class' && f.isPublic;
      setF({ ...f, title: '', body: '', isPublic: false });
      void qc.invalidateQueries({ queryKey: ['announcements'] });
      void qc.invalidateQueries({ queryKey: ['public-news'] });
      toast(`E’lon yuborildi · ${d.recipients} qabul qiluvchi${published ? ' · saytda ham chiqdi' : ''}`);
    },
  });
  const valid = f.title.trim().length >= 3 && f.body.trim().length >= 3 && (f.audience !== 'class' || f.classId);
  const submit = (e) => {
    e.preventDefault();
    if (valid) m.mutate();
  };
  return (
    <section className="card enter">
      <div className="card-head">
        <h2>Yangi e’lon</h2>
      </div>
      <form className="form-grid" onSubmit={submit}>
        {m.error && (
          <div className="alert alert-error" role="alert">
            {errorText(m.error)}
          </div>
        )}
        <div className="form-grid cols-2">
          <Field label="Kimga" htmlFor="an-aud">
            <select id="an-aud" className="select" value={f.audience} onChange={(e) => setF({ ...f, audience: e.target.value })} disabled={!isAdmin}>
              {(isAdmin ? ['all', 'students', 'parents', 'teachers', 'class'] : ['class']).map((a) => (
                <option key={a} value={a}>
                  {AUD_LABEL[a]}
                </option>
              ))}
            </select>
          </Field>
          {f.audience === 'class' && (
            <Field label="Sinf" htmlFor="an-class">
              <select id="an-class" className="select" value={f.classId} onChange={(e) => setF({ ...f, classId: e.target.value })}>
                <option value="">Tanlang…</option>
                {classOptions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Field>
          )}
        </div>
        <Field label="Sarlavha" htmlFor="an-t">
          <input id="an-t" className="input" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} maxLength={160} />
        </Field>
        <Field label="Matn" htmlFor="an-b">
          <textarea id="an-b" className="textarea" value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} maxLength={4000} />
        </Field>
        {f.audience === 'class' && <p className="tiny muted">Sinf o‘quvchilari va ularning ota-onalariga yuboriladi.</p>}
        {isAdmin && f.audience !== 'class' && (
          <label className="check">
            <input type="checkbox" checked={f.isPublic} onChange={(e) => setF({ ...f, isPublic: e.target.checked })} />
            <span>
              Saytda ham e’lon qilish
              <span className="tiny muted" style={{ display: 'block', fontWeight: 500 }}>
                Bosh sahifadagi «Yangiliklar» bo‘limida hamma uchun ochiq ko‘rinadi.
              </span>
            </span>
          </label>
        )}
        <div>
          <Button type="submit" variant="primary" icon={<Send size={16} />} loading={m.isPending} disabled={!valid}>
            Yuborish
          </Button>
        </div>
      </form>
    </section>
  );
}
