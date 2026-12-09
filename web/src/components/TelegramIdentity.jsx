import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, ExternalLink, KeyRound, RefreshCw, Send, ShieldCheck, Unlink, X } from 'lucide-react';
import { useState } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fmtDateTime } from '../lib/format';
import { useToast } from '../lib/toast';
import { Async, Button, Field, errorText } from './ui';

const STEP_TEXT = {
  started: 'Botni oching va «Start» ni bosing.',
  identify: 'Botga 28-Global maktab loginingizni yoki ro‘yxatdan o‘tgan telefon raqamingizni yuboring.',
  code_sent: 'Bot bergan 6 xonali kodni pastga kiriting.',
};

/**
 * The person's own Telegram account, linked through the account bot (@user28_cod_bot): deep link from
 * here, login or phone in the bot, the bot's code typed back here. This card is always shown — it is the
 * way to verify the account. While the account bot is not running (no username reported yet) its button
 * waits and says why; `fallback` — the per-role bot card (notifications) — is shown under it meanwhile.
 */
export function TelegramIdentityCard({ fallback = null }) {
  const qc = useQueryClient();
  const status = useQuery({
    queryKey: ['tg-identity'],
    queryFn: () => api.get('/api/me/telegram-identity'),
    // While an attempt is open the bot moves it on (claimed, code sent): follow it.
    refetchInterval: (q) => (q.state.data?.pending ? 3000 : false),
  });
  const { refresh: refreshMe } = useAuth();
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['tg-identity'] });
    // Linking or unlinking also changes whether the account counts as verified.
    void qc.invalidateQueries({ queryKey: ['verification'] });
    void refreshMe();
  };
  const botOff = Boolean(status.data && !status.data.linked && !status.data.pending && !status.data.botUsername);
  return (
    <>
      <IdentitySection status={status} refresh={refresh} />
      {botOff ? fallback : null}
    </>
  );
}

function IdentitySection({ status, refresh }) {
  return (
    <section className="card stack" aria-labelledby="tg-identity-title">
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2 id="tg-identity-title">Telegram akkaunti</h2>
        {status.data?.linked ? (
          <span className="badge badge-green">
            <ShieldCheck size={14} aria-hidden /> Ulangan
          </span>
        ) : (
          <span className="badge badge-blue">@{status.data?.botUsername ?? 'user28_cod_bot'}</span>
        )}
      </div>
      <Async q={status} skeleton={<p className="small muted">Yuklanmoqda…</p>}>
        {(s) => (s.linked ? <Linked s={s} onChange={refresh} /> : <NotLinked s={s} onChange={refresh} />)}
      </Async>
    </section>
  );
}

