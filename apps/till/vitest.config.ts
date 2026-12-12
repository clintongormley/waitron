import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import { durationSequencer } from "../../scripts/vitest-duration-sequencer.mjs";
import { configDefaults, coverageConfigDefaults, defineConfig } from "vitest/config";
import { playwright } from "@vitest/browser-playwright";
import type { BrowserCommand } from "vitest/node";
import { parkPointerCommands } from "@waitron/ui/src/vitest-park-pointer.js";
import { pointerGestureCommands } from "@waitron/ui/src/vitest-pointer-gestures.js";
import { probeOfflineNavigation } from "./test/offline-navigation.js";
import { probeTillReload } from "./test/native-reload.js";
import { mousePressCommands } from "./test/mouse-press.js";
import {
  startupEnginesFromEnv,
  venueThemeStartupProbe,
} from "@waitron/ui/test/venue-theme-startup.js";

type ColorScheme = "light" | "dark" | null;

interface PlaywrightPage {
  emulateMedia(options: {
    colorScheme?: ColorScheme;
    forcedColors?: "active" | "none" | null;
    reducedMotion?: "reduce" | "no-preference";
  }): Promise<void>;
  context(): {
    newCDPSession(page: PlaywrightPage): Promise<{
      send(method: string, params?: object): Promise<unknown>;
      detach(): Promise<void>;
    }>;
  };
}

type CdpSession = Awaited<ReturnType<ReturnType<PlaywrightPage["context"]>["newCDPSession"]>>;
const reducedTransparencySessions = new WeakMap<PlaywrightPage, CdpSession>();
const exclude = [...configDefaults.exclude, "**/.stryker-tmp/**"];
const touchTests = "src/widgets/numeric-pad.touch.test.ts";

/** Playwright's `emulateMedia` has no reduced-transparency switch, so this asks Chromium over CDP;
 * `false` detaches the page's session, which drops the emulation with it. */
const emulateReducedTransparency: BrowserCommand<[reduced: boolean]> = async (context, reduced) => {
  const { page } = context as unknown as { page: PlaywrightPage };
  await reducedTransparencySessions.get(page)?.detach();
  reducedTransparencySessions.delete(page);
  if (!reduced) return;
  const session = await page.context().newCDPSession(page);
  reducedTransparencySessions.set(page, session);
  await session.send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-transparency", value: "reduce" }],
  });
};

/**
 * Only the playwright provider's command context carries a `page`, so it is not typed on
 * `BrowserCommandContext`.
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
  optimizeDeps: {
    // Pre-bundled up front rather than discovered by the optimizer partway through a run.
    include: [
      "axe-core",
      "@waitron/ui > @oddbird/popover-polyfill",
      "@waitron/shared > qrcode",
      "@waitron/ui > jsqr",
      "lit/directives/unsafe-html.js",
      "lit/directives/keyed.js",
      "lit/directives/live.js",
      "lit/async-directive.js",
      "lit/static-html.js",
    ],
    entries: ["src/main.ts"],
  },
  test: {
    sequence: {
      sequencer: durationSequencer(
        JSON.parse(readFileSync(new URL("./test-durations.json", import.meta.url), "utf8")),
      ),
    },
    globals: true,
    clearMocks: false,
    setupFiles: [fileURLToPath(new URL("./test/fresh-tab-setup.ts", import.meta.url))],
    // A crashed Stryker run leaves mutated copies of the source, tests included, in .stryker-tmp.
    exclude,
    provide: {
      startupEngines: startupEnginesFromEnv(),
    },
    browser: {
      enabled: true,
      provider: playwright({}),
      headless: true,
      instances: [
        { browser: "chromium", exclude: [...exclude, touchTests] },
        {
          browser: "chromium",
          name: "chromium-touch",
          include: [touchTests],
          provider: playwright({ contextOptions: { hasTouch: true } }),
        },
        {
          browser: "chromium",
          name: "chromium-fallback",
          include: ["src/screens/till-table-order-screen.move-dishes.test.ts"],
          testNamePattern: "fallback layout",
          setupFiles: [
            fileURLToPath(
              new URL("../../packages/ui/test/popover-fallback-ready.ts", import.meta.url),
            ),
          ],
        },
      ],
      commands: {
        probeTillReload,
        probeOfflineNavigation,
        ...mousePressCommands,
        emulateColorScheme,
        emulateForcedColors: async (context, forcedColors: "active" | "none" | null) => {
          const { page } = context as unknown as { page: PlaywrightPage };
          await page.emulateMedia({ forcedColors });
        },
        emulateReducedMotion: async (context, reduced: boolean) => {
          const { page } = context as unknown as { page: PlaywrightPage };
          await page.emulateMedia({ reducedMotion: reduced ? "reduce" : "no-preference" });
        },
        emulateReducedTransparency,
        ...parkPointerCommands,
        ...pointerGestureCommands,
        probeVenueThemeStartup: venueThemeStartupProbe(new URL("./index.html", import.meta.url)),
      },
    },
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      reporter: ["text", "html", "json-summary"],
      // `exclude` replaces the default list rather than merging, hence the spread. main.ts runs only at
      // browser startup; test-helpers.ts is test-only support.
      exclude: [...coverageConfigDefaults.exclude, "src/main.ts", "src/widgets/test-helpers.ts"],
      thresholds: { statements: 98, lines: 98, functions: 98, branches: 95 },
    },
  },
});
