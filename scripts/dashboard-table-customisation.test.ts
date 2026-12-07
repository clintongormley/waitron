/** Weaker than a runtime check: reads literal wt-data-table tags, not rendered columns or tables
 * built dynamically. Browser tests check whether the declared columns actually offer a choice. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { expect, test } from "vitest";
import { sourceFilesIn } from "./no-till-as-issuer.mjs";

const root = join(import.meta.dirname, "..");
type Table = { label: string; key: boolean; chooser: boolean; searchBinding?: string };
function scanTables(source: string) {
  const file = ts.createSourceFile("table.ts", source, ts.ScriptTarget.Latest, true);
  const tables: Table[] = [];
  let usesThreshold = false;
  const visit = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && node.name.getText(file) === "tools" && node.initializer) {
      const expression = node.initializer;
      const threshold =
        ts.isBinaryExpression(expression) &&
        expression.operatorToken.kind === ts.SyntaxKind.BarBarToken &&
        expression.right.getText(file) === "scoped"
          ? expression.left
          : expression;
      usesThreshold ||=
        ts.isCallExpression(threshold) && threshold.expression.getText(file) === "showsTableTools";
    }
    if (ts.isTemplateExpression(node) || ts.isStringLiteralLike(node)) {
      const original = node.getText(file);
      let text = original;
      if (ts.isTemplateExpression(node)) {
        for (const { expression } of node.templateSpans) {
          const from = expression.getStart(file) - node.getStart(file);
          const to = expression.getEnd() - node.getStart(file);
          text = text.slice(0, from) + text.slice(from, to).replace(/[^\n]/g, " ") + text.slice(to);
        }
      }
      for (const tag of text.matchAll(/<wt-data-table\b[^>]*>/g)) {
        const attributes = new Map<string, string>();
        for (const attr of tag[0].matchAll(
          /\s(aria-label|viewKey|customiseColumnsLabel|\?searchable)=("[^"]*"|'[^']*'|\$\{[^}]*\})/g,
        )) {
          const from = tag.index! + attr.index! + attr[0].indexOf("=") + 1;
          attributes.set(attr[1]!, original.slice(from, from + attr[2]!.length));
        }
        const searchBinding = attributes.get("?searchable");
        tables.push({
          label: attributes.get("aria-label") ?? "",
          key: attributes.has("viewKey"),
          chooser: attributes.has("customiseColumnsLabel"),
          ...(searchBinding === undefined ? {} : { searchBinding }),
        });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return { tables, usesThreshold };
}

function tablesIn(source: string): Table[] {
  return scanTables(source).tables;
}

const compliant =
  'html`<wt-data-table aria-label=${t("list")} .rows=${rows.filter(x => x > 0)} viewKey=${key} customiseColumnsLabel=${t("table.customise_columns")}></wt-data-table>`';
test("reads attributes after bindings, including a computed preference key", () => {
  expect(tablesIn(compliant)).toEqual([{ label: '${t("list")}', key: true, chooser: true }]);
});
test.each(["viewKey", "customiseColumnsLabel"])(
  "catches deletion of %s without blaming the next table",
  (attribute) => {
    const broken = compliant.replace(new RegExp(` ${attribute}=\\$\\{[^}]*\\}`), "");
    expect(tablesIn(broken + "\n" + compliant)).toEqual([
      {
        label: '${t("list")}',
        key: attribute !== "viewKey",
        chooser: attribute !== "customiseColumnsLabel",
      },
      { label: '${t("list")}', key: true, chooser: true },
    ]);
  },
);
test("ignores comments and sees a nested template's table", () => {
  expect(
    tablesIn(
      '// <wt-data-table>\nhtml`<div>${ok ? html`<wt-data-table aria-label="picker">` : nothing}</div>`',
    ),
  ).toEqual([{ label: '"picker"', key: false, chooser: false }]);
});

type Reason = "dialog" | "picker" | "owner decision" | "nothing to offer";
const allowed = new Map<string, Reason>([
  [
    'apps/dashboard/src/widgets/category-sales-table.ts | ${t("sales.category_report")}',
    "nothing to offer",
  ],
  ["apps/dashboard/src/widgets/device-profile-equipment.ts | ${title}", "picker"],
  [
    'apps/dashboard/src/screens/dashboard-sales-screen.ts | ${t("sales.vat_title")}',
    "nothing to offer",
  ],
  [
    'apps/dashboard/src/screens/content-languages-screen.ts | ${t("content_languages.enabled")}',
    "nothing to offer",
  ],
  ['apps/dashboard/src/screens/devices-screen.ts | ${t("devices.waiting_title")}', "picker"],
  [
    "apps/dashboard/src/screens/modifiers-screen.ts | ${this.#usedByHeading(viewing)}",
    "nothing to offer",
  ],
  ['apps/dashboard/src/screens/printers-screen.ts | ${t("printers.discovered_title")}', "picker"],
  ['apps/dashboard/src/screens/servers-screen.ts | ${t("servers.title")}', "owner decision"],
  ['apps/dashboard/src/screens/units-screen.ts | ${t("units.in_use_title")}', "dialog"],
  [
    'apps/dashboard/src/widgets/invoice-customer-dialog.ts | ${t("invoice_customer.heading")}',
    "dialog",
  ],
  [
    'apps/dashboard/src/widgets/menu-document-tree.ts | ${t("menus.tree_heading")}',
    "nothing to offer",
  ],
  [
    'apps/dashboard/src/widgets/menu-publications.ts | ${t("menu_publications.heading")}',
    "nothing to offer",
  ],
  [
    'packages/venue-service/src/dashboard/departments-list.ts | ${t("nav.departments_zones")}',
    "owner decision",
  ],
]);
function missingIn(path: string, source: string): string[] {
  return tablesIn(source)
    .filter((table) => !allowed.has(`${path} | ${table.label}`) && (!table.key || !table.chooser))
    .map((table) => `${path} | ${table.label}`);
}
test("allows only the named table, leaving its main-table neighbour checked", () => {
  const source =
    'html`<wt-data-table aria-label=${t("menus.tree_heading")}></wt-data-table><wt-data-table aria-label="new-main"></wt-data-table>`';
  expect(missingIn("apps/dashboard/src/widgets/menu-document-tree.ts", source)).toEqual([
    'apps/dashboard/src/widgets/menu-document-tree.ts | "new-main"',
  ]);
});
const sources = sourceFilesIn(root).filter(
  (path: string) =>
    /^(apps\/dashboard\/src\/|packages\/[^/]+\/src\/dashboard\/)/.test(path) &&
    path.endsWith(".ts") &&
    !path.endsWith(".test.ts") &&
    !path.includes("/testing/"),
);
test("dashboard main tables declare remembered column choices", () => {
  expect(sources.some((path: string) => path.startsWith("apps/"))).toBe(true);
  expect(sources.some((path: string) => path.startsWith("packages/"))).toBe(true);
  expect(
    sources.flatMap((path: string) => missingIn(path, readFileSync(join(root, path), "utf8"))),
  ).toEqual([]);
});

const pendingTools = new Set([
  'apps/dashboard/src/screens/alerts-screen.ts | ${t("alerts.tab_open")}',
  'apps/dashboard/src/screens/alerts-screen.ts | ${t("alerts.tab_handled")}',
  'apps/dashboard/src/screens/dashboard-overview-screen.ts | ${t("overview.overdue_title")}',
  'apps/dashboard/src/screens/dashboard-sales-screen.ts | ${t("sales.tender_title")}',
  'apps/dashboard/src/screens/device-profiles-list.ts | ${t("device_profiles.title")}',
  'apps/dashboard/src/screens/handover-intervals-screen.ts | ${t("handover_intervals.title")}',
  'apps/dashboard/src/screens/handover-intervals-screen.ts | ${t("returned_invoices.title")}',
  'apps/dashboard/src/screens/menus-screen.ts | ${t("menus.title")}',
  "apps/dashboard/src/screens/modifiers-screen.ts | ${t(`${kind}.title`)}",
  'apps/dashboard/src/screens/modules-screen.ts | ${text("nav.modules")}',
  'apps/dashboard/src/screens/orders-screen.ts | ${t("orders.title")}',
  'apps/dashboard/src/screens/planned-actual-screen.ts | ${t("planned.title")}',
  'apps/dashboard/src/screens/printers-screen.ts | ${t("printers.list_title")}',
  'apps/dashboard/src/screens/printers-screen.ts | ${t("printers.jobs_title")}',
  'apps/dashboard/src/screens/tax-office-screen.ts | ${t("tax_office.title")}',
  'apps/dashboard/src/screens/themes-card.ts | ${t("appearance.themes_table")}',
  'apps/dashboard/src/screens/units-screen.ts | ${t("units.title")}',
  'apps/dashboard/src/widgets/backup-audit.ts | ${t("payments.paired.title")}',
  'apps/dashboard/src/widgets/copied-bills-list.ts | ${t("copied_bills.title")}',
  "apps/dashboard/src/widgets/department-takings-table.ts | ${title}",
  'apps/dashboard/src/widgets/menu-structure-table.ts | ${t("menus.tree_heading")}',
  "apps/dashboard/src/widgets/outside-payments-table.ts | ${title}",
  'apps/dashboard/src/widgets/product-list.ts | ${t("products.title")}',
  "apps/dashboard/src/widgets/set-menu-dishes.ts | ${name}",
  'apps/dashboard/src/widgets/staff-list.ts | ${t("staff.title")}',
  "apps/dashboard/src/widgets/top-sellers-table.ts | ${labels.heading}",
  "packages/adjustments/src/dashboard/adjustment-report-screen.ts | ${heading}",
  'packages/adjustments/src/dashboard/adjustment-report-screen.ts | ${t("adjustment_report.people")}',
  'packages/fiscal-verifactu/src/dashboard/fiscal-filing-screen.ts | ${t("fiscal_filing.cases")}',
  'packages/staffing/src/dashboard/staff-roles-screen.ts | ${t("staffing.role.title")}',
  'packages/venue-service/src/dashboard/periods-list.ts | ${t("period.title")}',
  'packages/venue-service/src/dashboard/station-table.ts | ${t("prep.title")}',
]);

test("dashboard main tables use the shared row threshold for search", () => {
  expect(
    sources.flatMap((path: string) => {
      // The scan cannot follow scopes or tell which row count reaches the function.
      const { tables, usesThreshold } = scanTables(readFileSync(join(root, path), "utf8"));
      return tables
        .filter((table) => !(usesThreshold && table.searchBinding === "${tools}"))
        .map((table) => `${path} | ${table.label}`)
        .filter((id) => !allowed.has(id) && !pendingTools.has(id));
    }),
  ).toEqual([]);
});
