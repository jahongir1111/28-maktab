import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen, Download, ExternalLink, FileText, Library as LibraryIcon, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { Async, Button, Empty, Field, Modal, PageHeader, errorText } from '../components/ui';
import { api, qs } from '../lib/api';
import { fmtDate, fmtSize } from '../lib/format';
import { useAuth } from '../lib/auth';
import { useToast } from '../lib/toast';

export const LIBRARY_KIND = { book: 'Kitob', textbook: 'Darslik', guide: 'Qo‘llanma', file: 'Fayl' };
const AUDIENCE = { all: 'Hamma', students: 'O‘quvchilar va ota-onalar', teachers: 'Faqat o‘qituvchilar', class: 'Bitta sinf' };
const PAGE = 24;

/** The school library: search and filter for everyone; administrators and teachers add materials. */
export default function LibraryPage() {
  const { user } = useAuth();
  const staff = user.role === 'admin' || user.role === 'teacher';
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [grade, setGrade] = useState('');
  const [page, setPage] = useState(0);
  const [edit, setEdit] = useState(null);
  const filter = { q: search || undefined, kind: kind || undefined, subjectId: subjectId || undefined, gradeLevel: grade || undefined, limit: PAGE, offset: page * PAGE };
  const list = useQuery({ queryKey: ['library', filter], queryFn: () => api.get(`/api/library${qs(filter)}`), placeholderData: (prev) => prev });
  const subjects = useQuery({ queryKey: ['library-subjects'], queryFn: () => api.get('/api/library/subjects').then((r) => r.items) });
  const qc = useQueryClient();
  const toast = useToast();
  const del = useMutation({
    mutationFn: (id) => api.del(`/api/library/${id}`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['library'] });
      toast('Material o‘chirildi');
    },
    onError: (e) => toast(errorText(e), 'error'),
  });

  return (
    <>
      <PageHeader
        eyebrow="Kutubxona"
        title="Elektron kutubxona"
        subtitle="Kitoblar, darsliklar, qo‘llanmalar va fayllar. Har bir material faqat ruxsat etilgan o‘quvchi, ota-ona yoki o‘qituvchiga ko‘rinadi."
        actions={
          staff && (
            <Button variant="primary" icon={<Plus size={18} />} onClick={() => setEdit('new')}>
              Material qo‘shish
            </Button>
          )
        }
      />
      <section className="card enter enter-1 stack">
        <form
          className="library-filters"
          onSubmit={(e) => {
            e.preventDefault();
            setPage(0);
            setSearch(q.trim());
          }}
        >
          <div className="search-input">
            <Search size={16} aria-hidden />
            <input className="input" type="search" placeholder="Nomi, muallifi yoki tavsifi bo‘yicha qidirish" aria-label="Qidirish" value={q} onChange={(e) => setQ(e.target.value)} maxLength={100} />
          </div>
          <select
            className="select"
            aria-label="Turi"
            value={kind}
            onChange={(e) => {
              setKind(e.target.value);
              setPage(0);
            }}
          >
            <option value="">Barcha turlar</option>
            {Object.entries(LIBRARY_KIND).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <select
            className="select"
            aria-label="Fan"
            value={subjectId}
            onChange={(e) => {
              setSubjectId(e.target.value);
              setPage(0);
            }}
          >
            <option value="">Barcha fanlar</option>
            {(subjects.data ?? []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <select
            className="select"
            aria-label="Sinf darajasi"
            value={grade}
            onChange={(e) => {
              setGrade(e.target.value);
              setPage(0);
            }}
          >
            <option value="">Barcha sinflar</option>
            {Array.from({ length: 11 }, (_, i) => (
              <option key={i + 1} value={i + 1}>
                {i + 1}-sinf
              </option>
            ))}
          </select>
          <Button type="submit" icon={<Search size={16} />}>
            Qidirish
          </Button>
        </form>
        <Async q={list}>
          {(d) =>
            d.items.length === 0 ? (
              <Empty
                icon={<LibraryIcon size={26} />}
                title={search || kind || subjectId || grade ? 'Hech narsa topilmadi' : 'Kutubxona hozircha bo‘sh'}
                text={
                  search || kind || subjectId || grade
                    ? 'Boshqa so‘z yoki filtr bilan qidirib ko‘ring.'
                    : staff
                      ? 'Birinchi kitob yoki faylni qo‘shing.'
                      : 'Maktab materiallar qo‘shganda shu yerda chiqadi.'
                }
              />
            ) : (
              <>
                <p className="small muted">Topildi: {d.total}</p>
                <div className="library-grid">
                  {d.items.map((it) => (
                    <article key={it.id} className="library-card">
                      <div className="library-cover" data-kind={it.kind} aria-hidden>
                        {it.kind === 'file' ? <FileText size={26} /> : <BookOpen size={26} />}
                      </div>
                      <div className="stack" style={{ gap: 6, minWidth: 0 }}>
                        <div className="row" style={{ gap: 6 }}>
                          <span className="badge badge-blue">{LIBRARY_KIND[it.kind]}</span>
                          {it.subjectName && <span className="badge">{it.subjectName}</span>}
                          {it.gradeLevel && <span className="badge">{it.gradeLevel}-sinf</span>}
                          {staff && it.audience !== 'all' && <span className="badge badge-gold">{it.audience === 'class' ? it.className : AUDIENCE[it.audience]}</span>}
                        </div>
                        <strong className="library-title">{it.title}</strong>
                        {it.author && <span className="small muted">{it.author}</span>}
                        {it.description && <p className="small library-desc">{it.description}</p>}
                        <span className="tiny muted">
                          {it.file ? `${it.file.mime === 'application/pdf' ? 'PDF' : 'Rasm'} · ${fmtSize(it.file.size)}${it.file.pageCount ? ` · ${it.file.pageCount} bet` : ''} · ` : ''}
                          {fmtDate(it.createdAt.slice(0, 10))} · yuklab olindi: {it.downloads}
                        </span>
                        <div className="row" style={{ gap: 6 }}>
                          {it.file && (
                            <>
                              <a className="btn btn-sm btn-primary" href={`/api/library/${it.id}/file`} target="_blank" rel="noreferrer">
                                <BookOpen size={14} aria-hidden /> O‘qish
                              </a>
                              <a className="btn btn-sm btn-ghost" href={`/api/library/${it.id}/file?download=1`}>
                                <Download size={14} aria-hidden /> Yuklab olish
                              </a>
                            </>
                          )}
                          {it.url && (
                            <a className="btn btn-sm btn-ghost" href={it.url} target="_blank" rel="noreferrer noopener">
                              <ExternalLink size={14} aria-hidden /> Havola
                            </a>
                          )}
                          {it.canEdit && (
                            <>
                              <Button size="sm" variant="ghost" className="btn-icon" aria-label="Tahrirlash" onClick={() => setEdit(it)}>
                                <Pencil size={14} />
                              </Button>
                              <Button size="sm" variant="ghost" className="btn-icon" aria-label="O‘chirish" onClick={() => confirm(`«${it.title}» o‘chirilsinmi?`) && del.mutate(it.id)}>
                                <Trash2 size={14} />
                              </Button>
                            </>
                          )}
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
                {d.total > PAGE && (
                  <div className="row" style={{ justifyContent: 'center' }}>
                    <Button size="sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
                      Oldingi
                    </Button>
                    <span className="small muted">
                      {page + 1} / {Math.ceil(d.total / PAGE)}
                    </span>
                    <Button size="sm" disabled={(page + 1) * PAGE >= d.total} onClick={() => setPage((p) => p + 1)}>
                      Keyingi
                    </Button>
                  </div>
                )}
              </>
            )
          }
        </Async>
      </section>
      {edit && <LibraryEditor item={edit === 'new' ? null : edit} onClose={() => setEdit(null)} />}
    </>
  );
}

function LibraryEditor({ item, onClose }) {
  const { user } = useAuth();
  const scope = useQuery({
    queryKey: ['library-scope', user.role],
    queryFn: async () => {
      if (user.role === 'admin') {
        const [c, s] = await Promise.all([api.get('/api/admin/classes'), api.get('/api/admin/subjects')]);
        return { classes: c.items.map((x) => ({ id: x.id, name: x.name })), subjects: s.items.map((x) => ({ id: x.id, name: x.name })) };
      }
      const a = (await api.get('/api/teacher/assignments')).items;
      const uniq = (rows) => [...new Map(rows.map((r) => [r.id, r])).values()];
      return { classes: uniq(a.map((x) => ({ id: x.classId, name: x.className }))), subjects: uniq(a.map((x) => ({ id: x.subjectId, name: x.subjectName }))) };
    },
  });
  const [form, setForm] = useState({
    title: item?.title ?? '',
    author: item?.author ?? '',
    description: item?.description ?? '',
    kind: item?.kind ?? 'book',
    subjectId: item?.subjectId ?? '',
    gradeLevel: item?.gradeLevel ? String(item.gradeLevel) : '',
    audience: item?.audience ?? 'all',
    classId: item?.classId ?? '',
    url: item?.url ?? '',
  });
  const [file, setFile] = useState(null);
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const qc = useQueryClient();
  const toast = useToast();
  const save = useMutation({
    mutationFn: () => {
      if (item)
        return api.patch(`/api/library/${item.id}`, {
          ...form,
          subjectId: form.subjectId || null,
          gradeLevel: form.gradeLevel ? Number(form.gradeLevel) : null,
          classId: form.audience === 'class' ? form.classId || null : null,
          url: form.url || null,
        });
      const fd = new FormData();
      for (const [k, v] of Object.entries(form)) if (v !== '' && !(k === 'classId' && form.audience !== 'class')) fd.append(k, v);
      if (file) fd.append('file', file);
      return api.upload('/api/library', fd);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['library'] });
      void qc.invalidateQueries({ queryKey: ['library-subjects'] });
      toast(item ? 'Saqlandi' : 'Kutubxonaga qo‘shildi');
      onClose();
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  const s = scope.data ?? { classes: [], subjects: [] };
  return (
    <Modal
      wide
      title={item ? 'Materialni tahrirlash' : 'Kutubxonaga material qo‘shish'}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Bekor qilish</Button>
          <Button variant="primary" loading={save.isPending} disabled={form.title.trim().length < 2 || (!item && !file && !form.url.trim())} onClick={() => save.mutate()}>
            Saqlash
          </Button>
        </>
      }
    >
      <div className="form-grid cols-2">
        <Field label="Nomi" htmlFor="lib-title">
          <input id="lib-title" className="input" maxLength={200} value={form.title} onChange={(e) => set({ title: e.target.value })} />
        </Field>
        <Field label="Muallif" htmlFor="lib-author">
          <input id="lib-author" className="input" maxLength={160} value={form.author} onChange={(e) => set({ author: e.target.value })} />
        </Field>
        <Field label="Turi" htmlFor="lib-kind">
          <select id="lib-kind" className="select" value={form.kind} onChange={(e) => set({ kind: e.target.value })}>
            {Object.entries(LIBRARY_KIND).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Fan" htmlFor="lib-subject">
          <select id="lib-subject" className="select" value={form.subjectId} onChange={(e) => set({ subjectId: e.target.value })}>
            <option value="">—</option>
            {s.subjects.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Sinf darajasi" htmlFor="lib-grade">
          <select id="lib-grade" className="select" value={form.gradeLevel} onChange={(e) => set({ gradeLevel: e.target.value })}>
            <option value="">—</option>
            {Array.from({ length: 11 }, (_, i) => (
              <option key={i + 1} value={i + 1}>
                {i + 1}-sinf
              </option>
            ))}
          </select>
        </Field>
        <Field label="Kim ko‘radi" htmlFor="lib-aud">
          <select id="lib-aud" className="select" value={form.audience} onChange={(e) => set({ audience: e.target.value })}>
            {Object.entries(AUDIENCE).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </Field>
        {form.audience === 'class' && (
          <Field label="Sinf" hint="Shu sinf o‘quvchilariga bildirishnoma boradi" htmlFor="lib-class">
            <select id="lib-class" className="select" value={form.classId} onChange={(e) => set({ classId: e.target.value })}>
              <option value="">Tanlang</option>
              {s.classes.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label="Havola (ixtiyoriy)" hint="Faqat https://" htmlFor="lib-url">
          <input id="lib-url" className="input" type="url" maxLength={500} placeholder="https://" value={form.url} onChange={(e) => set({ url: e.target.value })} />
        </Field>
      </div>
      <Field label="Tavsif" htmlFor="lib-desc">
        <textarea id="lib-desc" className="input" rows={3} maxLength={2000} value={form.description} onChange={(e) => set({ description: e.target.value })} />
      </Field>
      {!item && (
        <Field label="Fayl (PDF yoki rasm)" hint="Fayl yoki havoladan kamida bittasi kerak" htmlFor="lib-file">
          <input id="lib-file" className="input" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </Field>
      )}
    </Modal>
  );
}
