import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Eye, EyeOff, LogIn, Send, ShieldCheck, Sparkles } from 'lucide-react';
import { Crest, Logo } from '../components/Crest';
import { Button, Field, ThemeToggle, errorText } from '../components/ui';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';

export function AuthLayout({ children }) {
  return (
    <div className="auth">
      <aside className="auth-side stage" aria-hidden>
        <div className="stage-grid" />
        <Link to="/" tabIndex={-1}>
          <Logo platform />
        </Link>
        <div className="stack" style={{ gap: 18, position: 'relative' }}>
          <h2>
            Ta’lim, texnologiya va <em>kelajak</em> — birgalikda.
          </h2>
          <p>Darslar, vazifalar, baholar va maktab bilan aloqa — bitta zamonaviy raqamli platformada.</p>
          <ul className="auth-side-points">
            <li>
              <ShieldCheck size={18} /> Har bir rol faqat o‘ziga ruxsat berilgan ma’lumotni ko‘radi
            </li>
            <li>
              <Send size={18} /> Sayt, telefon va Telegram botlari bitta bazada
            </li>
            <li>
              <Sparkles size={18} /> Ziyo — maktabning AI yordamchisi
            </li>
          </ul>
        </div>
        <div className="auth-side-art">
          <Crest size={340} />
        </div>
      </aside>
      <main className="auth-main">
        <div className="auth-card enter">
          <div className="row-between">
            <Link to="/" className="home-brand" aria-label="Bosh sahifa">
              <Logo size={30} platform />
            </Link>
            <ThemeToggle compact />
          </div>
          <div className="auth-form stack" style={{ gap: 22 }}>
            {children}
          </div>
        </div>
      </main>
    </div>
  );
}

export function PasswordInput({ id, value, onChange, autoComplete, invalid }) {
  const [show, setShow] = useState(false);
  return (
    <div className="password-wrap">
      <input
        id={id}
        className="input"
        type={show ? 'text' : 'password'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete={autoComplete}
        required
        aria-invalid={invalid || undefined}
      />
      <button type="button" className="btn btn-ghost btn-sm btn-icon" onClick={() => setShow((s) => !s)} aria-label={show ? 'Parolni yashirish' : 'Parolni ko‘rsatish'} aria-pressed={show}>
        {show ? <EyeOff size={18} /> : <Eye size={18} />}
      </button>
    </div>
  );
}

export default function Login() {
  const { user, login, secondStep, unavailable } = useAuth();
  const nav = useNavigate();
  const [form, setForm] = useState({ login: '', password: '' });
  // Two-step sign-in: the password was right, the authenticator code comes next.
  const [challenge, setChallenge] = useState(null);
  const [code, setCode] = useState('');
  const [recovery, setRecovery] = useState(false);
  // The code field takes the cursor when it appears.
  useEffect(() => {
    if (challenge) document.getElementById('code')?.focus();
  }, [challenge]);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  // A fresh installation has no administrator yet: point to the first-run setup.
  const setup = useQuery({ queryKey: ['setup'], queryFn: () => api.get('/api/setup'), staleTime: 30_000 });

  if (user) return <Navigate to={user.mustChangePassword ? '/change-password' : '/app'} replace />;

  async function submit(e) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const u = challenge ? await secondStep(challenge, code.trim()) : await login(form.login.trim(), form.password);
      if (u.twoFactor) {
        setChallenge(u.challenge);
        setCode('');
        return;
      }
      nav(u.mustChangePassword ? '/change-password' : '/app', { replace: true });
    } catch (err) {
      // An expired challenge (or 5 wrong codes): back to the password.
      if (err instanceof ApiError && err.code === 'challenge_expired') setChallenge(null);
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthLayout>
      <div className="stack" style={{ gap: 6 }}>
        <span className="eyebrow">Kabinetga kirish</span>
        <h1>Xush kelibsiz</h1>
        <p className="muted">Maktab bergan login va parolingizni kiriting.</p>
      </div>
      {unavailable && (
        <div className="alert alert-error" role="alert">
          <span>Server bilan aloqa yo‘q — kirish hozir ishlamaydi. {errorText(unavailable)}</span>
        </div>
      )}
      {setup.data?.needed && (
        <div className="alert alert-gold" role="status">
          <span>
            Tizim hali sozlanmagan — avval <Link to="/setup">birinchi administratorni yarating</Link>.
          </span>
        </div>
      )}
      {challenge ? (
        <form className="form-grid" onSubmit={submit} noValidate data-testid="second-step">
          {error && (
            <div className="alert alert-error" role="alert">
              {error}
            </div>
          )}
          <p className="small" style={{ margin: 0 }}>
            {recovery ? 'Zaxira kodlardan birini kiriting (har biri bir marta ishlaydi).' : 'Telefoningizdagi autentifikator ilovasidagi 6 xonali kodni kiriting.'}
          </p>
          <Field label={recovery ? 'Zaxira kod' : 'Tasdiqlash kodi'} htmlFor="code">
            <input
              id="code"
              className="input num"
              value={code}
              onChange={(e) => setCode(recovery ? e.target.value : e.target.value.replace(/\D/g, ''))}
              inputMode={recovery ? 'text' : 'numeric'}
              autoComplete="one-time-code"
              maxLength={recovery ? 9 : 6}
              aria-invalid={Boolean(error) || undefined}
            />
          </Field>
          <Button type="submit" variant="primary" className="btn-block" loading={busy} disabled={code.trim().length < (recovery ? 8 : 6)} icon={<LogIn size={18} />}>
            Tasdiqlash
          </Button>
          <div className="row-between">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                setRecovery(!recovery);
                setCode('');
              }}
            >
              {recovery ? 'Ilovadagi kod bilan' : 'Zaxira kod bilan kirish'}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                setChallenge(null);
                setError(null);
              }}
            >
              Orqaga
            </button>
          </div>
        </form>
      ) : (
        <form className="form-grid" onSubmit={submit} noValidate>
          {error && (
            <div className="alert alert-error" role="alert">
              {error}
            </div>
          )}
          <Field label="Login" htmlFor="login">
            <input
              id="login"
              className="input"
              value={form.login}
              onChange={(e) => setForm({ ...form, login: e.target.value })}
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              required
              aria-invalid={Boolean(error) || undefined}
            />
          </Field>
          <Field label="Parol" htmlFor="password">
            <PasswordInput id="password" value={form.password} onChange={(v) => setForm({ ...form, password: v })} autoComplete="current-password" invalid={Boolean(error)} />
          </Field>
          <Button type="submit" variant="primary" className="btn-block" loading={busy} disabled={!form.login || !form.password} icon={<LogIn size={18} />}>
            Kirish
          </Button>
          <p className="tiny muted">Parolingizni unutdingizmi? Maktab ma’muriyatiga murojaat qiling — ular vaqtinchalik parol beradi.</p>
          <p className="tiny muted">
            Hisobingiz yo‘qmi? <Link to="/register">Ro‘yxatdan o‘tish</Link>
          </p>
        </form>
      )}
    </AuthLayout>
  );
}
