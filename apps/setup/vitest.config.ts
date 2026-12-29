import "../../scripts/vitest-temp.js";
import { coverageConfigDefaults, defineConfig } from "vitest/config";
import { playwright } from "@vitest/browser-playwright";
import type { BrowserCommand } from "vitest/node";

type ColorScheme = "light" | "dark" | null;

interface PlaywrightPage {
  emulateMedia(options: { colorScheme?: ColorScheme }): Promise<void>;
}

/**
 * Only the playwright provider's command context carries a `page` (`getCommandsContext` in
 * @vitest/browser-playwright), so it is not typed on `BrowserCommandContext` and is cast here.
 */
const emulateColorScheme: BrowserCommand<[colorScheme: ColorScheme]> = async (
  context,
  colorScheme,
) => {
  const { page } = context as unknown as { page: PlaywrightPage };
  await page.emulateMedia({ colorScheme });
};

export default defineConfig({
  server: { forwardConsole: false },
  // Vite discovering a dependency mid-run re-optimises and reloads the in-flight test file ("Vite
  // unexpectedly reloaded a test"), which can flake CI; pre-bundling these up front prevents it.
  optimizeDeps: {
    include: [
      "@waitron/ui > @oddbird/popover-polyfill",
      "@waitron/ui > jsqr",
      "@waitron/shared > qrcode",
      "axe-core",
      "lit/directives/unsafe-html.js",
    ],
  },
  test: {
    globals: true,
    clearMocks: false,
    browser: {
      enabled: true,
      locators: { exact: false },
      // The wizard follows navigator.languages, which is otherwise the machine's locale.
      provider: playwright({ contextOptions: { locale: "en-GB" } }),
      headless: true,
      instances: [{ browser: "chromium" }],
      commands: {
        emulateColorScheme,
      },
    },
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      reporter: ["text", "html", "json-summary"],
      // `exclude` replaces rather than merges, so the spread keeps a future non-empty default.
      // test-helpers.ts is test-only support.
      exclude: [...coverageConfigDefaults.exclude, "src/widgets/test-helpers.ts"],
      thresholds: { statements: 98, lines: 98, functions: 98, branches: 95 },
    },
  },
});
