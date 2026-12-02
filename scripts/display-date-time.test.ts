import { readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { expect, it } from "vitest";
import { sourceFilesIn } from "./no-till-as-issuer.mjs";

const root = join(import.meta.dirname, "..");
const sharedFormatter = "packages/shared/src/date-time.ts";
const oldFormatters = new Set(["dateTimeFormat", "formatIsoMinute"]);
const dateOptions = new Set([
  "dateStyle",
  "timeStyle",
  "timeZone",
  "timeZoneName",
  "weekday",
  "era",
  "year",
  "month",
  "day",
  "hour",
  "minute",
  "second",
  "hour12",
  "hourCycle",
]);

// Each migration removes its callers. Only machine formats and named output exceptions stay.
const remaining: Record<string, number> = {
  "apps/dashboard/src/date-utils.ts": 1,
  "apps/dashboard/src/hours-format.ts": 1,
  "apps/dashboard/src/screens/attendance-corrections-screen.ts": 1,
  "apps/dashboard/src/screens/attendance-finished-days.ts": 1,
  "apps/dashboard/src/screens/backup-screen.ts": 3,
  "apps/dashboard/src/screens/box-status-rows.ts": 1,
  "apps/dashboard/src/screens/box-status-screen.ts": 1,
  "apps/dashboard/src/screens/business-day-start-editor.ts": 1,
  "apps/dashboard/src/screens/cloud-billing-day.ts": 1,
  "apps/dashboard/src/screens/cloud-services-screen.ts": 4,
  "apps/dashboard/src/screens/dashboard-sales-screen.ts": 1,
  "apps/dashboard/src/screens/demo-printer-screen.ts": 1,
  "apps/dashboard/src/screens/diagnostics-screen.ts": 3,
  "apps/dashboard/src/screens/floor-plan-booked.ts": 1,
  "apps/dashboard/src/screens/handover-intervals-screen.ts": 1,
  "apps/dashboard/src/screens/orders-screen.ts": 2,
  "apps/dashboard/src/screens/printers-screen.ts": 1,
  "apps/dashboard/src/screens/profile-screen.ts": 1,
  "apps/dashboard/src/screens/stream-settings-panel.ts": 1,
  "apps/dashboard/src/screens/tax-office-screen.ts": 3,
  "apps/dashboard/src/screens/vat-return-screen.ts": 1,
  "apps/dashboard/src/tax-office-download.ts": 2,
  "apps/dashboard/src/widgets/about-dialog.ts": 1,
  "apps/dashboard/src/widgets/alert-format.ts": 1,
  "apps/dashboard/src/widgets/attendance-history.ts": 1,
  "apps/dashboard/src/widgets/backup-audit.ts": 5,
  "apps/dashboard/src/widgets/backup-settings-evidence.ts": 1,
  "apps/dashboard/src/widgets/drawer-close-history.ts": 1,
  "apps/dashboard/src/widgets/hours-record.ts": 1,
  "apps/dashboard/src/widgets/invoice-customer-dialog.ts": 1,
  "apps/dashboard/src/widgets/menu-publications.ts": 1,
  "apps/dashboard/src/widgets/order-detail-dialog.ts": 1,
  "apps/dashboard/src/widgets/recovery-pack-dialog.ts": 1,
  "apps/dashboard/src/widgets/recovery-pack-words.ts": 1,
  "apps/server/src/account-email.ts": 2,
  "apps/server/src/backup-schedule.ts": 1,
  "apps/server/src/cloud-archive-target.ts": 1,
  "apps/server/src/cloud-billing.ts": 2,
  "apps/server/src/drawer-close-ticket.ts": 1,
  "apps/server/src/email-changed-mail.ts": 1,
  "apps/server/src/kitchen-ticket.ts": 1,
  "apps/server/src/monthly-hours-reminder.ts": 2,
  "apps/server/src/role-membership-mail.ts": 1,
  "apps/server/src/security-change-mail.ts": 1,
  "apps/server/src/venue-clock-preview.ts": 1,
  "apps/server/src/venue-time-zone.ts": 1,
  "apps/setup/src/i18n/t.ts": 1,
  "apps/setup/src/screens/done-screen.ts": 1,
  "apps/setup/src/screens/handover-screen.ts": 1,
  "apps/till/src/i18n/codes.ts": 1,
  "apps/till/src/i18n/t.ts": 3,
  "apps/till/src/screens/find-bill-row.ts": 3,
  "apps/till/src/screens/find-bill-sheets.ts": 2,
  "apps/till/src/screens/till-find-bill-screen.ts": 1,
  "apps/till/src/screens/till-hours-approval-screen.ts": 2,
  "apps/till/src/screens/till-refund-acknowledgment.ts": 1,
  "apps/till/src/widgets/attendance-correction-dialog.ts": 2,
  "apps/till/src/widgets/attendance-history.ts": 1,
  "apps/till/src/widgets/bill-payments-list.ts": 1,
  "apps/till/src/widgets/department-transfers.ts": 1,
  "packages/adjustments/src/dashboard/adjustment-report-screen.ts": 1,
  "packages/bookings/src/wall-clock.ts": 1,
  "packages/dashboard-kit/src/alert-messages.ts": 2,
  "packages/dashboard-kit/src/date-format.ts": 1,
  "packages/fiscal-verifactu/src/certificate-diagnosis-child.ts": 1,
  "packages/fiscal-verifactu/src/certificate-install.ts": 1,
  "packages/fiscal-verifactu/src/certificate-reminders.ts": 1,
  "packages/fiscal-verifactu/src/dashboard/conflict-recovery.ts": 1,
  "packages/fiscal-verifactu/src/dashboard/dates.ts": 1,
  "packages/fiscal-verifactu/src/dashboard/fiscal-filing-screen.ts": 1,
  "packages/fiscal-verifactu/src/declaration/source.ts": 1,
  "packages/fiscal-verifactu/src/setup/clock-wait.ts": 1,
  // timeZoneLabel formats a zone name with dateTimeFormat. The device-zone note reads the
  // browser's zone identifier with resolvedOptions().
  "packages/fiscal-verifactu/src/setup/recovery-hour.ts": 2,
  "packages/media/src/dashboard/image-library.ts": 3,
  "packages/orders-sales/src/receipt-dates.ts": 2,
  "packages/recovery-pack/src/render-pack.ts": 3,
  "packages/shared/src/time-zone.ts": 1,
  "packages/shared/src/zone-formatters.ts": 1,
  "packages/ui/src/components/wt-relative-time.ts": 2,
  "packages/venue-service/src/dashboard/calendar-now.ts": 1,
  "packages/venue-service/src/dashboard/hours-view.ts": 1,
  "packages/venue-service/src/hours-occurrences.ts": 1,
  "packages/workforce/src/hours-ui/hours-view.ts": 1,
};

// Weaker than its name: a syntax scan of non-test TypeScript. It sees bare Intl.DateTimeFormat,
// direct toLocaleDateString and toLocaleTimeString, and toLocaleString on new Date or with literal
// date options. Each named legacy import or re-export counts once, regardless of its call count.
function dateFormattingCount(file: string, source: string): number {
  if (!/DateTimeFormat|toLocale(?:Date|Time)?String|dateTimeFormat|formatIsoMinute/.test(source))
    return 0;
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  let count = 0;
  const visit = (node: ts.Node) => {
    if (
      (ts.isImportSpecifier(node) || ts.isExportSpecifier(node)) &&
      oldFormatters.has((node.propertyName ?? node.name).text)
    )
      count++;
    if (
      (ts.isCallExpression(node) || ts.isNewExpression(node)) &&
      ts.isPropertyAccessExpression(node.expression)
    ) {
      const { name, expression: receiver } = node.expression;
      if (name.text === "DateTimeFormat" && ts.isIdentifier(receiver) && receiver.text === "Intl")
        count++;
      if (ts.isCallExpression(node)) {
        const options = node.arguments[1];
        const dateReceiver =
          ts.isNewExpression(receiver) &&
          ts.isIdentifier(receiver.expression) &&
          receiver.expression.text === "Date";
        const hasDateOptions =
          options &&
          ts.isObjectLiteralExpression(options) &&
          options.properties.some(
            (property) =>
              property.name &&
              (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) &&
              dateOptions.has(property.name.text),
          );
        if (
          name.text === "toLocaleDateString" ||
          name.text === "toLocaleTimeString" ||
          (name.text === "toLocaleString" && (dateReceiver || hasDateOptions))
        )
          count++;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return count;
}

it("keeps new display date and time formatting in the shared formatter", () => {
  const counts: Record<string, number> = {};
  for (const directory of ["apps", "packages"]) {
    for (const file of sourceFilesIn(root, directory)) {
      if (!file.endsWith(".ts") || /\.test\.ts$|\/(?:test|testing|\.stryker-tmp)\//.test(file))
        continue;
      if (file === sharedFormatter) continue;
      const count = dateFormattingCount(file, readFileSync(join(root, file), "utf8"));
      if (count > 0) counts[file] = count;
    }
  }
  expect(counts).toEqual(remaining);
});
