import { readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { expect, it } from "vitest";
import { decodeEscapes, sourceFilesIn } from "./no-till-as-issuer.mjs";

// Weaker than its name; its limits are in docs/developers/design-system.md, "Status badges".

const BADGE = "packages/ui/src/components/wt-lozenge.ts";

/** File → how many selectors match and why. The list only shrinks: each count must be exact. */
const allowed: Record<string, { count: number; reason: string }> = {
  "apps/dashboard/src/widgets/alerts-bell.ts": { count: 1, reason: "kept: a count badge" },
  "apps/till/src/widgets/counted-name.ts": { count: 1, reason: "kept: a count badge" },
  "apps/till/src/widgets/counter-header-styles.ts": { count: 1, reason: "kept: a count badge" },
  "apps/till/src/widgets/device-sheet.ts": { count: 1, reason: "kept: a dot, not a status" },
  "packages/ui/src/components/wt-table-token.ts": {
    count: 6,
    reason: "kept: the floor map's warning family, drawn to the till redesign's frames",
  },
  "apps/till/src/screens/till-floor-screen-styles.ts": {
    count: 7,
    reason: "kept: the floor card's Reserved and warning marks, matching the map",
  },
  "apps/dashboard/src/widgets/product-list-layout.ts": {
    count: 1,
    reason:
      "to move: the ordering mark moves in A1802 PR 2; the allergen mark stays (A1817-3 settles its look)",
  },
  "apps/dashboard/src/screens/themes-card.ts": { count: 4, reason: "to move in A1802 PR 2" },
  "apps/dashboard/src/widgets/theme-text.ts": { count: 1, reason: "to move in A1802 PR 2" },
  "apps/dashboard/src/widgets/theme-advanced.ts": { count: 1, reason: "to move in A1802 PR 2" },
  "apps/dashboard/src/widgets/purchase-list.ts": { count: 1, reason: "to move in A1802 PR 2" },
  "packages/workforce/src/hours-ui/hours-view.ts": { count: 3, reason: "to move in A1802 PR 2" },
};

const NAMES = /\b(?:pill|badge|tag)\b/;
const isBadgeName = (name: string) => name === "pill" || name === "badge" || name === "tag";

function badgeSelectors(path: string, source: string): string[] {
  if (!NAMES.test(source) && (!source.includes("\\") || !NAMES.test(decodeEscapes(source))))
    return [];
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isTaggedTemplateExpression(node) && node.tag.getText(file) === "css") {
      const template = node.template;
      const text = ts.isNoSubstitutionTemplateLiteral(template)
        ? template.text
        : template.head.text +
          template.templateSpans.map((span) => "__EXPR__" + span.literal.text).join("");
      const rules = text.replace(/\/\*[\s\S]*?\*\//g, "");
      for (const match of rules.matchAll(/([^{};]*)\{/g)) {
        const selector = match[1]!.trim();
        if (selector.startsWith("@")) continue;
        const classes = [...selector.matchAll(/\.(-?[A-Za-z_][\w-]*)/g)].map((m) => m[1]!);
        const parts = [...selector.matchAll(/::part\(([^)]*)\)/g)].flatMap((m) =>
          m[1]!.trim().split(/\s+/),
        );
        if ([...classes, ...parts].some(isBadgeName)) found.push(selector);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

it("reads badge classes and parts in css rules only", () => {
  const source =
    "const a = css`.badges { display: flex; } .badge { padding: 0; }`;\n" +
    "const b = html`<wt-count-badge .badge=${x}></wt-count-badge>`;";
  expect(badgeSelectors("apps/dashboard/src/screens/sample.ts", source)).toEqual([".badge"]);
});

it.each([
  [
    "css`wt-row::part(unavailable-label badge) { padding: 0; }`",
    ["wt-row::part(unavailable-label badge)"],
  ],
  ["css`wt-row::part(badges) { padding: 0; }`", []],
  ["css`.\\u0062adge { padding: 0; }`", [".badge"]],
  ["css`@container row (min-width: 30rem) { .grid { gap: 0; } .tag { padding: 0; } }`", [".tag"]],
])("judges badge selectors in %s", (source, expected) => {
  expect(badgeSelectors("apps/dashboard/src/screens/sample.ts", source)).toEqual(expected);
});

it("draws status badges only through wt-lozenge", () => {
  const found = new Map<string, string[]>();
  for (const path of [
    ...sourceFilesIn(process.cwd(), "apps"),
    ...sourceFilesIn(process.cwd(), "packages"),
  ]) {
    if (!path.endsWith(".ts") || path.endsWith(".test.ts") || path.includes("/src/testing/"))
      continue;
    if (path === BADGE) continue;
    const selectors = badgeSelectors(path, readFileSync(join(process.cwd(), path), "utf8"));
    if (selectors.length) found.set(path, selectors);
  }
  const unexpected = [...found]
    .filter(([path, selectors]) => allowed[path]?.count !== selectors.length)
    .map(([path, selectors]) => `${path}: ${selectors.join(" | ")}`);
  const stale = Object.keys(allowed).filter((path) => !found.has(path));
  expect({ unexpected, stale }).toEqual({ unexpected: [], stale: [] });
});
