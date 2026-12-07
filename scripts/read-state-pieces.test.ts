import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { sourceFilesIn } from "./no-till-as-issuer.mjs";

// A count caps each file's known copies. This reads literal p/div/span text and translated
// .loading keys, and p.empty markup. It misses other tags, computed keys, split markup and
// empty states using other classes. Replacing a copy in the same file can pass the cap.
const existing: Readonly<Record<string, number>> = {
  "apps/dashboard/src/dashboard-app.ts": 1,
  "apps/dashboard/src/screens/attendance-corrections-screen.ts": 1,
  "apps/dashboard/src/screens/cloud-services-screen.ts": 1,
  "apps/dashboard/src/screens/content-languages-screen.ts": 1,
  "apps/dashboard/src/screens/diagnostics-screen.ts": 1,
  "apps/dashboard/src/screens/email-screen.ts": 2,
  "apps/dashboard/src/screens/menus-screen.ts": 2,
  "apps/dashboard/src/screens/my-schedule-screen.ts": 3,
  "apps/dashboard/src/screens/other-card-machines-panel.ts": 1,
  "apps/dashboard/src/screens/printers-screen.ts": 1,
  "apps/dashboard/src/screens/products-list-load-feedback.ts": 1,
  "apps/dashboard/src/screens/set-menus-screen.ts": 1,
  "apps/dashboard/src/screens/upgrade-settings-dialog.ts": 1,
  "apps/dashboard/src/screens/venue-defaults-panel.ts": 1,
  "apps/dashboard/src/screens/venue-details-panel.ts": 1,
  "apps/dashboard/src/screens/venue-languages-panel.ts": 1,
  "apps/dashboard/src/screens/venue-payments-panel.ts": 1,
  "apps/dashboard/src/screens/venue-privacy-panel.ts": 1,
  "apps/dashboard/src/screens/venue-zone-repair.ts": 2,
  "apps/dashboard/src/widgets/add-to-menus.ts": 1,
  "apps/dashboard/src/widgets/alerts-bell.ts": 1,
  "apps/dashboard/src/widgets/content-translations-dialog.ts": 1,
  "apps/dashboard/src/widgets/course-list.ts": 1,
  "apps/dashboard/src/widgets/device-home-preview.ts": 1,
  "apps/dashboard/src/widgets/equipment-profile-picker.ts": 1,
  "apps/dashboard/src/widgets/menu-customer-style-dialog.ts": 1,
  "apps/dashboard/src/widgets/menu-online-preview.ts": 1,
  "apps/dashboard/src/widgets/menu-preview.ts": 1,
  "apps/dashboard/src/widgets/my-hours-panel.ts": 1,
  "apps/till/src/screens/till-device-chooser.ts": 1,
  "apps/till/src/screens/till-lock-screen.ts": 1,
  "apps/till/src/screens/till-pass-screen.ts": 1,
  "apps/till/src/screens/till-schedule-screen.ts": 2,
  "apps/till/src/screens/till-station-screen.ts": 2,
  "apps/till/src/screens/till-table-order-move-panel.ts": 2,
  "apps/till/src/screens/till-ticket-view.ts": 1,
  "apps/till/src/widgets/box-time-dialog.ts": 1,
  "apps/till/src/widgets/department-transfers.ts": 1,
  "apps/till/src/widgets/device-zones-dialog.ts": 1,
  "apps/till/src/widgets/floor-zone-menu.ts": 2,
  "apps/till/src/widgets/give-back-dialog.ts": 1,
  "apps/till/src/widgets/held-orders.ts": 1,
  "apps/till/src/widgets/join-with-dialog.ts": 1,
  "apps/till/src/widgets/portion-picker.ts": 1,
  "apps/till/src/widgets/reader-picker.ts": 1,
  "apps/till/src/widgets/station-queue.ts": 1,
  "packages/staffing/src/dashboard/rota-view.ts": 1,
  "packages/staffing/src/dashboard/staffing-month.ts": 1,
  "packages/staffing/src/dashboard/staffing-season-painter.ts": 1,
  "packages/staffing/src/dashboard/staffing-special-day-painter.ts": 1,
  "packages/venue-service/src/dashboard/special-day-painter.ts": 2,
};

it("uses shared pieces for new loading and empty lines", () => {
  const root = join(import.meta.dirname, "..");
  const failures: string[] = [];
  for (const folder of ["apps", "packages"]) {
    for (const path of sourceFilesIn(root, folder)) {
      if (!/\/src\/.*\.ts$/.test(path) || /\.test\.|\/testing\//.test(path)) continue;
      const source = readFileSync(join(root, path), "utf8");
      const copies = [
        ...source.matchAll(
          /<(p|div|span)\b[^<>]*>\s*(?:Loading(?:…|\.\.\.)?|\$\{t\("[\w.-]+\.loading"\)\})\s*<\/\1>|<p\b[^<>]*\bclass="empty"[^<>]*>/gi,
        ),
      ];
      const limit = existing[path] ?? 0;
      if (copies.length > limit)
        failures.push(
          `${path}: limit ${limit}, found ${copies.length} on lines ${copies.map(({ index }) => source.slice(0, index).split("\n").length).join(", ")}`,
        );
    }
  }
  expect(failures).toEqual([]);
});
