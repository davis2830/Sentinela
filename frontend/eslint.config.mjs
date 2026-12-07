import js from '@eslint/js';
import ts from 'typescript-eslint';
import hooks from 'eslint-plugin-react-hooks';

const LITERAL_COLOR_CLASS_PATTERN =
  '(?:^|\\s)(?:(?:hover|focus|focus-visible|active|group-hover|selection):)?(?:(?:bg|text|border(?:-[trblxy])?|ring|from|to|via|divide|placeholder)-(?:slate|gray|zinc|teal|emerald|green|amber|yellow|red|rose)-\\d+|text-white\\b|text-black\\b|bg-black\\b)';

const STRICT_PORTAL_COLOR_PATTERN =
  '(?:^|\\s)(?:(?:hover|focus|focus-visible|active|group-hover|selection):)?(?:(?:bg|text|border(?:-[trblxy])?|ring|from|to|via|divide|placeholder)-(?:slate|gray|zinc|teal|emerald|green|amber|yellow|red|rose|sky|blue|indigo|purple|violet|cyan|pink|orange)-\\d+|text-white\\b|text-black\\b|bg-black\\b)';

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
  {
    files: [
      'src/pages/ManagementDashboardPage.tsx',
      'src/pages/AlertsPage.tsx',
      'src/pages/IncidentsPage.tsx',
      'src/pages/IncidentDetailPage.tsx',
      'src/pages/MaintenancePage.tsx',
      'src/pages/StatusPageAdmin.tsx',
      'src/pages/NotificationsPage.tsx',
      'src/pages/ReportsPage.tsx',
      'src/pages/workspaces/useAlertsWorkspace.tsx',
      'src/pages/workspaces/useIncidentsWorkspace.tsx',
      'src/pages/workspaces/useStatusPageAdminWorkspace.tsx',
      'src/components/alerts/**/*.{ts,tsx}',
      'src/components/incidents/**/*.{ts,tsx}',
      'src/components/maintenance/**/*.{ts,tsx}',
      'src/components/status_page/**/*.{ts,tsx}',
      'src/components/notifications/**/*.{ts,tsx}',
      'src/components/reports/**/*.{ts,tsx}',
      'src/pages/OrganizationSettingsPage.tsx',
      'src/pages/AuditLogsPage.tsx',
      'src/pages/UsersPage.tsx',
      'src/pages/ProfilePage.tsx',
      'src/pages/workspaces/useOrganizationSettingsWorkspace.tsx',
      'src/pages/workspaces/useProfileWorkspace.tsx',
      'src/components/organization/**/*.{ts,tsx}',
      'src/components/users/**/*.{ts,tsx}',
      'src/components/profile/**/*.{ts,tsx}',
      'src/pages/APIChecksPage.tsx',
      'src/components/api_checks/**/*.{ts,tsx}',
    ],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: `Literal[value=/${STRICT_PORTAL_COLOR_PATTERN}/]`,
          message: LITERAL_COLOR_MESSAGE,
        },
        {
          selector: `TemplateElement[value.raw=/${STRICT_PORTAL_COLOR_PATTERN}/]`,
          message: LITERAL_COLOR_MESSAGE,
        },
      ],
    },
  },
];
