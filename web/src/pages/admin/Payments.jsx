import { useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bot, ChevronLeft, ChevronRight, MessageSquareText, Pencil, ReceiptText, Users } from 'lucide-react';
import { Link } from 'react-router';
import { Async, Button, Empty, Field, Modal, PageHeader, Tabs, errorText } from '../../components/ui';
import { Kpis } from '../../components/Reports';
import { api, qs } from '../../lib/api';
import { fmtDay, fmtDateTime, fmtInt, fmtSom, METHOD_LABEL, PAYMENT_STATUS, ROLE_LABEL } from '../../lib/format';
import { useToast } from '../../lib/toast';

const PAGE = 25;

/**
 * Subscriptions and payments for the director. Premium is sold only in @super_adminuz_bot by card
 * transfer; a payment appears here after an administrator compared the receipt with the bank and
 * approved it. There is deliberately no button here that marks an order paid.
 */
export default function AdminPayments() {
  const [tab, setTab] = useState('payments');
  return (
    <>
      <PageHeader
        eyebrow="Ma’muriyat"
        title="Obuna va to‘lovlar"
        subtitle="Premium faqat @super_adminuz_bot orqali karta o‘tkazmasi bilan sotiladi. To‘lov bu yerda administrator chekni bank tushumi bilan solishtirib tasdiqlagandan keyin paydo bo‘ladi."
      />
      <Tabs
        label="Bo‘limlar"
        value={tab}
        onChange={setTab}
        items={[
          { value: 'payments', label: 'To‘lovlar' },
          { value: 'subscriptions', label: 'Obunalar' },
          { value: 'plans', label: 'Tariflar' },
          { value: 'integrations', label: 'Botlar' },
        ]}
      />
      <div className="enter stack" key={tab}>
        {tab === 'payments' ? <PaymentsTab /> : tab === 'subscriptions' ? <SubscriptionsTab /> : tab === 'plans' ? <PlansTab /> : <IntegrationsTab />}
      </div>
    </>
  );
}

function Pager({ page, setPage, total }) {
  const pages = Math.max(1, Math.ceil(total / PAGE));
  if (pages <= 1) return null;
  return (
    <div className="row" style={{ justifyContent: 'flex-end' }}>
      <Button size="sm" variant="ghost" icon={<ChevronLeft size={16} />} disabled={page === 0} onClick={() => setPage(page - 1)}>
        Oldingi
      </Button>
      <span className="small muted num">
        {page + 1} / {pages}
      </span>
      <Button size="sm" variant="ghost" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>
        Keyingi <ChevronRight size={16} />
      </Button>
    </div>
  );
}

