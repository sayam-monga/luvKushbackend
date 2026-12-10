const { getDefaultConfig } = require('expo/metro-config');

/**
 * Monorepo setup (pnpm, isolated node_modules, no hoisting).
 * Expo SDK 52+ detects the pnpm workspace by itself: it adds the repo root to watchFolders and
 * both node_modules directories to resolver.nodeModulesPaths, so Metro follows the
 * node_modules/@wholesaleos/contracts symlink into packages/contracts (resolved to its built dist/).
 * expo-doctor flags hand-written overrides of these, so none are set: keep this file the default.
 */
module.exports = getDefaultConfig(__dirname);
