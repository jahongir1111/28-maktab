import { useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { apiUrl } from '../../../lib/config';
import { router } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import {
  Bell,
  BellRing,
  Crown,
  FlaskConical,
  Info,
  KeyRound,
  Languages,
  Library,
  LogOut,
  MapPin,
  MapPinned,
  Megaphone,
  MessageCircle,
  Radio,
  Send,
  ShieldCheck,
  Sparkles,
  UsersRound,
  Video,
} from '../../../components/icons';
import { ConfirmDialog, useToast } from '../../../components/Feedback';
import { Screen } from '../../../components/Screen';
import { Badge, Button, Card, ListRow, Segmented, Txt } from '../../../components/ui';
import { errorText } from '../../../lib/api';
import { useAuth } from '../../../lib/auth';
import { CHAT_ROLES, useChatUnread } from '../../../lib/chat';
import { APP_VERSION } from '../../../lib/config';
import { initials, ROLE_LABEL } from '../../../lib/format';
import { languageName, usePack } from '../../../lib/language';
import { useAiStatus, useSubscription, useUnreadCount } from '../../../lib/queries';
import { PLAY_STORE } from '../../../lib/store';
import { T, useAppTheme, type ThemePref } from '../../../lib/theme';

const THEMES: { value: ThemePref; label: string }[] = [
  { value: 'system', label: 'Tizim' },
  { value: 'light', label: 'Yorug‘' },
  { value: 'dark', label: 'Tungi' },
];

/** Profile, secondary destinations, settings and sign-out. */
export default function More() {
  const { user, logout } = useAuth();
  const pack = usePack();
  const { c, pref, setPref } = useAppTheme();
  const toast = useToast();
  const unread = useUnreadCount().data ?? 0;
  const ai = useAiStatus();
  const premiumUser = user?.role === 'student' || user?.role === 'parent';
  const sub = useSubscription(premiumUser);
  const chatUnread = useChatUnread(Boolean(user && CHAT_ROLES.includes(user.role)));
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!user) return null;
  const owner = user.role === 'super_admin';
  // The platform owner has no school pages: no Ziyo, news, tests or library here.
  const hasAiTab = user.role === 'parent' || user.role === 'admin' || owner;
  const hasNewsTab = user.role === 'parent' || user.role === 'admin' || owner;
  const school = !owner;

  async function doLogout() {
    setBusy(true);
    try {
      await logout(); // the signed-in area redirects to the login screen
    } catch (e) {
      setBusy(false);
      setConfirm(false);
      toast(`${errorText(e)} Chiqish uchun server bilan aloqa kerak.`, 'error');
    }
  }

  return (
    <Screen title="Ko‘proq">
      <LinearGradient colors={['#0F2A57', '#06152E']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.profile}>
        <View style={styles.avatar}>
          <Txt variant="titleMd" color="#06152E" style={{ fontFamily: T.fonts.display[700] }}>
            {initials(user.fullName)}
          </Txt>
        </View>
        <View style={{ flex: 1, gap: 4 }}>
          <Txt variant="titleSm" color="#FFFFFF" numberOfLines={2}>
            {user.fullName}
          </Txt>
          <Txt variant="caption" color="#C6D3EA">
            {ROLE_LABEL[user.role]} ·{' '}
            <Txt raw variant="caption" color="#C6D3EA">
              {user.login}
            </Txt>
          </Txt>
        </View>
      </LinearGradient>

      <Card padded={false}>
        <View style={styles.group}>
          {!hasAiTab ? (
            <ListRow
              icon={Sparkles}
              iconTone="gold"
              title="Ziyo — AI yordamchi"
              subtitle={ai.data?.enabled ? 'Tushuntirish, reja va matn yozishda yordam' : 'Hali yoqilmagan'}
              onPress={() => router.push('/assistant')}
            />
          ) : null}
          {!hasNewsTab ? <ListRow icon={Megaphone} title="E’lonlar" subtitle="Maktab va sinf yangiliklari" onPress={() => router.push('/announcements')} /> : null}
          {user.role === 'student' || user.role === 'teacher' || user.role === 'admin' ? (
            <ListRow icon={FlaskConical} title="Testlar" subtitle={user.role === 'student' ? 'Ochiq testlar va natijalar' : 'Natijalar va tekshirish'} onPress={() => router.push('/exams')} />
          ) : null}
          {user.role !== 'super_admin' ? (
            <ListRow
              icon={Video}
              iconTone="cyan"
              title="Onlayn darslar"
              subtitle={user.role === 'parent' ? 'Farzandingiz darslari va video yozuvlar' : 'Video darslar, jonli dars va materiallar'}
              onPress={() => router.push('/online-lessons')}
            />
          ) : null}
          {user.role === 'student' || user.role === 'teacher' || user.role === 'admin' ? (
            <ListRow
              icon={Radio}
              iconTone="cyan"
              title="Jonli efir"
              subtitle={user.role === 'student' ? 'Sinfingiz jonli darslari' : 'Efirni boshlash, ishtirokchilar va yozuv'}
              onPress={() => router.push('/online-lessons?tab=live')}
            />
          ) : null}
          {user.role === 'admin' || user.role === 'teacher' || user.role === 'parent' ? (
            <ListRow
              icon={UsersRound}
              iconTone="cyan"
              title="Ota-onalar majlisi"
              subtitle={user.role === 'parent' ? 'Taklif, javob, jonli majlis va yozuv' : 'Majlis belgilash, jonli efir va javoblar'}
              onPress={() => router.push('/meetings')}
            />
          ) : null}
          {CHAT_ROLES.includes(user.role) ? (
            <ListRow
              icon={MessageCircle}
              title="Chat"
              subtitle={chatUnread.data ? `${chatUnread.data} ta o‘qilmagan xabar` : user.role === 'parent' ? 'Farzandingiz o‘qituvchilari va ma’muriyat' : 'Ota-onalar, o‘qituvchilar va ma’muriyat'}
              right={chatUnread.data ? <Badge text={chatUnread.data > 99 ? '99+' : String(chatUnread.data)} tone="blue" /> : undefined}
              onPress={() => router.push('/chat')}
            />
          ) : null}
          {school ? <ListRow icon={Library} iconTone="gold" title="Kutubxona" subtitle="Kitoblar, darsliklar va fayllar" onPress={() => router.push('/library')} /> : null}
          <ListRow
            icon={Bell}
            title="Bildirishnomalar"
            subtitle={unread > 0 ? `${unread} ta o‘qilmagan` : 'Hammasi o‘qilgan'}
            right={unread > 0 ? <Badge text={unread > 99 ? '99+' : String(unread)} tone="red" /> : undefined}
            onPress={() => router.push('/notifications')}
          />
          {user.role === 'student' ? <ListRow icon={MapPin} iconTone="cyan" title="Joylashuv" subtitle="Ota-ona so‘rovi, rozilik va ulashish" onPress={() => router.push('/location')} /> : null}
          {user.role === 'teacher' ? (
            <ListRow icon={MapPinned} iconTone="cyan" title="Hududdan chiqishlar" subtitle="Sinfingiz o‘quvchilari maktab hududidan chiqqanda — HA / YO‘Q" onPress={() => router.push('/zone-exits')} />
          ) : null}
          {premiumUser ? (
            <ListRow
              icon={Crown}
              iconTone="gold"
              title="Premium"
              subtitle={sub.data?.premium.active ? `Faol · ${sub.data.premium.daysLeft} kun qoldi` : PLAY_STORE ? 'Imkoniyatlar va holat' : 'Tariflar, to‘lov va to‘lovlar tarixi'}
              right={sub.data?.premium.active ? <Badge text="faol" tone="gold" /> : undefined}
              onPress={() => router.push('/premium')}
            />
          ) : null}
          {school ? <ListRow icon={Send} iconTone="cyan" title="Telegram bot" subtitle="Bildirishnomalarni Telegramda ham oling" onPress={() => router.push('/telegram')} /> : null}
          <ListRow icon={BellRing} title="Bildirishnoma sozlamalari" subtitle="Telegramga qaysilari kelsin" onPress={() => router.push('/notification-settings')} />
        </View>
      </Card>

      <Card>
        <View style={{ gap: 12 }}>
          <Txt variant="titleSm" accessibilityRole="header">
            Ko‘rinish
          </Txt>
          <Segmented label="Mavzu" value={pref} onChange={setPref} items={THEMES} />
          <ListRow icon={Languages} title="Til" subtitle={languageName(user.language ?? 'uz-Latn', pack?.tag === user.language ? pack : null)} onPress={() => router.push('/language')} />
          <ReportRow />
          <Txt variant="caption" color={c.ink3}>
            «Tizim» — telefon sozlamasiga qarab kunduzgi yoki tungi rejim.
          </Txt>
        </View>
      </Card>

      <Card padded={false}>
        <View style={styles.group}>
          {school ? (
            <ListRow
              icon={ShieldCheck}
              iconTone="cyan"
              title="Akkauntni tasdiqlash"
              subtitle={user.verified ? 'Tasdiqlangan' : 'SMS kod bilan tasdiqlang'}
              right={user.verified ? <Badge text="✓" tone="green" /> : undefined}
              onPress={() => router.push('/verify')}
            />
          ) : null}
          <ListRow icon={KeyRound} iconTone="gold" title="Parolni o‘zgartirish" onPress={() => router.push('/password')} />
          <ListRow icon={Info} title="Ilova versiyasi" subtitle={`28-Global maktab ${APP_VERSION}`} />
        </View>
      </Card>

      <Button title="Hisobdan chiqish" icon={LogOut} variant="danger" full onPress={() => setConfirm(true)} />

      <ConfirmDialog
        visible={confirm}
        title="Hisobdan chiqasizmi?"
        text="Bu qurilmadagi sessiya yopiladi. Qayta kirish uchun login va parol kerak bo‘ladi."
        confirmLabel="Chiqish"
        icon={LogOut}
        busy={busy}
        onConfirm={() => void doLogout()}
        onCancel={() => setConfirm(false)}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  profile: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 18, borderRadius: T.radius.xl, borderWidth: 1, borderColor: 'rgba(53,213,255,0.18)' },
  avatar: { width: 56, height: 56, borderRadius: 18, backgroundColor: '#FFC94D', alignItems: 'center', justifyContent: 'center' },
  group: { padding: 4 },
});

