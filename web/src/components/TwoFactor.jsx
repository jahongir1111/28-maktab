import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import qrcode from 'qrcode-generator';
import { Copy, Download, ShieldCheck, ShieldAlert } from 'lucide-react';
import { Button, errorText, Field } from './ui';
import { PasswordInput } from '../pages/Login';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fmtDate } from '../lib/format';
import { useToast } from '../lib/toast';

/** The otpauth link as a QR code (SVG drawn here — the key never leaves this page and the server). */
function QrCode({ text }) {
  const src = useMemo(() => {
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(qr.createSvgTag({ cellSize: 5, margin: 3, scalable: true }))}`;
  }, [text]);
  return <img src={src} alt="Autentifikator ilovasi uchun QR kod" width={200} height={200} className="tf-qr" />;
}

function RecoveryCodes({ codes, onDone }) {
  const toast = useToast();
  const [kept, setKept] = useState(false);
  const textFile = `28-Global maktab — zaxira kodlar\n${codes.join('\n')}\n\nHar kod bir marta ishlaydi. Telefon yo‘qolsa, kod o‘rniga shulardan birini kiriting.\n`;
  return (
    <div className="stack" style={{ gap: 10 }} data-testid="recovery-codes">
      <div className="alert alert-gold small">Zaxira kodlarni hozir saqlab qo‘ying — ular boshqa ko‘rsatilmaydi. Telefon yo‘qolsa, kod o‘rniga shulardan birini kiriting (har biri bir marta).</div>
      <ul className="tf-codes num" translate="no">
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <div className="row" style={{ gap: 8 }}>
        <Button
          size="sm"
          icon={<Copy size={16} />}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(codes.join('\n'));
              toast('Nusxa olindi');
            } catch {
              toast('Brauzer nusxa olishga ruxsat bermadi — kodlarni qo‘lda yozib oling', 'error');
            }
          }}
        >
          Nusxa olish
        </Button>
        <Button
          size="sm"
          icon={<Download size={16} />}
          onClick={() => {
            const url = URL.createObjectURL(new Blob([textFile], { type: 'text/plain' }));
            Object.assign(document.createElement('a'), { href: url, download: '28-global-maktab-zaxira-kodlar.txt' }).click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
          }}
        >
          Yuklab olish
        </Button>
      </div>
      <label className="row small" style={{ gap: 8 }}>
        <input type="checkbox" checked={kept} onChange={(e) => setKept(e.target.checked)} /> Kodlarni xavfsiz joyga saqlab qo‘ydim
      </label>
      <Button variant="primary" disabled={!kept} onClick={onDone}>
        Tayyor
      </Button>
    </div>
  );
}

/**
 * «Profil» → «Ikki bosqichli himoya»: after the password, a 6-digit code from an authenticator app (Google
 * Authenticator, Microsoft Authenticator, Aegis, 2FAS…). Turning it on: scan the QR code (or type the key), enter
 * the first code, keep the recovery codes. Turning it off: the password and a code.
 */
export function TwoFactorCard() {
  const qc = useQueryClient();
  const toast = useToast();
  const { user } = useAuth();
  const status = useQuery({ queryKey: ['2fa'], queryFn: () => api.get('/api/me/2fa') });
  const [setup, setSetup] = useState(null);
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState(null);
  const [off, setOff] = useState(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ['2fa'] });
  const start = useMutation({ mutationFn: () => api.post('/api/me/2fa/setup', {}), onSuccess: setSetup, onError: (e) => toast(errorText(e), 'error') });
  const enable = useMutation({
    mutationFn: () => api.post('/api/me/2fa/enable', { code }),
    onSuccess: (d) => {
      setSetup(null);
      setCode('');
      setCodes(d.recoveryCodes);
      void refresh();
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  const disable = useMutation({
    mutationFn: () => api.post('/api/me/2fa/disable', off),
    onSuccess: () => {
      setOff(null);
      void refresh();
      toast('Ikki bosqichli himoya o‘chirildi');
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  const renew = useMutation({
    mutationFn: (c) => api.post('/api/me/2fa/recovery-codes', { code: c }),
    onSuccess: (d) => {
      setCodes(d.recoveryCodes);
      void refresh();
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  const [renewCode, setRenewCode] = useState(null);
  const s = status.data;
  const important = user?.role === 'admin' || user?.role === 'super_admin';
  return (
    <section className="card stack" aria-labelledby="tf-title" data-testid="two-factor">
      <div className="row-between" style={{ alignItems: 'start' }}>
        <div>
          <h2 id="tf-title" className="icon-text" style={{ margin: 0, fontSize: 16 }}>
            {s?.enabled ? <ShieldCheck size={18} aria-hidden /> : <ShieldAlert size={18} aria-hidden />} Ikki bosqichli himoya
          </h2>
          <p className="small muted" style={{ margin: '4px 0 0' }}>
            Parol bilan birga telefoningizdagi autentifikator ilovasidagi 6 xonali kod so‘raladi — parol o‘g‘irlansa ham hisobga kirib bo‘lmaydi.
          </p>
        </div>
        {s && <span className={`badge ${s.enabled ? 'badge-green' : important ? 'badge-orange' : ''}`}>{s.enabled ? 'yoqilgan' : 'o‘chiq'}</span>}
      </div>
      {codes ? (
        <RecoveryCodes codes={codes} onDone={() => setCodes(null)} />
      ) : s?.enabled ? (
        <>
          <p className="small" style={{ margin: 0 }}>
            {s.enabledAt ? `Yoqilgan: ${fmtDate(s.enabledAt)}. ` : ''}Qolgan zaxira kodlar: {s.recoveryLeft} ta.
          </p>
          {renewCode !== null ? (
            <form
              className="row"
              style={{ gap: 8, alignItems: 'end' }}
              onSubmit={(e) => {
                e.preventDefault();
                renew.mutate(renewCode);
              }}
            >
              <Field label="Ilovadagi kod" htmlFor="tf-renew">
                <input
                  id="tf-renew"
                  className="input num"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={renewCode}
                  onChange={(e) => setRenewCode(e.target.value.replace(/\D/g, ''))}
                />
              </Field>
              <Button type="submit" variant="primary" loading={renew.isPending} disabled={renewCode.length !== 6}>
                Yangi kodlar
              </Button>
              <Button onClick={() => setRenewCode(null)}>Bekor qilish</Button>
            </form>
          ) : off ? (
            <form
              className="stack"
              style={{ gap: 8 }}
              onSubmit={(e) => {
                e.preventDefault();
                disable.mutate();
              }}
            >
              <Field label="Parol" htmlFor="tf-off-pass">
                <PasswordInput id="tf-off-pass" value={off.password} onChange={(v) => setOff({ ...off, password: v })} autoComplete="current-password" />
              </Field>
              <Field label="Ilovadagi kod yoki zaxira kod" htmlFor="tf-off-code">
                <input id="tf-off-code" className="input num" autoComplete="one-time-code" maxLength={9} value={off.code} onChange={(e) => setOff({ ...off, code: e.target.value.trim() })} />
              </Field>
              <div className="row" style={{ gap: 8 }}>
                <Button type="submit" variant="danger" loading={disable.isPending} disabled={!off.password || off.code.length < 6}>
                  O‘chirish
                </Button>
                <Button onClick={() => setOff(null)}>Bekor qilish</Button>
              </div>
            </form>
          ) : (
            <div className="row" style={{ gap: 8 }}>
              <Button size="sm" onClick={() => setRenewCode('')}>
                Yangi zaxira kodlar
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setOff({ password: '', code: '' })}>
                O‘chirish
              </Button>
            </div>
          )}
        </>
      ) : setup ? (
        <form
          className="stack"
          style={{ gap: 10 }}
          onSubmit={(e) => {
            e.preventDefault();
            enable.mutate();
          }}
        >
          <ol className="small tf-steps">
            <li>Telefoningizga autentifikator ilovasini o‘rnating (Google Authenticator, Microsoft Authenticator, Aegis yoki 2FAS).</li>
            <li>Ilovada «QR kodni skanerlash»ni tanlab, quyidagi kodni skanerlang. Telefonda bo‘lsangiz — «Ilovada ochish».</li>
            <li>Ilova ko‘rsatgan 6 xonali kodni kiriting.</li>
          </ol>
          <div className="tf-setup">
            <QrCode text={setup.uri} />
            <div className="stack" style={{ gap: 6, minWidth: 0 }}>
              <a className="btn btn-secondary btn-sm" href={setup.uri}>
                Ilovada ochish
              </a>
              <span className="tiny muted">Skanerlab bo‘lmasa, kalitni qo‘lda kiriting:</span>
              <code className="tf-secret" translate="no" data-testid="tf-secret">
                {setup.secret.replace(/(.{4})/g, '$1 ').trim()}
              </code>
            </div>
          </div>
          <Field label="Ilovadagi 6 xonali kod" htmlFor="tf-code">
            <input
              id="tf-code"
              className="input num"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              data-testid="tf-code"
            />
          </Field>
          <div className="row" style={{ gap: 8 }}>
            <Button type="submit" variant="primary" loading={enable.isPending} disabled={code.length !== 6}>
              Tasdiqlash va yoqish
            </Button>
            <Button onClick={() => setSetup(null)}>Bekor qilish</Button>
          </div>
        </form>
      ) : (
        <div className="stack" style={{ gap: 8 }}>
          {important && (
            <p className="small" style={{ margin: 0 }}>
              Ma’muriyat hisoblari uchun albatta yoqing: bu hisob butun maktab ma’lumotlarini boshqaradi.
            </p>
          )}
          <Button variant="primary" icon={<ShieldCheck size={16} />} loading={start.isPending} onClick={() => start.mutate()} data-testid="tf-start">
            Yoqish
          </Button>
        </div>
      )}
    </section>
  );
}
