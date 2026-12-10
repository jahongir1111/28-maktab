import { useState } from 'react';
import { Linking, Platform, StyleSheet, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import { CheckCircle2, Copy, ExternalLink, Link2, Send, Unlink } from '../../components/icons';
import { ConfirmDialog, useToast } from '../../components/Feedback';
import { Screen } from '../../components/Screen';
import { Async, Badge, Button, Card, Field, Txt } from '../../components/ui';
import { api, errorText } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { fmtDateTime, ROLE_LABEL } from '../../lib/format';
import { T, useAppTheme } from '../../lib/theme';
import { PLAY_STORE } from '../../lib/store';

type Status = { linked: { bot: string; linkedAt: string }[]; botUsername: string | null };
type LinkCode = { code: string; expiresInMinutes: number; deepLink: string | null; botUsername: string | null };

const MONO = Platform.select({ ios: 'Menlo', android: 'monospace', default: 'ui-monospace, Menlo, Consolas, monospace' });

type Identity = {
  linked: boolean;
  telegramUsername: string | null;
  telegramUserId: number | null;
  verifiedAt: string | null;
  botUsername: string | null;
  pending: { status: 'started' | 'identify' | 'code_sent'; expiresAt: string; codeExpiresAt: string | null; codeAttemptsLeft: number } | null;
};
type Started = { payload: string; expiresAt: string; botUsername: string | null; deepLink: string | null };

const STEP_TEXT: Record<string, string> = {
  started: 'Botni oching va «Start» ni bosing.',
  identify: 'Botga 28-Global maktab loginingizni yoki ro‘yxatdan o‘tgan telefon raqamingizni yuboring.',
  code_sent: 'Bot bergan 6 xonali kodni pastga kiriting.',
};

/**
 * The person's own Telegram account, linked through the account bot (@user28_cod_bot): deep link from
 * here, login or phone in the bot, the bot's code typed back here. Without a running account bot the
 * older per-role bot linking is shown.
 */
export default function TelegramScreen() {
  const identity = useQuery({
    queryKey: ['tg-identity'],
    queryFn: () => api.get<Identity>('/api/me/telegram-identity'),
    refetchInterval: (q) => (q.state.data?.pending ? 3000 : false),
  });
  const d = identity.data;
  if (d && !d.linked && !d.pending && !d.botUsername) return <LegacyTelegramScreen />;
  return (
    <Screen header={false} onRefresh={() => void identity.refetch()} refreshing={identity.isRefetching}>
      <Async q={identity}>{(s) => <IdentityBody s={s} />}</Async>
    </Screen>
  );
}

function IdentityBody({ s }: { s: Identity }) {
  const { c } = useAppTheme();
  const qc = useQueryClient();
  const toast = useToast();
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [action, setAction] = useState<'switch' | 'unlink' | null>(null);
  const { refresh: refreshMe } = useAuth();
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['tg-identity'] });
    // Linking or unlinking also changes whether the account counts as verified.
    void qc.invalidateQueries({ queryKey: ['verification'] });
    void refreshMe?.();
  };
  const start = useMutation({
    mutationFn: (pw?: string) => api.post<Started>('/api/me/telegram-identity/start', pw ? { password: pw } : {}),
    onSuccess: (data) => {
      setPassword('');
      setAction(null);
      refresh();
      if (data.deepLink) void Linking.openURL(data.deepLink);
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  const confirm = useMutation({
    mutationFn: () => api.post('/api/me/telegram-identity/confirm', { code }),
    onSuccess: () => {
      setCode('');
      toast('Telegram akkaunti muvaffaqiyatli ulandi.');
      refresh();
    },
  });
  const cancel = useMutation({ mutationFn: () => api.post('/api/me/telegram-identity/cancel', {}), onSuccess: refresh });
  const unlink = useMutation({
    mutationFn: () => api.post('/api/me/telegram-identity/unlink', { password }),
    onSuccess: () => {
      setPassword('');
      setAction(null);
      toast('Telegram akkaunti uzildi');
      refresh();
    },
  });

  if (s.linked) {
    return (
      <Card>
        <View style={{ gap: 12 }}>
          <View style={styles.row}>
            <CheckCircle2 size={22} color={c.success} />
            <Txt variant="titleSm" style={{ flex: 1 }}>
              Telegram akkaunti muvaffaqiyatli ulandi.
            </Txt>
          </View>
          <Txt variant="bodySm" color={c.ink2}>
            {`${s.telegramUsername ? `@${s.telegramUsername}` : 'Telegram'} · ID ${s.telegramUserId} · ${fmtDateTime(s.verifiedAt!)}. Bildirishnomalar shu Telegram’ga keladi${PLAY_STORE ? '' : '; Premium — @super_adminuz_bot orqali'}.`}
          </Txt>
          {s.botUsername ? <Button title="Botni ochish" icon={ExternalLink} variant="secondary" onPress={() => void Linking.openURL(`https://t.me/${s.botUsername}`)} /> : null}
          {action ? (
            <View style={{ gap: 10 }}>
              <Field
                label={action === 'unlink' ? 'Uzish uchun parolingiz' : 'Almashtirish uchun parolingiz'}
                secure
                value={password}
                onChangeText={setPassword}
                autoComplete="current-password"
                hint="Xavfsizlik uchun parol qayta so‘raladi."
                error={action === 'unlink' && unlink.error ? errorText(unlink.error) : null}
              />
              <Button
                title={action === 'unlink' ? 'Uzishni tasdiqlash' : 'Davom etish'}
                variant={action === 'unlink' ? 'danger' : 'primary'}
                full
                disabled={!password}
                loading={unlink.isPending || start.isPending}
                onPress={() => (action === 'unlink' ? unlink.mutate() : start.mutate(password))}
              />
              <Button
                title="Bekor qilish"
                variant="ghost"
                full
                onPress={() => {
                  setAction(null);
                  setPassword('');
                }}
              />
            </View>
          ) : (
            <>
              <Button title="Boshqa akkauntga almashtirish" icon={Link2} variant="secondary" onPress={() => setAction('switch')} />
              <Button title="Telegram’ni uzish" icon={Unlink} variant="danger" onPress={() => setAction('unlink')} />
            </>
          )}
        </View>
      </Card>
    );
  }

  const p = s.pending;
  return (
    <Card>
      <View style={{ gap: 12 }}>
        <View style={styles.row}>
          <View style={[styles.tg, { backgroundColor: c.accentSoft }]}>
            <Send size={20} color={c.accent} />
          </View>
          <View style={{ flex: 1 }}>
            <Txt variant="titleSm">Telegram akkauntini bog‘lash</Txt>
            <Txt variant="caption" color={c.ink3}>
              @{s.botUsername ?? 'user28_cod_bot'}
            </Txt>
          </View>
        </View>
        {!p ? (
          <>
            <Txt variant="bodySm" color={c.ink2}>
              {PLAY_STORE
                ? 'Bildirishnomalar Telegram’ga keladi va akkauntingiz tasdiqlanadi. Bot parolingizni hech qachon so‘ramaydi.'
                : 'Bildirishnomalar Telegram’ga keladi, akkauntingiz tasdiqlanadi va Premium’ni @super_adminuz_bot orqali sotib olasiz. Bot parolingizni hech qachon so‘ramaydi.'}
            </Txt>
            <Button title="Telegram akkauntini bog‘lash" icon={Send} full disabled={!s.botUsername} loading={start.isPending} onPress={() => start.mutate(undefined)} />
          </>
        ) : (
          <>
            <Badge text={p.status === 'code_sent' ? 'Kod yuborildi' : p.status === 'identify' ? 'Bot kutmoqda' : 'Botni oching'} tone="blue" />
            <Txt variant="bodySm" color={c.ink2}>
              {`${STEP_TEXT[p.status] ?? ''} Havola ${fmtDateTime(p.expiresAt)} gacha amal qiladi.`}
            </Txt>
            {start.data?.deepLink ? <Button title="Botni ochish" icon={ExternalLink} variant="secondary" full onPress={() => void Linking.openURL(start.data!.deepLink!)} /> : null}
            <Field
              label="Botdan kelgan kod"
              keyboardType="number-pad"
              textContentType="oneTimeCode"
              autoComplete="one-time-code"
              maxLength={7}
              value={code}
              onChangeText={(v) => setCode(v.replace(/[^\d ]/g, ''))}
              placeholder="123456"
              hint={`Urinishlar: ${p.codeAttemptsLeft} ta qoldi`}
              error={confirm.error ? errorText(confirm.error) : null}
            />
            <Button
              title="Tasdiqlash"
              icon={CheckCircle2}
              full
              disabled={code.replace(/\D/g, '').length !== 6 || p.status !== 'code_sent'}
              loading={confirm.isPending}
              onPress={() => confirm.mutate()}
            />
            <Button title="Bekor qilish" variant="ghost" full loading={cancel.isPending} onPress={() => cancel.mutate()} />
          </>
        )}
      </View>
    </Card>
  );
}

/** Link this account to the role's Telegram bot with a one-time code (per-role bots, older setups). */
function LegacyTelegramScreen() {
  const { user } = useAuth();
  const { c } = useAppTheme();
  const qc = useQueryClient();
  const toast = useToast();
  const status = useQuery({ queryKey: ['telegram-status'], queryFn: () => api.get<Status>('/api/telegram/status') });
  const [code, setCode] = useState<LinkCode | null>(null);
  const [confirm, setConfirm] = useState(false);

  const issue = useMutation({
    mutationFn: () => api.post<LinkCode>('/api/telegram/link-code'),
    onSuccess: setCode,
    onError: (e) => toast(errorText(e), 'error'),
  });
  const unlink = useMutation({
    mutationFn: () => api.del('/api/telegram/link'),
    onSuccess: () => {
      setConfirm(false);
      setCode(null);
      void qc.invalidateQueries({ queryKey: ['telegram-status'] });
      toast('Telegram uzildi');
    },
    onError: (e) => toast(errorText(e), 'error'),
  });

  const role = user?.role ?? 'student';
  const botName = `${ROLE_LABEL[role]} boti`;

  return (
    <Screen header={false} onRefresh={() => void status.refetch()} refreshing={status.isRefetching}>
      <Async q={status}>
        {(s) => {
          const link = s.linked.find((l) => l.bot === role);
          if (link) {
            return (
              <Card>
                <View style={{ gap: 12 }}>
                  <View style={styles.row}>
                    <CheckCircle2 size={22} color={c.success} />
                    <Txt variant="titleSm" style={{ flex: 1 }}>
                      Telegram ulangan
                    </Txt>
                    <Badge text="Faol" tone="green" />
                  </View>
                  <Txt variant="bodySm" color={c.ink2}>
                    {`${botName}${s.botUsername ? ` (@${s.botUsername})` : ''} orqali baho, vazifa, davomat va e’lonlar haqida xabar olasiz. Ulangan: ${fmtDateTime(link.linkedAt)}.`}
                  </Txt>
                  {s.botUsername ? <Button title="Botni ochish" icon={ExternalLink} variant="secondary" onPress={() => void Linking.openURL(`https://t.me/${s.botUsername}`)} /> : null}
                  <Button title="Telegramni uzish" icon={Unlink} variant="danger" onPress={() => setConfirm(true)} />
                </View>
              </Card>
            );
          }
          if (!s.botUsername) {
            return (
              <Card>
                <View style={{ gap: 8 }}>
                  <Txt variant="titleSm">{botName} hali sozlanmagan</Txt>
                  <Txt variant="bodySm" color={c.ink2}>
                    Maktab ma’muriyati botni ishga tushirgach, shu yerdan hisobingizni bir bosishda ulay olasiz.
                  </Txt>
                </View>
              </Card>
            );
          }
          return (
            <>
              <Card>
                <View style={{ gap: 12 }}>
                  <View style={styles.row}>
                    <View style={[styles.tg, { backgroundColor: c.accentSoft }]}>
                      <Send size={20} color={c.accent} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Txt variant="titleSm">{botName}</Txt>
                      <Txt variant="caption" color={c.ink3}>
                        @{s.botUsername}
                      </Txt>
                    </View>
                  </View>
                  <Txt variant="bodySm" color={c.ink2}>
                    Baho, uy vazifasi, davomat va e’lonlar haqidagi xabarlar Telegramga ham keladi. Ulash uchun bir martalik kod oling.
                  </Txt>
                  {!code ? <Button title="Ulash kodini olish" icon={Link2} full loading={issue.isPending} onPress={() => issue.mutate()} /> : null}
                </View>
              </Card>
              {code ? (
                <Card>
                  <View style={{ gap: 12 }}>
                    <Txt variant="label" color={c.ink2}>
                      Bir martalik kod · {code.expiresInMinutes} daqiqa amal qiladi
                    </Txt>
                    <View style={[styles.code, { backgroundColor: c.surface2, borderColor: c.line }]}>
                      <Txt raw selectable variant="titleMd" style={{ fontFamily: MONO, letterSpacing: 0.5 }} align="center">
                        {code.code}
                      </Txt>
                    </View>
                    {code.deepLink ? <Button title="Telegramda ochish" icon={ExternalLink} full onPress={() => void Linking.openURL(code.deepLink!)} /> : null}
                    <Button
                      title="Kodni nusxalash"
                      icon={Copy}
                      variant="secondary"
                      full
                      onPress={() =>
                        void Clipboard.setStringAsync(`/start ${code.code}`).then(
                          () => toast('Nusxalandi: /start buyrug‘i bilan'),
                          () => toast('Nusxa olib bo‘lmadi', 'error'),
                        )
                      }
                    />
                    <Txt variant="caption" color={c.ink3}>
                      «Telegramda ochish» botni kod bilan ochadi — «Start» tugmasini bosing. Yoki botga /start va kodni yuboring. Ulangach shu sahifani pastga torting.
                    </Txt>
                  </View>
                </Card>
              ) : null}
            </>
          );
        }}
      </Async>
      <ConfirmDialog
        visible={confirm}
        title="Telegram uzilsinmi?"
        text="Bot orqali xabarlar kelmay qoladi. Istalgan vaqtda qayta ulash mumkin."
        confirmLabel="Uzish"
        icon={Unlink}
        busy={unlink.isPending}
        onConfirm={() => unlink.mutate()}
        onCancel={() => setConfirm(false)}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  tg: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  code: { padding: 16, borderRadius: T.radius.md, borderWidth: StyleSheet.hairlineWidth },
});
