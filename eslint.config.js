// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const { createRequire } = require('node:module');
const expoConfig = require('eslint-config-expo/flat');
const expoRequire = createRequire(require.resolve('eslint-config-expo/flat'));

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*'],
    settings: {
      'import/parsers': {
        '@typescript-eslint/parser': [],
        [expoRequire.resolve('@typescript-eslint/parser')]: ['.ts', '.tsx', '.cts', '.mts'],
      },
      'import/resolver': [
        // Resolve from Expo's config even when npm nests its dependencies.
        expoRequire.resolve('eslint-import-resolver-typescript'),
        'node',
      ],
    },
  },
]);
