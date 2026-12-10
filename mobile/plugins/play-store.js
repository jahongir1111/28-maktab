// Google Play builds (app.config.ts: M28_ANDROID_FORMAT=aab, docs/GOOGLE_PLAY.md): expo-location's closed-app
// location service (foregroundServiceType «location») is taken out of the manifest, so the bundle has no
// location foreground service and no background location for Play's review — sharing works while the app is open
// (lib/store.ts, lib/backgroundLocation.ts). The permissions themselves are removed by android.blockedPermissions.
const { AndroidConfig, withAndroidManifest } = require('expo/config-plugins');

const LOCATION_SERVICE = 'expo.modules.location.services.LocationTaskService';

module.exports = function withPlayStore(config, props = {}) {
  if (!props.play) return config;
  return withAndroidManifest(config, (c) => {
    const root = c.modResults.manifest;
    root.$ = { ...root.$, 'xmlns:tools': 'http://schemas.android.com/tools' };
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(c.modResults);
    app.service = (app.service ?? []).filter((s) => s.$?.['android:name'] !== LOCATION_SERVICE);
    app.service.push({ $: { 'android:name': LOCATION_SERVICE, 'tools:node': 'remove' } });
    return c;
  });
};
