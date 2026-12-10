import type { ExpoConfig } from 'expo/config';

/**
 * 28-Global maktab mobile app. The API address is baked in at build time:
 *   EXPO_PUBLIC_API_URL=https://28maktab.uz npx expo start
 * (leave empty only for the web preview served from the same origin as the API).
 *
 * Builds (GitHub Actions — .github/workflows/ilova-build.yml, or EAS) may set:
 *   M28_APP_VERSION   the version people see, e.g. 1.2.0 (from the `ilova-v1.2.0` tag)
 *   M28_VERSION_CODE  a whole number that grows with every build (Android versionCode, iOS buildNumber):
 *                     a phone installs a newer APK over the old one only when it is larger
 *   EAS_PROJECT_ID    the Expo project (only for EAS Build, e.g. iOS)
 */
const VERSION = /^\d+\.\d+\.\d+$/.test(process.env.M28_APP_VERSION ?? '') ? (process.env.M28_APP_VERSION as string) : '0.1.0';
const BUILD = Math.max(1, Math.floor(Number(process.env.M28_VERSION_CODE) || 1));
/**
 * APK builds update themselves from the school's server (src/lib/selfUpdate.ts, docs/ILOVA.md): Android's
 * installer is opened with the downloaded APK, which needs REQUEST_INSTALL_PACKAGES. A Google Play build
 * (M28_ANDROID_FORMAT=aab) is updated by Play instead — without that permission.
 */
const SELF_UPDATE = process.env.M28_ANDROID_FORMAT !== 'aab';
/**
 * The Google Play build (an .aab, docs/GOOGLE_PLAY.md) follows the store's rules: no self-update, no closed-app
 * location (no background location, no location foreground service — Play reviews those separately), and no
 * purchase steps that lead outside Google Play (lib/store.ts). The APK from the school's server keeps everything.
 */
const PLAY = process.env.M28_ANDROID_FORMAT === 'aab';

const config: ExpoConfig = {
  name: '28-Global maktab',
  slug: 'maktab28',
  scheme: 'maktab28',
  version: VERSION,
  orientation: 'default',
  icon: './assets/icon.png',
  userInterfaceStyle: 'automatic',
  backgroundColor: '#06152E',
  ios: {
    bundleIdentifier: 'uz.maktab28.app',
    buildNumber: String(BUILD),
    supportsTablet: true,
    config: { usesNonExemptEncryption: false },
    // Live lessons and parents' meetings (docs/LIVE.md): asked only when the person goes on air or speaks.
    infoPlist: {
      NSCameraUsageDescription: '28-Global maktab kamerani faqat siz jonli dars yoki ota-onalar majlisida kamerani yoqqaningizda ishlatadi.',
      NSMicrophoneUsageDescription: '28-Global maktab mikrofonni faqat siz jonli dars yoki ota-onalar majlisida gapirmoqchi bo‘lganingizda ishlatadi.',
      // Until the school has its own server: the computer in the same Wi-Fi (src/lib/discover.ts). iOS asks once
      // for the local network, and allows plain http only to local network addresses (never on the internet).
      NSLocalNetworkUsageDescription: '28-Global maktab shu Wi-Fi’dagi maktab kompyuterini (serverni) topish va unga ulanish uchun mahalliy tarmoqdan foydalanadi.',
      NSAppTransportSecurity: { NSAllowsLocalNetworking: true },
    },
  },
  android: {
    package: 'uz.maktab28.app',
    versionCode: BUILD,
    // 3D crest (scripts/brand): foreground inside the safe circle, the brand gradient behind it, and a one-colour
    // version for Android 13+ themed icons.
    adaptiveIcon: {
      foregroundImage: './assets/adaptive-icon.png',
      backgroundImage: './assets/adaptive-bg.png',
      monochromeImage: './assets/adaptive-monochrome.png',
      backgroundColor: '#1C4FD8',
    },
    // Camera and microphone for speaking in a live room (asked at that moment, never in the background).
    permissions: ['android.permission.CAMERA', 'android.permission.RECORD_AUDIO', 'android.permission.MODIFY_AUDIO_SETTINGS', ...(SELF_UPDATE ? ['android.permission.REQUEST_INSTALL_PACKAGES'] : [])],
    // Not used by the app (the template adds «draw over other apps»); the Play build also drops what Play reviews
    // separately and the app does not use there.
    blockedPermissions: [
      'android.permission.SYSTEM_ALERT_WINDOW',
      ...(PLAY
        ? [
            'android.permission.ACCESS_BACKGROUND_LOCATION',
            'android.permission.FOREGROUND_SERVICE_LOCATION',
            'android.permission.REQUEST_INSTALL_PACKAGES',
            'android.permission.READ_EXTERNAL_STORAGE',
            'android.permission.WRITE_EXTERNAL_STORAGE',
          ]
        : []),
    ],
  },
  web: { bundler: 'metro', output: 'single', favicon: './assets/favicon.png' },
  plugins: [
    'expo-router',
    'expo-secure-store',
    'expo-font',
    // Location only after the child accepted a parent's request, only inside a sharing session the child
    // started (15 minutes – 12 hours). With the app closed only if the child also turns on «Ilova yopiq
    // bo‘lsa ham yuborish»: then the phone shows it all the time (Android: a foreground-service notification;
    // iOS: the location sign) and it stops at the session's end (src/lib/backgroundLocation.ts, docs/LIVE.md).
    [
      'expo-location',
      {
        locationWhenInUsePermission: '28-Global maktab joylashuvingizni faqat siz ulashishni yoqqaningizda va faqat rozilik bergan ota-onangizga yuboradi.',
        locationAlwaysAndWhenInUsePermission:
          '«Ilova yopiq bo‘lsa ham yuborish» ni yoqsangiz, 28-Global maktab joylashuvingizni siz tanlagan muddat tugaguncha ilova yopiq turganda ham faqat rozilik bergan ota-onangizga yuboradi.',
        locationAlwaysPermission:
          '«Ilova yopiq bo‘lsa ham yuborish» ni yoqsangiz, 28-Global maktab joylashuvingizni siz tanlagan muddat tugaguncha ilova yopiq turganda ham faqat rozilik bergan ota-onangizga yuboradi.',
        isIosBackgroundLocationEnabled: true,
        isAndroidBackgroundLocationEnabled: !PLAY,
        isAndroidForegroundServiceEnabled: !PLAY,
      },
    ],
    [
      'expo-splash-screen',
      {
        image: './assets/splash-icon.png',
        imageWidth: 170,
        resizeMode: 'contain',
        backgroundColor: '#06152E',
        dark: { backgroundColor: '#06152E', image: './assets/splash-icon.png' },
      },
    ],
    // Android release signing with the school's upload key when the build machine has it (plugins/release-signing.js).
    './plugins/release-signing.js',
    // Plain http only for a server in the same Wi-Fi; the app refuses http to internet addresses (plugins/lan-http.js).
    './plugins/lan-http.js',
    // Google Play: no closed-app location service in the manifest (plugins/play-store.js).
    ['./plugins/play-store.js', { play: PLAY }],
  ],
  extra: { selfUpdate: SELF_UPDATE, store: PLAY ? 'play' : 'apk', ...(process.env.EAS_PROJECT_ID ? { eas: { projectId: process.env.EAS_PROJECT_ID } } : {}) },
};

export default config;
