import "../../scripts/vitest-temp.js";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import dashboardDev from "./vite.config.js";
import tillDev from "../till/vite.config.js";
import { readFileSync } from "node:fs";
import { durationSequencer } from "../../scripts/vitest-duration-sequencer.mjs";
import { configDefaults, coverageConfigDefaults, defineConfig } from "vitest/config";
import { playwright } from "@vitest/browser-playwright";
import type { BrowserCommand } from "vitest/node";
import { parkPointerCommands } from "@waitron/ui/src/vitest-park-pointer.js";
import {
  startupEnginesFromEnv,
  venueThemeStartupProbe,
} from "@waitron/ui/test/venue-theme-startup.js";

type ColorScheme = "light" | "dark" | null;
type ReducedMotion = "reduce" | "no-preference" | null;
type ForcedColors = "active" | "none" | null;

interface PlaywrightPage {
  emulateMedia(options: {
    colorScheme?: ColorScheme;
    reducedMotion?: ReducedMotion;
    forcedColors?: ForcedColors;
  }): Promise<void>;
}

/**
 * Only the playwright provider's command context carries a `page` (see
 * `provider.getCommandsContext` in @vitest/browser-playwright), hence the cast.
 */
const emulateColorScheme: BrowserCommand<[colorScheme: ColorScheme]> = async (
  context,
  colorScheme,
) => {
  const { page } = context as unknown as { page: PlaywrightPage };
  await page.emulateMedia({ colorScheme });
};

const emulateReducedMotion: BrowserCommand<[reducedMotion: ReducedMotion]> = async (
  context,
  reducedMotion,
) => {
  const { page } = context as unknown as { page: PlaywrightPage };
  await page.emulateMedia({ reducedMotion });
};

const emulateForcedColors: BrowserCommand<[forcedColors: ForcedColors]> = async (
  context,
  forcedColors,
) => {
  const { page } = context as unknown as { page: PlaywrightPage };
  await page.emulateMedia({ forcedColors });
};

const followDevDeviceLink: BrowserCommand<[href: string]> = async (_context, href) => {
  const servers = [];
  const previous = process.env.WAITRON_TILL_VITE_PORT;
  try {
    for (const [directory, config] of [
      ["../till/", tillDev],
      ["./", dashboardDev],
    ] as const) {
      const server = await createServer({
        ...config,
        configFile: false,
        root: fileURLToPath(new URL(directory, import.meta.url)),
        logLevel: "silent",
        optimizeDeps: { noDiscovery: true },
        server: { ...config.server, host: "localhost", port: 0, proxy: {} },
      });
      servers.push(server);
      await server.listen();
    }
    const tillOrigin = new URL(servers[0]!.resolvedUrls!.local[0]!).origin;
    process.env.WAITRON_TILL_VITE_PORT = new URL(tillOrigin).port;
    const dashboardOrigin = new URL(servers[1]!.resolvedUrls!.local[0]!).origin;
    const response = await fetch(dashboardOrigin + href);
    return { url: response.url, tillOrigin, html: await response.text() };
  } finally {
    if (previous === undefined) delete process.env.WAITRON_TILL_VITE_PORT;
    else process.env.WAITRON_TILL_VITE_PORT = previous;
    for (const server of servers) await server.close();
  }
};

// The browser context is pinned to UTC so screen tests' wall-clock assertions read the same on every
// machine. That pin cannot test local-time rendering, so date-utils runs in a Node project below.
const browserProject = {
  extends: true,
  test: {
    name: "browser",
    sequence: { groupOrder: 2 },
    globals: true,
    clearMocks: false,
    exclude: [
      ...configDefaults.exclude,
      "**/.stryker-tmp/**",
      "src/date-utils.test.ts",
      "src/dashboard-app.touch.test.ts",
      "test/live-connection-native.test.ts",
    ],
    provide: {
      startupEngines: startupEnginesFromEnv(),
    },
    browser: {
      enabled: true,
      locators: { exact: false },
      // On the provider: Vitest silently ignores a `context` key on the instance.
      provider: playwright({ contextOptions: { timezoneId: "UTC" } }),
      headless: true,
      instances: [
        { browser: "chromium" },
        {
          browser: "chromium",
          name: "chromium-fallback",
          include: ["src/widgets/product-appearance.test.ts"],
          testNamePattern: "fallback layout",
          setupFiles: [
            fileURLToPath(
              new URL("../../packages/ui/test/popover-fallback-ready.ts", import.meta.url),
            ),
          ],
        },
        ...(process.env.WAITRON_DASHBOARD_WEBKIT === "1"
          ? [{ browser: "webkit", name: "webkit", include: ["src/widgets/color-field.test.ts"] }]
          : []),
      ],
      commands: {
        followDevDeviceLink,
        emulateColorScheme,
        emulateReducedMotion,
        emulateForcedColors,
        ...parkPointerCommands,
        probeVenueThemeStartup: venueThemeStartupProbe(new URL("./index.html", import.meta.url)),
      },
    },
  },
} as const;

// Touch input has its own context so a touch test never changes a mouse suite's input devices.
const touchProject = {
  ...browserProject,
  test: {
    ...browserProject.test,
    name: "browser-touch",
    include: ["src/dashboard-app.touch.test.ts"],
    exclude: [...configDefaults.exclude, "**/.stryker-tmp/**"],
    browser: {
      ...browserProject.test.browser,
      instances: [{ browser: "chromium", name: "browser-touch (chromium)" }],
      provider: playwright({
        contextOptions: { timezoneId: "UTC", hasTouch: true, isMobile: true },
      }),
    },
  },
} as const;

// `env.TZ` pins the zone only in Node; Chromium's clock follows Playwright's context timezone. A
// non-UTC zone keeps the local-vs-UTC difference visible on a UTC CI runner.
const nodeTimezoneProject = {
  extends: true,
  test: {
    name: "node-tz",
    // Before the browser projects, so the native file's own Chromium does not start beside theirs (A1820).
    sequence: { groupOrder: 1 },
    globals: true,
    clearMocks: false,
    environment: "node",
    include: ["src/date-utils.test.ts", "test/live-connection-native.test.ts"],
    env: { TZ: "America/New_York" },
  },
} as const;

export default defineConfig({
  optimizeDeps: {
    // Pre-bundled so Vite cannot discover it mid-run and reload an in-flight browser test.
    include: [
      "@waitron/ui > @oddbird/popover-polyfill",
      "@waitron/ui > jsqr",
      "@waitron/shared > qrcode",
      "axe-core",
    ],
    entries: ["src/main.ts"],
  },
  // Under an AI agent, Vite would print every browser console.error, console.warn, uncaught error
  // and unhandled rejection to the terminal, a passing test's deliberate ones included.
  server: { forwardConsole: false },
  test: {
    sequence: {
      sequencer: durationSequencer(
        JSON.parse(readFileSync(new URL("./test-durations.json", import.meta.url), "utf8")),
      ),
    },
    projects: [browserProject, touchProject, nodeTimezoneProject],
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      reporter: ["text", "html", "json-summary"],
      // `exclude` replaces rather than merges; the spread keeps any future Vitest default.
      // src/main.ts is the browser entry point, which no test loads; test-helpers.ts is test support.
      exclude: [...coverageConfigDefaults.exclude, "src/main.ts", "src/widgets/test-helpers.ts"],
      thresholds: { statements: 98, lines: 98, functions: 98, branches: 95 },
    },
  },
});
