import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BadgeCheck, MessageSquareText, Smartphone } from 'lucide-react';
import { Async, Button, Field, errorText } from './ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fmtDateTime } from '../lib/format';
import { useToast } from '../lib/toast';

/** Seconds left until `at` (ISO), refreshed every second while positive. */
function useCountdown(at) {
  const [now, setNow] = useState(() => Date.now());
  const target = at ? new Date(at).getTime() : 0;
  useEffect(() => {
    if (!target || target <= Date.now()) return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [target]);
  return Math.max(0, Math.ceil((target - now) / 1000));
}

/**
 * Account verification. The way is the account bot (@user28_cod_bot, in the Telegram card below): Start,
 * the login or phone, the bot's 6-digit code typed back here. SMS appears only where the server really has
 * an SMS service set up (ESKIZ_*) — without it nothing about SMS is shown. Only a real code verifies.
 */
export function VerificationCard() {
  const q = useQuery({ queryKey: ['verification'], queryFn: () => api.get('/api/me/verification') });
  return (
    <section className="card stack" aria-labelledby="verification-title">
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2 id="verification-title">Akkauntni tasdiqlash</h2>
        {q.data && (q.data.verified ? <span className="badge badge-green">tasdiqlangan</span> : <span className="badge badge-orange">tasdiqlanmagan</span>)}
      </div>
      <Async q={q} skeleton={<p className="small muted">Yuklanmoqda…</p>}>
        {(s) => <VerificationBody s={s} />}
      </Async>
    </section>
  );
}

function VerificationBody({ s }) {
  const qc = useQueryClient();
  const toast = useToast();
  const { refresh } = useAuth();
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  // Someone without a recorded number may send the code to another number.
  const [changing, setChanging] = useState(false);
  const pending = s.pending && !changing;
  const resendIn = useCountdown(s.pending?.resendAt);

  const send = useMutation({
    mutationFn: () => api.post('/api/me/verification/send', s.phoneOnFile || !phone.trim() ? {} : { phone }),
    onSuccess: (d) => {
      qc.setQueryData(['verification'], d.status);
      setChanging(false);
      setCode('');
      toast(`Kod yuborildi: ${d.sentTo}`);
    },
  });
  const confirm = useMutation({
    mutationFn: () => api.post('/api/me/verification/confirm', { code }),
    onSuccess: (d) => {
      qc.setQueryData(['verification'], d);
      void refresh();
      toast('Akkaunt tasdiqlandi');
    },
    onError: () => void qc.invalidateQueries({ queryKey: ['verification'] }),
  });

  if (s.verified) {
    return (
      <div className="row" style={{ gap: 10, alignItems: 'flex-start', flexWrap: 'nowrap' }}>
        <BadgeCheck size={22} color="var(--success)" aria-hidden style={{ flexShrink: 0 }} />
        <p className="small" style={{ margin: 0 }}>
          {s.by?.sms
            ? `Akkauntingiz SMS kod bilan tasdiqlangan (${s.phone}, ${fmtDateTime(s.verifiedAt)}). Raqam o‘zgarsa, maktabga murojaat qiling — keyin qayta tasdiqlaysiz.`
            : `Akkauntingiz Telegram orqali tasdiqlangan (${fmtDateTime(s.verifiedAt)}). Telegram akkauntini uzsangiz, tasdiq ham bekor bo‘ladi.`}
        </p>
      </div>
    );
  }

  return (
    <div className="stack">
      <p className="small" style={{ margin: 0 }}>
        Premium obuna, jonli lokatsiya va farzandni ulash uchun akkaunt tasdiqlangan bo‘lishi kerak.
        {s.smsAvailable ? ' Eng osoni — pastdagi «Telegram akkauntini bog‘lash». Yoki SMS: telefoningizga 6 xonali kod keladi, u 5 daqiqa amal qiladi.' : ''}
      </p>
      {!s.smsAvailable && (
        <ol className="small stack" style={{ margin: 0, paddingLeft: 20, gap: 4 }} aria-label="Telegram orqali tasdiqlash">
          <li>
            Pastdagi <strong>«Telegram akkauntini bog‘lash»</strong> tugmasini bosing — <strong>@user28_cod_bot</strong> ochiladi.
          </li>
          <li>
            Botda <strong>«Start»</strong> ni bosing va 28-Global maktab loginingizni yoki telefon raqamingizni yuboring (parol so‘ralmaydi).
          </li>
          <li>Bot bergan 6 xonali kodni shu sahifaga kiriting — akkaunt tasdiqlanadi.</li>
        </ol>
      )}
      {s.smsAvailable && !pending && (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            send.mutate();
          }}
        >
          {s.phoneOnFile ? (
            <p className="small row" style={{ margin: 0, gap: 8 }}>
              <Smartphone size={16} aria-hidden /> Kod maktab bazasidagi raqamingizga yuboriladi: <strong className="num">{s.phone}</strong>
            </p>
          ) : (
            <Field label="Telefon raqamingiz" htmlFor="verify-phone" hint="Masalan: +998 90 123 45 67. Farzandingiz akkauntini o‘z raqamingiz bilan tasdiqlashingiz mumkin.">
              <input id="verify-phone" className="input num" inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+998 __ ___ __ __" required />
            </Field>
          )}
          {send.error && (
            <div className="alert alert-error" role="alert">
              {errorText(send.error)}
            </div>
          )}
          <div>
            <Button type="submit" variant="primary" icon={<MessageSquareText size={16} aria-hidden />} loading={send.isPending}>
              SMS kod olish
            </Button>
          </div>
        </form>
      )}
      {s.smsAvailable && pending && (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            confirm.mutate();
          }}
        >
          <p className="small" style={{ margin: 0 }}>
            Kod <strong className="num">{s.pending.sentTo}</strong> raqamiga yuborildi. Urinishlar: {s.pending.attemptsLeft} ta.
          </p>
          <Field label="SMS kod" htmlFor="verify-code">
            <input
              id="verify-code"
              className="input num"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={7}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/[^\d ]/g, ''))}
              placeholder="______"
              style={{ letterSpacing: '0.3em', fontSize: 20, maxWidth: 220 }}
              required
            />
          </Field>
          {confirm.error && (
            <div className="alert alert-error" role="alert">
              {errorText(confirm.error)}
            </div>
          )}
          {send.error && (
            <div className="alert alert-error" role="alert">
              {errorText(send.error)}
            </div>
          )}
          <div className="row">
            <Button type="submit" variant="primary" loading={confirm.isPending} disabled={code.replace(/\s/g, '').length !== 6}>
              Tasdiqlash
            </Button>
            <Button type="button" variant="ghost" disabled={resendIn > 0 || send.isPending} loading={send.isPending} onClick={() => send.mutate()}>
              {resendIn > 0 ? `Qayta yuborish (${resendIn} s)` : 'Kodni qayta yuborish'}
            </Button>
            {!s.phoneOnFile && (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setPhone('');
                  setChanging(true);
                }}
              >
                Boshqa raqam
              </Button>
            )}
          </div>
        </form>
      )}
    </div>
  );
}
