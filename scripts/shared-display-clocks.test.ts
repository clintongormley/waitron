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
// The timeout check covers direct setTimeout and AbortSignal.timeout calls in the three named files.
// Both checks can match comments and strings, and miss aliases and indirect calls.
// Remove a file from the allow-list when its last direct interval goes away.
it("keeps new Till timers in the shared helpers", () => {
  const allowed = new Set([
    "apps/till/src/api/battery-report.ts",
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
  const directTimeout = /\b(?:setTimeout|AbortSignal\s*\.\s*timeout)\s*\(/;
  const timeouts = ["till-document-delivery", "till-pass-screen", "till-station-screen"]
    .map((name) => `apps/till/src/screens/${name}.ts`)
    .filter((file) => directTimeout.test(readFileSync(join(ROOT, file), "utf8")));
  expect(
    timeouts,
    "Use TickingClock for delivery rereads or limited for board read deadlines.",
  ).toEqual([]);
});

// Weaker than its name: checks direct arrow callbacks with these method names in two files.
// It misses aliases, renamed methods, indirect callbacks and copies elsewhere.
it("keeps Setup handover and Connect retries in the shared clock", () => {
  const directRetry =
    /\bsetTimeout\s*\(\s*\(\s*\)\s*=>\s*void\s+this\.#(poll|takeFollowed|waitForHeld|readHeldCopy|waitForPlaced|read)\s*\(/g;
  const copies = ["handover", "connect"].flatMap((screen) => {
    const file = `apps/setup/src/screens/${screen}-screen.ts`;
    return [...readFileSync(join(ROOT, file), "utf8").matchAll(directRetry)].map(
      ([, method]) => `${file}: #${method}`,
    );
  });
  expect(copies, "Use TickingClock for these Setup retries.").toEqual([]);
});

// Weaker than its name: counts literal setTimeout calls in Done, including comments and strings.
// It misses aliases and other timer APIs.
it("keeps Done polling waits in the shared clock", () => {
  const file = "apps/setup/src/screens/done-screen.ts";
  const timeouts = [...readFileSync(join(ROOT, file), "utf8").matchAll(/\bsetTimeout\s*\(/g)];
  expect(timeouts.length, "Only the join request deadline uses setTimeout.").toBe(1);
});

// Weaker than its name: counts literal setTimeout calls in two files, including comments and
// strings. It misses aliases and other timer APIs.
it("keeps passkey autofill renewals in the shared clock", () => {
  const remaining = [
    ["apps/dashboard/src/screens/login-screen.ts", 0],
    ["apps/setup/src/screens/handover-screen.ts", 2],
  ] as const;
  for (const [file, count] of remaining) {
    const timeouts = [...readFileSync(join(ROOT, file), "utf8").matchAll(/\bsetTimeout\s*\(/g)];
    expect.soft(timeouts.length, file).toBe(count);
  }
});

// Weaker than its name: counts literal setInterval calls in Dashboard app and module views and
// checks literal setTimeout calls in recovery and SumUp pairing. It can match comments and
// strings and misses aliases, indirect calls and timeouts in other views.
it("keeps new Dashboard timers in the shared helpers", () => {
  const allowed = new Map([
    ["packages/venue-service/src/dashboard/model-watch.ts", 1], // Fallback for callers without LiveData. Dashboard hosts pass the instance from apps/dashboard/src/api/client.ts.
  ]);
  const copies = [...sourceFilesIn(ROOT, "apps/dashboard/src"), ...sourceFilesIn(ROOT, "packages")]
    .filter((file) => /^(apps\/dashboard\/src|packages\/[^/]+\/src\/dashboard)\/.+\.ts$/.test(file))
    .filter((file) => !nonProduct.test(file))
    .flatMap((file) => {
      const count = [...readFileSync(join(ROOT, file), "utf8").matchAll(/\bsetInterval\s*\(/g)]
        .length;
      return count === 0 ? [] : [[file, count] as const];
    });
  expect
    .soft(new Map(copies), "Use TickingClock or LiveData for a new Dashboard timer.")
    .toEqual(allowed);
  const timeouts = [
    "packages/fiscal-verifactu/src/dashboard/conflict-recovery.ts",
    "packages/payments-sumup/src/dashboard/sumup-add-reader.ts",
  ].filter((file) => /\bsetTimeout\s*\(/.test(readFileSync(join(ROOT, file), "utf8")));
  expect(timeouts, "Use TickingClock for recovery and pairing timers.").toEqual([]);
});