function NotLinked({ s, onChange }) {
  const toast = useToast();
  const [code, setCode] = useState('');
  const start = useMutation({ mutationFn: () => api.post('/api/me/telegram-identity/start', {}), onSuccess: onChange });
  const confirm = useMutation({
    mutationFn: () => api.post('/api/me/telegram-identity/confirm', { code }),
    onSuccess: () => {
      setCode('');
      toast('Telegram akkaunti muvaffaqiyatli ulandi.');
      onChange();
    },
  });
  const cancel = useMutation({
    mutationFn: () => api.post('/api/me/telegram-identity/cancel', {}),
    onSuccess: () => {
      start.reset();
      onChange();
    },
  });
  const pending = s.pending;
  const link = start.data?.deepLink;

  if (!pending) {
    return (
      <div className="stack">
        <p className="small">
          Telegram akkauntingizni bog‘lang: bildirishnomalar Telegram’ga keladi, akkauntingiz tasdiqlanadi va Premium’ni @super_adminuz_bot orqali sotib olishingiz mumkin bo‘ladi. Bot parolingizni
          hech qachon so‘ramaydi.
        </p>
        {!s.botUsername && (
          <div className="alert alert-gold" role="status">
            Tasdiqlash boti (@user28_cod_bot) hozircha ulanmagan — tugma u ishga tushgach ishlaydi. Uzoq davom etsa, ma’muriyatga murojaat qiling.
          </div>
        )}
        {start.error && <div className="alert alert-error">{errorText(start.error)}</div>}
        <div>
          <Button variant="gold" icon={<Send size={16} />} loading={start.isPending} disabled={!s.botUsername} onClick={() => start.mutate()}>
            Telegram akkauntini bog‘lash
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="stack">
      <ol className="steps" aria-label="Bog‘lash bosqichlari">
        <li data-state={pending.status === 'started' ? 'current' : 'done'}>Botni oching</li>
        <li data-state={pending.status === 'identify' ? 'current' : pending.status === 'code_sent' ? 'done' : undefined}>Login yoki telefon</li>
        <li data-state={pending.status === 'code_sent' ? 'current' : undefined}>Kodni kiriting</li>
      </ol>
      <div className="alert alert-info" role="status">
        {STEP_TEXT[pending.status] ?? ''} Havola {fmtDateTime(pending.expiresAt)} gacha amal qiladi.
        {pending.status === 'code_sent' && pending.codeExpiresAt ? ` Kod ${fmtDateTime(pending.codeExpiresAt)} gacha.` : ''}
      </div>
      <div className="row">
        {link ? (
          <a className="btn btn-gold" href={link} target="_blank" rel="noopener noreferrer">
            <Send size={16} /> @{start.data.botUsername} ni ochish <ExternalLink size={14} aria-hidden />
          </a>
        ) : (
          <Button variant="ghost" size="sm" icon={<RefreshCw size={16} />} loading={start.isPending} onClick={() => start.mutate()}>
            Bot havolasini qayta olish
          </Button>
        )}
        <Button variant="ghost" size="sm" icon={<X size={16} />} loading={cancel.isPending} onClick={() => cancel.mutate()}>
          Bekor qilish
        </Button>
      </div>
      <form
        className="row"
        style={{ alignItems: 'flex-end' }}
        onSubmit={(e) => {
          e.preventDefault();
          confirm.mutate();
        }}
      >
        <Field label="Botdan kelgan kod" htmlFor="tg-code" error={confirm.error ? errorText(confirm.error) : null} hint={`Urinishlar: ${pending.codeAttemptsLeft} ta qoldi`}>
          <input
            id="tg-code"
            className="input num"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={7}
            placeholder="123456"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/[^\d ]/g, ''))}
            style={{ maxWidth: 180, letterSpacing: '0.2em' }}
          />
        </Field>
        <Button type="submit" variant="primary" icon={<CheckCircle2 size={16} />} loading={confirm.isPending} disabled={code.replace(/\D/g, '').length !== 6 || pending.status !== 'code_sent'}>
          Tasdiqlash
        </Button>
      </form>
    </div>
  );
}

function Linked({ s, onChange }) {
  const toast = useToast();
  const [action, setAction] = useState(null); // 'switch' | 'unlink' | null
  const [password, setPassword] = useState('');
  const run = useMutation({
    mutationFn: () => (action === 'unlink' ? api.post('/api/me/telegram-identity/unlink', { password }) : api.post('/api/me/telegram-identity/start', { password })),
    onSuccess: (data) => {
      setPassword('');
      if (action === 'unlink') toast('Telegram akkaunti uzildi');
      else if (data?.deepLink) window.open(data.deepLink, '_blank', 'noopener,noreferrer');
      setAction(null);
      onChange();
    },
  });
  return (
    <div className="stack">
      <div className="alert alert-success" role="status">
        <CheckCircle2 size={16} aria-hidden /> Telegram akkaunti muvaffaqiyatli ulandi.
      </div>
      <dl className="dl-grid small">
        <dt>Telegram</dt>
        <dd>
          {s.telegramUsername ? `@${s.telegramUsername}` : 'username yo‘q'} · ID <span className="num">{s.telegramUserId}</span>
        </dd>
        <dt>Ulangan</dt>
        <dd>{fmtDateTime(s.verifiedAt)}</dd>
      </dl>
      <div className="row">
        {s.botUsername && (
          <a className="btn btn-primary btn-sm" href={`https://t.me/${s.botUsername}`} target="_blank" rel="noopener noreferrer">
            <Send size={16} /> Botni ochish
          </a>
        )}
        <Button size="sm" variant="ghost" icon={<RefreshCw size={16} />} onClick={() => setAction('switch')}>
          Boshqa akkauntga almashtirish
        </Button>
        <Button size="sm" variant="danger" icon={<Unlink size={16} />} onClick={() => setAction('unlink')}>
          Uzish
        </Button>
      </div>
      {action && (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            run.mutate();
          }}
        >
          <Field
            label={action === 'unlink' ? 'Uzish uchun parolingiz' : 'Almashtirish uchun parolingiz'}
            htmlFor="tg-password"
            error={run.error ? errorText(run.error) : null}
            hint="Xavfsizlik uchun parol qayta so‘raladi."
          >
            <input id="tg-password" className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <div className="row">
            <Button type="submit" size="sm" variant={action === 'unlink' ? 'danger' : 'primary'} icon={<KeyRound size={16} />} loading={run.isPending} disabled={!password}>
              {action === 'unlink' ? 'Uzishni tasdiqlash' : 'Davom etish'}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                setAction(null);
                setPassword('');
                run.reset();
              }}
            >
              Bekor qilish
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
