import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // eslint-plugin-react-hooks 7.1 (resolved for eslint-config-next 16.5.1) reports
    // these in unchanged feed code. They stay visible as warnings; rewriting the
    // effects is not part of a dependency upgrade. See docs/readiness/UPGRADES.md.
    files: ["components/NewsFeed.tsx"],
    rules: {
      "react-hooks/purity": "warn",
      "react-hooks/set-state-in-effect": "warn",
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Browser test output.
    "playwright-report/**",
    "test-results/**",
    "ui-evidence/**",
  ]),
]);

export default eslintConfig;
