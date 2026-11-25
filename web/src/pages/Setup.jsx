import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';
import { Button, Field, errorText } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { passwordProblem } from '../lib/password';
import { AuthLayout, PasswordInput } from './Login';

/** The setup code arrives in the address as #kod=4821-7365 when `npm run dev` opens this page. */
function codeFromAddress() {
  const m = /(?:^|[#&])(?:kod|code)=([\d\s-]{8,12})/.exec(window.location.hash);
  return m ? m[1].trim() : '';
}

/**
 * First administrator of a fresh installation. The server allows it only while there is no
 * administrator and only with the one-time code it printed in its own console.
 */
export default function Setup() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const nav = useNavigate();
  const status = useQuery({ queryKey: ['setup'], queryFn: () => api.get('/api/setup'), staleTime: 0 });
  const [form, setForm] = useState(() => ({ code: codeFromAddress(), login: 'direktor', fullName: '', password: '', repeat: '' }));
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  // Keep the code out of the browser history once it has been read.
  useEffect(() => {
    if (window.location.hash) window.history.replaceState(null, '', window.location.pathname);
  }, []);

  if (user) return <Navigate to="/app" replace />;

  const set = (key) => (e) => setForm({ ...form, [key]: typeof e === 'string' ? e : e.target.value });
  const mismatch = form.repeat !== '' && form.repeat !== form.password;
  // The server's own rule (length, the most used passwords, not made of the login), said while it is typed.
  const weak = form.password !== '' ? passwordProblem(form.password, form.login) : null;

  async function submit(e) {
    e.preventDefault();
    setError(null);
    if (mismatch) return setError('Parollar bir xil emas');
    setBusy(true);
    try {
      const res = await api.post('/api/setup', { code: form.code, login: form.login.trim(), fullName: form.fullName.trim(), password: form.password });
      // Nobody was signed in before, so nothing to clear: update the session the app is watching.
      qc.setQueryData(['me'], res.user);
      qc.setQueryData(['setup'], { needed: false });
      nav('/app', { replace: true });
    } catch (err) {
      setError(errorText(err));
      if (err?.code === 'already_set_up') status.refetch();
    } finally {
      setBusy(false);
    }
  }

  if (status.data && !status.data.needed) {
    return (
      <AuthLayout>
        <div className="stack" style={{ gap: 6 }}>
          <span className="eyebrow">Sozlash</span>
          <h1>Tizim sozlangan</h1>
          <p className="muted">Administrator allaqachon bor. Login va parolingiz bilan kiring.</p>
        </div>
        <Link to="/login" className="btn btn-primary btn-block">
          Kirish sahifasiga
        </Link>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout>
      <div className="stack" style={{ gap: 6 }}>
        <span className="eyebrow">Birinchi sozlash</span>
        <h1>Administrator yarating</h1>
        <p className="muted">Maktab direktori yoki mas’ul xodim. Qolgan o‘qituvchi, o‘quvchi va ota-onalarni keyin sayt ichida qo‘shasiz yoki Excel’dan import qilasiz.</p>
      </div>
      <form className="form-grid" onSubmit={submit} noValidate>
        {error && (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        )}
        <Field label="Sozlash kodi" htmlFor="setup-code" hint="Sayt ishlayotgan oynada «Sozlash kodi: ….» qatorida (Docker’da: docker compose logs site).">
          <input
            id="setup-code"
            className="input"
            value={form.code}
            onChange={set('code')}
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="0000-0000"
            style={{ fontVariantNumeric: 'tabular-nums', letterSpacing: '0.08em' }}
            required
          />
        </Field>
        <Field label="Login" htmlFor="setup-login" hint="Lotin harflari, raqam, «.», «_» yoki «-»; 3–40 belgi.">
          <input id="setup-login" className="input" value={form.login} onChange={set('login')} autoComplete="username" autoCapitalize="none" spellCheck={false} required />
        </Field>
        <Field label="Familiya va ism" htmlFor="setup-name">
          <input id="setup-name" className="input" value={form.fullName} onChange={set('fullName')} autoComplete="name" required />
        </Field>
        <Field label="Parol" htmlFor="setup-password" hint="Kamida 8 belgi, harf va raqam." error={weak}>
          <PasswordInput id="setup-password" value={form.password} onChange={set('password')} autoComplete="new-password" invalid={Boolean(weak)} />
        </Field>
        <Field label="Parolni takrorlang" htmlFor="setup-repeat" error={mismatch ? 'Parollar bir xil emas' : null}>
          <PasswordInput id="setup-repeat" value={form.repeat} onChange={set('repeat')} autoComplete="new-password" invalid={mismatch} />
        </Field>
        <Button
          type="submit"
          variant="primary"
          className="btn-block"
          loading={busy}
          disabled={!form.code || !form.login.trim() || form.fullName.trim().length < 3 || !form.password || Boolean(weak) || form.repeat !== form.password}
          icon={<ShieldCheck size={18} />}
        >
          Administratorni yaratish va kirish
        </Button>
      </form>
    </AuthLayout>
  );
}
