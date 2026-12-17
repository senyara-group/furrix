// ESLint : code inutilisé, erreurs fréquentes et règles des hooks React.
// Lancer : npm run lint (aussi vérifié automatiquement sur GitHub).
import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "dist/**", "android/**", "ios/**", ".e2e/**", "coverage/**", "playwright-report/**", "test-results/**",
      "supabase/functions/**", // Deno : vérifié par ses propres outils.
      "**/node_modules/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["**/*.{js,jsx,mjs,cjs,ts,tsx}"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      globals: { ...globals.browser, ...globals.node },
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    plugins: { "react-hooks": reactHooks },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrors: "none", ignoreRestSiblings: true }],
      "no-unused-vars": "off",
      // Stockage local indisponible (navigation privée, quota) : ignoré volontairement à plusieurs endroits.
      "no-empty": ["error", { allowEmptyCatch: true }],
      // Typographie française : espaces insécables fines avant « ? », « ! », « : » dans les textes.
      "no-irregular-whitespace": ["error", { skipStrings: true, skipTemplates: true, skipJSXText: true, skipComments: true }],
    },
  },
  {
    // Doublures de test : les signatures partielles de Supabase et Capacitor justifient `any`.
    files: ["**/*.test.{ts,tsx}", "src/test/**"],
    rules: { "@typescript-eslint/no-explicit-any": "off" },
  },
);
