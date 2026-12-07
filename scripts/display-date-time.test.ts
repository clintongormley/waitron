import { readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { expect, it } from "vitest";
import { sourceFilesIn } from "./no-till-as-issuer.mjs";

const root = join(import.meta.dirname, "..");
const sharedFormatter = "packages/shared/src/date-time.ts";
const calendarLabels = "packages/venue-service/src/dashboard/hours-view.ts";
const hoursLabels = "packages/workforce/src/hours-ui/hours-view.ts";
const openFormatters = new Set(["calendarDateFormatter", "dateAroundDay", "dateWords"]);
const oldFormatters = new Set(["calendarDateFormatter", "dateTimeFormat", "formatIsoMinute"]);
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

// These old formatter imports remain until A1907's calendar and attendance labels move.
// The other entries cover machine formats or their own named output.
const remaining: Record<string, number> = {
  "apps/dashboard/src/screens/vat-return-screen.ts": 1,
  "packages/shared/src/index.ts": 1,
  "packages/venue-service/src/dashboard/hours-view.ts": 1,
  "packages/workforce/src/hours-ui/attendance-correction-dialog.ts": 1,
  "packages/workforce/src/hours-ui/hours-view.ts": 1,
  "packages/workforce/src/hours-ui/time.ts": 1,
  "apps/server/src/backup-schedule.ts": 1,
  "apps/server/src/cloud-archive-target.ts": 1,
  "apps/server/src/cloud-billing.ts": 2,
  "apps/server/src/drawer-close-ticket.ts": 1,
  "apps/server/src/kitchen-ticket.ts": 1,
  "apps/server/src/venue-clock-preview.ts": 1,
  "apps/server/src/venue-time-zone.ts": 1,
  "packages/bookings/src/wall-clock.ts": 1,
  "packages/fiscal-verifactu/src/certificate-install.ts": 1,
  "packages/fiscal-verifactu/src/declaration/source.ts": 1,
  "packages/orders-sales/src/receipt-dates.ts": 2,
  "packages/recovery-pack/src/render-pack.ts": 3,
  "packages/shared/src/time-zone.ts": 1,
  "packages/shared/src/zone-formatters.ts": 1,
  "packages/venue-service/src/hours-occurrences.ts": 1,
};

// Paper and zone calculation use their own options. The calendar and attendance entries are temporary.
const explicitOptions: Record<string, number> = {
  "packages/orders-sales/src/receipt-dates.ts": 1,
  "packages/shared/src/zone-formatters.ts": 1,
  "packages/shared/src/date-time.ts": 1,
  "packages/staffing/src/dashboard/staffing-month.ts": 1,
  "packages/venue-service/src/dashboard/hours-view.ts": 3,
  "packages/workforce/src/hours-ui/hours-view.ts": 1,
};

// These calls still format the calendar and attendance labels that PR 2 moves to shared.
const temporaryCalls: Record<string, number> = {
  "apps/dashboard/src/screens/vat-return-screen.ts": 1,
  "packages/staffing/src/dashboard/rota-by-area.ts": 1,
  "packages/staffing/src/dashboard/rota-day.ts": 1,
  "packages/staffing/src/dashboard/rota-view.ts": 2,
  "packages/staffing/src/dashboard/staffing-month.ts": 1,
  "packages/staffing/src/dashboard/staffing-season-painter.ts": 2,
  [calendarLabels]: 8,
  "packages/venue-service/src/dashboard/opening-hours-day.ts": 1,
  "packages/venue-service/src/dashboard/opening-hours-month.ts": 1,
  "packages/venue-service/src/dashboard/opening-hours-year.ts": 1,
  "packages/workforce/src/hours-ui/attendance-correction-dialog.ts": 2,
  "packages/workforce/src/hours-ui/hours-approval-queue.ts": 2,
  "packages/workforce/src/hours-ui/hours-day-dialog.ts": 1,
  [hoursLabels]: 3,
  "packages/workforce/src/hours-ui/time.ts": 1,
};

function openFormatterNames(file: string, tree: ts.SourceFile): Set<string> {
  const names = new Set<string>();
  if (file === calendarLabels) names.add("dateFormat");
  if (file === hoursLabels) names.add("dateWords");
  for (const statement of tree.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier))
      continue;
    const bindings = statement.importClause?.namedBindings;
    if (!bindings || !ts.isNamedImports(bindings)) continue;
    for (const binding of bindings.elements) {
      const name = (binding.propertyName ?? binding.name).text;
      if (
        openFormatters.has(name) ||
        (name === "dateFormat" &&
          /(?:^|\/)hours-view(?:\.js)?$/.test(statement.moduleSpecifier.text))
      )
        names.add(binding.name.text);
    }
  }
  return names;
}

