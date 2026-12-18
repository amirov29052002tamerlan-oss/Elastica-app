import react from '@elastica/config/eslint/react';

export default [
  ...react,
  { ignores: ['expo-env.d.ts', '.expo/**', 'dist/**'] },
  {
    // Playwright script run with Node; page callbacks run in the browser
    files: ['e2e/**/*.mjs'],
    languageOptions: {
      globals: { document: 'readonly', console: 'readonly', process: 'readonly' },
    },
    rules: { 'no-console': 'off' },
  },
];
