/**
 * New read-error notices with a retry use the shared firstReadNotice template.
 * This guard reads TypeScript source for button markup and retry wording near read/load failure
 * markers. It misses split or generated markup, different wording and controls farther away.
 * An existing file is capped by its number of matching button lines, so exchanging one match
 * for another on that file passes. Translation keys in markup count. Catalogue definitions do not.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { sourceFilesIn } from "./no-till-as-issuer.mjs";

const ROOT = join(import.meta.dirname, "..");
const EXISTING: Readonly<Record<string, number>> = {
  "apps/dashboard/src/dashboard-app.ts": 1,
  "apps/dashboard/src/screens/appearance-screen.ts": 1,
  "apps/dashboard/src/screens/attendance-corrections-screen.ts": 1,
  "apps/dashboard/src/screens/content-languages-screen.ts": 2,
  "apps/dashboard/src/screens/department-receipt-editor.ts": 1,
  "apps/dashboard/src/screens/email-settings-panel.ts": 1,
  "apps/dashboard/src/screens/hours-approval-screen.ts": 1,
  "apps/dashboard/src/screens/menus-screen.ts": 2,
  "apps/dashboard/src/screens/modifiers-screen.ts": 1,
  "apps/dashboard/src/screens/modules-screen.ts": 1,
  "apps/dashboard/src/screens/my-schedule-screen.ts": 1,
  "apps/dashboard/src/screens/set-menus-screen.ts": 1,
  "apps/dashboard/src/screens/venue-defaults-panel.ts": 1,
  "apps/dashboard/src/screens/venue-details-panel.ts": 1,
  "apps/dashboard/src/screens/venue-languages-panel.ts": 1,
  "apps/dashboard/src/screens/venue-privacy-panel.ts": 1,
  "apps/dashboard/src/screens/venue-zone-repair.ts": 1,
  "apps/dashboard/src/widgets/content-translations-dialog.ts": 1,
  "apps/dashboard/src/widgets/equipment-qr-label.ts": 1,
  "apps/dashboard/src/widgets/menu-customer-style-dialog.ts": 1,
  "apps/dashboard/src/widgets/menu-online-preview.ts": 1,
  "apps/dashboard/src/widgets/menu-online-save.ts": 1,
  "apps/dashboard/src/widgets/menu-patch-dialog.ts": 1,
  "apps/dashboard/src/widgets/menu-publications.ts": 1,
  "apps/dashboard/src/widgets/my-hours-panel.ts": 1,
  "apps/dashboard/src/widgets/set-menu-dish-choices.ts": 1,
  "apps/dashboard/src/widgets/set-menu-dishes.ts": 1,
  "apps/till/src/screens/till-find-bill-screen.ts": 3,
  "apps/till/src/screens/till-schedule-screen.ts": 1,
  "apps/till/src/widgets/device-zones-dialog.ts": 1,
  "apps/till/src/widgets/give-back-dialog.ts": 1,
  "packages/media/src/dashboard/image-library.ts": 1,
  "packages/ui/src/components/wt-delete-dialog.ts": 1,
  "packages/venue-service/src/dashboard/floor-plan-set-delete-dialog.ts": 1,
  "packages/venue-service/src/dashboard/period-delete-dialog.ts": 1,
  "packages/workforce/src/hours-ui/hours-approval-queue.ts": 1,
};
const readFailure =
  /\b(?:(?:read|load)[_.-]?(?:error|failed)|could not be loaded|couldn't load)\b/i;
const retryWord = /\b(?:retry|try[_. -](?:again|now)|retry_read|reintentar)\b/i;

function retryLines(source: string): number[] {
  const lines = new Set<number>();
  let afterLastButton = 0;
  for (const match of source.matchAll(
    /<(wt-button|button)\b(?:(?!<\/?\1\b)[\s\S])*?<\/\1\b\s*>/g,
  )) {
    const start = match.index;
    const before = source.slice(Math.max(start - 350, afterLastButton), start);
    const button = match[0];
    if (retryWord.test(button) && readFailure.test(before + button))
      lines.add(source.slice(0, start).split("\n").length);
    afterLastButton = start + button.length;
  }
  return [...lines];
}

test("new read-error retry buttons use the shared notice", () => {
  const failures: string[] = [];
  for (const directory of ["apps", "packages"]) {
    for (const file of sourceFilesIn(ROOT, directory)) {
      if (!/\/src\/.*\.ts$/.test(file) || /\.test\.|\/testing\//.test(file)) continue;
      if (file === "packages/ui/src/first-read-notice.ts") continue;
      const lines = retryLines(readFileSync(join(ROOT, file), "utf8"));
      const limit = EXISTING[file] ?? 0;
      if (lines.length !== limit)
        failures.push(
          `${file}: limit ${limit}, found ${lines.length} on lines ${lines.join(", ")}`,
        );
    }
  }
  expect(failures).toEqual([]);
});
