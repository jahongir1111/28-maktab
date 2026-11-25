import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router';
import { ShieldCheck } from 'lucide-react';
import { Button, Field, errorText } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { passwordProblem } from '../lib/password';
import { useToast } from '../lib/toast';
import { AuthLayout, PasswordInput } from './Login';

/**
 * Current password + a new one twice. The new one is checked while it is typed with the server's own rule
 * (length, the most used passwords, not made of the account's login), so the save is never refused for it.
 */
export function ChangePasswordForm({ onDone, currentLabel = 'Joriy parol' }) {
  const { user } = useAuth();
  const [f, setF] = useState({ current: '', next: '', repeat: '' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const problem = f.next ? passwordProblem(f.next, user?.login) : null;
  const mismatch = f.repeat && f.next !== f.repeat ? 'Parollar mos emas' : null;

  async function submit(e) {
    e.preventDefault();
    if (problem || mismatch) return;
    setBusy(true);
    setError(null);
    try {
      await api.post('/api/auth/change-password', { currentPassword: f.current, newPassword: f.next });
      onDone();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="form-grid" onSubmit={submit} noValidate>
      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}
      <Field label={currentLabel} htmlFor="cur">
        <PasswordInput id="cur" value={f.current} onChange={(v) => setF({ ...f, current: v })} autoComplete="current-password" />
      </Field>
      <Field label="Yangi parol" htmlFor="new" hint="Kamida 8 belgi, harf va raqam; loginingizga o‘xshamasin" error={problem}>
        <PasswordInput id="new" value={f.next} onChange={(v) => setF({ ...f, next: v })} autoComplete="new-password" invalid={Boolean(problem)} />
      </Field>
      <Field label="Yangi parolni takrorlang" htmlFor="rep" error={mismatch}>
        <PasswordInput id="rep" value={f.repeat} onChange={(v) => setF({ ...f, repeat: v })} autoComplete="new-password" invalid={Boolean(mismatch)} />
      </Field>
      <Button type="submit" variant="primary" loading={busy} disabled={!f.current || !f.next || !f.repeat || Boolean(problem || mismatch)} icon={<ShieldCheck size={18} />}>
        Parolni saqlash
      </Button>
    </form>
  );
}

export default function ChangePassword() {
  const { user, refresh, logout } = useAuth();
  const nav = useNavigate();
  const toast = useToast();
  if (!user) return <Navigate to="/login" replace />;
  return (
    <AuthLayout>
      <div className="stack" style={{ gap: 6 }}>
        <span className="eyebrow">Xavfsizlik</span>
        <h1>Yangi parol o‘rnating</h1>
        <p className="muted">Siz vaqtinchalik parol bilan kirdingiz. Davom etish uchun faqat o‘zingiz biladigan parol o‘rnating.</p>
        <p className="muted small" data-testid="own-login">
          Loginingiz: <b className="num">{user.login}</b>
        </p>
      </div>
      <ChangePasswordForm
        currentLabel="Joriy (vaqtinchalik) parol"
        onDone={async () => {
          await refresh();
          toast('Parol yangilandi');
          nav('/app', { replace: true });
        }}
      />
      <Button
        variant="ghost"
        onClick={() =>
          void logout().then(
            () => nav('/login'),
            (e) => toast(`Chiqib bo‘lmadi: ${errorText(e)}`, 'error'),
          )
        }
      >
        Chiqish
      </Button>
    </AuthLayout>
  );
}
