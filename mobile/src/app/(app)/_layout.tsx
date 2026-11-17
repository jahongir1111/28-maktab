import { View } from 'react-native';
import { Redirect, Stack } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { OfflineBanner } from '../../components/Brand';
import { ShareBanner } from '../../components/ShareBanner';
import { useAuth } from '../../lib/auth';
import { useLiveEvents } from '../../lib/live';
import { useOnline } from '../../lib/net';
import { T, useAppTheme } from '../../lib/theme';

/** Signed-in area. Guards every screen below it on the client; the server guards the data. */
export default function AppLayout() {
  const { status, user } = useAuth();
  const { c } = useAppTheme();
  const online = useOnline();
  const insets = useSafeAreaInsets();
  useLiveEvents(status === 'signedIn' && Boolean(user) && !user?.mustChangePassword);
  if (status === 'loading') return null;
  if (status !== 'signedIn' || !user) return <Redirect href="/login" />;
  if (user.mustChangePassword) return <Redirect href="/change-password" />;

  const header = {
    headerShown: true,
    headerStyle: { backgroundColor: c.bg },
    headerTintColor: c.ink,
    headerShadowVisible: false,
    headerTitleStyle: { fontFamily: T.fonts.display[600], fontSize: 18 },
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
        <Stack.Screen name="child/[id]" options={{ ...header, title: 'Farzand' }} />
        <Stack.Screen name="assistant" options={{ ...header, title: 'Ziyo — AI yordamchi' }} />
        <Stack.Screen name="notifications" options={{ ...header, title: 'Bildirishnomalar' }} />
        <Stack.Screen name="announcements" options={{ ...header, title: 'E’lonlar' }} />
        <Stack.Screen name="new-announcement" options={{ ...header, title: 'Yangi e’lon', presentation: 'modal' }} />
        <Stack.Screen name="new-homework" options={{ ...header, title: 'Yangi uy vazifasi', presentation: 'modal' }} />
        <Stack.Screen name="telegram" options={{ ...header, title: 'Telegramni ulash' }} />
        <Stack.Screen name="password" options={{ ...header, title: 'Parolni o‘zgartirish' }} />
        <Stack.Screen name="verify" options={{ ...header, title: 'Akkauntni tasdiqlash' }} />
        <Stack.Screen name="premium" options={{ ...header, title: 'Premium' }} />
        <Stack.Screen name="location" options={{ ...header, title: 'Joylashuv' }} />
        <Stack.Screen name="exams" options={{ ...header, title: 'Testlar' }} />
        <Stack.Screen name="exam/[id]" options={{ ...header, title: 'Test', gestureEnabled: false }} />
        <Stack.Screen name="attempt/[id]" options={{ ...header, title: 'Natija' }} />
        <Stack.Screen name="teacher-exam/[id]" options={{ ...header, title: 'Test natijalari' }} />
        <Stack.Screen name="online-lessons" options={{ ...header, title: 'Onlayn darslar' }} />
        <Stack.Screen name="lesson/[id]" options={{ ...header, title: 'Onlayn dars' }} />
        <Stack.Screen name="live/[kind]/[id]" options={{ headerShown: false, gestureEnabled: false, animation: 'fade' }} />
        <Stack.Screen name="meetings" options={{ ...header, title: 'Ota-onalar majlisi' }} />
        <Stack.Screen name="meeting/[id]" options={{ ...header, title: 'Ota-onalar majlisi' }} />
        <Stack.Screen name="new-meeting" options={{ ...header, title: 'Ota-onalar majlisi', presentation: 'modal' }} />
        <Stack.Screen name="new-live-lesson" options={{ ...header, title: 'Jonli efir rejalashtirish', presentation: 'modal' }} />
        <Stack.Screen name="library" options={{ ...header, title: 'Kutubxona' }} />
        <Stack.Screen name="notification-settings" options={{ ...header, title: 'Bildirishnoma sozlamalari' }} />
        <Stack.Screen name="language" options={{ ...header, title: 'Til' }} />
      </Stack>
    </View>
  );
}
