/**
 * Failed loads in Till and Dashboard use the shared notice, including Dashboard modules.
 * This guard reads literal button markup, retry labels and keys, and nearby load-failure markers.
 * Outside those screens and their UI packages, a retry still needs a nearby load-failure marker
 * to match. It misses generated or split markup, computed labels and failures described in other words.
 * An allowed marker exempts any button carrying it in that file.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { sourceFilesIn } from "./no-till-as-issuer.mjs";

const ROOT = join(import.meta.dirname, "..");
const sharedRenderers = new Set(["packages/ui-core/src/first-read-notice.ts"]);
const otherRetries = new Map([
  // Check a command whose answer was lost, retry a write, or repeat a non-failed read.
  ["apps/dashboard/src/screens/attendance-corrections-screen.ts", "data-retry-read"],
  ["apps/dashboard/src/screens/venue-zone-repair.ts", 'data-test="retry-status"'],
  ["apps/dashboard/src/widgets/equipment-nfc-sticker.ts", 'data-test="write-equipment-nfc"'],
  ["apps/dashboard/src/widgets/my-hours-panel.ts", "data-retry-read"],
  ["apps/dashboard/src/widgets/recovery-pack-dialog.ts", 'data-test="retry-pack"'],
  ["apps/till/src/screens/find-bill-sheets.ts", "data-owed-retry"],
  ["apps/till/src/screens/till-clock-in-screen.ts", "data-check-clock-response"],
  ["apps/till/src/screens/till-device-settings.ts", "data-reload-empty-zones"],
  ["apps/till/src/screens/till-lock-screen.ts", "data-check-again"],
  ["apps/till/src/screens/till-ticket-view.ts", 'data-test="invoice-printer-save-retry"'],
  // Asks for a new link to show as a code; it repeats no read.
  ["apps/till/src/widgets/bill-code-sheet.ts", "data-retry-link"],
  ["apps/till/src/widgets/device-zones-dialog.ts", "data-zones-retry"],
  ["apps/till/src/widgets/finish-table-dialog.ts", "data-retry"],
  ["apps/till/src/widgets/main-server-strip.ts", "data-try-now"],
  ["packages/payments-sumup/src/dashboard/sumup-add-reader.ts", 'data-test="try-again"'],
  ["packages/ui-core/src/components/wt-delete-dialog.ts", 'data-test="delete-refused-retry"'],
  ["packages/workforce/src/hours-ui/attendance-correction-dialog.ts", "data-retry-read"],
  ["packages/workforce/src/hours-ui/attendance-questions.ts", "data-retry"],
  ["packages/workforce/src/hours-ui/hours-approval-queue.ts", "data-retry-read"],
  ["packages/workforce/src/hours-ui/hours-day-dialog.ts", "data-check-day-response"],
  ["packages/workforce/src/hours-ui/hours-view.ts", "data-check-hours-response"],
  // The Counter countdown already uses the shared danger panel skin.
  ["apps/till/src/screens/counter-refresh-notice.ts", "data-refresh-retry"],
]);
const readFailure =
  /\b(?:(?:read|load)[_.-]?(?:error|failed)|could not be loaded|couldn't load)\b/i;
const retryWord = /\b(?:retry|try[_. -](?:again|now)|retry_read|reintentar)\b/i;
const retryLabel =
  /\b(?:try[_. -](?:again|now)|retry[_.-]read|(?:find_page|clock|menus|action|equipment)\.retry|reintentar)\b|\bt\(\s*["'`]retry["'`]|>\s*retry\s*</i;
const retryLabelScope =
  /^(?:apps\/(?:dashboard|till)\/src\/|packages\/[^/]+\/src\/(?:dashboard\/|hours-ui\/)|packages\/(?:ui|ui-core|dashboard-kit|dashboard-modules)\/src\/).*\.ts$/;

function retryLines(file: string, source: string): number[] {
  const lines = new Set<number>();
  const except = otherRetries.get(file);
  const checkRetryLabel = retryLabelScope.test(file);
  let afterLastButton = 0;
  for (const match of source.matchAll(
    /<(wt-button|button)\b(?:(?!<\/?\1\b)[\s\S])*?<\/\1\b\s*>/g,
  )) {
    const start = match.index;
    const before = source.slice(Math.max(start - 350, afterLastButton), start);
    const markup = match[0];
    const controls = markup.match(/\bdata-[\w-]+(?:=(?:"[^"]*"|'[^']*'))?/g) ?? [];
    afterLastButton = start + markup.length;
    if (except && controls.includes(except)) continue;
    if (
      (checkRetryLabel && retryLabel.test(markup)) ||
      (retryWord.test(markup) && readFailure.test(before + markup))
    )
      lines.add(source.slice(0, start).split("\n").length);
  }
  return [...lines];
}

test("failed-load retry buttons use the shared notice", () => {
  const failures: string[] = [];
  for (const directory of ["apps", "packages"]) {
    for (const file of sourceFilesIn(ROOT, directory)) {
      if (!/\/src\/.*\.ts$/.test(file) || /\.test\.|\/testing\//.test(file)) continue;
      if (sharedRenderers.has(file)) continue;
      for (const line of retryLines(file, readFileSync(join(ROOT, file), "utf8")))
        failures.push(`${file}:${line}`);
    }
  }
  expect(failures).toEqual([]);
});
