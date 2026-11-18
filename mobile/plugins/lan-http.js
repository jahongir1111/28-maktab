/**
 * Expo config plugin (applied by `expo prebuild`): the Android app may use plain http — needed ONLY for a
 * 28-MAKTAB server in the same Wi-Fi (a school computer running `npm run telefon` while the school has no
 * server of its own yet). The app itself refuses http to any address outside private networks
 * (src/lib/server.ts → normalizeServer: 192.168.…, 10.…, 172.16–31.…, this device), so everything that goes
 * over the internet stays https.
 */
const { AndroidConfig, withAndroidManifest } = require('expo/config-plugins');

module.exports = function withLanHttp(config) {
  return withAndroidManifest(config, (cfg) => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(cfg.modResults);
    app.$['android:usesCleartextTraffic'] = 'true';
    return cfg;
  });
};
