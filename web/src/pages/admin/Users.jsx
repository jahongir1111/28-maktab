import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Copy, FileDown, FileSpreadsheet, KeyRound, Link2, Pencil, School, Search, ShieldOff, Trash2, UserPlus } from 'lucide-react';
import { HomeroomModal } from '../../components/HomeroomModal';
import { StudentExportModal } from '../../components/StudentExport';
import { Async, Button, Empty, Field, Modal, PageHeader, Tabs, errorText } from '../../components/ui';
import { api, qs } from '../../lib/api';
import { fmtDate, fmtDateTime, ROLE_LABEL } from '../../lib/format';
import { useClasses } from '../../lib/queries';
import { useToast } from '../../lib/toast';

const PAGE = 25;

function useDebounced(v, ms = 300) {
  const [d, setD] = useState(v);
  useEffect(() => {
    const t = setTimeout(() => setD(v), ms);
    return () => clearTimeout(t);
  }, [v, ms]);
  return d;
}

export default function AdminUsers() {
  const [role, setRole] = useState('all');
  const [q, setQ] = useState('');
  const [classId, setClassId] = useState('');
  const [page, setPage] = useState(0);
  const dq = useDebounced(q.trim());
  const classes = useClasses();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState(null);
  const [secret, setSecret] = useState(null);
  const [parentFor, setParentFor] = useState(null);
  const [homeroomFor, setHomeroomFor] = useState(null);
  const [exporting, setExporting] = useState(false);

  // biome-ignore lint/correctness/useExhaustiveDependencies: back to the first page whenever a filter changes
  useEffect(() => setPage(0), [role, dq, classId]);

  const list = useQuery({
    queryKey: ['users', { role, dq, classId, page }],
    queryFn: () => api.get(`/api/admin/users${qs({ role: role === 'all' ? undefined : role, q: dq, classId, limit: PAGE, offset: page * PAGE })}`),
    placeholderData: keepPreviousData,
  });

  return (
    <>
      <PageHeader
        eyebrow="Ma’muriyat"
        title="Foydalanuvchilar"
        subtitle="Hisob yaratish, tahrirlash, faolsizlantirish, parolni tiklash. O‘qituvchi ismini bosib, uni sinfga sinf rahbari qilib biriktiring."
        actions={
          <div className="row" style={{ gap: 8 }}>
            <Button icon={<FileDown size={18} />} onClick={() => setExporting(true)}>
              O‘quvchilar ro‘yxati (PDF)
            </Button>
            {/* Excel / CSV of the current tab's accounts — never passwords; each export goes to the audit log. */}
            <a className="btn" href={`/api/admin/export/users?format=xlsx${role !== 'all' ? `&role=${role}` : ''}`} download>
              <FileSpreadsheet size={18} aria-hidden /> Excel
            </a>
            <a className="btn" href={`/api/admin/export/users?format=csv${role !== 'all' ? `&role=${role}` : ''}`} download>
              CSV
            </a>
            <Button variant="primary" icon={<UserPlus size={18} />} onClick={() => setCreating(true)}>
              Yangi foydalanuvchi
            </Button>
          </div>
        }
      />
      <section className="card stack enter enter-1">
        <div className="row-between">
          <Tabs
            label="Rol bo‘yicha"
            value={role}
            onChange={setRole}
            items={[
              { value: 'all', label: 'Hammasi' },
              { value: 'student', label: 'O‘quvchilar' },
              { value: 'parent', label: 'Ota-onalar' },
              { value: 'teacher', label: 'O‘qituvchilar' },
              { value: 'admin', label: 'Adminlar' },
            ]}
          />
          <div className="row" style={{ flex: '1 1 320px', justifyContent: 'flex-end' }}>
            {role === 'student' && (
              <select className="select" style={{ maxWidth: 160 }} value={classId} onChange={(e) => setClassId(e.target.value)} aria-label="Sinf bo‘yicha filtr">
                <option value="">Barcha sinflar</option>
                {classes.data?.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
            <div className="password-wrap" style={{ flex: '1 1 220px', maxWidth: 320 }}>
              <input className="input" placeholder="Ism yoki login…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Qidiruv" />
              <span className="btn btn-ghost btn-sm btn-icon" aria-hidden style={{ position: 'absolute', right: 4, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }}>
                <Search size={16} />
              </span>
            </div>
          </div>
        </div>

        <Async q={list}>
          {(d) =>
            d.items.length === 0 ? (
              <Empty
                title={dq || role !== 'all' ? 'Hech kim topilmadi' : 'Hali foydalanuvchilar yo‘q'}
                text={dq || role !== 'all' ? 'Qidiruv yoki filtrni o‘zgartirib ko‘ring.' : 'Birinchi o‘qituvchi yoki o‘quvchi hisobini yarating.'}
                action={
                  !dq && role === 'all' ? (
                    <Button variant="primary" onClick={() => setCreating(true)} icon={<UserPlus size={18} />}>
                      Foydalanuvchi qo‘shish
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <>
                <div className="table-wrap">
                  <table className="table table-responsive">
                    <thead>
                      <tr>
                        <th>F.I.Sh.</th>
                        <th>Login</th>
                        <th>Rol</th>
                        <th>Sinf</th>
                        <th>Holat</th>
                        <th>Oxirgi kirish</th>
                        <th>
                          <span className="sr-only">Amallar</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.items.map((u) => (
                        <tr key={u.id}>
                          <td data-label="F.I.Sh.">
                            {/* A teacher's name opens their «Sinf rahbari» card (bind them to a class). */}
                            {u.role === 'teacher' ? (
                              <button type="button" className="name-link" onClick={() => setHomeroomFor(u)} title="Sinf rahbari — sinfga biriktirish">
                                {u.fullName}
                              </button>
                            ) : (
                              <strong>{u.fullName}</strong>
                            )}
                            {u.phone && <div className="tiny muted">{u.phone}</div>}
                          </td>
                          <td data-label="Login" className="num">
                            {u.login}
                          </td>
                          <td data-label="Rol">
                            <span className="badge">{ROLE_LABEL[u.role]}</span>
                          </td>
                          <td data-label="Sinf">
                            {u.role === 'teacher' ? (
                              u.homeroomClasses?.length ? (
                                <span className="badge badge-gold" title="Sinf rahbari">
                                  {u.homeroomClasses.join(', ')} · sinf rahbari
                                </span>
                              ) : (
                                '—'
                              )
                            ) : (
                              (u.className ?? '—')
                            )}
                          </td>
                          <td data-label="Holat">
                            <span className="row" style={{ gap: 6 }}>
                              {u.isActive ? <span className="badge badge-green">faol</span> : <span className="badge badge-red">o‘chirilgan</span>}
                              {u.phoneVerifiedAt ? (
                                <span className="badge badge-blue" title={`SMS bilan tasdiqlangan: ${fmtDateTime(u.phoneVerifiedAt)}`}>
                                  tasdiqlangan
                                </span>
                              ) : (
                                <span className="badge">tasdiqlanmagan</span>
                              )}
                            </span>
                          </td>
                          <td data-label="Oxirgi kirish" className="small muted">
                            {u.lastLoginAt ? fmtDateTime(u.lastLoginAt) : 'hali kirmagan'}
                          </td>
                          <td data-label="">
                            <div className="cell-actions">
                              <Button size="sm" variant="ghost" icon={<Pencil size={15} />} onClick={() => setEditing(u)}>
                                Tahrirlash
                              </Button>
                              {u.role === 'student' && (
                                <Button size="sm" variant="ghost" icon={<Link2 size={15} />} onClick={() => setParentFor(u)}>
                                  Ota-ona
                                </Button>
                              )}
                              {u.role === 'teacher' && (
                                <Button size="sm" variant="ghost" icon={<School size={15} />} onClick={() => setHomeroomFor(u)} aria-label={`${u.fullName} — sinf rahbari`}>
                                  Sinf rahbari
                                </Button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="row-between">
                  <span className="small muted">
                    Jami: {d.total} · {page * PAGE + 1}–{Math.min((page + 1) * PAGE, d.total)}
                  </span>
                  <div className="row" style={{ gap: 6 }}>
                    <Button size="sm" className="btn-icon" aria-label="Oldingi sahifa" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
                      <ChevronLeft size={16} />
                    </Button>
                    <Button size="sm" className="btn-icon" aria-label="Keyingi sahifa" disabled={(page + 1) * PAGE >= d.total} onClick={() => setPage((p) => p + 1)}>
                      <ChevronRight size={16} />
                    </Button>
                  </div>
                </div>
              </>
            )
          }
        </Async>
      </section>

      {creating && (
        <CreateUserModal
          onClose={() => setCreating(false)}
          onCreated={(login, temp, common) => {
            setCreating(false);
            if (temp)
              setSecret({
                title: 'Hisob yaratildi',
                label: (
                  <>
                    Login: <span translate="no">{login}</span> · Vaqtinchalik parol
                  </>
                ),
                value: temp,
                note: 'Parolni foydalanuvchiga shaxsan bering. U birinchi kirishda yangi parol o‘rnatadi. Bu oyna yopilgach parol qayta ko‘rsatilmaydi.',
              });
            else if (common)
              setSecret({
                title: 'Hisob yaratildi',
                label: 'Login · parol — maktabning umumiy boshlang‘ich paroli',
                value: login,
                note: 'O‘quvchi umumiy parol bilan kiradi va birinchi kirishda o‘z parolini qo‘yadi (umumiy parol: «Maktab va sozlamalar»).',
              });
          }}
        />
      )}
      {editing && (
        <EditUserModal
          user={editing}
          onClose={() => setEditing(null)}
          onReset={(temp) => {
            setEditing(null);
            setSecret({
              title: 'Parol tiklandi',
              label: `${editing.fullName} · yangi vaqtinchalik parol`,
              value: temp,
              note: 'Barcha qurilmalardagi sessiyalar yopildi. Parolni foydalanuvchiga shaxsan bering.',
            });
          }}
        />
      )}
      {parentFor && <ParentCodeModal student={parentFor} onClose={() => setParentFor(null)} />}
      {homeroomFor && <HomeroomModal teacher={homeroomFor} onClose={() => setHomeroomFor(null)} />}
      {exporting && <StudentExportModal initial={{ classId: role === 'student' ? classId : '', q: role === 'student' ? q : '' }} onClose={() => setExporting(false)} />}
      {secret && <SecretModal {...secret} onClose={() => setSecret(null)} />}
    </>
  );
}

function SecretModal({ title, label, value, note, onClose }) {
  const toast = useToast();
  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={
        <Button variant="primary" onClick={onClose}>
          Tayyor
        </Button>
      }
    >
      <p className="small muted">{label}</p>
      <div className="code-box">{value}</div>
      <Button
        icon={<Copy size={16} />}
        onClick={() =>
          navigator.clipboard?.writeText(value).then(
            () => toast('Nusxa olindi'),
            () => toast('Nusxa olib bo‘lmadi — qo‘lda belgilang', 'error'),
          )
        }
      >
        Nusxa olish
      </Button>
      <div className="alert alert-gold small">{note}</div>
    </Modal>
  );
}

function CreateUserModal({ onClose, onCreated }) {
  const qc = useQueryClient();
  const toast = useToast();
  const classes = useClasses();
  const [f, setF] = useState({ role: 'student', login: '', fullName: '', phone: '', classId: '' });
  const typed = f.login.trim().toLowerCase();
  const name = useDebounced(f.fullName.trim(), 400);
  // The login the server will give when the field is left empty (same rule as imports: the school's style —
  // familiya.ism or ism.familiya — then …2, …3).
  const suggestion = useQuery({
    queryKey: ['login-suggestion', name],
    queryFn: () => api.get(`/api/admin/users/login-suggestion${qs({ fullName: name })}`),
    enabled: name.length >= 3 && !typed,
    staleTime: 10_000,
  });
  const m = useMutation({
    mutationFn: () =>
      api.post('/api/admin/users', {
        role: f.role,
        login: typed || undefined,
        fullName: f.fullName.trim(),
        phone: f.phone.trim() || null,
        classId: f.role === 'student' && f.classId ? f.classId : null,
      }),
    onSuccess: (d) => {
      void qc.invalidateQueries({ queryKey: ['users'] });
      void qc.invalidateQueries({ queryKey: ['admin-stats'] });
      void qc.invalidateQueries({ queryKey: ['classes'] });
      toast(`${d.user.fullName} qo‘shildi`);
      onCreated(d.user.login, d.temporaryPassword, Boolean(d.commonPassword));
    },
  });
  const loginOk = !typed || /^[a-z0-9._-]{3,40}$/.test(typed);
  const autoLogin = !typed && name.length >= 3 && suggestion.data?.login;
  const submit = (e) => {
    e.preventDefault();
    if (loginOk && f.fullName.trim().length >= 3) m.mutate();
  };
  return (
    <Modal
      title="Yangi foydalanuvchi"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Bekor qilish</Button>
          <Button variant="primary" type="submit" form="create-user" loading={m.isPending} disabled={!loginOk || f.fullName.trim().length < 3}>
            Yaratish
          </Button>
        </>
      }
    >
      <form id="create-user" className="form-grid" onSubmit={submit}>
        {m.error && (
          <div className="alert alert-error" role="alert">
            {errorText(m.error)}
          </div>
        )}
        <Field label="Rol" htmlFor="cu-role">
          <select id="cu-role" className="select" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>
            <option value="student">O‘quvchi</option>
            <option value="parent">Ota-ona</option>
            <option value="teacher">O‘qituvchi</option>
            <option value="admin">Administrator</option>
          </select>
        </Field>
        <Field label="Familiya, ism, sharif" htmlFor="cu-name">
          <input id="cu-name" className="input" value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} maxLength={120} required autoComplete="off" />
        </Field>
        <div className="form-grid cols-2">
          <Field
            label="Login (ixtiyoriy)"
            htmlFor="cu-login"
            hint={autoLogin ? `Bo‘sh qolsa: ${autoLogin}` : 'Bo‘sh qolsa, ismdan avtomatik beriladi (ko‘rinishi — «Maktab va sozlamalar»da)'}
            error={!loginOk ? '3–40 belgi: a-z, 0-9, . _ -' : null}
          >
            <input
              id="cu-login"
              className="input"
              value={f.login}
              onChange={(e) => setF({ ...f, login: e.target.value })}
              placeholder={autoLogin || 'avtomatik'}
              autoCapitalize="none"
              spellCheck={false}
              autoComplete="off"
            />
          </Field>
          <Field label="Telefon (ixtiyoriy)" htmlFor="cu-phone">
            <input id="cu-phone" className="input" type="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} maxLength={30} autoComplete="off" />
          </Field>
        </div>
        {f.role === 'student' && (
          <Field label="Sinf" htmlFor="cu-class" hint={classes.data?.length === 0 ? 'Avval «Sinflar» bo‘limida sinf yarating' : undefined}>
            <select id="cu-class" className="select" value={f.classId} onChange={(e) => setF({ ...f, classId: e.target.value })}>
              <option value="">— Sinfsiz —</option>
              {classes.data?.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        {f.role === 'admin' && <div className="alert alert-gold small">Administrator barcha ma’lumotlarni boshqara oladi. Faqat ishonchli xodimga bering.</div>}
        <p className="tiny muted">Vaqtinchalik parol avtomatik yaratiladi va faqat bir marta ko‘rsatiladi.</p>
      </form>
    </Modal>
  );
}

function EditUserModal({ user, onClose, onReset }) {
  const qc = useQueryClient();
  const toast = useToast();
  const classes = useClasses();
  const [f, setF] = useState({ fullName: user.fullName, phone: user.phone ?? '', classId: user.classId ?? '', isActive: user.isActive });
  const [confirmReset, setConfirmReset] = useState(false);
  const [confirmUnverify, setConfirmUnverify] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['users'] });
    void qc.invalidateQueries({ queryKey: ['admin-stats'] });
    void qc.invalidateQueries({ queryKey: ['classes'] });
  };
  const save = useMutation({
    mutationFn: () =>
      api.patch(`/api/admin/users/${user.id}`, {
        fullName: f.fullName.trim(),
        phone: f.phone.trim() || null,
        isActive: f.isActive,
        ...(user.role === 'student' ? { classId: f.classId || null } : {}),
      }),
    onSuccess: () => {
      invalidate();
      toast('Saqlandi');
      onClose();
    },
  });
  const reset = useMutation({
    mutationFn: () => api.post(`/api/admin/users/${user.id}/reset-password`),
    onSuccess: (d) => onReset(d.temporaryPassword),
  });
  // Lost phone and recovery codes: the administrator switches two-step sign-in off (audited; the person is told).
  const resetTwoFactor = useMutation({
    mutationFn: () => api.post(`/api/admin/users/${user.id}/2fa/reset`, {}),
    onSuccess: () => {
      invalidate();
      toast('Ikki bosqichli himoya o‘chirildi — foydalanuvchiga xabar yuborildi');
      onClose();
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  // Only an unused account can be deleted; a used one is deactivated (its history stays).
  const remove = useMutation({
    mutationFn: () => api.del(`/api/admin/users/${user.id}`),
    onSuccess: () => {
      invalidate();
      toast(`${user.fullName} hisobi o‘chirildi`);
      onClose();
    },
  });
  // Verification can only be taken back here; only the person's own SMS code verifies an account.
  const unverify = useMutation({
    mutationFn: () => api.post(`/api/admin/users/${user.id}/unverify`),
    onSuccess: () => {
      invalidate();
      toast('Tasdiq bekor qilindi — foydalanuvchi SMS kod bilan qayta tasdiqlaydi');
      onClose();
    },
  });
  return (
    <Modal
      title="Foydalanuvchini tahrirlash"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Bekor qilish</Button>
          <Button variant="primary" loading={save.isPending} disabled={f.fullName.trim().length < 3} onClick={() => save.mutate()}>
            Saqlash
          </Button>
        </>
      }
    >
      {(save.error || reset.error || unverify.error || remove.error) && (
        <div className="alert alert-error" role="alert">
          {errorText(save.error ?? reset.error ?? unverify.error ?? remove.error)}
        </div>
      )}
      <p className="small muted">
        {ROLE_LABEL[user.role]} · <span className="num">{user.login}</span> · {fmtDate(user.createdAt)} da yaratilgan
      </p>
      <Field label="Familiya, ism, sharif" htmlFor="eu-name">
        <input id="eu-name" className="input" value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} maxLength={120} />
      </Field>
      <Field
        label="Telefon"
        htmlFor="eu-phone"
        hint={user.phoneVerifiedAt ? 'Akkaunt shu raqam bilan tasdiqlangan. Boshqa raqam yozilsa, tasdiq bekor bo‘ladi va foydalanuvchi qayta tasdiqlaydi.' : 'Tasdiqlash kodi shu raqamga yuboriladi.'}
      >
        <input id="eu-phone" className="input" type="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} maxLength={30} />
      </Field>
      {user.role === 'student' && (
        <Field label="Sinf" htmlFor="eu-class">
          <select id="eu-class" className="select" value={f.classId} onChange={(e) => setF({ ...f, classId: e.target.value })}>
            <option value="">— Sinfsiz —</option>
            {classes.data?.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </Field>
      )}
      <label className="row" style={{ cursor: 'pointer' }}>
        <input type="checkbox" checked={f.isActive} onChange={(e) => setF({ ...f, isActive: e.target.checked })} style={{ width: 20, height: 20 }} />
        <span>
          <strong>Hisob faol</strong>
          <span className="tiny muted" style={{ display: 'block' }}>
            O‘chirilsa, barcha sessiyalar va Telegram kirishi darhol to‘xtaydi.
          </span>
        </span>
      </label>
      <hr className="divider" />
      {user.phoneVerifiedAt &&
        (!confirmUnverify ? (
          <Button icon={<ShieldOff size={16} />} onClick={() => setConfirmUnverify(true)}>
            Tasdiqni bekor qilish
          </Button>
        ) : (
          <div className="alert alert-gold stack" style={{ gap: 10 }}>
            <span className="small">Akkaunt tasdiqlanmagan holatga o‘tadi (premium, lokatsiya va farzandni ulash yopiladi). Foydalanuvchi SMS kod bilan qayta tasdiqlaydi.</span>
            <div className="row">
              <Button size="sm" variant="primary" loading={unverify.isPending} onClick={() => unverify.mutate()}>
                Ha, bekor qilish
              </Button>
              <Button size="sm" onClick={() => setConfirmUnverify(false)}>
                Yo‘q
              </Button>
            </div>
          </div>
        ))}
      {user.twoFactorAt && (
        <div className="alert alert-gold stack" style={{ gap: 8 }}>
          <span className="small">Ikki bosqichli himoya yoqilgan. Telefoni va zaxira kodlari yo‘qolgan bo‘lsa, o‘chirib bering — foydalanuvchiga xabar boradi.</span>
          <Button size="sm" loading={resetTwoFactor.isPending} onClick={() => resetTwoFactor.mutate()}>
            Ikki bosqichli himoyani o‘chirish
          </Button>
        </div>
      )}
      {!confirmReset ? (
        <Button icon={<KeyRound size={16} />} onClick={() => setConfirmReset(true)}>
          Parolni tiklash
        </Button>
      ) : (
        <div className="alert alert-gold stack" style={{ gap: 10 }}>
          <span className="small">Yangi vaqtinchalik parol yaratiladi va foydalanuvchi barcha qurilmalardan chiqariladi. Davom etasizmi?</span>
          <div className="row">
            <Button size="sm" variant="primary" loading={reset.isPending} onClick={() => reset.mutate()}>
              Ha, tiklash
            </Button>
            <Button size="sm" onClick={() => setConfirmReset(false)}>
              Yo‘q
            </Button>
          </div>
        </div>
      )}
      {user.role !== 'admin' &&
        (!confirmDelete ? (
          <Button variant="ghost" icon={<Trash2 size={16} />} onClick={() => setConfirmDelete(true)}>
            Hisobni o‘chirish
          </Button>
        ) : (
          <div className="alert alert-error stack" style={{ gap: 10 }}>
            <span className="small">
              Faqat hech qayerda ishlatilmagan hisob o‘chiriladi (tizimga kirmagan; bahosi, davomati, to‘lovi yo‘q). Ishlatilgan hisob o‘chirilmaydi — uni «Hisob faol» belgisini olib,
              faolsizlantiring: tarix saqlanadi.
            </span>
            <div className="row">
              <Button size="sm" variant="danger" loading={remove.isPending} onClick={() => remove.mutate()}>
                Ha, o‘chirish
              </Button>
              <Button size="sm" onClick={() => setConfirmDelete(false)}>
                Yo‘q
              </Button>
            </div>
          </div>
        ))}
    </Modal>
  );
}

function ParentCodeModal({ student, onClose }) {
  const qc = useQueryClient();
  const toast = useToast();
  const parents = useQuery({
    queryKey: ['student-parents', student.id],
    queryFn: () => api.get(`/api/admin/students/${student.id}/parents`).then((r) => r.items),
  });
  const issue = useMutation({ mutationFn: () => api.post(`/api/admin/students/${student.id}/parent-code`) });
  const unlink = useMutation({
    mutationFn: (parentId) => api.del(`/api/admin/students/${student.id}/parents/${parentId}`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['student-parents', student.id] });
      toast('Bog‘lanish olib tashlandi');
    },
  });
  return (
    <Modal title="Ota-ona bog‘lash" onClose={onClose} footer={<Button onClick={onClose}>Yopish</Button>}>
      <p className="small muted">
        <strong style={{ color: 'var(--ink)' }}>{student.fullName}</strong>
        {student.className ? ` · ${student.className}` : ''}
      </p>
      <div className="stack" style={{ gap: 8 }}>
        <span className="label">Bog‘langan ota-onalar</span>
        <Async q={parents} skeleton={<p className="small muted">Yuklanmoqda…</p>}>
          {(items) =>
            items.length === 0 ? (
              <p className="small muted">Hali bog‘lanmagan.</p>
            ) : (
              <ul className="lesson-list">
                {items.map((p) => (
                  <li key={p.id} className="lesson">
                    <div className="lesson-body" style={{ flex: 1 }}>
                      <strong>{p.fullName}</strong>
                      <span className="tiny muted">{p.phone ?? ''}</span>
                    </div>
                    <Button size="sm" variant="danger" loading={unlink.isPending && unlink.variables === p.id} onClick={() => unlink.mutate(p.id)}>
                      Uzish
                    </Button>
                  </li>
                ))}
              </ul>
            )
          }
        </Async>
      </div>
      <hr className="divider" />
      {issue.data ? (
        <>
          <div className="code-box">{issue.data.code}</div>
          <div className="alert alert-gold small">
            Kodni ota-onaga shaxsan yoki qog‘ozda bering. U {fmtDate(issue.data.expiresAt.slice(0, 10))} gacha amal qiladi va bir marta ishlatiladi. Yangi kod chiqarilsa, eskisi bekor bo‘ladi.
          </div>
        </>
      ) : (
        <div className="stack" style={{ gap: 10 }}>
          <p className="small">Ota-ona o‘z hisobida (sayt yoki Telegram) shu kodni kiritib farzandini bog‘laydi.</p>
          {issue.error && <div className="alert alert-error">{errorText(issue.error)}</div>}
          <Button variant="gold" icon={<KeyRound size={16} />} loading={issue.isPending} onClick={() => issue.mutate()}>
            Bog‘lash kodini yaratish
          </Button>
        </div>
      )}
    </Modal>
  );
}
