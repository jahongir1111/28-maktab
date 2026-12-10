import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Sheet, useToast } from '../components/Feedback';
import { KeyboardRoom } from '../components/KeyboardRoom';
import { AlertTriangle, KeyRound, LogIn, Server } from '../components/icons';
import { Glow, Logo } from '../components/Brand';
import { Button, Field, Txt } from '../components/ui';
import { ApiError, errorText } from '../lib/api';
import { useAuth } from '../lib/auth';
import { apiConfigured, apiUrl, BUILT_IN_API_URL } from '../lib/config';
import { displayServer, normalizeServer, probeServer, resetServer, saveServer, serverProblemText } from '../lib/server';
import { findServerOnWifi, type Progress } from '../lib/discover';
import { T, useAppTheme } from '../lib/theme';

export default function Login() {
  const { login, secondStep } = useAuth();
  const { c, scheme } = useAppTheme();
  const insets = useSafeAreaInsets();
  const [form, setForm] = useState({ login: '', password: '' });
  // Two-step sign-in: the password was right, the authenticator code comes next.
  const [challenge, setChallenge] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [server, setServer] = useState(apiUrl());
  const [serverOpen, setServerOpen] = useState(false);
  const custom = server !== BUILT_IN_API_URL;
  // The web preview talks to the site it is served from (no address of its own).
  const serverLabel = displayServer(server) || (Platform.OS === 'web' ? 'shu sayt bilan bir xil' : 'kiritilmagan');

  async function submit() {
    if ((challenge ? code.trim().length < 6 : !form.login.trim() || !form.password) || busy) return;
    setBusy(true);
    setError(null);
    try {
      const u = challenge ? await secondStep(challenge, code.trim()) : await login(form.login.trim(), form.password);
      if ('twoFactor' in u) {
        setChallenge(u.challenge);
        setCode('');
        return;
      }
      router.replace(u.mustChangePassword ? '/change-password' : '/home');
    } catch (e) {
      // An expired challenge (or 5 wrong codes): back to the password.
      if (e instanceof ApiError && e.code === 'challenge_expired') setChallenge(null);
      // Not «wrong password» but no 28-Global maktab server at this address (another site answered, or none):
      // say that plainly instead of passing on whatever text the other site sent.
      if (e instanceof ApiError && looksLikeServerProblem(e)) {
        const answer = await probeServer(apiUrl());
        if (!answer.ok) {
          setError(serverProblemText(apiUrl(), answer.reason));
          return;
        }
      }
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    // The password field and «Kirish» stay above the keyboard on Android too (components/KeyboardRoom.tsx).
    <KeyboardRoom style={{ backgroundColor: c.bg }} offset={0}>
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
          <AutoFind
            onFound={(url) => {
              setServer(url);
              setError(null);
            }}
          />
          {error && (
            <View style={[styles.alert, { backgroundColor: c.dangerSoft }]} accessibilityRole="alert" accessibilityLiveRegion="assertive">
              <AlertTriangle size={18} color={c.danger} />
              <Txt variant="bodySm" color={c.danger} style={{ flex: 1 }}>
                {error}
              </Txt>
            </View>
          )}
          {challenge ? (
            <>
              <Txt variant="body">Telefoningizdagi autentifikator ilovasidagi 6 xonali kodni yoki zaxira kodni kiriting.</Txt>
              <Field
                label="Tasdiqlash kodi"
                value={code}
                onChangeText={setCode}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="one-time-code"
                textContentType="oneTimeCode"
                keyboardType="default"
                maxLength={9}
                returnKeyType="go"
                onSubmitEditing={() => void submit()}
              />
              <Button title="Tasdiqlash" icon={LogIn} full loading={busy} disabled={code.trim().length < 6} onPress={() => void submit()} />
              <Button
                title="Orqaga"
                variant="secondary"
                full
                onPress={() => {
                  setChallenge(null);
                  setError(null);
                }}
              />
            </>
          ) : (
            <>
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
            </>
          )}
          <Pressable onPress={() => router.push('/forgot')} accessibilityRole="link" style={styles.link} hitSlop={6}>
            <KeyRound size={16} color={c.primaryText} />
            <Txt variant="label" color={c.primaryText}>
              Parolni unutdingizmi?
            </Txt>
          </Pressable>
          <Txt variant="caption" color={c.ink3} align="center">
            Hisoblarni maktab ma’muriyati beradi — ochiq ro‘yxatdan o‘tish yo‘q.
          </Txt>
          <Pressable
            onPress={() => setServerOpen(true)}
            accessibilityRole="button"
            accessibilityLabel={`Server: ${serverLabel}. O‘zgartirish`}
            style={[styles.server, { borderColor: custom ? c.warning : c.line, backgroundColor: custom ? c.warningSoft : 'transparent' }]}
            hitSlop={4}
          >
            <Server size={16} color={custom ? c.warning : c.ink3} />
            <Txt variant="caption" color={custom ? c.warning : c.ink3} style={{ flex: 1 }} numberOfLines={1}>
              Server: {serverLabel}
              {custom ? ' (o‘zgartirilgan)' : ''}
            </Txt>
            <Txt variant="label" color={c.primaryText}>
              O‘zgartirish
            </Txt>
          </Pressable>
        </View>
      </ScrollView>
      <ServerSheet
        visible={serverOpen}
        current={server}
        onClose={() => setServerOpen(false)}
        onSaved={(url) => {
          setServer(url);
          setError(null);
          setServerOpen(false);
        }}
      />
    </KeyboardRoom>
  );
}

/** The answer looks like it came from no 28-Global maktab server at all (worth asking the address what it is). */
function looksLikeServerProblem(e: ApiError): boolean {
  return e.status === 0 || e.status === 404 || e.status === 405 || e.status >= 500 || !/^[a-z0-9_]+$/.test(e.code);
}

/**
 * With no server yet (no built-in address, none saved) or a Wi-Fi computer that does not answer: the app looks
 * for the school's computer in this Wi-Fi by itself and goes straight to it (lib/discover.ts).
 */
function AutoFind({ onFound }: { onFound: (url: string) => void }) {
  const { c } = useAppTheme();
  const toast = useToast();
  const [state, setState] = useState<'idle' | 'search' | 'none'>('idle');
  const [progress, setProgress] = useState<Progress | null>(null);
  const cancel = useRef({ current: false }).current;
  const run = useCallback(async () => {
    setState('search');
    setProgress(null);
    const found = await findServerOnWifi(setProgress, cancel);
    if (cancel.current) return;
    if (found) {
      await saveServer(found);
      toast(`Server topildi: ${displayServer(found)}`);
      setState('idle');
      onFound(found);
    } else setState('none');
  }, [cancel, onFound, toast]);
  useEffect(() => {
    cancel.current = false;
    void (async () => {
      const needed = !apiConfigured() || (/^http:\/\//.test(apiUrl()) && !(await probeServer(apiUrl(), 2500)).ok);
      if (needed && !cancel.current) await run();
    })();
    return () => {
      cancel.current = true;
    };
  }, [cancel, run]);
  if (state === 'idle') return null;
  return (
    <View style={[styles.alert, { backgroundColor: state === 'none' ? c.warningSoft : c.surface2 }]} accessibilityRole="alert" accessibilityLiveRegion="polite">
      <AlertTriangle size={18} color={state === 'none' ? c.warning : c.ink3} />
      <View style={{ flex: 1, gap: 8 }}>
        <Txt variant="bodySm" color={state === 'none' ? c.warning : c.ink2}>
          {state === 'search'
            ? `Wi-Fi’dagi maktab kompyuteri qidirilmoqda…${progress ? ` ${Math.round((progress.done / progress.total) * 100)} %` : ''}`
            : 'Wi-Fi’da maktab kompyuteri topilmadi. Kompyuterda «npm run hammasi» (yoki «npm run telefon») ishlab turganini va telefon o‘sha Wi-Fi’da ekanini tekshiring, so‘ng qayta qidiring yoki pastdagi «Server» orqali manzilni yozing.'}
        </Txt>
        {state === 'none' ? <Button title="Qayta qidirish" variant="secondary" onPress={() => void run()} /> : null}
      </View>
    </View>
  );
}

/** Another 28-Global maktab server: the school's own address, or a computer in the same Wi-Fi (`npm run telefon`). */
function ServerSheet({ visible, current, onClose, onSaved }: { visible: boolean; current: string; onClose: () => void; onSaved: (url: string) => void }) {
  const { c } = useAppTheme();
  const toast = useToast();
  const [text, setText] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  // Each time it opens: the address in use (empty for the built-in one), no old message.
  useEffect(() => {
    if (!visible) return;
    setText(current === BUILT_IN_API_URL ? '' : current);
    setProblem(null);
  }, [visible, current]);

  async function check() {
    const n = normalizeServer(text);
    if (!n.ok) {
      setProblem(n.reason);
      return;
    }
    setChecking(true);
    setProblem(null);
    const answer = await probeServer(n.url);
    setChecking(false);
    if (!answer.ok) {
      setProblem(serverProblemText(n.url, answer.reason, 'dialog'));
      return;
    }
    await saveServer(n.url);
    toast(answer.databaseDown ? `Server saqlandi: ${displayServer(n.url)} — lekin uning bazasi hozir ishlamayapti` : `Server saqlandi: ${displayServer(n.url)}`);
    onSaved(n.url);
  }

  const [finding, setFinding] = useState(false);
  async function find() {
    setFinding(true);
    setProblem(null);
    const found = await findServerOnWifi();
    setFinding(false);
    if (!found) {
      setProblem('Wi-Fi’da maktab kompyuteri topilmadi: kompyuterda «npm run hammasi» ishlab turganini va telefon o‘sha Wi-Fi’da ekanini tekshiring.');
      return;
    }
    await saveServer(found);
    toast(`Server topildi: ${displayServer(found)}`);
    onSaved(found);
  }

  async function backToBuiltIn() {
    await resetServer();
    toast(`Standart server: ${displayServer(BUILT_IN_API_URL)}`);
    onSaved(BUILT_IN_API_URL);
  }

  return (
    <Sheet visible={visible} onClose={onClose} title="Server manzili">
      <View style={{ gap: 12 }}>
        <Txt variant="bodySm" color={c.ink2}>
          Odatda o‘zgartirish shart emas. Maktab serveri hali ishga tushmagan bo‘lsa — kompyuterda «npm run telefon» ko‘rsatgan manzilni yozing (masalan http://192.168.1.5:4000). Telefon va kompyuter
          bitta Wi-Fi’da bo‘lsin.
        </Txt>
        <Field
          label="Manzil"
          value={text}
          onChangeText={(v) => {
            setText(v);
            setProblem(null);
          }}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          placeholder={displayServer(BUILT_IN_API_URL) || 'https://28-globalmaktab.uz'}
          returnKeyType="go"
          onSubmitEditing={() => void check()}
          error={problem}
        />
        <Button title="Tekshirish va saqlash" icon={Server} full loading={checking} disabled={!text.trim()} onPress={() => void check()} />
        <Button title={finding ? 'Qidirilmoqda…' : 'Wi-Fi’dan avtomatik topish'} variant="secondary" full loading={finding} onPress={() => void find()} />
        {BUILT_IN_API_URL && current !== BUILT_IN_API_URL ? <Button title={`Standart: ${displayServer(BUILT_IN_API_URL)}`} variant="secondary" full onPress={() => void backToBuiltIn()} /> : null}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  hero: { paddingHorizontal: 24, paddingBottom: 72, gap: 6, overflow: 'hidden' },
  form: { marginTop: -44, marginHorizontal: 16, marginBottom: 24, padding: 20, borderRadius: T.radius.xl, borderWidth: StyleSheet.hairlineWidth, gap: 16 },
  alert: { flexDirection: 'row', gap: 10, padding: 12, borderRadius: T.radius.md },
  link: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 44 },
  server: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingHorizontal: 12, borderRadius: T.radius.md, borderWidth: 1 },
});
