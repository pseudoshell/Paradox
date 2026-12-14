import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import reactHooks from 'eslint-plugin-react-hooks';

const eslintConfig = defineConfig([
  ...nextVitals,
  {
    plugins: { 'react-hooks': reactHooks },
    rules: {
      // In React 18 without React Compiler, setting state in effects, ref assignments,
      // and impure initializers are standard patterns across UI hooks and components.
      'react-hooks/set-state-in-effect': 'warn',
      'react-hooks/refs': 'warn',
      'react-hooks/immutability': 'warn',
      'react-hooks/purity': 'warn',
    },
  },
  globalIgnores([
    '.next/**',
    '.trigger/**',
    '.vercel/**',
    'out/**',
    'build/**',
    'next-env.d.ts',
    '*.test.mjs',
    '**/*.test.mjs',
    'drizzle/**',
  ]),
]);

export default eslintConfig;
