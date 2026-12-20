// Weaker than its name: it reads the token files as text, finds a declaration by its exact name only
// in the blocks below, and never checks browser layout.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { expect, it } from "vitest";
import {
  BOX_PAGE_STYLE,
  formLine,
  GUIDE_PAGE_TOKENS,
  GUIDE_THEME_KEY,
} from "../apps/server/src/guide-pages.js";
import { TRUST_PAGE_LOGO_STYLE, TRUST_PAGE_LOGO_SVG } from "../apps/server/src/trust-page-logo.js";
import { offlinePageStyles } from "../apps/till/offline-page-styles.js";
import { THEME_STORAGE_KEY } from "../packages/ui/src/theme-choice.js";

import { createSetupApp } from "../apps/print-agent/src/setup-page.js";
import { FORM_MESSAGE_STYLE } from "../packages/ui-core/src/form-message-style.js";
import { sourceFilesIn } from "./no-till-as-issuer.mjs";

const root = join(import.meta.dirname, "..");
const tokens = join(root, "packages/ui-core/src/tokens");
const printAgent = "apps/print-agent/src/setup-page.ts";
const offlineTill = "apps/till/src/offline-worker.ts";
const source = (file: string) => readFileSync(join(root, file), "utf8");

function read(file: string): string {
  return readFileSync(join(tokens, file), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
}

function block(css: string, opener: string): string {
  const start = css.indexOf(opener);
  expect(start, `no "${opener}" block`).toBeGreaterThanOrEqual(0);
  let depth = 0;
  for (let at = css.indexOf("{", start); at < css.length; at++) {
    if (css[at] === "{") depth++;
    else if (css[at] === "}" && --depth === 0) return css.slice(start, at + 1);
  }
  throw new Error(`unclosed "${opener}" block`);
}

function declared(css: string, name: string): string[] {
  return [...css.matchAll(new RegExp(`(?<![\\w-])${name}\\s*:\\s*([^;}]+)`, "g"))].map((m) =>
    m[1]!.trim(),
  );
}

const colors = read("colors.css");
const light = block(colors, ":where([data-wt-theme-root]) {");
const dark = block(colors, "@media (prefers-color-scheme: dark) {");
const forcedLight = block(colors, ':where([data-wt-theme-root][data-theme="light"]) {');
const forcedDark = block(colors, ':where([data-wt-theme-root][data-theme="dark"]) {');
const structure = read("structure.css");

const entries = Object.entries(GUIDE_PAGE_TOKENS);

it("each colour the guide page copies matches the token, light and dark", () => {
  const copies = entries.filter(([, value]) => typeof value !== "string");
  expect(copies.length).toBeGreaterThan(0);
  expect(GUIDE_PAGE_TOKENS).toHaveProperty("--wt-color-field-underline");
  for (const [name, value] of copies) {
    const [lightCopy, darkCopy] = value as readonly [string, string];
    expect(declared(light, name), `${name}, light`).toEqual([lightCopy]);
    expect(declared(forcedLight, name), `${name}, forced light`).toEqual([lightCopy]);
    expect(declared(dark, name), `${name}, dark`).toEqual([darkCopy]);
    expect(declared(forcedDark, name), `${name}, forced dark`).toEqual([darkCopy]);
  }
});

it("each size the guide page copies matches the token", () => {
  const copies = entries.filter(([, value]) => typeof value === "string");
  expect(copies.length).toBeGreaterThan(0);
  expect(GUIDE_PAGE_TOKENS).toHaveProperty("--wt-field-text-font-size-fine");
  for (const [name, value] of copies) {
    expect(declared(structure, name), name).toEqual([value]);
  }
});

it("the page's theme script reads the key the apps save the theme under", () => {
  expect(GUIDE_THEME_KEY).toBe(THEME_STORAGE_KEY);
});

const standalonePages = [
  { file: offlineTill, css: offlinePageStyles() },
  { file: printAgent, css: /const PAGE_STYLE = `([^`]+)`/.exec(source(printAgent))?.[1] ?? "" },
];

it.each(standalonePages)("$file keeps the card and tokens in step", ({ css, file }) => {
  for (const selector of ["body {", "main {", ".box-page-header {", "h1 {"]) {
    expect(block(css, selector)).toBe(block(BOX_PAGE_STYLE, selector));
  }
  const mobile = "@media (max-width: 480px) {";
  for (const selector of ["body {", "main {"]) {
    expect(block(block(css, mobile), selector)).toBe(
      block(block(BOX_PAGE_STYLE, mobile), selector),
    );
  }
  const names = new Set([...css.matchAll(/var\((--wt-[\w-]+)/g)].map(([, name]) => name!));
  expect(names.size).toBeGreaterThan(0);
  for (const name of names) {
    if (file === printAgent && name === "--wt-form-message-margin") continue;
    const expected = declared(BOX_PAGE_STYLE, name);
    expect(expected, name).toHaveLength(1);
    expect(declared(css, name), name).toEqual(expected);
  }
  if (file === printAgent) {
    const placeholder = block(css, "input::placeholder");
    expect(declared(placeholder, "color")).toEqual(["var(--wt-color-text-muted)"]);
    expect(declared(placeholder, "opacity")).toEqual(["1"]);
  }
});

it("the print agent uses the box refusal line and its complete style", async () => {
  const app = createSetupApp({
    snapshot: async () => ({
      status: { phase: "unconfigured", current: null, serverUrl: null },
      joined: false,
      outOfTouch: false,
      config: null,
    }),
    configure: async () => true,
    beginNetworkReset: async () => true,
    cancelNetworkReset: async () => true,
    envLocked: false,
    defaultName: "kitchen",
    now: () => 0,
  });
  const html = await (await app.request("/network/reset", { method: "POST" })).text();
  expect(html).toContain(formLine("A network reset is not available now."));
  expect(html).toContain(FORM_MESSAGE_STYLE);
});

it.each([offlineTill, printAgent])("%s inlines the box logo with decorative markup", (file) => {
  const expected = TRUST_PAGE_LOGO_SVG.replace(`<style>${TRUST_PAGE_LOGO_STYLE}</style>`, "")
    .replace('role="img" aria-label="Waitron"', 'aria-hidden="true"')
    .replace('class="wt-logo-ink"', 'fill="currentColor"');
  expect(/<svg\b[\s\S]*?<\/svg>/.exec(source(file))?.[0]).toBe(expected);
});

// Only string and template literals in production TypeScript under these three apps' src folders.
// A document assembled without a literal doctype inside a single string can escape the check.
it("keeps standalone documents in the box shell and its two offline copies", () => {
  const shells = new Set(["apps/server/src/guide-pages.ts", offlineTill, printAgent]);
  const offenders: string[] = [];
  for (const app of ["server", "till", "print-agent"]) {
    for (const file of sourceFilesIn(root, `apps/${app}/src`)) {
      if (
        !file.endsWith(".ts") ||
        /\.test\.ts$|\/(?:test|testing)\//.test(file) ||
        shells.has(file)
      )
        continue;
      const contents = source(file);
      if (!/<!doctype html/i.test(contents)) continue;
      const visit = (node: ts.Node) => {
        if (
          (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node)) &&
          /<!doctype html/i.test(node.text)
        ) {
          const { line } = node.getSourceFile().getLineAndCharacterOfPosition(node.getStart());
          offenders.push(`${file}:${line + 1}`);
        }
        ts.forEachChild(node, visit);
      };
      visit(ts.createSourceFile(file, contents, ts.ScriptTarget.Latest, true));
    }
  }
  expect(offenders).toEqual([]);
});
