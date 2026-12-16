import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, CreditCard, Eye, FileImage, Link2, Search, Undo2, UserPlus, XCircle } from 'lucide-react';
import { Async, Button, Empty, Field, Modal, PageHeader, errorText } from '../components/ui';
import { api, qs } from '../lib/api';
import { fmtDateTime, fmtSom } from '../lib/format';
import { useToast } from '../lib/toast';

/** The same names as in the bots and the app; «pending» — older website orders with a receipt. */
const REVIEWABLE = ['receipt_submitted', 'pending', 'under_review'];
/** Filters of the administrator's list; «review» = every order whose receipt waits for a decision. */
const PAY_FILTERS = {
  review: ['Tekshirish kerak'],
  waiting_for_receipt: ['Chek kutilmoqda'],
  approved: ['Tasdiqlandi'],
  rejected: ['Rad etildi'],
  cancelled: ['Bekor qilindi'],
  expired: ['Muddati o‘tdi'],
};
const PAY_STATUS = {
  receipt_submitted: ['Chek yuborildi', 'badge-blue'],
  pending: ['Chek yuborildi', 'badge-blue'],
  under_review: ['Tekshirilmoqda', 'badge-gold'],
  waiting_for_receipt: ['Chek kutilmoqda', 'badge-orange'],
  approved: ['Tasdiqlandi', 'badge-green'],
  rejected: ['Rad etildi', 'badge-red'],
  cancelled: ['Bekor qilindi', 'badge'],
  expired: ['Muddati o‘tdi', 'badge'],
  refunded: ['Pul qaytarilgan', 'badge-red'],
};
/** An approved order whose money the owner gave back shows as «Pul qaytarilgan». */
const payState = (r) => (r.refunded ? 'refunded' : r.status);
const LINK_STATUS = { pending: ['Yangi', 'badge-blue'], approved: ['Bog‘landi', 'badge-green'], rejected: ['Rad etildi', 'badge-red'], cancelled: ['Bekor qilindi', 'badge'] };
const Badge = ({ map, s }) => <span className={`badge ${map[s]?.[1] ?? 'badge'}`}>{map[s]?.[0] ?? s}</span>;
// Through its order: the platform owner reads receipts of every school (not through schools' /api/files).
const receiptUrl = (r) => `/api/platform/payment-requests/${r.id}/receipt`;

function StatusFilter({ value, onChange, map }) {
  return (
    <div className="seg" role="group" aria-label="Holat bo‘yicha">
      <button type="button" aria-pressed={value === ''} onClick={() => onChange('')}>
        Hammasi
      </button>
      {Object.entries(map).map(([k, [label]]) => (
        <button type="button" key={k} aria-pressed={value === k} onClick={() => onChange(k)}>
          {label}
        </button>
      ))}
    </div>
  );
}

// ============================================================ card payments — administrator

