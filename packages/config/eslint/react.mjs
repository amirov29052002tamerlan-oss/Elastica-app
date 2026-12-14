import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import base from './base.mjs';

/** Base config plus React hooks rules, for apps/admin and apps/mobile. */
export default [
  ...base,
  {
    files: ['**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    languageOptions: { globals: { ...globals.browser } },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
    },
  },
];
