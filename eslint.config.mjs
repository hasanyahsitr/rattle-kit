import js from '@eslint/js'
import ts from 'typescript-eslint'
export default ts.config(
  { ignores: ['**/dist/**', '**/build/**', '**/.wrangler/**'] },
  {
    files: ['apps/playground/edge/index.js'],
    languageOptions: {
      globals: { URL: 'readonly', fetch: 'readonly', Request: 'readonly', Response: 'readonly' },
    },
  },
  js.configs.recommended,
  ...ts.configs.recommended,
  {
    files: ['**/*.mjs'],
    languageOptions: { globals: { process: 'readonly', console: 'readonly' } },
  },
)
