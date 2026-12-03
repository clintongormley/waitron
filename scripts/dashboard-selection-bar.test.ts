import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { sourceFilesIn } from "./no-till-as-issuer.mjs";

const root = join(import.meta.dirname, "..");
const liveCount =
  /<(?:div|p|span)\b[^>]*(?:role="status"|aria-live="polite")[^>]*>[^<]*(?:selected|selection)/i;
const actionButton =
  /<(?:wt-)?button\b[^>]*>[^<]*(?<![a-z])(?:move|reassign|delete|remove|mark|archive|change)(?![a-z])/i;

// Weaker than a browser check: this reads literal bindings, live counts and common action words.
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
        /@wt-selection-change=/.test(source) && liveCount.test(source) && actionButton.test(source)
      );
    }),
  );
  expect(handmade).toEqual([]);
});
