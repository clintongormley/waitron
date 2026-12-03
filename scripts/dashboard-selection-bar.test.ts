import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { sourceFilesIn } from "./no-till-as-issuer.mjs";

const root = join(import.meta.dirname, "..");

// Weaker than a browser check: this reads literal table-selection bindings and live counts.
// Count-only pickers without table selection actions are outside this check.
it("keeps dashboard table selection actions in the shared selection bar", () => {
  const handmade = ["apps/dashboard/src", "packages"].flatMap((dir) =>
    sourceFilesIn(root, dir).filter((file) => {
      if (!file.endsWith(".ts") || /\.test\.ts$|\/(?:test|testing)\//.test(file)) return false;
      if (
        dir === "packages" &&
        !/^packages\/(?:dashboard-[^/]+\/src\/|[^/]+\/src\/dashboard\/)/.test(file)
      )
        return false;
      const source = readFileSync(join(root, file), "utf8");
      return (
        /@wt-selection-change=/.test(source) &&
        /<(?:div|p|span)\b[^>]*(?:role="status"|aria-live="polite")[^>]*>\s*\$\{[^}]*(?:[Ss]elect(?:ion|ed)Count|\.selected(?:_count)?\b)/.test(
          source,
        )
      );
    }),
  );
  expect(handmade).toEqual([]);
});
