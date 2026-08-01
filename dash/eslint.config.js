import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

/**
 * Industrial design-system gate.
 *
 * Bans Tailwind classes that contradict the factory-app design language:
 *   - decorative drop shadows                       (shadow-md/lg/xl/2xl, shadow-[...])
 *   - oversized rounding                            (rounded-xl/2xl/3xl)
 *   - decorative font weight / italic / gradients   (font-black, bg-gradient-*, drop-shadow-*)
 *
 * `rounded-full` is intentionally NOT banned globally — Badge (status chips),
 * Avatar (photos), and Switch (thumb/track) legitimately need it.
 */
const BANNED_CLASS_PATTERN =
  '/(?:^|\\s)(?:shadow-(?:md|lg|xl|2xl)|shadow-\\[|rounded-(?:xl|2xl|3xl)|font-black|drop-shadow-(?:md|lg|xl|2xl)|bg-gradient-)/'

const designSystemRules = {
  'no-restricted-syntax': [
    'error',
    {
      selector: `JSXAttribute[name.name="className"] > Literal[value=${BANNED_CLASS_PATTERN}]`,
      message:
        'Banned by industrial design system. Drop shadows, oversized rounding, font-black and gradients are not allowed. Use border + flat surfaces instead. See src/index.css for the token contract.',
    },
    {
      selector: `JSXAttribute[name.name="className"] TemplateElement[value.cooked=${BANNED_CLASS_PATTERN}]`,
      message:
        'Banned by industrial design system. Drop shadows, oversized rounding, font-black and gradients are not allowed. Use border + flat surfaces instead.',
    },
    {
      selector: `CallExpression[callee.name="cn"] Literal[value=${BANNED_CLASS_PATTERN}]`,
      message:
        'Banned by industrial design system. Drop shadows, oversized rounding, font-black and gradients are not allowed. Use border + flat surfaces instead.',
    },
  ],
}

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    rules: designSystemRules,
  },
])
