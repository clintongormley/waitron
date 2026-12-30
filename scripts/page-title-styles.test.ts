import { readFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { expect, it } from "vitest";
import { sourceFilesIn } from "./no-till-as-issuer.mjs";

const excluded = new Set([
  "apps/dashboard/src/screens/floor-plan-editor.ts",
  // "{name} is live" is larger than any other title: drawing approved by the owner, 29 December 2026.
  "apps/dashboard/src/screens/go-live-pack.ts",
]);
const screen = "apps/dashboard/src/screens/content-languages-screen.ts";
const compliant =
  'static override styles = [baseStyles, pageTitleStyles, css``]; html`<h1 class="title">Orders</h1>`';

function styleList(source: string): string {
  return (
    source.match(/static\s+(?:override\s+)?styles(?:\s*:[^=]+)?\s*=\s*\[([\s\S]*?)\]\s*;/)?.[1] ??
    ""
  );
}

// Read inline CSS and one level of named relative CSS imports adopted by the screen.
function localStyles(
  path: string,
  source: string,
  styles: string,
  sources: ReadonlyMap<string, string>,
): string[] {
  const importedStyles = [
    ...source.matchAll(/import\s*{([^{}]*)}\s*from\s*"(\.[^"]+\.js)"/g),
  ].flatMap(([, names, target]) => {
    const module = sources.get(posix.join(dirname(path), target!.replace(/\.js$/, ".ts")));
    return [...(module ?? "").matchAll(/export const (\w+) = css`([^`]*)`/g)]
      .filter(
        ([, name]) =>
          name !== "titleRowStyles" &&
          names!.split(",").some((entry) => entry.trim() === name) &&
          new RegExp(`\\b${name}\\b`).test(styles),
      )
      .map(([, , css]) => css!);
  });
  return [...source.matchAll(/css`([^`]*)`/g)].map(([, css]) => css!).concat(importedStyles);
}

function violations(
  path: string,
  source: string,
  sources: ReadonlyMap<string, string> = new Map(),
): string[] {
  source = source.replace(/(^|\s)\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "$1");
  if (excluded.has(path) || !/<h1\b/.test(source)) return [];
  const failures: string[] = [];
  const styles = styleList(source);
  if (!/\bpageTitleStyles\b/.test(styles)) failures.push("adopt pageTitleStyles");
  const classes = [...source.matchAll(/<h1\b[^>]*class="([^"]*)"/g)].flatMap((match) =>
    match[1]!.split(/\s+/),
  );
  for (const style of localStyles(path, source, styles, sources)) {
    const css = style.replace(/\/\*[\s\S]*?\*\//g, "");
    for (const rule of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (!/\bfont(?:-size)?\s*:/.test(rule[2]!)) continue;
      const applies = rule[1]!
        .split(",")
        .some(
          (selector) =>
            /\bh1\b/.test(selector) ||
            ([...selector.matchAll(/\.([\w-]+)/g)].some((match) => classes.includes(match[1]!)) &&
              !/\bh[2-6]\b/.test(selector)),
        );
      if (applies) failures.push("remove local title size");
    }
  }
  return failures;
}

it.each([
  ["adopted title", screen, compliant, []],
  [
    "image MIME text is not a comment",
    screen,
    'static styles = [baseStyles]; html`<input accept="image/*"><h1>Images</h1>`; css`h1 { font-size: var(--wt-font-size-lg); }`; /** Image settings. */',
    ["adopt pageTitleStyles", "remove local title size"],
  ],
  ["typed style list", screen, compliant.replace("styles =", "styles: CSSResultGroup ="), []],
  [
    "style after local CSS",
    screen,
    compliant.replace("pageTitleStyles, css``", "css``, pageTitleStyles"),
    [],
  ],
  [
    "different class",
    screen,
    compliant + "css`.title-row { font-size: var(--wt-font-size-sm); }`",
    [],
  ],
  [
    "comment-only H1",
    screen,
    "/** A page uses an <h1>. */\n// A page uses an <h1>.\nstatic styles = [baseStyles];",
    [],
  ],
  [
    "style-only screen",
    screen,
    "static override styles = [baseStyles, pageTitleStyles]; html`<h1>Orders</h1>`",
    [],
  ],
  [
    "missing adoption",
    screen,
    "static styles = [baseStyles]; html`<h1>Orders</h1>`",
    ["adopt pageTitleStyles"],
  ],
  [
    "unused import",
    screen,
    'import { pageTitleStyles } from "@waitron/ui"; static styles = [baseStyles]; html`<h1>Orders</h1>`',
    ["adopt pageTitleStyles"],
  ],
  [
    "local H1 size",
    screen,
    compliant + "css`h1 { font-size: var(--wt-font-size-lg); }`",
    ["remove local title size"],
  ],
  [
    "local class size",
    screen,
    compliant + "css`.title { font-size: var(--wt-font-size-lg); }`",
    ["remove local title size"],
  ],
  [
    "CSS comment mentioning H1",
    screen,
    compliant + "css`/* h1 */ .panel-title { font-size: var(--wt-font-size-md); }`",
    [],
  ],
  [
    "local H1 size after a CSS comment",
    screen,
    compliant + "css`/* title */ h1 { font-size: var(--wt-font-size-lg); }`",
    ["remove local title size"],
  ],
  [
    "calibration H2 size",
    screen,
    compliant + "css`h2.title { font-size: var(--wt-font-size-lg); }`",
    [],
  ],
  ["no H1", screen, "html`<h2>Calibration</h2>`", []],
  ...[...excluded].map((path) => ["excluded page", path, "html`<h1>Title</h1>`", []]),
  [
    "setup page",
    "apps/setup/src/screens/live-source-screen.ts",
    "static styles = [baseStyles]; html`<h1>Title</h1>`",
    ["adopt pageTitleStyles"],
  ],
])("%s", (_name, path, source, expected) => {
  expect(violations(path as string, source as string)).toEqual(expected);
});

const root = join(import.meta.dirname, "..");
const sources = new Map(
  sourceFilesIn(root)
    .filter((path: string) => /\/src\/.*\.ts$/.test(path) && !path.includes(".test."))
    .map((path: string) => [path, readFileSync(join(root, path), "utf8")]),
);

it("uses the shared title style in dashboard, module and setup literal-H1 owners", () => {
  const failures = [...sources]
    .filter(([path]) =>
      /^(apps\/dashboard\/src\/screens\/|apps\/setup\/src\/|packages\/[^/]+\/src\/dashboard\/)/.test(
        path,
      ),
    )
    .flatMap(([path, source]) =>
      violations(path, source, sources).map((reason) => `${path}: ${reason}`),
    );
  expect(failures).toEqual([]);
});

// Reads literal wrappers immediately around an h1, bare class selectors, and one level of
// named relative CSS imports. Editor headings supplied to a template are outside this scan.
const existingTitleRows = new Set([
  "apps/dashboard/src/screens/courses-screen.ts:.heading",
  "apps/dashboard/src/screens/device-profiles-screen.ts:.list-heading",
  "apps/dashboard/src/screens/hours-approval-screen.ts:.screen",
  "apps/dashboard/src/screens/menus-screen.ts:.header",
  "apps/dashboard/src/screens/modules-screen.ts:.toolbar",
  "apps/dashboard/src/screens/printers-screen.ts:.page-heading",
  "apps/dashboard/src/screens/set-menus-screen.ts:.header",
  "packages/bookings/src/dashboard/bookings-screen.ts:.header",
  "packages/staffing/src/dashboard/staff-roles-screen.ts:.heading",
]);

function localTitleRows(path: string, source: string, sources: ReadonlyMap<string, string>) {
  const wrappers = [...source.matchAll(/<div\s+class="([\w-]+)"[^>]*>\s*<h1\b/g)];
  const styles = styleList(source);
  if (!wrappers.length || !styles) return [];
  const rules = localStyles(path, source, styles, sources);
  return wrappers.flatMap(([, name]) =>
    rules.some((css) =>
      new RegExp(`\\.${name}\\s*\\{[^{}]*\\bdisplay:\\s*(?:inline-)?(?:flex|grid)\\b`).test(css),
    )
      ? [`${path}:.${name}`]
      : [],
  );
}

it("uses the shared dashboard title row instead of declaring another row layout", () => {
  const failures = [...sources].flatMap(([path, source]) =>
    /^(apps\/dashboard\/src\/screens\/|packages\/[^/]+\/src\/dashboard\/)/.test(path)
      ? localTitleRows(path, source, sources)
      : [],
  );
  expect(failures.filter((row) => !existingTitleRows.has(row))).toEqual([]);
});
