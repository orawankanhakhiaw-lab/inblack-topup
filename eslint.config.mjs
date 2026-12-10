import parser from '@typescript-eslint/parser';
// Preserve the compact existing style; enforce correctness rules in JS and TS.
export default [
 {ignores:['**/node_modules/**','**/dist/**','**/.next/**','**/next-env.d.ts']},
 {files:['**/*.{js,mjs,cjs,ts,tsx}'],languageOptions:{parser,parserOptions:{ecmaVersion:'latest',sourceType:'module',ecmaFeatures:{jsx:true}}},rules:{
  'no-debugger':'error','no-dupe-keys':'error','no-unreachable':'error','no-duplicate-case':'error','no-empty-pattern':'error','no-sparse-arrays':'error','no-unsafe-finally':'error'
 }}
];
