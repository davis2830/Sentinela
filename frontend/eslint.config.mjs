import js from '@eslint/js';
import ts from 'typescript-eslint';
import hooks from 'eslint-plugin-react-hooks';

const LITERAL_COLOR_CLASS_PATTERN =
  '(?:^|\\s)(?:(?:hover|focus|focus-visible|active|group-hover|selection):)?(?:(?:bg|text|border(?:-[trblxy])?|ring|from|to|via|divide|placeholder)-(?:slate|gray|zinc|teal|emerald|green|amber|yellow|red|rose)-\\d+|text-white\\b|text-black\\b|bg-black\\b)';

const LITERAL_COLOR_MESSAGE =
  'Usa tokens semánticos del tema (bg, surface, surface-2, border, border-input, fg, muted, accent, accent-fg, ok, warn, down, nodata) en lugar de colores literales.';

export default [
  { ignores: ['dist/**', 'src/types/generated/**', '.tmp/**', 'node_modules/**'] },
  {
    files: ['src/**/*.{ts,tsx}'],
    languageOptions: {
      parser: ts.parser,
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    plugins: { '@typescript-eslint': ts.plugin, 'react-hooks': hooks },
    rules: {
      ...js.configs.recommended.rules,
      'no-undef': 'off',
      'no-unused-vars': 'off',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/no-explicit-any': 'error',
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
      'no-restricted-syntax': [
        'error',
        {
          selector: `Literal[value=/${LITERAL_COLOR_CLASS_PATTERN}/]`,
          message: LITERAL_COLOR_MESSAGE,
        },
        {
          selector: `TemplateElement[value.raw=/${LITERAL_COLOR_CLASS_PATTERN}/]`,
          message: LITERAL_COLOR_MESSAGE,
        },
      ],
    },
  },
];
