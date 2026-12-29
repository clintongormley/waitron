import "../../scripts/vitest-temp.js";
import { configDefaults, defineConfig } from "vitest/config";

// The AEAT pre-production probe, run deliberately and never by `pnpm test`: real credentials, no
// coverage thresholds, and a timeout that tolerates a government SOAP endpoint.
export default defineConfig({
  test: {
    globals: true,
    include: ["src/**/*.preprod.test.ts"],
    exclude: [...configDefaults.exclude, "src/**/*.aws-rehearsal.test.ts"],
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
