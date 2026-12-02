import { globSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { expect, it } from "vitest";

const root = join(import.meta.dirname, "..");
const sharedInput = "packages/ui-core/src/components/wt-input.ts";
const eyePath = "M1 8s2.5-4 7-4 7 4 7 4-2.5 4-7 4-7-4-7-4Z";
const inputTag = /<wt-input\b(?:[^>$]|\$(?!\{)|\$\{[^}]*\})*>/g;
const dynamicType = /\btype=\$\{([^}]*)\}/;
const revealLabel =
  /aria-label=\$\{[^}]*(?:(?:hide|show)_[^"'\s]*?(?:password|passphrase|pin|secret|api_key))[^}]*\?[^}]*\}/i;
const conditionalRevealLabel =
  /aria-label=\$\{[^}]*\?[^}]*(?:hide|show)_[^"'\s]*?(?:password|passphrase|pin|secret|api_key)[^}]*\}/i;

// Weaker than its name: scans text in production TypeScript for direct bindings and a copied
// SVG path. Indirect type switches, renamed translation keys and differently drawn eyes can pass.
it("uses the shared password reveal in forms", () => {
  const files = globSync("{apps,packages}/**/*.ts", {
    cwd: root,
    exclude: [
      "**/{node_modules,dist,build,coverage,test-results,test,testing,fixtures}/**",
      "**/*.test.*",
    ],
    withFileTypes: true,
  });
  const offenders = files.flatMap((file) => {
    if (!file.isFile()) return [];
    const filename = join(file.parentPath, file.name);
    const path = relative(root, filename);
    if (path === sharedInput) return [];
    const source = readFileSync(filename, "utf8");
    const hasTypeSwitch = Array.from(source.matchAll(inputTag), ([tag]) => tag).some((tag) => {
      const type = dynamicType.exec(tag)?.[1];
      return (
        type !== undefined &&
        /["']text["']/.test(type) &&
        /["']password["']/.test(type) &&
        !tag.includes(".passwordVisibility=")
      );
    });
    return hasTypeSwitch ||
      source.includes(eyePath) ||
      revealLabel.test(source) ||
      conditionalRevealLabel.test(source)
      ? [path]
      : [];
  });
  expect(offenders.sort()).toEqual([]);
});
