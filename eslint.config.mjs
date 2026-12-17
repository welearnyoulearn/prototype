import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Games ported as-is from brain-arcade (#582): their render-time ref/clock patterns predate the React Compiler
  // rules, and rewriting them would risk the gameplay. New games (lib/games/_template) are linted normally.
  {
    files: ["lib/games/{flip-pairs,echo,glimpse,number-recall,odd-shade}/**"],
    rules: {
      "react-hooks/refs": "off",
      "react-hooks/purity": "off",
      "react-hooks/set-state-in-effect": "off",
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Playwright trace/report output — large vendor JS files cause ESLint OOM
    "test-results/**",
    "playwright-report/**",
    // Claude agent worktree copies — not part of the project source
    ".claude/**",
  ]),
]);

export default eslintConfig;
