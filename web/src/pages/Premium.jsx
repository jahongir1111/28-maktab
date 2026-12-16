import { useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarClock, CheckCircle2, Copy, Crown, FileText, Gift, LineChart, MapPin, Receipt, Send, ShieldCheck, Sparkles, Video } from 'lucide-react';
import { Async, Button, PageHeader, Skeleton, errorText } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fmtDateTime, fmtDay, fmtSom } from '../lib/format';
import { useToast } from '../lib/toast';

/** What Premium opens — only features that exist now. */
const BENEFITS = {
  student: [
    { icon: <LineChart size={18} aria-hidden />, title: '3 oygacha bo‘lgan baholar va davomat', text: 'Bepul — faqat oxirgi 3 kun.' },
    { icon: <FileText size={18} aria-hidden />, title: '3 oylik hisobot (PDF ham)', text: 'Fanlar bo‘yicha o‘rtacha, davomat, vazifalar.' },
    { icon: <Sparkles size={18} aria-hidden />, title: 'Ziyo 3 oylik natijalaringizni tahlil qiladi', text: 'Faqat sizning haqiqiy baholaringiz asosida.' },
    { icon: <Video size={18} aria-hidden />, title: 'Jonli dars yozuvlari — yuqori sifatda va saqlab olish bilan', text: 'Bepul — standart sifatda (360p), dars tugaganidan keyin 3 kun.' },
  ],
  parent: [
    { icon: <MapPin size={18} aria-hidden />, title: 'Farzandingizning jonli lokatsiyasi', text: 'Faqat uning roziligi bilan va faqat sizga ko‘rinadi; u istalgan vaqtda to‘xtata oladi.' },
    { icon: <LineChart size={18} aria-hidden />, title: 'Farzandingizning 3 oygacha bo‘lgan baholari va davomati', text: 'Bepul — faqat oxirgi 3 kun.' },
    { icon: <FileText size={18} aria-hidden />, title: '3 oylik hisobot (PDF ham)', text: 'Har bir bog‘langan farzand uchun.' },
    {
      icon: <Video size={18} aria-hidden />,
      title: 'Farzandingiz jonli darslari yozuvi — yuqori sifatda',
      text: 'Bepul — standart sifatda, dars tugaganidan keyin 3 kun. Ota-onalar majlisi yozuvi hamma uchun bepul.',
    },
  ],
};

/** Order statuses as in the bots and the app (CREATED … EXPIRED). */
const STATUS_TONE = {
  CREATED: 'badge-blue',
  WAITING_FOR_RECEIPT: 'badge-orange',
  RECEIPT_SUBMITTED: 'badge-blue',
  UNDER_REVIEW: 'badge-blue',
  APPROVED: 'badge-green',
  REJECTED: 'badge-red',
  CANCELLED: 'badge',
  EXPIRED: 'badge',
};

