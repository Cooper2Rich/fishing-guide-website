import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default [
  { ignores: ['node_modules/**', '.wrangler/**', 'dist/**', 'public/assets/*.js'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
];
