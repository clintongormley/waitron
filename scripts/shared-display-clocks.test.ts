import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { sourceFilesIn } from "./no-till-as-issuer.mjs";

const ROOT = join(import.meta.dirname, "..");
const directDisplayTick =
  /\bsetInterval\(\s*\(\s*\)\s*=>\s*(?:\{\s*(?:if\s*\([^()]*\)\s*\{?\s*)?)?this\.(?:requestUpdate\(\s*\)|#?[\w$]*Countdown[\w$]*\()/;
const nonProduct = /(\.test[-.]|\.spec\.|\.d\.ts$|\/testing\/)/;

// Weaker than its name: checks direct arrow callbacks invoking requestUpdate or a method whose
// name contains case-sensitive Countdown on this, optionally after a simple if. It misses other
// names, state writes, indirect callbacks and setTimeout loops.
it("keeps direct display intervals in the shared clock", () => {
  const copies = [...sourceFilesIn(ROOT, "apps"), ...sourceFilesIn(ROOT, "packages")]
    .filter((file) => /^(apps|packages)\/[^/]+\/src\/.+\.ts$/.test(file))
    .filter((file) => !nonProduct.test(file))
    .filter((file) => directDisplayTick.test(readFileSync(join(ROOT, file), "utf8")));
  expect(copies).toEqual([]);
});

// Weaker than its name: counts literal setInterval calls in Till production TypeScript.
// It can match comments and misses aliases, recurring timeouts and calls outside Till.
// Remove a file from the allow-list when its last direct interval goes away.
it("keeps new Till timers in the shared helpers", () => {
  const allowed = new Set([
    "apps/till/src/api/battery-report.ts",
    "apps/till/src/screens/till-enrol-screen.ts",
    "apps/till/src/state/live-gate.ts",
    "apps/till/src/till-app.ts",
  ]);
  const copies = sourceFilesIn(ROOT, "apps/till/src")
    .filter((file) => file.endsWith(".ts") && !nonProduct.test(file))
    .filter((file) => {
      const count = [...readFileSync(join(ROOT, file), "utf8").matchAll(/\bsetInterval\s*\(/g)]
        .length;
      return count > (allowed.has(file) ? 1 : 0);
    })
    .sort();
  expect(copies, "Use TickingClock or liveGate for a new Till timer.").toEqual([]);
});
