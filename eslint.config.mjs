import js from '@eslint/js';
import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      'dist/**',
      'node_modules/**',
      'build/**',
      'coverage/**',
      'artifacts/**',
      '.aistudio/**',
      '.e2e-screenshots/**',
      'public/**',
    ],
  },
  // Standard JavaScript / ESM config files
  {
    files: ['**/*.{js,mjs,cjs}'],
    ...js.configs.recommended,
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: {
        ...globals.node,
        ...globals.es2022,
      },
    },
  },
  // TypeScript & TSX application source, server, scripts, tests, and config files
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      ...tseslint.configs.recommended,
    ],
    plugins: {
      'react-hooks': reactHooks,
    },
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      parserOptions: {
        ecmaFeatures: { jsx: true },
      },
      globals: {
        ...globals.es2022,
      },
    },
    rules: {
      // Allow intentionally unused underscore-prefixed parameters/variables (standard TS convention)
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
        },
      ],
      // Preserve React Rules of Hooks & exhaustive deps visibility without false-positive breaking changes
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      // TypeScript handles undefined identifier checks strictly; no-undef causes false positives on DOM/TS types
      'no-undef': 'off',
    },
  },
  // Browser client source globals
  {
    files: ['src/client/**/*.{ts,tsx}', 'src/App.tsx', 'src/main.tsx'],
    languageOptions: {
      globals: {
        ...globals.browser,
        ...globals.es2022,
      },
    },
  },
  // Node.js server, scripts, config, and test globals
  {
    files: [
      'server.ts',
      'vite.config.ts',
      'vitest.config.ts',
      'src/server/**/*.ts',
      'scripts/**/*.ts',
      'tests/**/*.{ts,tsx}',
    ],
    languageOptions: {
      globals: {
        ...globals.node,
        ...globals.browser,
        ...globals.es2022,
      },
    },
  },
  // Preserve Firebase Firestore Security Rules linting
  {
    files: ['**/*.rules'],
    ...firebaseRulesPlugin.configs['flat/recommended'],
  },
);