function inExportedDeclaration(node: ts.Node): boolean {
  if (ts.isSourceFile(node) || ts.isBlock(node)) return false;
  if (ts.isSourceFile(node.parent))
    return (
      ts.canHaveModifiers(node) &&
      !!ts.getModifiers(node)?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)
    );
  return inExportedDeclaration(node.parent);
}

// Weaker than its name: a syntax scan of non-test TypeScript. It sees bare Intl.DateTimeFormat,
// direct toLocaleDateString and toLocaleTimeString, and toLocaleString on new Date or with literal
// date options. Each named legacy import or re-export counts once, regardless of its call count.
// It also counts direct calls to the remaining open calendar helpers, including named import
// aliases. Explicit Intl.DateTimeFormatOptions references are counted outside private shared code.
// Inferred or indirect option types, namespace calls and assigned function aliases can escape it.
function dateFormattingCounts(file: string, source: string) {
  const counts = { calls: 0, options: 0, openCalls: 0 };
  if (
    !/DateTimeFormat|toLocale(?:Date|Time)?String|calendarDateFormatter|dateTimeFormat|formatIsoMinute|dateAroundDay|dateWords|\bdateFormat\b/.test(
      source,
    )
  )
    return counts;
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const openNames = openFormatterNames(file, tree);
  const visit = (node: ts.Node) => {
    if (
      ts.isTypeReferenceNode(node) &&
      ts.isQualifiedName(node.typeName) &&
      ts.isIdentifier(node.typeName.left) &&
      node.typeName.left.text === "Intl" &&
      node.typeName.right.text === "DateTimeFormatOptions" &&
      (file !== sharedFormatter || inExportedDeclaration(node))
    )
      counts.options++;
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      openNames.has(node.expression.text)
    )
      counts.openCalls++;
    if (file !== sharedFormatter) countCalls(node);
    ts.forEachChild(node, visit);
  };
  function countCalls(node: ts.Node) {
    if (
      (ts.isImportSpecifier(node) || ts.isExportSpecifier(node)) &&
      oldFormatters.has((node.propertyName ?? node.name).text)
    )
      counts.calls++;
    if (
      (ts.isCallExpression(node) || ts.isNewExpression(node)) &&
      ts.isPropertyAccessExpression(node.expression)
    ) {
      const { name, expression: receiver } = node.expression;
      if (name.text === "DateTimeFormat" && ts.isIdentifier(receiver) && receiver.text === "Intl")
        counts.calls++;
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
          counts.calls++;
      }
    }
  }
  visit(tree);
  return counts;
}

it("keeps new display date and time formatting in the shared formatter", () => {
  const callsByFile: Record<string, number> = {};
  const optionsByFile: Record<string, number> = {};
  const openCallsByFile: Record<string, number> = {};
  for (const directory of ["apps", "packages"]) {
    for (const file of sourceFilesIn(root, directory)) {
      if (!file.endsWith(".ts") || /\.test\.ts$|\/(?:test|testing|\.stryker-tmp)\//.test(file))
        continue;
      const { calls, options, openCalls } = dateFormattingCounts(
        file,
        readFileSync(join(root, file), "utf8"),
      );
      if (calls > 0) callsByFile[file] = calls;
      if (options > 0) optionsByFile[file] = options;
      if (openCalls > 0) openCallsByFile[file] = openCalls;
    }
  }
  expect(callsByFile).toEqual(remaining);
  expect(optionsByFile).toEqual(explicitOptions);
  expect(openCallsByFile).toEqual(temporaryCalls);
});
