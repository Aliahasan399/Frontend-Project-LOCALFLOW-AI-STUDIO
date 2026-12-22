import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';

export default tseslint.config(
  {
    ignores: ['dist', 'coverage', 'node_modules', 'playwright-report', 'test-results'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2023,
      globals: {
        ...globals.browser,
        ...globals.worker,
        ...globals.node,
      },
    },
    plugins: {
      'react-hooks': reactHooks,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/consistent-type-imports': ['warn', { prefer: 'type-imports' }],
      'no-console': ['warn', { allow: ['warn', 'error'] }],
      eqeqeq: ['error', 'smart'],
      /**
       * Data-loading effects legitimately set state once an async read resolves
       * (IndexedDB, Storage API, Navigation Timing). The rule cannot tell that
       * apart from a synchronous cascade, and restructuring every reader into a
       * store would add indirection without fixing anything. Individual call
       * sites are still written so setState only happens after an await.
       */
      'react-hooks/set-state-in-effect': 'off',
    },
  },
  {
    // The hand-written service worker is plain, standalone JS. It lives in the
    // service-worker global scope (self, caches, clients) rather than the
    // document scope, so it needs its own globals.
    files: ['public/sw.js'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'script',
      globals: {
        ...globals.serviceworker,
      },
    },
  },
  {
    // Verification/tooling scripts run in Node but embed browser code inside
    // page.evaluate / addInitScript callbacks, so they legitimately reference
    // both sets of globals.
    files: ['scripts/**/*.mjs'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module',
      globals: {
        ...globals.node,
        ...globals.browser,
      },
    },
  },
  {
    files: ['tests/**/*.{ts,tsx}', '*.config.{ts,js}'],
    rules: {
      'no-console': 'off',
    },
  },
);
