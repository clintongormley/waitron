import "../../scripts/vitest-temp.js";
import { coverageConfigDefaults, defineConfig } from "vitest/config";
import { playwright } from "@vitest/browser-playwright";
import { parkPointerCommands } from "@waitron/ui/src/vitest-park-pointer.js";

export default defineConfig({
  optimizeDeps: { include: ["lit/async-directive.js", "lit/directive.js"] },
  test: {
    projects: [
      {
        test: {
          name: "node",
          globals: true,
          clearMocks: false,
          include: ["src/**/*.test.ts"],
          exclude: ["src/dashboard/**", "**/node_modules/**"],
          testTimeout: 30_000,
          hookTimeout: 60_000,
        },
      },
      {
        server: { forwardConsole: false },
        test: {
          name: "browser",
          globals: true,
          clearMocks: false,
          include: ["src/dashboard/**/*.test.ts"],
          fileParallelism: false,
          browser: {
            enabled: true,
            locators: { exact: false },
            provider: playwright({}),
            headless: true,
            instances: [{ browser: "chromium" }],
            // The dashboard a11y suites import a11y-helpers.ts, whose beforeEach runs this command.
            commands: { ...parkPointerCommands },
          },
        },
      },
    ],
    testTimeout: 30_000,
    hookTimeout: 60_000,
    // Outer, not per-project: scripts/fiscal-test-budget.test.ts pins it.
    maxWorkers: 2,
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      reporter: ["text", "html", "json-summary"],
      exclude: [...coverageConfigDefaults.exclude, "src/index.ts", "src/dashboard/test-helpers.ts"],
      thresholds: { statements: 98, lines: 98, functions: 98, branches: 95 },
    },
  },
});
