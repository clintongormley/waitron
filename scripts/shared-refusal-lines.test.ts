/**
 * This guard reads literal .error classes in simple selectors, including comma-separated lines.
 * New uses of a counted rule, exchanges within an allowance, and complex or generated selectors
 * can pass.
 */
import { globSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { expect, test } from "vitest";

const root = join(import.meta.dirname, "..");
const shared = new Set([
  "packages/ui-core/src/field-styles.ts",
  "packages/ui/src/components/wt-count-row.ts",
  "packages/ui/src/components/wt-data-table.ts",
  "packages/ui/src/components/wt-number-stepper.ts",
  "packages/ui/src/components/wt-slider.ts",
]);
const existing: Readonly<Record<string, number>> = {
  "apps/dashboard/src/screens/access-roles-screen.ts": 1,
  "apps/dashboard/src/screens/appearance-screen.ts": 1,
  "apps/dashboard/src/screens/approvals-screen.ts": 1,
  "apps/dashboard/src/screens/attendance-corrections-screen.styles.ts": 1,
  "apps/dashboard/src/screens/backup-screen.ts": 1,
  "apps/dashboard/src/screens/box-status-screen.ts": 1,
  "apps/dashboard/src/screens/business-day-start-editor.ts": 1,
  "apps/dashboard/src/screens/cloud-services-screen.ts": 1,
  "apps/dashboard/src/screens/dashboard-overview-screen.ts": 1,
  "apps/dashboard/src/screens/dashboard-sales-screen.ts": 1,
  "apps/dashboard/src/screens/demo-printer-screen.ts": 1,
  "apps/dashboard/src/screens/department-receipt-editor.ts": 1,
  "apps/dashboard/src/screens/device-profiles-screen.ts": 1,
  "apps/dashboard/src/screens/devices-screen.ts": 1,
  "apps/dashboard/src/screens/diagnostics-screen.ts": 1,
  "apps/dashboard/src/screens/email-screen.ts": 1,
  "apps/dashboard/src/screens/email-settings-panel.ts": 1,
  "apps/dashboard/src/screens/menu-list-layout.ts": 1,
  "apps/dashboard/src/screens/modifiers-screen.ts": 1,
  "apps/dashboard/src/screens/modules-screen.ts": 1,
  "apps/dashboard/src/screens/payments-screen.ts": 1,
  "apps/dashboard/src/screens/planned-actual-screen.ts": 1,
  "apps/dashboard/src/screens/printers-screen.ts": 1,
  "apps/dashboard/src/screens/products-screen.ts": 1,
  "apps/dashboard/src/screens/profile-screen.styles.ts": 2,
  "apps/dashboard/src/screens/purchases-screen.ts": 1,
  "apps/dashboard/src/screens/recovery-pack-card.ts": 1,
  "apps/dashboard/src/screens/staff-screen.ts": 1,
  "apps/dashboard/src/screens/stream-settings-panel.ts": 1,
  "apps/dashboard/src/screens/units-screen.ts": 1,
  "apps/dashboard/src/screens/venue-defaults-panel.ts": 1,
  "apps/dashboard/src/screens/venue-details-panel.ts": 1,
  "apps/dashboard/src/screens/venue-privacy-panel.ts": 1,
  "apps/dashboard/src/screens/venue-zone-repair.ts": 1,
  "apps/dashboard/src/widgets/add-to-menus.ts": 2,
  "apps/dashboard/src/widgets/alerts-bell.ts": 1,
  "apps/dashboard/src/widgets/backup-audit.ts": 1,
  "apps/dashboard/src/widgets/backup-settings-evidence.ts": 1,
  "apps/dashboard/src/widgets/course-list.ts": 1,
  "apps/dashboard/src/widgets/drawer-close-history.ts": 1,
  "apps/dashboard/src/widgets/extra-list-form.ts": 2,
  "apps/dashboard/src/widgets/hours-record.ts": 1,
  "apps/dashboard/src/widgets/image-upload.ts": 1,
  "apps/dashboard/src/widgets/menu-customer-style-dialog.ts": 1,
  "apps/dashboard/src/widgets/menu-patch-dialog-styles.ts": 1,
  "apps/dashboard/src/widgets/menu-preview.ts": 1,
  "apps/dashboard/src/widgets/my-hours-panel.ts": 1,
  "apps/dashboard/src/widgets/option-list-form.ts": 2,
  "apps/dashboard/src/widgets/print-job-preview.ts": 1,
  "apps/dashboard/src/widgets/product-browser.ts": 1,
  "apps/dashboard/src/widgets/product-editor.ts": 1,
  "apps/dashboard/src/widgets/product-nutrition-picker.ts": 1,
  "apps/dashboard/src/widgets/purchase-form.ts": 1,
  "apps/dashboard/src/widgets/section-add-products.ts": 1,
  "apps/dashboard/src/widgets/theme-logo-field.ts": 1,
  "apps/dashboard/src/widgets/variant-table.ts": 1,
  "apps/setup/src/form-styles.ts": 1,
  "apps/setup/src/widgets/drive-backups.ts": 1,
  "apps/till/src/screens/till-find-bill-screen.ts": 1,
  "apps/till/src/screens/till-lock-screen.ts": 2,
  "apps/till/src/screens/till-pass-screen.ts": 1,
  "apps/till/src/screens/till-station-screen-styles.ts": 1,
  "apps/till/src/till-app-styles.ts": 1,
  "apps/till/src/widgets/corrective-choice.ts": 1,
  "apps/till/src/widgets/department-transfers.ts": 1,
  "apps/till/src/widgets/finish-table-dialog.ts": 1,
  "apps/till/src/widgets/give-back-styles.ts": 1,
  "apps/till/src/widgets/party-allergy-dialog.ts": 1,
  "apps/till/src/widgets/pay-equipment.ts": 2,
  "packages/bookings/src/dashboard/bookings-screen.ts": 1,
  "packages/fiscal-verifactu/src/dashboard/certificate-card.ts": 1,
  "packages/fiscal-verifactu/src/dashboard/conflict-recovery.ts": 1,
  "packages/fiscal-verifactu/src/dashboard/fiscal-filing-screen.ts": 2,
  "packages/fiscal-verifactu/src/setup/first-fiscal-screen.ts": 1,
  "packages/fiscal-verifactu/src/setup/recovery-hour.ts": 1,
  "packages/media/src/dashboard/image-library-styles.ts": 1,
  "packages/media/src/dashboard/photo-framing-dialog.ts": 1,
  "packages/staffing/src/dashboard/open-slots-menu.ts": 1,
  "packages/staffing/src/dashboard/rota-view.ts": 1,
  "packages/staffing/src/dashboard/slot-picker.ts": 1,
  "packages/venue-service/src/dashboard/calendar-day-box.ts": 1,
  "packages/venue-service/src/dashboard/department-settings.ts": 1,
  "packages/venue-service/src/dashboard/prep-stations-screen.ts": 1,
  "packages/venue-service/src/dashboard/seasons-window.ts": 1,
  "packages/venue-service/src/dashboard/service-settings-fields.ts": 1,
  "packages/venue-service/src/dashboard/special-day-painter.ts": 1,
};
const selectorLine = /^[ \t]*(?=[.#[\]\w*:~+>&])([.#[\]\w*:~+>&, \t-]+?)(\{|,[ \t]*$)/;
const errorClass = /\.error(?![\w-])/;

function errorRuleLines(source: string): number[] {
  let firstErrorLine: number | undefined;
  return source.split(/\r?\n/).flatMap((line, index) => {
    const match = selectorLine.exec(line);
    if (!match || /:\s/.test(match[1])) {
      firstErrorLine = undefined;
      return [];
    }
    if (errorClass.test(match[1])) firstErrorLine ??= index + 1;
    if (match[2] !== "{") return [];
    const errorLine = firstErrorLine;
    firstErrorLine = undefined;
    return errorLine === undefined ? [] : [errorLine];
  });
}

test("new refusal lines use the shared form message", () => {
  const files = globSync("{apps,packages}/**/*.{css,html,ts,tsx,js,jsx,mts,cts,mjs,cjs}", {
    cwd: root,
    exclude: [
      "**/{node_modules,dist,build,coverage,test-results,playwright-report,__screenshots__,test,testing}/**",
      "**/*.{test,spec}.*",
    ],
    withFileTypes: true,
  });
  const failures: string[] = [];
  for (const file of files) {
    if (!file.isFile()) continue;
    const fullPath = join(file.parentPath, file.name);
    const path = relative(root, fullPath);
    if (shared.has(path)) continue;
    const lines = errorRuleLines(readFileSync(fullPath, "utf8"));
    const limit = existing[path] ?? 0;
    if (lines.length > limit)
      failures.push(
        `${path}: allowed ${limit}, found ${lines.length} on lines ${lines.join(", ")}`,
      );
  }
  expect(failures).toEqual([]);
});
