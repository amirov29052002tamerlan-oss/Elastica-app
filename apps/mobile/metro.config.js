// Expo's default config detects pnpm workspaces (SDK 52+); nothing to override yet.
const { getDefaultConfig } = require('expo/metro-config');

module.exports = getDefaultConfig(__dirname);
