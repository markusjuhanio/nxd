import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import eslintConfigPrettier from 'eslint-config-prettier';
import perfectionist from 'eslint-plugin-perfectionist';
import tseslint from 'typescript-eslint';

export default defineConfig(
  {
    ignores: ['dist/**', 'node_modules/**'],
  },
  {
    languageOptions: {
      parserOptions: {
        projectService: { allowDefaultProject: ['eslint.config.js'] },
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  eslintConfigPrettier,
  {
    files: ['**/*.ts', '**/*.mts'],
    plugins: {
      perfectionist,
    },
    rules: {
      curly: ['error', 'all'],
      'func-style': ['error', 'expression'],
      'no-unexpected-multiline': 'error',
      'perfectionist/sort-classes': [
        'error',
        {
          groups: [
            [
              'public-constructor',
              'protected-constructor',
              'private-constructor',
            ],
            [
              'public-method',
              'public-accessor-property',
              'public-property',
              'public-function-property',
              'index-signature',
              'static-block',
            ],
            [
              'protected-method',
              'protected-accessor-property',
              'protected-property',
              'protected-function-property',
            ],
            [
              'private-method',
              'private-accessor-property',
              'private-property',
              'private-function-property',
            ],
            'unknown',
          ],
        },
      ],
      'perfectionist/sort-exports': 'error',
      'perfectionist/sort-imports': 'error',
      'perfectionist/sort-interfaces': 'error',
      'perfectionist/sort-named-exports': 'error',
      'perfectionist/sort-named-imports': 'error',
      'perfectionist/sort-object-types': 'error',
      'perfectionist/sort-objects': 'error',
      '@typescript-eslint/restrict-template-expressions': [
        'error',
        {
          allowAny: false,
          allowBoolean: false,
          allowNullish: true,
          allowNumber: true,
          allowRegExp: false,
        },
      ],
    },
  },
);
