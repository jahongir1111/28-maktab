/**
 * Expo config plugin (applied by `expo prebuild`): the Android release build is signed with the school's own
 * upload key when the build machine has one, otherwise with the debug key (a test APK that installs on a
 * phone but cannot go to Google Play).
 *
 * The key never enters the repository: at build time GitHub Actions (.github/workflows/ilova-build.yml)
 * writes it from a secret to a temporary file and passes only its path and passwords in the environment:
 *   ANDROID_KEYSTORE_FILE, ANDROID_KEYSTORE_PASSWORD, ANDROID_KEY_ALIAS, ANDROID_KEY_PASSWORD
 */
const { withAppBuildGradle } = require('expo/config-plugins');

const MARK = '// m28: release signing';

/** Adds the `release` signing config and makes the release build type use it when the key is there. */
function addReleaseSigning(gradle) {
  if (gradle.includes(MARK)) return gradle;
  const signing = /signingConfigs\s*\{\s*\n(\s*)debug\s*\{/;
  if (!signing.test(gradle)) throw new Error('release-signing: android/app/build.gradle da `signingConfigs { debug {` topilmadi');
  let out = gradle.replace(signing, (_m, i) =>
    [
      'signingConfigs {',
      `${i}${MARK}: the upload key from the build machine's environment (GitHub Actions secrets), if any`,
      `${i}release {`,
      `${i}    if (System.getenv('ANDROID_KEYSTORE_FILE')) {`,
      `${i}        storeFile file(System.getenv('ANDROID_KEYSTORE_FILE'))`,
      `${i}        storePassword System.getenv('ANDROID_KEYSTORE_PASSWORD')`,
      `${i}        keyAlias System.getenv('ANDROID_KEY_ALIAS')`,
      `${i}        keyPassword System.getenv('ANDROID_KEY_PASSWORD')`,
      `${i}    }`,
      `${i}}`,
      `${i}debug {`,
    ].join('\n'),
  );
  const release = /(buildTypes\s*\{[\s\S]*?release\s*\{[\s\S]*?)signingConfig signingConfigs\.debug/;
  if (!release.test(out)) throw new Error('release-signing: buildTypes → release ichida `signingConfig signingConfigs.debug` topilmadi');
  out = out.replace(release, "$1signingConfig System.getenv('ANDROID_KEYSTORE_FILE') ? signingConfigs.release : signingConfigs.debug");
  return out;
}

function withReleaseSigning(config) {
  return withAppBuildGradle(config, (c) => {
    if (c.modResults.language !== 'groovy') throw new Error('release-signing: faqat build.gradle (Groovy) qo‘llanadi');
    c.modResults.contents = addReleaseSigning(c.modResults.contents);
    return c;
  });
}

module.exports = withReleaseSigning;
module.exports.addReleaseSigning = addReleaseSigning;
