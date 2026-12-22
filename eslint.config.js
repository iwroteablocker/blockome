import js from "@eslint/js";
import { defineConfig } from "eslint/config";
import globals from "globals";
import tseslint from "typescript-eslint";

const EROME_URL = {
  selector: "Literal[value=/erome\\.com/], TemplateElement[value.raw=/erome\\.com/]",
  message: "Erome URLs and selectors live only in src/erome/.",
};
const STORAGE_WRITE = {
  selector: "MemberExpression[object.property.name='local'][property.name=/^(set|remove|clear)$/]",
  message: "Storage writes go through src/background/store.ts.",
};

export default defineConfig(
  { ignores: ["dist/", "artifacts/", "node_modules/"] },
  js.configs.recommended,
  tseslint.configs.strict,
  {
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/consistent-type-imports": "error",
      // History shards and storage views are plain objects keyed by id, deleted by key.
      "@typescript-eslint/no-dynamic-delete": "off",
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/erome/**", "src/background/store.ts", "src/**/*.test.ts"],
    rules: { "no-restricted-syntax": ["error", EROME_URL, STORAGE_WRITE] },
  },
  {
    files: ["src/background/store.ts"],
    rules: { "no-restricted-syntax": ["error", EROME_URL] },
  },
  {
    files: ["src/erome/**/*.ts"],
    ignores: ["src/**/*.test.ts"],
    rules: { "no-restricted-syntax": ["error", STORAGE_WRITE] },
  },
);
