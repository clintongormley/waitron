import "../../scripts/vitest-temp.js";
import { configDefaults, coverageConfigDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    clearMocks: false,
    exclude: [...configDefaults.exclude, "**/.stryker-tmp/**"],
    // A hook given its own timeout overrides `hookTimeout` rather than narrowing it, so this bounds
    // only hooks written without one, such as `useVenueDb`'s close; its setup carries its
    // own budget (`packages/db/src/testing/venue-db.ts`).
    testTimeout: 30_000,
    hookTimeout: 60_000,
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      reporter: ["text", "html", "json-summary"],
      // A re-export barrel with no logic of its own.
      exclude: [...coverageConfigDefaults.exclude, "src/index.ts"],
      thresholds: { statements: 98, lines: 98, functions: 98, branches: 95 },
    },
  },
});
