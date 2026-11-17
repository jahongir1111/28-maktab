import { Link } from 'react-router';
import { CalendarClock, Crown, ReceiptText } from 'lucide-react';
import { Async, Empty, Skeleton } from './ui';
import { fmtDay, fmtDateTime, fmtSom, METHOD_LABEL, PAYMENT_STATUS } from '../lib/format';
import { useSubscription } from '../lib/queries';

/** The person's Premium: type, amount, start, end, days left and the payment history. */
export function SubscriptionCard({ showHistory = true, showLink = true }) {
  const q = useSubscription();
  return (
    <section className="card stack" aria-labelledby="sub-title">
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2 id="sub-title">Premium obuna</h2>
        {q.data && (q.data.premium.active ? <span className="badge badge-gold">faol</span> : <span className="badge">faol emas</span>)}
      </div>
      <Async q={q} skeleton={<Skeleton h={120} />}>
        {(s) => (
          <>
            <SubscriptionFacts premium={s.premium} showLink={showLink} />
            {showHistory && <PaymentHistory items={s.payments} />}
          </>
        )}
      </Async>
    </section>
  );
}

function SubscriptionFacts({ premium: p, showLink }) {
  if (!p.active) {
    return (
      <div className="stack" style={{ gap: 10 }}>
        <p className="small" style={{ margin: 0 }}>
          Hozir Premium yo‘q. Bepul: oxirgi 3 kunlik baholar va davomat.
        </p>
        {showLink && (
          <div>
            <Link to="/app/premium" className="btn btn-gold btn-sm">
              <Crown size={16} aria-hidden /> Tariflar
            </Link>
          </div>
        )}
      </div>
    );
  }
  const start = new Date(p.startsAt).getTime();
  const end = new Date(p.until).getTime();
  const left = 1 - Math.min(1, Math.max(0, (Date.now() - start) / Math.max(1, end - start)));
  return (
    <div className="stack" style={{ gap: 12 }}>
      <dl className="sub-facts">
        <div>
          <dt>Obuna turi</dt>
          <dd>{p.plan?.title ?? 'Premium'}</dd>
        </div>
        <div>
          <dt>To‘lov summasi</dt>
          {/* A period the administration gave for free has no payment. */}
          <dd className="num">{p.source === 'free' || p.amountSom === null ? 'Bepul — administrator bergan' : fmtSom(p.amountSom)}</dd>
        </div>
        <div>
          <dt>Boshlangan</dt>
          <dd>{fmtDay(p.startsAt)}</dd>
        </div>
        <div>
          <dt>Tugash sanasi</dt>
          <dd>{fmtDay(p.until)}</dd>
        </div>
        <div>
          <dt>Qolgan kunlar</dt>
          <dd className="num">{p.daysLeft}</dd>
        </div>
      </dl>
      <div className="sub-meter" role="img" aria-label={`Premium muddatining ${Math.round(left * 100)}% qoldi`}>
        <span style={{ width: `${left * 100}%` }} />
      </div>
      {p.daysLeft <= 3 && (
        <div className="alert alert-gold small" role="status">
          <CalendarClock size={18} aria-hidden style={{ flexShrink: 0 }} />
          <span>
            Premium {p.daysLeft <= 1 ? 'ertaga' : `${p.daysLeft} kundan so‘ng`} tugaydi. Uzaytirsangiz, yangi muddat joriy muddat tugagach boshlanadi — bitta kun ham yo‘qolmaydi.{' '}
            {showLink && <Link to="/app/premium">Uzaytirish</Link>}
          </span>
        </div>
      )}
    </div>
  );
}

export function PaymentHistory({ items }) {
  return (
    <div className="stack" style={{ gap: 8 }}>
      <h3 className="small" style={{ margin: 0 }}>
        To‘lovlar tarixi
      </h3>
      {items.length === 0 ? (
        <Empty icon={<ReceiptText size={24} />} title="To‘lovlar yo‘q" />
      ) : (
        <div className="table-wrap">
          <table className="table table-responsive">
            <thead>
              <tr>
                <th>№</th>
                <th>Sana</th>
                <th>Tarif</th>
                <th>Summa</th>
                <th>Usul</th>
                <th>Holat</th>
              </tr>
            </thead>
            <tbody>
              {items.map((p) => (
                <tr key={p.id}>
                  <td data-label="№" className="num">
                    {p.number}
                  </td>
                  <td data-label="Sana" className="small">
                    {fmtDateTime(p.paidAt ?? p.createdAt)}
                  </td>
                  <td data-label="Tarif">{p.planTitle}</td>
                  <td data-label="Summa" className="num">
                    {fmtSom(p.amountSom)}
                  </td>
                  <td data-label="Usul">{METHOD_LABEL[p.method]}</td>
                  <td data-label="Holat">
                    <span className={`badge ${PAYMENT_STATUS[p.status]?.badge ?? ''}`}>{PAYMENT_STATUS[p.status]?.label ?? p.status}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
