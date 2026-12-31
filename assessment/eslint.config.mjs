import next from 'eslint-config-next/core-web-vitals'
import typescript from 'eslint-config-next/typescript'

export default [
  { ignores: ['.next/', 'dist-api/', 'public/', 'next-env.d.ts', 'test-results/', 'playwright-report/'] },
  ...next, ...typescript,
  { rules: { 'import/no-anonymous-default-export': 'off', '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true }] } },
]
