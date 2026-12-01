import { View } from 'react-native';
import { Redirect, Stack } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { OfflineBanner } from '../../components/Brand';
import { ShareBanner } from '../../components/ShareBanner';
import { useAuth } from '../../lib/auth';
import { useLiveEvents } from '../../lib/live';
import { useTitleFont, useTr } from '../../lib/language';
import { useOnline } from '../../lib/net';
import { useAppTheme } from '../../lib/theme';

/** Signed-in area. Guards every screen below it on the client; the server guards the data. */
export default function AppLayout() {
  const { status, user } = useAuth();
  const { c } = useAppTheme();
  const online = useOnline();
  const insets = useSafeAreaInsets();
  const tr = useTr();
  const titleFont = useTitleFont();
  useLiveEvents(status === 'signedIn' && Boolean(user) && !user?.mustChangePassword);
  if (status === 'loading') return null;
  if (status !== 'signedIn' || !user) return <Redirect href="/login" />;
  if (user.mustChangePassword) return <Redirect href="/change-password" />;

  const header = {
    headerShown: true,
    headerStyle: { backgroundColor: c.bg },
    headerTintColor: c.ink,
    headerShadowVisible: false,
    headerTitleStyle: { fontFamily: titleFont, fontSize: 18 },
    headerBackButtonDisplayMode: 'minimal' as const,
  };
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      {!online && (
        <View style={{ paddingTop: insets.top, backgroundColor: '#FFC94D' }}>
          <OfflineBanner />
        </View>
      )}
      {user.role === 'student' ? <ShareBanner top={online ? insets.top : 0} /> : null}
      <Stack screenOptions={{ contentStyle: { backgroundColor: c.bg }, animation: 'slide_from_right' }}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="child/[id]" options={{ ...header, title: tr('Farzand') }} />
        <Stack.Screen name="assistant" options={{ ...header, title: tr('Ziyo — AI yordamchi') }} />
        <Stack.Screen name="notifications" options={{ ...header, title: tr('Bildirishnomalar') }} />
        <Stack.Screen name="announcements" options={{ ...header, title: tr('E’lonlar') }} />
        <Stack.Screen name="new-announcement" options={{ ...header, title: tr('Yangi e’lon'), presentation: 'modal' }} />
        <Stack.Screen name="new-homework" options={{ ...header, title: tr('Yangi uy vazifasi'), presentation: 'modal' }} />
        <Stack.Screen name="telegram" options={{ ...header, title: tr('Telegramni ulash') }} />
        <Stack.Screen name="password" options={{ ...header, title: tr('Parolni o‘zgartirish') }} />
        <Stack.Screen name="verify" options={{ ...header, title: tr('Akkauntni tasdiqlash') }} />
        <Stack.Screen name="premium" options={{ ...header, title: tr('Premium') }} />
        <Stack.Screen name="location" options={{ ...header, title: tr('Joylashuv') }} />
        <Stack.Screen name="zone-exits" options={{ ...header, title: tr('Hududdan chiqishlar') }} />
        <Stack.Screen name="exams" options={{ ...header, title: tr('Testlar') }} />
        <Stack.Screen name="exam/[id]" options={{ ...header, title: tr('Test'), gestureEnabled: false }} />
        <Stack.Screen name="attempt/[id]" options={{ ...header, title: tr('Natija') }} />
        <Stack.Screen name="teacher-exam/[id]" options={{ ...header, title: tr('Test natijalari') }} />
        <Stack.Screen name="online-lessons" options={{ ...header, title: tr('Onlayn darslar') }} />
        <Stack.Screen name="lesson/[id]" options={{ ...header, title: tr('Onlayn dars') }} />
        <Stack.Screen name="live/[kind]/[id]" options={{ headerShown: false, gestureEnabled: false, animation: 'fade' }} />
        <Stack.Screen name="meetings" options={{ ...header, title: tr('Ota-onalar majlisi') }} />
        <Stack.Screen name="meeting/[id]" options={{ ...header, title: tr('Ota-onalar majlisi') }} />
        <Stack.Screen name="new-meeting" options={{ ...header, title: tr('Ota-onalar majlisi'), presentation: 'modal' }} />
        <Stack.Screen name="new-live-lesson" options={{ ...header, title: tr('Jonli efir'), presentation: 'modal' }} />
        <Stack.Screen name="library" options={{ ...header, title: tr('Kutubxona') }} />
        <Stack.Screen name="notification-settings" options={{ ...header, title: tr('Bildirishnoma sozlamalari') }} />
        <Stack.Screen name="language" options={{ ...header, title: tr('Til') }} />
        <Stack.Screen name="chat/index" options={{ ...header, title: tr('Chat') }} />
        <Stack.Screen name="chat/new" options={{ ...header, title: tr('Yangi suhbat'), presentation: 'modal' }} />
        <Stack.Screen name="chat/[id]" options={{ ...header, title: tr('Chat') }} />
      </Stack>
    </View>
  );
}
