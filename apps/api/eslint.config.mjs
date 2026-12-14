import base from '@elastica/config/eslint/base';

export default [
  ...base,
  {
    // Nest DI needs runtime class references for decorator metadata.
    files: ['src/**/*.ts'],
    rules: { '@typescript-eslint/consistent-type-imports': 'off' },
  },
];