export default function Premium() {
  const { user } = useAuth();
  const info = useQuery({ queryKey: ['premium-info'], queryFn: () => api.get('/api/me/payment-requests'), enabled: user?.role === 'student' || user?.role === 'parent' });
  const buyer = user?.role === 'student' || user?.role === 'parent';
  return (
    <>
      <PageHeader
        eyebrow="Obuna"
        title="Premium"
        subtitle="Uzoqroq tarix, to‘liqroq hisobot va chuqurroq tahlil. Sotib olish — faqat @super_adminuz_bot orqali, karta o‘tkazmasi va administrator tasdig‘i bilan."
      />
      {!buyer ? (
        <section className="card stack enter enter-1">
          <h2 style={{ margin: 0 }}>Premium sizga bepul</h2>
          <p className="small" style={{ margin: 0 }}>
            Ma’muriyat va o‘qituvchilar uchun obuna kerak emas — sinf jurnali, vazifalar, hisobotlar va boshqaruv to‘liq ochiq. To‘lov cheklarini @super_adminuz_bot da (yoki «To‘lovlar» bo‘limida)
            tekshirasiz.
          </p>
        </section>
      ) : (
        <Async q={info} skeleton={<Skeleton h={320} />}>
          {(d) => (
            <div className="premium-layout enter enter-1">
              <div className="stack">
                <section className="premium-band" aria-label="Premium imkoniyatlari">
                  <div className="premium-band-head">
                    <span className="premium-crown" aria-hidden>
                      <Crown size={22} />
                    </span>
                    <div>
                      <span className="premium-eyebrow">28-Global maktab Premium</span>
                      <h2>Nima ochiladi</h2>
                    </div>
                  </div>
                  <ul className="premium-benefits">
                    {(BENEFITS[user.role] ?? BENEFITS.student).map((b) => (
                      <li key={b.title}>
                        {b.icon}
                        <span>
                          <strong>{b.title}</strong>
                          <span>{b.text}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
                <Trial />
                <Buy d={d} />
              </div>
              <div className="stack">
                <StatusCard status={d.status} />
                <MyId id={user.id} />
                <Orders items={d.requests} />
              </div>
            </div>
          )}
        </Async>
      )}
    </>
  );
}

/**
 * The free 3-day trial: once per person, only while without Premium. It ends by itself — nothing is
 * charged and it never turns into a paid subscription; a warning comes a day before the end.
 */
function Trial() {
  const qc = useQueryClient();
  const toast = useToast();
  const sub = useQuery({ queryKey: ['subscription'], queryFn: () => api.get('/api/me/subscription') });
  const start = useMutation({
    mutationFn: () => api.post('/api/me/premium/trial'),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['subscription'] });
      void qc.invalidateQueries({ queryKey: ['premium-info'] });
      toast('Bepul sinov boshlandi — 3 kun Premium');
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  if (!sub.data) return null;
  const used = sub.data.periods?.some((p) => p.trial);
  if (!sub.data.trial?.available) {
    if (!used) return null;
    return (
      <section className="card stack" aria-labelledby="trial-title" style={{ gap: 6 }}>
        <h2 id="trial-title" style={{ margin: 0, fontSize: 'var(--fs-md, 1rem)' }}>
          <Gift size={16} aria-hidden /> Bepul sinov
        </h2>
        <p className="small muted" style={{ margin: 0 }}>
          {sub.data.premium?.source === 'trial'
            ? `Bepul sinov davom etmoqda — ${fmtDay(sub.data.premium.until ?? sub.data.premium.endsAt)} gacha. Tugagach o‘zi to‘xtaydi, hech qanday to‘lov olinmaydi.`
            : 'Bepul sinovdan foydalangansiz (bir marta beriladi).'}
        </p>
      </section>
    );
  }
  return (
    <section className="card stack premium-hint" aria-labelledby="trial-title" style={{ gap: 8 }}>
      <h2 id="trial-title" style={{ margin: 0 }}>
        <Gift size={18} aria-hidden /> {sub.data.trial.days} kun Premium — bepul
      </h2>
      <p className="small" style={{ margin: 0 }}>
        Bir martalik bepul sinov: hamma Premium imkoniyatlari {sub.data.trial.days} kun ochiladi. Karta kerak emas, sinov tugagach o‘zi to‘xtaydi va pullik obunaga aylanmaydi — tugashidan bir kun
        oldin eslatma keladi.
      </p>
      <div>
        <Button variant="gold" icon={<Gift size={16} />} loading={start.isPending} onClick={() => start.mutate()}>
          Bepul sinovni boshlash
        </Button>
      </div>
    </section>
  );
}

function Buy({ d }) {
  const [planId, setPlanId] = useState(d.plans[0]?.id ?? null);
  const link = useMutation({
    mutationFn: () => api.post('/api/me/premium/bot-link', { planId }),
    onSuccess: (r) => window.open(r.deepLink, '_blank', 'noopener,noreferrer'),
  });
  const open = d.requests.find((r) => ['WAITING_FOR_RECEIPT', 'RECEIPT_SUBMITTED', 'UNDER_REVIEW'].includes(r.statusCode));
  return (
    <section className="card stack" aria-labelledby="buy-title">
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2 id="buy-title">{d.status.active ? 'Premiumni uzaytirish' : 'Tarif tanlang'}</h2>
        <span className="badge badge-blue">
          <Send size={14} aria-hidden /> @{d.premiumBot ?? 'super_adminuz_bot'}
        </span>
      </div>
      {d.status.active && d.status.until && (
        <p className="small muted" style={{ margin: 0 }}>
          Yangi muddat joriy Premium tugagach ({fmtDay(d.status.until)}) boshlanadi.
        </p>
      )}
      <div className="plan-grid" role="radiogroup" aria-label="Tarif">
        {d.plans.map((x) => (
          <button key={x.id} type="button" role="radio" aria-checked={planId === x.id} className="plan" onClick={() => setPlanId(x.id)}>
            <span className="plan-title">{x.title}</span>
            <span className="plan-price num">{fmtSom(x.priceSom)}</span>
            {x.months > 1 && <span className="plan-per small muted">oyiga {fmtSom(Math.round(x.priceSom / x.months))}</span>}
          </button>
        ))}
      </div>
      <ol className="steps" aria-label="Sotib olish bosqichlari">
        <li data-state={d.telegramLinked ? 'done' : 'current'}>Telegram bog‘langan</li>
        <li data-state={d.telegramLinked ? 'current' : undefined}>Botda buyurtma va karta</li>
        <li>Chek yuborish</li>
        <li>Administrator tasdig‘i</li>
      </ol>
      {open && (
        <div className="alert alert-info" role="status">
          <Receipt size={16} aria-hidden /> Ochiq buyurtma №{open.number}: {open.statusLabel}.{' '}
          {open.statusCode === 'WAITING_FOR_RECEIPT' ? 'Chekni @super_adminuz_bot ga yuboring.' : 'Administrator tekshirmoqda.'}
        </div>
      )}
      {!d.cardPaymentsOn && <div className="alert alert-gold">Karta orqali to‘lov hozircha yoqilmagan — maktab ma’muriyatiga murojaat qiling.</div>}
      {!d.telegramLinked ? (
        <div className="stack" style={{ gap: 8 }}>
          <p className="small" style={{ margin: 0 }}>
            Avval Telegram akkauntingizni @{d.accountBot ?? 'user28_cod_bot'} orqali bog‘lang — bot sizni shu orqali taniydi.
          </p>
          <div>
            <Link className="btn btn-gold" to="/app/profile">
              <ShieldCheck size={16} aria-hidden /> Telegram akkauntini bog‘lash
            </Link>
          </div>
        </div>
      ) : (
        <div className="stack" style={{ gap: 8 }}>
          {link.error && <div className="alert alert-error">{errorText(link.error)}</div>}
          <div>
            <Button variant="gold" icon={<Crown size={16} />} loading={link.isPending} disabled={!planId || !d.premiumBot || !d.cardPaymentsOn} onClick={() => link.mutate()}>
              Premium sotib olish
            </Button>
          </div>
          <p className="small muted" style={{ margin: 0 }}>
            Bot buyurtma raqami va karta ma’lumotini beradi. Chek yuborilishi hali to‘lov emas — administrator pul tushganini tekshirgach Premium yoqiladi.
          </p>
        </div>
      )}
    </section>
  );
}

/**
 * The person's internal ID — what they tell the administration about Premium (the platform owner finds
 * people only by this ID or their Telegram ID, never by a username).
 */
function MyId({ id }) {
  const toast = useToast();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(id);
      toast('ID nusxalandi');
    } catch {
      toast('Nusxalab bo‘lmadi — ID ni belgilab nusxalang', 'error');
    }
  };
  return (
    <section className="card stack" aria-labelledby="myid-title" style={{ gap: 8 }}>
      <h2 id="myid-title" style={{ margin: 0, fontSize: 'var(--fs-md, 1rem)' }}>
        Sizning ID raqamingiz
      </h2>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <code className="user-id" data-testid="user-id">
          {id}
        </code>
        <Button size="sm" variant="ghost" onClick={copy}>
          <Copy size={14} aria-hidden /> Nusxalash
        </Button>
      </div>
      <p className="tiny muted" style={{ margin: 0 }}>
        Premium bo‘yicha murojaat qilsangiz, shu raqamni ayting. Parolingizni hech kimga aytmang.
      </p>
    </section>
  );
}

function StatusCard({ status }) {
  return (
    <section className="card stack" aria-labelledby="sub-title">
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2 id="sub-title">Obuna holati</h2>
        <span className={`badge ${status.active ? 'badge-green' : 'badge-orange'}`}>{status.active ? 'faol' : 'faol emas'}</span>
      </div>
      {status.active ? (
        <dl className="dl-grid small">
          <dt>Tarif</dt>
          <dd>
            {status.plan?.title}
            {status.source === 'free' && <span className="tiny muted"> — administrator bergan (to‘lovsiz)</span>}
            {status.source === 'trial' && <span className="tiny muted"> — tugagach o‘zi to‘xtaydi, to‘lov olinmaydi</span>}
          </dd>
          <dt>Boshlangan</dt>
          <dd>{fmtDay(status.startsAt)}</dd>
          <dt>Tugaydi</dt>
          <dd className="dd-icon">
            <CalendarClock size={14} aria-hidden /> {fmtDay(status.until ?? status.endsAt)} ({status.daysLeft} kun)
          </dd>
        </dl>
      ) : (
        <p className="small" style={{ margin: 0 }}>
          Hozir Premium yo‘q. Bepul: oxirgi 3 kunlik baho va davomat.
        </p>
      )}
    </section>
  );
}

function Orders({ items }) {
  return (
    <section className="card stack" aria-labelledby="orders-title">
      <h2 id="orders-title" style={{ margin: 0 }}>
        To‘lovlar tarixi
      </h2>
      {items.length === 0 ? (
        <p className="small muted" style={{ margin: 0 }}>
          Hali buyurtma yo‘q.
        </p>
      ) : (
        <ul className="plain-list">
          {items.map((r) => (
            <li key={r.id} className="row-between" style={{ gap: 8, flexWrap: 'wrap' }}>
              <span className="small">
                <strong>№{r.number}</strong> · {r.planTitle} · <span className="num">{fmtSom(r.amountSom)}</span>
                <br />
                <span className="muted">{fmtDateTime(r.createdAt)}</span>
                {r.statusCode === 'REJECTED' && r.reviewNote ? <span className="muted"> · sabab: {r.reviewNote}</span> : null}
              </span>
              <span className={`badge ${r.refunded ? 'badge-red' : (STATUS_TONE[r.statusCode] ?? 'badge')}`}>
                {r.statusCode === 'APPROVED' && <CheckCircle2 size={14} aria-hidden />} {r.statusLabel}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
