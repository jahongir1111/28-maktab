import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider, type ErrorBoundaryProps } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import * as SystemUI from 'expo-system-ui';
import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
// Per-weight entry points: only the weights the design uses end up in the app bundle.
import { SpaceGrotesk_500Medium } from '@expo-google-fonts/space-grotesk/500Medium';
import { SpaceGrotesk_600SemiBold } from '@expo-google-fonts/space-grotesk/600SemiBold';
import { SpaceGrotesk_700Bold } from '@expo-google-fonts/space-grotesk/700Bold';
import { Manrope_400Regular } from '@expo-google-fonts/manrope/400Regular';
import { Manrope_500Medium } from '@expo-google-fonts/manrope/500Medium';
import { Manrope_600SemiBold } from '@expo-google-fonts/manrope/600SemiBold';
import { Manrope_700Bold } from '@expo-google-fonts/manrope/700Bold';
import { Manrope_800ExtraBold } from '@expo-google-fonts/manrope/800ExtraBold';
import { ToastProvider } from '../components/Feedback';
import { Intro, INTRO_SUPPORTED } from '../components/Intro';
// Defines the closed-app location task when the app starts (the phone may wake it): lib/backgroundLocation.ts.
import '../lib/backgroundLocation';
import { ApiError } from '../lib/api';
import { AuthProvider, useAuth } from '../lib/auth';
import { LanguageLoader } from '../lib/language';
import { setupQueryEnvironment } from '../lib/net';
import { installErrorReporting, reportError } from '../lib/report';
import { loadSavedServer } from '../lib/server';
import { UpdatePrompt } from '../components/UpdatePrompt';
import { AppThemeProvider, T, useAppTheme } from '../lib/theme';

void SplashScreen.preventAutoHideAsync();
installErrorReporting();

/** A screen crashed: tell the director's monitoring once and offer to try again (no data is lost). */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  useEffect(() => {
    reportError(error);
    void SplashScreen.hideAsync();
  }, [error]);
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 24, backgroundColor: '#06152E' }}>
      <Text style={{ color: '#FFFFFF', fontSize: 20, fontWeight: '700', textAlign: 'center' }}>Kutilmagan xatolik</Text>
      <Text style={{ color: '#C6D3EA', fontSize: 15, textAlign: 'center', maxWidth: 360 }}>
        Ilovada xato yuz berdi va u maktab ma’muriyatiga xabar qilindi. Ma’lumotlaringiz saqlangan — qayta urinib ko‘ring.
      </Text>
      <Pressable
        accessibilityRole="button"
        onPress={() => void retry()}
        style={({ pressed }) => ({ minHeight: 48, paddingHorizontal: 22, borderRadius: 14, justifyContent: 'center', backgroundColor: '#FFC94D', opacity: pressed ? 0.85 : 1 })}
      >
        <Text style={{ color: '#06152E', fontSize: 16, fontWeight: '800' }}>Qayta urinish</Text>
      </Pressable>
    </View>
  );
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      // Never retry auth/permission/validation errors; retry transient ones twice.
      retry: (count, e) => !(e instanceof ApiError && e.status > 0 && e.status < 500) && count < 2,
    },
    mutations: { retry: false },
  },
});

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    SpaceGrotesk_500Medium,
    SpaceGrotesk_600SemiBold,
    SpaceGrotesk_700Bold,
    Manrope_400Regular,
    Manrope_500Medium,
    Manrope_600SemiBold,
    Manrope_700Bold,
    Manrope_800ExtraBold,
  });
  useEffect(() => setupQueryEnvironment(), []);
  // The server chosen on this phone (lib/server.ts) is read before the session is restored against it.
  const [serverLoaded, setServerLoaded] = useState(false);
  useEffect(() => {
    void loadSavedServer().finally(() => setServerLoaded(true));
  }, []);

  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <AppThemeProvider>
          {serverLoaded ? (
            <AuthProvider>
              <LanguageLoader />
              <ToastProvider>
                <Root ready={fontsLoaded || Boolean(fontError)} />
              </ToastProvider>
            </AuthProvider>
          ) : null}
        </AppThemeProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}

function Root({ ready }: { ready: boolean }) {
  const { status } = useAuth();
  const { scheme, c } = useAppTheme();
  const appReady = ready && status !== 'loading';
  // The opening animation (components/Intro.tsx) plays over the first screen; the splash waits for its first frame.
  const [intro, setIntro] = useState<'loading' | 'playing' | 'done'>(INTRO_SUPPORTED ? 'loading' : 'done');

  useEffect(() => {
    if (appReady && intro !== 'loading') void SplashScreen.hideAsync();
  }, [appReady, intro]);
  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(c.bg);
  }, [c.bg]);

  if (!appReady) return null;
  const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
  const navTheme = {
    ...base,
    colors: { ...base.colors, primary: c.primary, background: c.bg, card: c.surface, text: c.ink, border: c.line, notification: c.danger },
  };
  return (
    <ThemeProvider value={navTheme}>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: c.bg },
          animation: 'slide_from_right',
          headerTitleStyle: { fontFamily: T.fonts.display[600] },
        }}
      >
        <Stack.Screen name="index" options={{ animation: 'fade' }} />
        <Stack.Screen name="onboarding" options={{ animation: 'fade' }} />
        <Stack.Screen name="login" options={{ animation: 'fade' }} />
        <Stack.Screen name="forgot" options={{ headerShown: true, title: 'Parolni tiklash', headerStyle: { backgroundColor: c.bg }, headerTintColor: c.ink, headerShadowVisible: false }} />
        <Stack.Screen name="change-password" options={{ animation: 'fade' }} />
        <Stack.Screen name="(app)" options={{ animation: 'fade' }} />
      </Stack>
      {intro === 'done' ? <UpdatePrompt /> : null}
      {intro !== 'done' ? <Intro onReady={() => setIntro((s) => (s === 'loading' ? 'playing' : s))} onDone={() => setIntro('done')} /> : null}
    </ThemeProvider>
  );
}