function PaymentsTab() {
  const [page, setPage] = useState(0);
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const list = useQuery({
    queryKey: ['admin-payments', page, status, q],
    queryFn: () => api.get(`/api/platform/payments${qs({ limit: PAGE, offset: page * PAGE, status, q })}`),
    placeholderData: keepPreviousData,
  });
  const reset = (fn) => (e) => {
    fn(e.target.value);
    setPage(0);
  };
  return (
    <section className="card stack">
      <Async q={list}>
        {(d) => (
          <>
            <Kpis
              items={[
                { label: 'To‘langan', value: `${d.byStatus.paid?.count ?? 0} ta` },
                { label: 'Tushum, so‘m', value: fmtInt(d.byStatus.paid?.som ?? 0) },
                { label: 'Chek tekshiruvda', value: String(d.reviewQueue ?? 0) },
                { label: 'Qaytarilgan, so‘m', value: fmtInt(d.byStatus.refunded?.som ?? 0) },
              ]}
            />
            <form
              className="row"
              style={{ alignItems: 'flex-end' }}
              onSubmit={(e) => {
                e.preventDefault();
                setQ(search.trim());
                setPage(0);
              }}
            >
              <Field label="Holat" htmlFor="pay-status">
                <select id="pay-status" className="select" value={status} onChange={reset(setStatus)}>
                  <option value="">Hammasi</option>
                  {Object.entries(PAYMENT_STATUS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Qidirish" htmlFor="pay-q">
                <input id="pay-q" className="input" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Ism, login yoki buyurtma" />
              </Field>
              <Button type="submit" variant="primary" size="sm">
                Qidirish
              </Button>
            </form>
            {d.reviewQueue > 0 && (
              <div className="alert alert-info small">
                {d.reviewQueue} ta chek tasdiqlashni kutmoqda — <Link to="/app/payment-requests">Karta to‘lovlari</Link> yoki @super_adminuz_bot.
              </div>
            )}
            {d.items.length === 0 ? (
              <Empty icon={<ReceiptText size={26} />} title="To‘lovlar yo‘q" text="Administrator botdagi chekni tasdiqlagach to‘lov shu yerda ko‘rinadi." />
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
                      <th>Usul</th>
                      <th>Holat</th>
                      <th>Buyurtma</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.items.map((p) => (
                      <tr key={p.id}>
                        <td data-label="№" className="num">
                          {p.number}
                        </td>
                        <td data-label="Sana" className="small">
                          {fmtDateTime(p.paidAt ?? p.createdAt)}
                        </td>
                        <td data-label="Foydalanuvchi">
                          {p.userName ?? <span className="muted">o‘chirilgan</span>}
                          {p.userLogin && <span className="tiny muted num"> · {p.userLogin}</span>}
                        </td>
                        <td data-label="Tarif">{p.planTitle}</td>
                        <td data-label="Summa" className="num">
                          {fmtSom(p.amountSom)}
                        </td>
                        <td data-label="Usul">{METHOD_LABEL[p.provider] ?? METHOD_LABEL[p.method] ?? p.method}</td>
                        <td data-label="Holat">
                          <span className={`badge ${PAYMENT_STATUS[p.status]?.badge ?? ''}`}>{PAYMENT_STATUS[p.status]?.label ?? p.status}</span>
                          {p.cancelReason && <span className="tiny muted"> {p.cancelReason}</span>}
                        </td>
                        <td data-label="Buyurtma" className="tiny muted num cell-long">
                          {p.requestNumber ? `№${p.requestNumber}` : (p.providerTransaction ?? '—')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <Pager page={page} setPage={setPage} total={d.total} />
          </>
        )}
      </Async>
    </section>
  );
}

function SubscriptionsTab() {
  const [page, setPage] = useState(0);
  const [active, setActive] = useState(true);
  const list = useQuery({
    queryKey: ['admin-subscriptions', page, active],
    queryFn: () => api.get(`/api/platform/subscriptions${qs({ limit: PAGE, offset: page * PAGE, active: active ? 'true' : undefined })}`),
    placeholderData: keepPreviousData,
  });
  const now = Date.now();
  const show = (onlyActive) => {
    setActive(onlyActive);
    setPage(0);
  };
  return (
    <section className="card stack">
      <div className="row-between">
        <div className="seg" role="group" aria-label="Filtr">
          <button type="button" data-tone="period" aria-pressed={active} onClick={() => show(true)}>
            Faol
          </button>
          <button type="button" data-tone="period" aria-pressed={!active} onClick={() => show(false)}>
            Hammasi
          </button>
        </div>
        {list.data && <span className="small muted">Premium foydalanuvchilar: {list.data.activeUsers}</span>}
      </div>
      <Async q={list}>
        {(d) =>
          d.items.length === 0 ? (
            <Empty icon={<Users size={26} />} title={active ? 'Faol obunalar yo‘q' : 'Obunalar yo‘q'} />
          ) : (
            <>
              <div className="table-wrap">
                <table className="table table-responsive">
                  <thead>
                    <tr>
                      <th>Foydalanuvchi</th>
                      <th>Rol</th>
                      <th>Tarif</th>
                      <th>Boshlangan</th>
                      <th>Tugaydi</th>
                      <th>Holat</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.items.map((s) => {
                      const st = s.cancelledAt
                        ? ['Qaytarilgan', 'badge-gold']
                        : new Date(s.startsAt).getTime() > now
                          ? ['Navbatda', 'badge-blue']
                          : new Date(s.endsAt).getTime() > now
                            ? ['Faol', 'badge-green']
                            : ['Tugagan', ''];
                      return (
                        <tr key={s.id}>
                          <td data-label="Foydalanuvchi">
                            {s.userName} <span className="tiny muted num">· {s.userLogin}</span>
                          </td>
                          <td data-label="Rol">{ROLE_LABEL[s.role]}</td>
                          <td data-label="Tarif">{s.planTitle}</td>
                          <td data-label="Boshlangan">{fmtDay(s.startsAt)}</td>
                          <td data-label="Tugaydi">{fmtDay(s.endsAt)}</td>
                          <td data-label="Holat">
                            <span className={`badge ${st[1]}`}>{st[0]}</span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <Pager page={page} setPage={setPage} total={d.total} />
            </>
          )
        }
      </Async>
    </section>
  );
}

function PlansTab() {
  const q = useQuery({ queryKey: ['admin-plans'], queryFn: () => api.get('/api/platform/plans').then((r) => r.items) });
  return (
    <section className="card stack">
      <p className="small" style={{ margin: 0 }}>
        Narx yoki muddat o‘zgarsa, yangi buyurtmalar yangisi bilan bo‘ladi; ochilgan va to‘langan buyurtmalar o‘z summasi va muddatini saqlaydi. Har bir o‘zgarish audit jurnaliga yoziladi.
      </p>
      <Async q={q}>
        {(items) => (
          <div className="table-wrap">
            <table className="table table-responsive">
              <thead>
                <tr>
                  <th>Tarif</th>
                  <th>Muddat</th>
                  <th>Narx (so‘m)</th>
                  <th>Oyiga</th>
                  <th>Sotuvda</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {items.map((p) => (
                  <PlanRow key={`${p.id}:${p.priceSom}:${p.isActive}:${p.updatedAt}`} plan={p} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Async>
    </section>
  );
}

function PlanRow({ plan }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [price, setPrice] = useState(String(plan.priceSom));
  const save = useMutation({
    mutationFn: (body) => api.patch(`/api/platform/plans/${plan.id}`, body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin-plans'] });
      void qc.invalidateQueries({ queryKey: ['plans'] });
      toast('Tarif saqlandi');
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  const [edit, setEdit] = useState(false);
  const value = Number(price.replace(/\s/g, ''));
  const changed = Number.isInteger(value) && value !== plan.priceSom;
  return (
    <tr>
      <td data-label="Tarif">
        <strong>{plan.title}</strong>
        {plan.features?.length ? <div className="small muted">{plan.features.join(' · ')}</div> : null}
        {edit ? <PlanEditor plan={plan} onClose={() => setEdit(false)} /> : null}
      </td>
      <td data-label="Muddat" className="num small">
        {plan.months} oy
      </td>
      <td data-label="Narx (so‘m)">
        <input className="input num price-input" inputMode="numeric" aria-label={`${plan.title} narxi`} value={price} onChange={(e) => setPrice(e.target.value.replace(/[^\d\s]/g, ''))} />
      </td>
      <td data-label="Oyiga" className="num small">
        {fmtSom(plan.perMonthSom)}
      </td>
      <td data-label="Sotuvda">
        <label className="row" style={{ gap: 8 }}>
          <input type="checkbox" checked={plan.isActive} disabled={save.isPending} onChange={(e) => save.mutate({ isActive: e.target.checked })} />
          <span className="small">{plan.isActive ? 'ha' : 'yo‘q'}</span>
        </label>
      </td>
      <td>
        <div className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
          <Button size="sm" variant="primary" disabled={!changed} loading={save.isPending} onClick={() => save.mutate({ priceSom: value })}>
            Saqlash
          </Button>
          <Button size="sm" variant="ghost" icon={<Pencil size={14} />} aria-label={`${plan.title} tarifini tahrirlash`} onClick={() => setEdit(true)}>
            Tahrirlash
          </Button>
        </div>
      </td>
    </tr>
  );
}

/** Title, length (months) and the listed features of a tariff (§20.1). */
function PlanEditor({ plan, onClose }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [title, setTitle] = useState(plan.title);
  const [months, setMonths] = useState(String(plan.months));
  const [features, setFeatures] = useState((plan.features ?? []).join('\n'));
  const save = useMutation({
    mutationFn: () =>
      api.patch(`/api/platform/plans/${plan.id}`, {
        title,
        months: Number(months),
        features: features
          .split('\n')
          .map((f) => f.trim())
          .filter(Boolean),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin-plans'] });
      void qc.invalidateQueries({ queryKey: ['plans'] });
      toast('Tarif saqlandi');
      onClose();
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  return (
    <Modal
      title={`«${plan.title}» tarifi`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Bekor qilish</Button>
          <Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>
            Saqlash
          </Button>
        </>
      }
    >
      <div className="stack">
        <div className="form-grid cols-2">
          <Field label="Nomi" htmlFor="pl-title">
            <input id="pl-title" className="input" maxLength={40} value={title} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <Field label="Muddat (oy)" htmlFor="pl-months" hint="1–36 oy. To‘langan obunalar o‘z muddatini saqlaydi.">
            <input id="pl-months" className="input num" type="number" min={1} max={36} value={months} onChange={(e) => setMonths(e.target.value)} />
          </Field>
        </div>
        <Field label="Imkoniyatlar (har qatorda bittasi, 8 tagacha)" htmlFor="pl-features" hint="Narxlar sahifasida va Premium bo‘limida ko‘rinadi.">
          <textarea id="pl-features" className="textarea" rows={5} value={features} onChange={(e) => setFeatures(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

/** "Ishlayapti" only after a real successful request; a filled-in key alone is "kutilmoqda". */
function StateBadge({ s }) {
  if (!s.configured) return <span className="badge">sozlanmagan</span>;
  const ok = s.lastOkAt ? new Date(s.lastOkAt).getTime() : 0;
  const err = s.lastErrorAt ? new Date(s.lastErrorAt).getTime() : 0;
  if (err > ok) return <span className="badge badge-red">xato</span>;
  if (ok) return <span className="badge badge-green">ishlayapti</span>;
  return <span className="badge badge-orange">hali so‘rov bo‘lmagan</span>;
}

function LastEvents({ s }) {
  return (
    <>
      <div>
        <dt>Oxirgi muvaffaqiyatli so‘rov</dt>
        <dd>{s.lastOkAt ? fmtDateTime(s.lastOkAt) : '—'}</dd>
      </div>
      {s.lastErrorAt && (
        <div>
          <dt>Oxirgi xato · {fmtDateTime(s.lastErrorAt)}</dt>
          <dd className="small">{s.lastErrorDetail}</dd>
        </div>
      )}
    </>
  );
}

const BOT_STATE = {
  running: ['ishlayapti', 'badge-green'],
  error: ['xato', 'badge-red'],
  stopped: ['to‘xtagan', 'badge-orange'],
  unknown: ['hali ishga tushmagan', ''],
};

/** The state comes from the bot process itself (its heartbeat); a token in .env alone is not "ishlayapti". */
function BotCard({ title, bot, purpose, envName, expected }) {
  const [label, tone] = BOT_STATE[bot?.state] ?? BOT_STATE.unknown;
  return (
    <section className="card integration">
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2 className="icon-text">
          <Bot size={18} aria-hidden /> {title}
        </h2>
        <span className={`badge ${tone}`}>{label}</span>
      </div>
      <dl>
        <div>
          <dt>Bot</dt>
          <dd>{bot?.username ? `@${bot.username}` : expected ? <span className="muted">— (kutilmoqda: {expected})</span> : '—'}</dd>
        </div>
        <div>
          <dt>Vazifasi</dt>
          <dd className="small">{purpose}</dd>
        </div>
        <div>
          <dt>Oxirgi ishga tushish</dt>
          <dd>{bot?.startedAt ? fmtDateTime(bot.startedAt) : '—'}</dd>
        </div>
      </dl>
      {(!bot || bot.state === 'unknown') && (
        <p className="tiny muted" style={{ margin: 0 }}>
          <code>.env</code> dagi <code>{envName}</code> qatoriga {expected ?? 'bot'} tokenini yozing (@BotFather → /mybots → API Token). Bot qayta ishga tushgach holati shu yerda chiqadi.
        </p>
      )}
    </section>
  );
}

function IntegrationsTab() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['integrations'], queryFn: () => api.get('/api/platform/integrations') });
  const check = useMutation({ mutationFn: () => api.post('/api/platform/integrations/sms/check'), onSettled: () => void qc.invalidateQueries({ queryKey: ['integrations'] }) });
  return (
    <Async q={q}>
      {(s) => (
        <div className="integration-grid">
          <BotCard
            title="Premium boti"
            envName="TELEGRAM_ADMIN_BOT_TOKEN"
            bot={s.bots?.premium}
            purpose="Faqat Premium: tarif, buyurtma, karta ma’lumoti, chek va administrator tasdig‘i. Tasdiqlash kodi bermaydi."
            expected="@super_adminuz_bot"
          />
          <BotCard
            title="Tasdiqlash boti"
            envName="TELEGRAM_BOT_TOKEN"
            bot={s.bots?.account}
            purpose="Akkauntni tasdiqlash: «Start» → login yoki telefon → 6 xonali kod. To‘lov qabul qilmaydi."
            expected="@user28_cod_bot"
          />

          {/* SMS only where the server really has an SMS service set up (ESKIZ_*): otherwise accounts are verified through the bot alone. */}
          {s.sms.configured && (
            <section className="card integration">
              <div className="card-head" style={{ marginBottom: 0 }}>
                <h2 className="icon-text">
                  <MessageSquareText size={18} aria-hidden /> SMS (Eskiz.uz)
                </h2>
                <StateBadge s={s.sms} />
              </div>
              <dl>
                <div>
                  <dt>Jo‘natuvchi nomi</dt>
                  <dd>{s.sms.from}</dd>
                </div>
                {typeof s.sms.info?.balance === 'number' && (
                  <div>
                    <dt>Balans (oxirgi tekshiruv)</dt>
                    <dd className="num">{s.sms.info.balance}</dd>
                  </div>
                )}
                <LastEvents s={s.sms} />
              </dl>
              {check.data && (
                <div className={`alert ${check.data.ok ? 'alert-success' : 'alert-error'} small`}>{check.data.ok ? `Ulanish ishlayapti. Balans: ${check.data.balance ?? '—'}` : check.data.error}</div>
              )}
              {check.error && <div className="alert alert-error small">{errorText(check.error)}</div>}
              <div className="stack" style={{ gap: 6 }}>
                <div>
                  <Button size="sm" variant="primary" loading={check.isPending} disabled={!s.sms.configured} onClick={() => check.mutate()}>
                    Ulanishni tekshirish
                  </Button>
                </div>
                <span className="tiny muted">Faqat telefon raqamini tasdiqlash uchun. Premium bilan bog‘liq emas. Eskiz’ga kirish va balans tekshiriladi — SMS yuborilmaydi.</span>
              </div>
            </section>
          )}
        </div>
      )}
    </Async>
  );
}
