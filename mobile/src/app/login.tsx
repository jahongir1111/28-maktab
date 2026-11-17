import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AlertTriangle, KeyRound, LogIn } from '../components/icons';
import { Glow, Logo } from '../components/Brand';
import { Button, Field, Txt } from '../components/ui';
import { errorText } from '../lib/api';
import { useAuth } from '../lib/auth';
import { API_CONFIGURED } from '../lib/config';
import { T, useAppTheme } from '../lib/theme';

export default function Login() {
  const { login } = useAuth();
  const { c, scheme } = useAppTheme();
  const insets = useSafeAreaInsets();
  const [form, setForm] = useState({ login: '', password: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (!form.login.trim() || !form.password || busy) return;
    setBusy(true);
    setError(null);
    try {
      const u = await login(form.login.trim(), form.password);
      router.replace(u.mustChangePassword ? '/change-password' : '/home');
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: c.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={{ flexGrow: 1 }} keyboardShouldPersistTaps="handled">
        <LinearGradient colors={['#0A2045', '#06152E']} style={[styles.hero, { paddingTop: insets.top + 24 }]}>
          <Glow size={360} opacity={0.55} style={{ right: -150, top: -150 }} />
          <Logo light />
          <Txt variant="displayMd" color="#FFFFFF" style={{ marginTop: 28, fontSize: 32, lineHeight: 37 }} accessibilityRole="header">
            Xush kelibsiz
          </Txt>
          <Txt variant="body" color="#C6D3EA">
            Maktab bergan login va parolingiz bilan kiring.
          </Txt>
        </LinearGradient>

        <View style={[styles.form, { backgroundColor: c.surface, borderColor: c.line }, scheme === 'light' ? T.elevation.e2 : null]}>
          {!API_CONFIGURED && (
            <View style={[styles.alert, { backgroundColor: c.warningSoft }]} accessibilityRole="alert">
              <AlertTriangle size={18} color={c.warning} />
              <Txt variant="bodySm" color={c.warning} style={{ flex: 1 }}>
                Ilova server manzilisiz yig‘ilgan (EXPO_PUBLIC_API_URL). Ma’muriyatga xabar bering.
              </Txt>
            </View>
          )}
          {error && (
            <View style={[styles.alert, { backgroundColor: c.dangerSoft }]} accessibilityRole="alert" accessibilityLiveRegion="assertive">
              <AlertTriangle size={18} color={c.danger} />
              <Txt variant="bodySm" color={c.danger} style={{ flex: 1 }}>
                {error}
              </Txt>
            </View>
          )}
          <Field
            label="Login"
            value={form.login}
            onChangeText={(v) => setForm((f) => ({ ...f, login: v }))}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="username"
            textContentType="username"
            returnKeyType="next"
            placeholder="masalan: aliyev.a"
          />
          <Field
            label="Parol"
            secure
            value={form.password}
            onChangeText={(v) => setForm((f) => ({ ...f, password: v }))}
            autoComplete="current-password"
            textContentType="password"
            returnKeyType="go"
            onSubmitEditing={() => void submit()}
          />
          <Button title="Kirish" icon={LogIn} full loading={busy} disabled={!form.login.trim() || !form.password} onPress={() => void submit()} />
          <Pressable onPress={() => router.push('/forgot')} accessibilityRole="link" style={styles.link} hitSlop={6}>
            <KeyRound size={16} color={c.primaryText} />
            <Txt variant="label" color={c.primaryText}>
              Parolni unutdingizmi?
            </Txt>
          </Pressable>
          <Txt variant="caption" color={c.ink3} align="center">
            Hisoblarni maktab ma’muriyati beradi — ochiq ro‘yxatdan o‘tish yo‘q.
          </Txt>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  hero: { paddingHorizontal: 24, paddingBottom: 72, gap: 6, overflow: 'hidden' },
  form: { marginTop: -44, marginHorizontal: 16, marginBottom: 24, padding: 20, borderRadius: T.radius.xl, borderWidth: StyleSheet.hairlineWidth, gap: 16 },
  alert: { flexDirection: 'row', gap: 10, padding: 12, borderRadius: T.radius.md },
  link: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 44 },
});
