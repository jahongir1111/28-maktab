import { useState } from 'react';
import { View } from 'react-native';
import { ShieldCheck } from './icons';
import { errorText } from '../lib/api';
import { useAuth } from '../lib/auth';
import { passwordProblem } from '../lib/password';
import { useAppTheme } from '../lib/theme';
import { Button, Field, Txt } from './ui';

/**
 * Current password + a new one twice. The new one is checked while it is typed with the server's own rule
 * (length, the most used passwords, not made of the account's login), so the save is never refused for it.
 */
export function PasswordForm({ onDone, currentLabel = 'Joriy parol' }: { onDone: () => void; currentLabel?: string }) {
  const { changePassword, user } = useAuth();
  const { c } = useAppTheme();
  const [f, setF] = useState({ current: '', next: '', repeat: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const problem = f.next ? passwordProblem(f.next, user?.login) : null;
  const mismatch = f.repeat && f.next !== f.repeat ? 'Parollar mos emas' : null;
  const ready = Boolean(f.current && f.next && f.repeat && !problem && !mismatch);

  async function submit() {
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    try {
      await changePassword(f.current, f.next);
      onDone();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={{ gap: 16 }}>
      {error && (
        <Txt variant="bodySm" color={c.danger} accessibilityRole="alert">
          {error}
        </Txt>
      )}
      <Field label={currentLabel} secure value={f.current} onChangeText={(v) => setF((x) => ({ ...x, current: v }))} autoComplete="current-password" textContentType="password" />
      <Field
        label="Yangi parol"
        secure
        value={f.next}
        onChangeText={(v) => setF((x) => ({ ...x, next: v }))}
        hint="Kamida 8 belgi, harf va raqam; loginingizga o‘xshamasin"
        error={problem}
        autoComplete="new-password"
        textContentType="newPassword"
      />
      <Field
        label="Yangi parolni takrorlang"
        secure
        value={f.repeat}
        onChangeText={(v) => setF((x) => ({ ...x, repeat: v }))}
        error={mismatch}
        autoComplete="new-password"
        textContentType="newPassword"
        onSubmitEditing={() => void submit()}
      />
      <Button title="Parolni saqlash" icon={ShieldCheck} full loading={busy} disabled={!ready} onPress={() => void submit()} />
    </View>
  );
}
