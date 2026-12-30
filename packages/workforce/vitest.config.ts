import "../../vitest-temp.mjs";
import { playwright } from "@vitest/browser-playwright";
import { parkPointerCommands } from "@waitron/ui/src/vitest-park-pointer.js";
import { configDefaults, coverageConfigDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "node",
          sequence: { groupOrder: 1 },
          globals: true,
          clearMocks: false,
          // `useVenueDb` times its own beforeAll. This also bounds suites' own hooks.
          testTimeout: 120_000,
          hookTimeout: 180_000,
          exclude: [
            ...configDefaults.exclude,
            "**/.stryker-tmp/**",
            "src/hours-ui/**",
            "src/dashboard/**",
          ],
          // One worker: v8 under-merges branch coverage across fork workers.
          maxWorkers: 1,
        },
      },
      {
        test: {
          name: "browser",
          sequence: { groupOrder: 2 },
          include: ["src/hours-ui/**/*.test.ts", "src/dashboard/**/*.test.ts"],
          fileParallelism: false,
          browser: {
            enabled: true,
            locators: { exact: false },
            provider: playwright({}),
            headless: true,
            instances: [{ browser: "chromium" }],
            commands: { ...parkPointerCommands },
          },
        },
      },
    ],
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      reporter: ["text", "html", "json-summary"],
      exclude: [...coverageConfigDefaults.exclude, "drizzle.config.ts", "drizzle/**"],
      thresholds: { statements: 98, lines: 98, functions: 98, branches: 95 },
    },
  },
});
