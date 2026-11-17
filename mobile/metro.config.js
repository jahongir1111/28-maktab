// Metro config: share the design tokens package (../packages/tokens) with the web app
// without publishing it — the mobile app stays an independent npm project.
const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
const tokens = path.resolve(__dirname, '../packages/tokens');

config.watchFolders = [...(config.watchFolders ?? []), tokens];
config.resolver.extraNodeModules = { ...(config.resolver.extraNodeModules ?? {}), '@m28/tokens': path.join(tokens, 'src') };
// Prefer this app's own node_modules (React Native's React version differs from the web app's).
config.resolver.nodeModulesPaths = [path.resolve(__dirname, 'node_modules'), ...(config.resolver.nodeModulesPaths ?? [])];

module.exports = config;
