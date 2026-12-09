// Metro config: share the design tokens package (../packages/tokens) with the web app
// without publishing it — the mobile app stays an independent npm project.
const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
const tokens = path.resolve(__dirname, '../packages/tokens');

// The Uzbek Cyrillic spelling rules (one pure file, no imports) are shared with the website and the bots.
const cyrillic = path.resolve(__dirname, '../packages/core/src/i18n');
// The password rules (one pure file, no imports): the form checks with the server's own rule.
const shared = path.resolve(__dirname, '../packages/core/src/shared');

config.watchFolders = [...(config.watchFolders ?? []), tokens, cyrillic, shared];
config.resolver.extraNodeModules = { ...(config.resolver.extraNodeModules ?? {}), '@m28/tokens': path.join(tokens, 'src') };
// Prefer this app's own node_modules (React Native's React version differs from the web app's).
config.resolver.nodeModulesPaths = [path.resolve(__dirname, 'node_modules'), ...(config.resolver.nodeModulesPaths ?? [])];

module.exports = config;