export function AdminPaymentRequests() {
  const [status, setStatus] = useState('review');
  const list = useQuery({ queryKey: ['payment-requests', status], queryFn: () => api.get(`/api/platform/payment-requests${qs({ status: status || undefined, limit: 50 })}`) });
  const [open, setOpen] = useState(null);
  return (
    <>
      <PageHeader
        eyebrow="Ma’muriyat"
        title="Karta orqali to‘lovlar"
        subtitle="Premium faqat @super_adminuz_bot orqali sotiladi: foydalanuvchi botda buyurtma qilib chek yuboradi, siz bank ilovasidagi haqiqiy tushum bilan solishtirib tasdiqlaysiz (botda yoki shu yerda). Chek — to‘lov emas: Premium faqat siz tasdiqlaganingizda ochiladi."
      />
      <CardSettings />
      <section className="card enter enter-2 stack">
        <div className="row-between">
          <h2 className="card-head">Arizalar</h2>
          <StatusFilter value={status} onChange={setStatus} map={PAY_FILTERS} />
        </div>
        <Async q={list}>
          {(d) =>
            d.items.length === 0 ? (
              <Empty icon={<CreditCard size={26} />} title="Ariza yo‘q" text={status === 'review' ? 'Botga yuborilgan yangi cheklar shu yerda chiqadi.' : 'Bu holatda buyurtma yo‘q.'} />
            ) : (
              <div className="table-wrap">
                <table className="table table-responsive">
                  <thead>
                    <tr>
                      <th>№</th>
                      <th>Sana</th>
                      <th>Foydalanuvchi</th>
                      <th>Tarif</th>
                      <th>Summa</th>
                      <th>Holat</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {d.items.map((r) => (
                      <tr key={r.id}>
                        <td data-label="№" className="num">
                          {r.number}
                        </td>
                        <td data-label="Sana" className="small">
                          {fmtDateTime(r.createdAt)}
                        </td>
                        <td data-label="Foydalanuvchi">
                          {r.payerName ?? '—'} <span className="tiny muted">{r.payerLogin}</span>
                        </td>
                        <td data-label="Tarif">{r.planTitle}</td>
                        <td data-label="Summa" className="num">
                          {fmtSom(r.amountSom)}
                        </td>
                        <td data-label="Holat">
                          <Badge map={PAY_STATUS} s={payState(r)} />
                        </td>
                        <td>
                          <Button size="sm" variant={REVIEWABLE.includes(r.status) ? 'gold' : 'ghost'} icon={<Eye size={14} />} onClick={() => setOpen(r)}>
                            Ko‘rish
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
      {open && <PaymentReview r={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function PaymentReview({ r, onClose }) {
  const [note, setNote] = useState('');
  // Refund: the owner gives the card transfer back himself, then marks it here (a reason and a tick are required).
  const [refunding, setRefunding] = useState(false);
  const [returned, setReturned] = useState(false);
  const qc = useQueryClient();
  const toast = useToast();
  const act = useMutation({
    mutationFn: (action) => api.post(`/api/platform/payment-requests/${r.id}/${action}`, action === 'review' ? {} : { note: note.trim() || undefined }),
    onSuccess: (_d, action) => {
      void qc.invalidateQueries({ queryKey: ['payment-requests'] });
      toast(
        {
          approve: 'Tasdiqlandi — Premium faollashdi, foydalanuvchiga xabar yuborildi',
          reject: 'Rad etildi — sababi foydalanuvchiga yuborildi',
          refund: 'Qaytarildi deb belgilandi — shu to‘lov bo‘yicha Premium to‘xtatildi, foydalanuvchiga xabar yuborildi',
        }[action] ?? 'Tekshiruvga olindi',
      );
      if (action !== 'review') onClose();
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  const open = REVIEWABLE.includes(r.status);
  const refundable = r.status === 'approved' && !r.refunded;
  return (
    <Modal
      wide
      title={`Buyurtma №${r.number}`}
      onClose={onClose}
      footer={
        open ? (
          <>
            {r.status !== 'under_review' && (
              <Button loading={act.isPending && act.variables === 'review'} onClick={() => act.mutate('review')}>
                Tekshiruvga olish
              </Button>
            )}
            <Button variant="danger" icon={<XCircle size={16} />} disabled={note.trim().length < 3} loading={act.isPending && act.variables === 'reject'} onClick={() => act.mutate('reject')}>
              Rad etish
            </Button>
            <Button
              variant="primary"
              icon={<CheckCircle2 size={16} />}
              loading={act.isPending && act.variables === 'approve'}
              onClick={() => confirm(`${fmtSom(r.amountSom)} kartaga haqiqatan tushganini bank ilovasida tekshirdingizmi? Tasdiqlansa Premium darhol ochiladi.`) && act.mutate('approve')}
            >
              Pul tushdi — tasdiqlash
            </Button>
          </>
        ) : refundable ? (
          <>
            <Button onClick={onClose}>Yopish</Button>
            {refunding ? (
              <Button
                variant="danger"
                icon={<Undo2 size={16} />}
                disabled={note.trim().length < 3 || !returned}
                loading={act.isPending && act.variables === 'refund'}
                onClick={() => act.mutate('refund')}
              >
                Qaytarildi deb belgilash
              </Button>
            ) : (
              <Button variant="ghost" icon={<Undo2 size={16} />} onClick={() => setRefunding(true)}>
                Pulni qaytarish
              </Button>
            )}
          </>
        ) : (
          <Button onClick={onClose}>Yopish</Button>
        )
      }
    >
      <div className="form-grid cols-2">
        <div className="stack" style={{ gap: 6 }}>
          <span className="small muted">Foydalanuvchi</span>
          <strong>
            {r.payerName} <span className="tiny muted">{r.payerLogin}</span>
          </strong>
          {r.schoolName && (
            <>
              <span className="small muted">Maktab</span>
              <span>{r.schoolName}</span>
            </>
          )}
          <span className="small muted">Tarif va summa</span>
          <strong>
            {r.planTitle} · {fmtSom(r.amountSom)}
          </strong>
          <span className="small muted">Holat</span>
          <Badge map={PAY_STATUS} s={payState(r)} />
          <span className="small muted">Buyurtma</span>
          <span className="small">
            {r.source === 'bot' ? 'Telegram bot orqali' : 'Sayt orqali (eski)'} · {fmtDateTime(r.createdAt)}
            {r.receiptSubmittedAt ? ` · chek: ${fmtDateTime(r.receiptSubmittedAt)}` : ''}
          </span>
          {r.payerNote && (
            <>
              <span className="small muted">Foydalanuvchi izohi</span>
              <span>{r.payerNote}</span>
            </>
          )}
          {r.reviewNote && (
            <>
              <span className="small muted">Platforma izohi</span>
              <span>{r.reviewNote}</span>
            </>
          )}
        </div>
        <div className="stack" style={{ gap: 6 }}>
          <span className="small muted">Chek</span>
          {r.receipt ? (
            r.receipt.mime === 'application/pdf' ? (
              <a className="btn" href={receiptUrl(r)} target="_blank" rel="noreferrer">
                <FileImage size={16} aria-hidden /> Chekni ochish (PDF)
              </a>
            ) : (
              <a href={receiptUrl(r)} target="_blank" rel="noreferrer">
                <img src={receiptUrl(r)} alt="To‘lov cheki" className="receipt-img" />
              </a>
            )
          ) : (
            <span className="muted">Chek yuklanmagan</span>
          )}
        </div>
      </div>
      {open && (
        <Field label="Izoh (rad etishda majburiy — foydalanuvchiga yuboriladi)" htmlFor="pr-note">
          <textarea id="pr-note" className="input" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      )}
      {refundable && refunding && (
        <div className="stack refund-box" style={{ gap: 10 }}>
          <p className="small">
            Pulni foydalanuvchining kartasiga <strong>o‘zingiz</strong> (bank ilovasi orqali) qaytaring, so‘ng shu yerda belgilang. Belgilangach shu to‘lov bo‘yicha Premium darhol to‘xtaydi va
            foydalanuvchiga saytda hamda Telegram’da xabar boradi.
          </p>
          <Field label="Qaytarish sababi (foydalanuvchiga yuboriladi)" htmlFor="pr-refund-note">
            <textarea id="pr-refund-note" className="input" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          <label className="row small" style={{ gap: 8 }}>
            <input type="checkbox" checked={returned} onChange={(e) => setReturned(e.target.checked)} />
            {fmtSom(r.amountSom)} kartaga qaytarildi — bank ilovasida tekshirdim
          </label>
        </div>
      )}
    </Modal>
  );
}

function CardSettings() {
  const q = useQuery({ queryKey: ['payment-settings'], queryFn: () => api.get('/api/platform/payment-settings') });
  const [form, setForm] = useState(null);
  const qc = useQueryClient();
  const toast = useToast();
  const save = useMutation({
    mutationFn: () =>
      api.put('/api/platform/payment-settings', {
        enabled: form.enabled,
        // Empty = keep the saved card (the website never receives the full number).
        ...(form.cardNumber.trim() ? { cardNumber: form.cardNumber } : {}),
        cardHolder: form.cardHolder || null,
        cardBank: form.cardBank || null,
        instructions: form.instructions || null,
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['payment-settings'] });
      toast('Karta ma’lumotlari saqlandi');
      setForm(null);
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  return (
    <section className="card enter enter-1 stack">
      <div className="row-between">
        <h2 className="card-head">Qabul qiluvchi karta</h2>
        {!form && q.data && (
          <Button
            size="sm"
            onClick={() => setForm({ enabled: q.data.enabled, cardNumber: '', cardHolder: q.data.cardHolder ?? '', cardBank: q.data.cardBank ?? '', instructions: q.data.instructions ?? '' })}
          >
            O‘zgartirish
          </Button>
        )}
      </div>
      <Async q={q}>
        {(s) =>
          form ? (
            <div className="stack">
              <label className="row small" style={{ gap: 8 }}>
                <input type="checkbox" checked={form.enabled} onChange={(e) => setForm({ ...form, enabled: e.target.checked })} /> Karta orqali to‘lov yoqilgan
              </label>
              <div className="form-grid cols-2">
                <Field label="Karta raqami" htmlFor="cs-n" hint={s.cardNumberSet ? `Saqlangan: •••• ${s.cardLast4}. Bo‘sh qoldirsangiz o‘zgarmaydi.` : '16 ta raqam'}>
                  <input
                    id="cs-n"
                    className="input"
                    inputMode="numeric"
                    maxLength={30}
                    value={form.cardNumber}
                    onChange={(e) => setForm({ ...form, cardNumber: e.target.value })}
                    placeholder="8600 0000 0000 0000"
                  />
                </Field>
                <Field label="Karta egasi" htmlFor="cs-h">
                  <input id="cs-h" className="input" maxLength={120} value={form.cardHolder} onChange={(e) => setForm({ ...form, cardHolder: e.target.value })} />
                </Field>
                <Field label="Bank" htmlFor="cs-b">
                  <input id="cs-b" className="input" maxLength={120} value={form.cardBank} onChange={(e) => setForm({ ...form, cardBank: e.target.value })} />
                </Field>
              </div>
              <Field label="Ko‘rsatma to‘lovchiga" htmlFor="cs-i">
                <textarea id="cs-i" className="input" rows={2} maxLength={1000} value={form.instructions} onChange={(e) => setForm({ ...form, instructions: e.target.value })} />
              </Field>
              <div className="row">
                <Button onClick={() => setForm(null)}>Bekor qilish</Button>
                <Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>
                  Saqlash
                </Button>
              </div>
            </div>
          ) : s.enabled ? (
            <p>
              <strong className="num">•••• •••• •••• {s.cardLast4}</strong> · {s.cardHolder} {s.cardBank ? `· ${s.cardBank}` : ''}
              <br />
              <span className="small muted">To‘liq raqam faqat @super_adminuz_bot da, buyurtma ochilganda to‘lovchiga ko‘rsatiladi.</span>
            </p>
          ) : (
            <p className="muted small">Karta orqali to‘lov o‘chiq. Karta raqamini kiritib yoqing — shundan keyin @super_adminuz_bot buyurtma qabul qiladi.</p>
          )
        }
      </Async>
    </section>
  );
}

export function ParentLinkRequest() {
  const q = useQuery({ queryKey: ['my-link-requests'], queryFn: () => api.get('/api/parent/link-requests').then((r) => r.items) });
  const [form, setForm] = useState({ childFirstName: '', childLastName: '', classHint: '', parentName: '', relation: '', message: '' });
  const qc = useQueryClient();
  const toast = useToast();
  const send = useMutation({
    mutationFn: () => api.post('/api/parent/link-requests', { ...form, classHint: form.classHint || null, relation: form.relation || null, message: form.message || null }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['my-link-requests'] });
      toast('Ariza yuborildi — ma’muriyat tekshirib bog‘laydi');
      setForm({ childFirstName: '', childLastName: '', classHint: '', parentName: '', relation: '', message: '' });
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  const cancel = useMutation({
    mutationFn: (id) => api.del(`/api/parent/link-requests/${id}`),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['my-link-requests'] }),
  });
  const set = (p) => setForm((f) => ({ ...f, ...p }));
  return (
    <section className="card stack enter enter-2">
      <h2 className="card-head">
        <UserPlus size={18} aria-hidden /> Farzandni bog‘lash arizasi
      </h2>
      <p className="small muted">
        Maktab bergan kod bo‘lmasa, ariza yuboring. Ma’muriyat o‘quvchini aniqlab tasdiqlagandan keyingina farzandingiz ma’lumotlari ko‘rinadi (faqat ism bo‘yicha avtomatik bog‘lanmaydi).
      </p>
      <div className="form-grid cols-2">
        <Field label="Farzandning ismi" htmlFor="lr-f">
          <input id="lr-f" className="input" maxLength={60} value={form.childFirstName} onChange={(e) => set({ childFirstName: e.target.value })} />
        </Field>
        <Field label="Farzandning familiyasi" htmlFor="lr-l">
          <input id="lr-l" className="input" maxLength={60} value={form.childLastName} onChange={(e) => set({ childLastName: e.target.value })} />
        </Field>
        <Field label="Sinfi (ixtiyoriy)" htmlFor="lr-c">
          <input id="lr-c" className="input" maxLength={20} value={form.classHint} onChange={(e) => set({ classHint: e.target.value })} placeholder="7-A" />
        </Field>
        <Field label="Sizning ismingiz" hint="Familiya majburiy emas" htmlFor="lr-p">
          <input id="lr-p" className="input" maxLength={120} value={form.parentName} onChange={(e) => set({ parentName: e.target.value })} />
        </Field>
        <Field label="Kim bo‘lasiz (ixtiyoriy)" htmlFor="lr-r">
          <input id="lr-r" className="input" maxLength={30} value={form.relation} onChange={(e) => set({ relation: e.target.value })} placeholder="Onasi, otasi, vasiy" />
        </Field>
        <Field label="Izoh (ixtiyoriy)" htmlFor="lr-m">
          <input id="lr-m" className="input" maxLength={500} value={form.message} onChange={(e) => set({ message: e.target.value })} />
        </Field>
      </div>
      <div>
        <Button
          variant="primary"
          icon={<Link2 size={16} />}
          loading={send.isPending}
          disabled={form.childFirstName.trim().length < 2 || form.childLastName.trim().length < 2 || form.parentName.trim().length < 2}
          onClick={() => send.mutate()}
        >
          Ariza yuborish
        </Button>
      </div>
      {(q.data ?? []).length > 0 && (
        <ul className="plain-list small">
          {q.data.map((r) => (
            <li key={r.id}>
              {r.childLastName} {r.childFirstName}
              {r.classHint ? ` (${r.classHint})` : ''} · {fmtDateTime(r.createdAt)} · <Badge map={LINK_STATUS} s={r.status} />
              {r.reviewNote ? ` — ${r.reviewNote}` : ''}
              {r.status === 'pending' && (
                <Button size="sm" variant="ghost" onClick={() => cancel.mutate(r.id)}>
                  Bekor qilish
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function AdminLinkRequests() {
  const [status, setStatus] = useState('pending');
  const list = useQuery({ queryKey: ['link-requests', status], queryFn: () => api.get(`/api/admin/link-requests${qs({ status: status || undefined, limit: 50 })}`) });
  const [open, setOpen] = useState(null);
  return (
    <>
      <PageHeader
        eyebrow="Ma’muriyat"
        title="Ota-onani bog‘lash arizalari"
        subtitle="Ota-ona farzandining ismi va familiyasi bilan ariza beradi. Tizim mos o‘quvchilarni taklif qiladi — siz tekshirib tanlaganingizdagina bog‘lanadi."
      />
      <section className="card enter enter-1 stack">
        <div className="row-between">
          <h2 className="card-head">Arizalar</h2>
          <StatusFilter value={status} onChange={setStatus} map={LINK_STATUS} />
        </div>
        <Async q={list}>
          {(d) =>
            d.items.length === 0 ? (
              <Empty icon={<UserPlus size={26} />} title="Ariza yo‘q" />
            ) : (
              <div className="table-wrap">
                <table className="table table-responsive">
                  <thead>
                    <tr>
                      <th>Sana</th>
                      <th>Ota-ona</th>
                      <th>Farzand</th>
                      <th>Holat</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {d.items.map((r) => (
                      <tr key={r.id}>
                        <td data-label="Sana" className="small">
                          {fmtDateTime(r.createdAt)}
                        </td>
                        <td data-label="Ota-ona">
                          {r.parentName} {r.relation ? `(${r.relation})` : ''} <span className="tiny muted">{r.parentLogin}</span>
                        </td>
                        <td data-label="Farzand">
                          {r.childLastName} {r.childFirstName} {r.classHint ? <span className="tiny muted">{r.classHint}</span> : null}
                        </td>
                        <td data-label="Holat">
                          <Badge map={LINK_STATUS} s={r.status} />
                        </td>
                        <td>
                          {r.status === 'pending' && (
                            <Button size="sm" variant="gold" onClick={() => setOpen(r)}>
                              Ko‘rib chiqish
                            </Button>
                          )}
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
      {open && <LinkReview r={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function LinkReview({ r, onClose }) {
  const suggest = useQuery({
    queryKey: ['link-suggest', r.id],
    queryFn: () => api.get(`/api/admin/link-requests/suggest${qs({ firstName: r.childFirstName, lastName: r.childLastName })}`).then((x) => x.items),
  });
  const [studentId, setStudentId] = useState('');
  const [note, setNote] = useState('');
  const qc = useQueryClient();
  const toast = useToast();
  const act = useMutation({
    mutationFn: (action) => api.post(`/api/admin/link-requests/${r.id}/${action}`, action === 'approve' ? { studentId, note: note.trim() || undefined } : { note: note.trim() }),
    onSuccess: (_d, action) => {
      void qc.invalidateQueries({ queryKey: ['link-requests'] });
      toast(action === 'approve' ? 'Bog‘landi — ota-onaga xabar yuborildi' : 'Rad etildi — sababi ota-onaga yuborildi');
      onClose();
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  return (
    <Modal
      wide
      title="Bog‘lash arizasi"
      onClose={onClose}
      footer={
        <>
          <Button variant="danger" disabled={note.trim().length < 3} loading={act.isPending && act.variables === 'reject'} onClick={() => act.mutate('reject')}>
            Rad etish
          </Button>
          <Button variant="primary" disabled={!studentId} loading={act.isPending && act.variables === 'approve'} onClick={() => act.mutate('approve')}>
            Tanlangan o‘quvchiga bog‘lash
          </Button>
        </>
      }
    >
      <p>
        <strong>{r.parentName}</strong> ({r.parentAccount}, {r.parentLogin}) farzandi:{' '}
        <strong>
          {r.childLastName} {r.childFirstName}
        </strong>
        {r.classHint ? `, ${r.classHint}` : ''}
      </p>
      {r.message && <p className="small">«{r.message}»</p>}
      <h3 className="small">
        <Search size={14} aria-hidden /> Mos o‘quvchilar
      </h3>
      <Async q={suggest}>
        {(items) =>
          items.length === 0 ? (
            <p className="small muted">Mos o‘quvchi topilmadi. Ota-ona bilan bog‘lanib aniqlang yoki maktab kodini bering.</p>
          ) : (
            <div className="stack" style={{ gap: 6 }}>
              {items.map((s) => (
                <label key={s.id} className="option-pick" data-on={studentId === s.id || undefined}>
                  <input type="radio" name="link-student" checked={studentId === s.id} onChange={() => setStudentId(s.id)} />
                  <span>
                    {s.fullName} · {s.className ?? 'sinfsiz'}{' '}
                    <span className="tiny muted" translate="no">
                      {s.login}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          )
        }
      </Async>
      <Field label="Izoh (rad etishda majburiy)" htmlFor="lk-note">
        <textarea id="lk-note" className="input" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
    </Modal>
  );
}