type Credit = { name: string; telegram: string | null; phone: string | null } | null;

/**
 * «Xato yoki kamchilik?» — the platform maker's Telegram (or phone) from «Sayt yaratuvchisi» on the server;
 * the person's own Telegram opens with the first words ready — nothing is sent by itself.
 */
function ReportRow() {
  const q = useQuery({
    queryKey: ['public-info-credit', apiUrl()],
    queryFn: async () => {
      const res = await fetch(`${apiUrl()}/api/public/info`, { headers: { Accept: 'application/json' } });
      return res.ok ? (((await res.json()) as { credit?: Credit }).credit ?? null) : null;
    },
    staleTime: 10 * 60_000,
  });
  const c = q.data;
  if (!c || (!c.telegram && !c.phone)) return null;
  const text = encodeURIComponent('Salom! 28-Global maktab ilovasida xato yoki kamchilik topdim.\n\nNima bo‘ldi: ');
  const href = c.telegram ? `https://t.me/${c.telegram}?text=${text}` : `tel:${c.phone}`;
  return (
    <ListRow
      icon={MessageCircle}
      title="Xato yoki kamchilik? Dasturchiga yozing"
      subtitle={c.telegram ? `Telegram: @${c.telegram}` : `Telefon: ${c.phone}`}
      onPress={() => void Linking.openURL(href)}
    />
  );
}
