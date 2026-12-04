import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { sourceFilesIn } from "./no-till-as-issuer.mjs";

const ROOT = join(import.meta.dirname, "..");
const directDisplayTick =
  /\bsetInterval\(\s*\(\s*\)\s*=>\s*(?:\{\s*(?:if\s*\([^()]*\)\s*\{?\s*)?)?this\.(?:requestUpdate\(\s*\)|#?[\w$]*Countdown[\w$]*\()/;

// Weaker than its name: checks direct arrow callbacks invoking requestUpdate or a method whose
// name contains case-sensitive Countdown on this, optionally after a simple if. It misses other
// names, state writes, indirect callbacks and setTimeout loops.
it("keeps direct display intervals in the shared clock", () => {
  const copies = [...sourceFilesIn(ROOT, "apps"), ...sourceFilesIn(ROOT, "packages")]
    .filter((file) => /^(apps|packages)\/[^/]+\/src\/.+\.ts$/.test(file))
    .filter((file) => !/(\.test[-.]|\.spec\.|\.d\.ts$|\/testing\/)/.test(file))
    .filter((file) => directDisplayTick.test(readFileSync(join(ROOT, file), "utf8")));
  expect(copies).toEqual([]);
});
