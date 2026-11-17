import { useState } from 'react';
import { View } from 'react-native';
import { ShieldCheck } from './icons';
import { errorText } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useAppTheme } from '../lib/theme';
import { Button, Field, Txt } from './ui';

/** Same rule as the server (lib/password.ts) and the web app: 8–128 characters, a letter and a digit. */
export function passwordProblem(p: string): string | null {
  if (p.length < 8) return 'Kamida 8 belgi';
  if (p.length > 128) return 'Ko‘pi bilan 128 belgi';
  if (!/[A-Za-zЀ-ӿ]/.test(p)) return 'Kamida bitta harf bo‘lsin';
  if (!/\d/.test(p)) return 'Kamida bitta raqam bo‘lsin';
  return null;
}

export function PasswordForm({ onDone, currentLabel = 'Joriy parol' }: { onDone: () => void; currentLabel?: string }) {
  const { changePassword } = useAuth();
  const { c } = useAppTheme();
  const [f, setF] = useState({ current: '', next: '', repeat: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const problem = f.next ? passwordProblem(f.next) : null;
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
        hint="Kamida 8 belgi, harf va raqam"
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
