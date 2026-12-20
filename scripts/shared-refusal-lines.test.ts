/**
 * This guard reads literal .error classes in simple selectors, including comma-separated lines.
 * New uses of a counted rule, exchanges within an allowance, and complex or generated selectors
 * can pass. The toast check reads opening tags with bindings one brace pair deep. Deeper expressions,
 * generated tags and changes made through the DOM can escape it.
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
  "apps/dashboard/src/screens/box-status-styles.ts": 1,
  "apps/dashboard/src/screens/business-day-start-editor.ts": 1,
  "apps/dashboard/src/screens/cloud-services-screen.ts": 1,
  "apps/dashboard/src/screens/dashboard-overview-screen.ts": 1,
  "apps/dashboard/src/screens/dashboard-sales-screen.ts": 1,
  "apps/dashboard/src/screens/diagnostics-screen.ts": 1,
  "apps/dashboard/src/screens/email-screen.ts": 1,
  "apps/dashboard/src/screens/email-settings-panel.ts": 1,
  "apps/dashboard/src/screens/menu-list-layout.ts": 1,
  "apps/dashboard/src/screens/profile-screen.styles.ts": 1,
  "apps/dashboard/src/screens/recovery-pack-card.ts": 1,
  "apps/dashboard/src/screens/units-screen.ts": 1,
  "apps/dashboard/src/screens/venue-defaults-panel.ts": 1,
  "apps/dashboard/src/screens/venue-privacy-panel.ts": 1,
  "apps/dashboard/src/widgets/alerts-bell.ts": 1,
  "apps/dashboard/src/widgets/drawer-close-history.ts": 1,
  "apps/dashboard/src/widgets/hours-record.ts": 1,
  "apps/setup/src/form-styles.ts": 1,
  "apps/setup/src/widgets/drive-backups.ts": 1,
  "packages/fiscal-verifactu/src/dashboard/conflict-recovery.ts": 1,
  "packages/fiscal-verifactu/src/dashboard/fiscal-filing-screen.ts": 2,
  "packages/fiscal-verifactu/src/setup/first-fiscal-screen.ts": 1,
  "packages/fiscal-verifactu/src/setup/recovery-hour.ts": 1,
  "packages/media/src/dashboard/image-library-styles.ts": 1,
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
  const unseen = new Set(Object.keys(existing));
  for (const file of files) {
    if (!file.isFile()) continue;
    const fullPath = join(file.parentPath, file.name);
    const path = relative(root, fullPath);
    if (shared.has(path)) continue;
    const source = readFileSync(fullPath, "utf8");
    for (const [tag] of source.matchAll(
      /<wt-toast\b(?:\$\{(?:[^{}]|\{[^{}]*\})*\}|[^>$]|\$(?!\{))*>/g,
    )) {
      if (
        (path === "apps/dashboard/src/widgets/alert-toast.ts" &&
          tag.includes('data-test="alert-toast"')) ||
        (path === "apps/dashboard/src/dashboard-app.ts" &&
          tag.includes('data-test="tax-office-toast"'))
      )
        continue;
      if (/\btone\s*=\s*(?:["']error["']|\$\{)/.test(tag))
        failures.push(`${path}: use a refusal line or box instead of an error toast`);
    }
    if (/\/wt-(master-key-box|qr-scanner)\.ts$/.test(path) && /role="alert"/.test(source))
      failures.push(`${path}: use formMessage for a refusal`);
    if (path.startsWith("apps/till/src/")) {
      if (
        /message-tone=|<[^>]*data-sheet-message[^>]*data-tone="danger"|<[^>]*data-tone="danger"[^>]*data-sheet-message/.test(
          source,
        )
      )
        failures.push(`${path}: use formMessage for a sheet refusal`);
      if (/\btone:\s*"error"|<wt-toast\b[^>]*\btone="error"/.test(source))
        failures.push(`${path}: use a refusal line or box instead of an error toast`);
      if (
        /\/(pay-equipment|card-waiting|bill-payments-list|page-toasts|bill-pay-dialog|presented-pay-dialog|other-card-pay|device-sheet|amount-pay|cash-pay|part-paid|share-paid|items-paid|till-ticket-view|till-receipt-screen|till-bill-refund|till-refund-acknowledgment)\.ts$/.test(
          path,
        )
      ) {
        const actions = source.replace('role="alert" data-pay-card-ask', "");
        if (
          /role=(?:"alert"|\$\{[^}]*"alert")|\.(?:refusal|alert)\s*\{|\.pay-notice\[role=/.test(
            actions,
          )
        )
          failures.push(`${path}: local payment refusal`);
      }
      if (
        /\/(till-lock-screen|till-pass-screen|till-station-screen|till-station-board|station-today|bill-money-notice|till-table-order-split-panel|guest-bill|settlement-document-dialog)\.ts$/.test(
          path,
        ) &&
        /role="alert"|\.(?:refusal|alert)\s*\{|p\.error\s*\{/.test(source)
      )
        failures.push(`${path}: local read failure`);
      // Split's field error and Print's confirmation question are not action refusals.
      if (
        /\/(split-joined-dialog|table-bill-print-panel|till-table-order-bill-documents)\.ts$/.test(
          path,
        )
      ) {
        const refusals = path.endsWith("/split-joined-dialog.ts")
          ? source.replace('<p class="choice-error" id="split-parts-error" role="alert">', "")
          : path.endsWith("/table-bill-print-panel.ts")
            ? source.replace(/<div role="alert">\s*<div class="table-action-body">/, "")
            : source;
        if (/role="alert"/.test(refusals)) failures.push(`${path}: local refusal line`);
      }
      if (
        /widgets\/((?:station-choice|station-today|bill-edit-conflicts|cancel-credit|changed-dish|discounts-check)-dialog|department-transfers|menu-browser|sent-change-step|(?:extra-cancel|cancel|discount|move-station)-sheet|floor-move-(?:booking|delivery|steps))\.ts$/.test(
          path,
        ) &&
        /\.refusal\s*\{|role="alert"/.test(source)
      )
        failures.push(`${path}: local refusal line`);
    }
    const lines = errorRuleLines(source);
    const expected = existing[path] ?? 0;
    unseen.delete(path);
    if (lines.length !== expected) {
      const location = lines.length === 0 ? "" : ` on lines ${lines.join(", ")}`;
      failures.push(`${path}: expected ${expected}, found ${lines.length}${location}`);
    }
  }
  for (const path of unseen) failures.push(`${path}: allowlisted file is missing`);
  expect(failures).toEqual([]);
});
