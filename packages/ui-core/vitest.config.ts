await import(import.meta.dirname.split("/.stryker-tmp/")[0] + "/../../scripts/vitest-temp.ts");
import { configDefaults, coverageConfigDefaults, defineConfig } from "vitest/config";
import { playwright } from "@vitest/browser-playwright";
import type { BrowserCommand } from "vitest/node";
import { parkPointerCommands } from "./src/vitest-park-pointer.js";

type ColorScheme = "light" | "dark" | null;
type ForcedColors = "active" | "none" | null;
type ReducedMotion = "reduce" | "no-preference" | null;

interface PlaywrightPage {
  emulateMedia(options: {
    colorScheme?: ColorScheme;
    forcedColors?: ForcedColors;
    reducedMotion?: ReducedMotion;
  }): Promise<void>;
  context(): {
    newCDPSession(page: PlaywrightPage): Promise<{
      send(method: string, params?: object): Promise<unknown>;
    }>;
  };
}

interface CdpNode {
  nodeId: number;
  nodeName: string;
  attributes?: string[];
  children?: CdpNode[];
  shadowRoots?: CdpNode[];
  contentDocument?: CdpNode;
}

/**
 * Emulates the OS `prefers-color-scheme` media feature for the current test.
 * Only the playwright provider's command context carries a `page` (see
 * `provider.getCommandsContext` in @vitest/browser-playwright), which is why this isn't
 * typed on `BrowserCommandContext` itself — cast narrowly at the boundary.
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

// Forces Chromium's pseudo-class paint; it does not fill or save a credential.
const forceAutofillPseudoState: BrowserCommand<[hostId: string]> = async (context, hostId) => {
  const { page } = context as unknown as { page: PlaywrightPage };
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("DOM.enable");
  await cdp.send("CSS.enable");
  const { root } = (await cdp.send("DOM.getDocument", { depth: -1, pierce: true })) as {
    root: CdpNode;
  };
  const descendants = (node: CdpNode): CdpNode[] => [
    node,
    ...[
      ...(node.children ?? []),
      ...(node.shadowRoots ?? []),
      ...(node.contentDocument ? [node.contentDocument] : []),
    ].flatMap(descendants),
  ];
  const host = descendants(root).find((node) => {
    const i = node.attributes?.indexOf("id") ?? -1;
    return i >= 0 && node.attributes?.[i + 1] === hostId;
  });
  const input = host && descendants(host).find((node) => node.nodeName === "INPUT");
  if (!input) throw new Error(`No input under ${hostId}`);
  await cdp.send("CSS.forcePseudoState", {
    nodeId: input.nodeId,
    forcedPseudoClasses: ["autofill"],
  });
};

const exclude = [
  ...configDefaults.exclude,
  "**/.stryker-tmp/**",
  "test/**",
  // Under Stryker every mutant of the theme would rerun the sweeps, and `src` holds instrumented
  // copies, which sources.test.ts would read as the theme's source text.
  ...(process.env.STRYKER_MUTATOR_WORKER === undefined
    ? []
    : ["src/theme/*.sweep.test.ts", "src/theme/sources.test.ts"]),
];
const touchTests = "src/**/*.touch.test.ts";

export default defineConfig({
  server: { forwardConsole: false },
  test: {
    globals: true,
    clearMocks: false,
    setupFiles: ["src/vitest-setup.ts", "test/stryker-dry-run-settle.ts"],
    // A crashed Stryker run leaves .stryker-tmp holding mutated copies of the
    // source. Without this exclude Vitest discovers them as real test files, so
    // one interrupted mutation run makes every later test run fail confusingly.
    exclude,
    browser: {
      enabled: true,
      locators: { exact: false },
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
        ...(process.env.WAITRON_UI_CORE_WEBKIT === "1"
          ? [
              {
                browser: "webkit" as const,
                name: "webkit",
                include: ["src/components/wt-form-actions.held.test.ts"],
              },
            ]
          : []),
      ],
      commands: {
        emulateColorScheme,
        emulateForcedColors,
        emulateReducedMotion,
        forceAutofillPseudoState,
        ...parkPointerCommands,
      },
    },
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      reporter: ["text", "html", "json-summary"],
      // Measure the shipped controls and helpers; mounting, axe and Node-side pointer support
      // are test infrastructure and are excluded from the artifact too.
      exclude: [
        ...coverageConfigDefaults.exclude,
        "src/test-helpers.ts",
        "src/icon-button-test-helpers.ts",
        "src/selecting-header-test-helpers.ts",
        "src/vitest-park-pointer.ts",
        "src/a11y-helpers.ts",
        "src/tokens/token-test-helpers.ts",
      ],
      thresholds: { statements: 98, lines: 98, functions: 98, branches: 95 },
    },
  },
});
