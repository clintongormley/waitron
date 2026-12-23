import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { expect, test } from "vitest";

const ROOT = join(import.meta.dirname, "..");
const UI = "packages/ui";
const UI_CORE = "packages/ui-core";
const INVOICE_ENTRY = join(ROOT, UI, "src/components/wt-invoice-recipient-fields.ts");
const HELPERS = {
  cancelPasskeyAuthentication: "passkey-sign-in",
  Gestures: "gestures",
  guidePageHref: "guide-page-href",
  HorizontalSwipe: "gestures",
  invoiceIdentifierFields: "invoice-identifier-fields",
  linkAddress: "passkey-sign-in",
  MediaQueryController: "media-query-controller",
  periodStepper: "period-stepper",
  personInitials: "person-initials",
  popupPlacement: "popup-helpers",
  printerDetail: "printer-detail",
  ProblemReportController: "problem-report",
  reachedDragThreshold: "gestures",
  requestPasskeyAssertion: "passkey-sign-in",
  rowActivate: "row-activate",
  saveFile: "save-file",
  saveFileUrl: "save-file",
  startHoldTimer: "gestures",
  supportsPasskeyAutofill: "passkey-sign-in",
  TickingClock: "ticking-clock",
  wrongAddressOr: "passkey-sign-in",
} as const;

// Remove a name when the piece gains a product user or is deleted.
const UNUSED = new Set(["wt-form-error-summary"]);

const INTERNAL_USERS = new Map([
  ["wt-report-dialog", `${UI}/src/problem-report.ts`],
  ["wt-qr-scanner", `${UI}/src/components/wt-master-key-input.ts`],
  ["wt-unsaved-changes", `${UI}/src/leave-controller.ts`],
]);

function sourceFilesIn(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (entry.startsWith(".") || /^(node_modules|dist|test|tests|testing)$/.test(entry)) continue;
    const full = join(dir, entry);
    const name = relative(ROOT, full);
    if (name === `${UI}/demo` || name === `${UI}/index.html`) continue;
    const stats = statSync(full);
    if (stats.isDirectory()) files.push(...sourceFilesIn(full));
    else if (
      stats.isFile() &&
      /\.(ts|js|mjs|html)$/.test(entry) &&
      !/(^vitest\.|^test[-.]|\.test[-.]|\.spec\.|\.d\.ts$)/.test(entry)
    )
      files.push(full);
  }
  return files;
}

function sharedPackage(name: string): string | undefined {
  return [UI, UI_CORE].find((pkg) => name.startsWith(`${pkg}/`));
}

function visit(node: ts.Node, inspect: (node: ts.Node) => void): void {
  inspect(node);
  ts.forEachChild(node, (child) => visit(child, inspect));
}

function markupTags(text: string): string[] {
  const markup = text.replace(/<!--[\s\S]*?-->/g, "");
  return Array.from(markup.matchAll(/<(wt-[a-z][a-z0-9-]*)(?=[\s/>])/g), (match) => match[1]!);
}

function scan(file: ts.SourceFile, tags: Set<string>, definitions: Set<string>): void {
  visit(file, (node) => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      for (const tag of markupTags(node.text)) tags.add(tag);
    }
    if (ts.isTemplateExpression(node)) {
      const text = [node.head.text, ...node.templateSpans.map((span) => span.literal.text)].join(
        "\0",
      );
      for (const tag of markupTags(text)) tags.add(tag);
    }
    if (!ts.isCallExpression(node)) return;
    const tag = node.arguments[0];
    if (!tag || !ts.isStringLiteralLike(tag) || !/^wt-[a-z][a-z0-9-]*$/.test(tag.text)) return;
    const call = node.expression.getText(file);
    if (call === "document.createElement") tags.add(tag.text);
    if (
      call === "customElements.define" ||
      (call === "customElement" && ts.isDecorator(node.parent))
    )
      definitions.add(tag.text);
  });
}

function insideType(node: ts.Node): boolean {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (ts.isTypeNode(parent)) {
      const clause = parent.parent;
      return !(
        ts.isExpressionWithTypeArguments(parent) &&
        ts.isHeritageClause(clause) &&
        clause.token === ts.SyntaxKind.ExtendsKeyword &&
        ts.isClassLike(clause.parent)
      );
    }
    if (ts.isStatement(parent)) return false;
  }
  return false;
}

function usedHelpers(files: string[]): Set<string> {
  const program = ts.createProgram(files, {
    allowJs: true,
    noResolve: true,
    noLib: true,
    types: [],
  });
  const checker = program.getTypeChecker();
  const used = new Set<string>();
  for (const file of program.getSourceFiles()) {
    const imports = new Map<ts.Symbol, string>();
    for (const statement of file.statements) {
      if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier))
        continue;
      const clause = statement.importClause;
      const bindings = clause?.namedBindings;
      if (clause?.isTypeOnly || !bindings || !ts.isNamedImports(bindings)) continue;
      for (const specifier of bindings.elements) {
        const name = (specifier.propertyName ?? specifier.name).text;
        const module = HELPERS[name as keyof typeof HELPERS];
        const from = statement.moduleSpecifier.text;
        if (specifier.isTypeOnly || !module) continue;
        const invoiceEntry =
          file.fileName === INVOICE_ENTRY &&
          name === "invoiceIdentifierFields" &&
          from === "../invoice-identifier-fields.js";
        if (!invoiceEntry && from !== "@waitron/ui" && from !== `@waitron/ui/src/${module}.js`)
          continue;
        const binding = checker.getSymbolAtLocation(specifier.name);
        if (binding) imports.set(binding, name);
      }
    }
    if (!imports.size) continue;
    visit(file, (node) => {
      if (!ts.isIdentifier(node) || ts.isImportSpecifier(node.parent) || insideType(node)) return;
      const binding = ts.isShorthandPropertyAssignment(node.parent)
        ? checker.getShorthandAssignmentValueSymbol(node.parent)
        : checker.getSymbolAtLocation(node);
      const helper = binding && imports.get(binding);
      if (helper) used.add(helper);
    });
  }
  return used;
}

const definitions = new Map<string, string>(Object.keys(HELPERS).map((name) => [name, UI]));
const uses = new Map<string, Set<string>>();
const helperFiles: string[] = [INVOICE_ENTRY];
const reportCopies: string[] = [];
const passkeyCopies: string[] = [];
const previewCopies: string[] = [];
const TEXT_PREVIEW = `${UI}/src/components/wt-text-preview.ts`;
const STRING_PAGES = ["apps/server/", "packages/fiscal-verifactu/src/custodian/"];

// This reads a literal opening tag as text. A role set by any binding or a script, an earlier
// attribute whose value holds `>`, a region that is not a `<pre>`, or a tag built from pieces
// escapes it. It skips the server's string-built pages, which cannot load a Lit component.
function previewCopy(name: string, source: string): boolean {
  return (
    name !== TEXT_PREVIEW &&
    !STRING_PAGES.some((dir) => name.startsWith(dir)) &&
    /<pre\b[^>]*\brole\s*=\s*["']?region\b/.test(source)
  );
}
const helperNames = Object.keys(HELPERS);

for (const file of ["apps", "packages"].flatMap((dir) => sourceFilesIn(join(ROOT, dir)))) {
  const name = relative(ROOT, file);
  const pkg = sharedPackage(name);
  const source = readFileSync(file, "utf8");
  const tags = new Set<string>();
  const declared = new Set<string>();
  if (file.endsWith(".html")) {
    for (const tag of markupTags(source)) tags.add(tag);
  } else if (
    source.includes("wt-") ||
    source.includes("@waitron/diagnostics") ||
    source.includes("@simplewebauthn/browser")
  ) {
    const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
    scan(ast, tags, declared);
    for (const statement of ast.statements) {
      if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier))
        continue;
      const from = statement.moduleSpecifier.text;
      const bindings = statement.importClause?.namedBindings;
      if (!bindings || !ts.isNamedImports(bindings)) continue;
      const names = bindings.elements.map(
        (specifier) => (specifier.propertyName ?? specifier.name).text,
      );
      if (
        name !== INTERNAL_USERS.get("wt-report-dialog") &&
        (from === "@waitron/diagnostics" || from.startsWith("@waitron/diagnostics/")) &&
        names.some((imported) => ["captureClientReport", "renderClientReport"].includes(imported))
      )
        reportCopies.push(name);
      // This sees named imports. Namespace and default imports, dynamic imports, re-exports
      // and direct WebAuthn calls (including the restricted page's inline code) can escape it.
      if (
        name !== `${UI}/src/passkey-sign-in.ts` &&
        (from === "@simplewebauthn/browser" || from.startsWith("@simplewebauthn/browser/")) &&
        names.some((imported) =>
          [
            "startAuthentication",
            "browserSupportsWebAuthnAutofill",
            "WebAuthnAbortService",
          ].includes(imported),
        )
      )
        passkeyCopies.push(name);
    }
  }
  if (previewCopy(name, source)) previewCopies.push(name);
  if (!file.endsWith(".html")) {
    if (
      pkg !== UI &&
      source.includes("@waitron/ui") &&
      helperNames.some((helper) => source.includes(helper))
    )
      helperFiles.push(file);
  }
  uses.set(name, tags);
  if (pkg && name.startsWith(`${pkg}/src/`)) {
    for (const tag of declared) definitions.set(tag, pkg);
  }
}

const used = usedHelpers(helperFiles);
for (const [file, tags] of uses) {
  for (const tag of tags) if (definitions.get(tag) !== sharedPackage(file)) used.add(tag);
}

test("listed shared helpers still have a source export", () => {
  const missing = Object.entries(HELPERS).flatMap(([name, module]) => {
    const sourcePath = `${UI}/src/${module}.ts`;
    const path = join(ROOT, sourcePath);
    if (!existsSync(path)) return [`${name} in ${sourcePath}`];
    const file = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest);
    const exported = file.statements.some(
      (statement) =>
        (ts.isClassDeclaration(statement) || ts.isFunctionDeclaration(statement)) &&
        statement.name?.text === name &&
        statement.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.ExportKeyword),
    );
    return exported ? [] : [`${name} in ${sourcePath}`];
  });
  expect(missing).toEqual([]);
});

test("shared UI pieces have product users", () => {
  const unused = [...definitions.keys()].filter((name) => !used.has(name));
  expect(unused.filter((name) => !UNUSED.has(name) && !INTERNAL_USERS.has(name)).sort()).toEqual(
    [],
  );
});

test("unused exceptions are current", () => {
  expect([...UNUSED].filter((name) => !definitions.has(name) || used.has(name)).sort()).toEqual([]);
});

test("shared UI pieces used through another piece still have that user", () => {
  const stale = [...INTERNAL_USERS].filter(
    ([tag, file]) => !definitions.has(tag) || used.has(tag) || !uses.get(file)?.has(tag),
  );
  expect(stale).toEqual([]);
});

test("invoice email adapters use the shared window and field", () => {
  for (const app of ["dashboard", "till"]) {
    const file = `apps/${app}/src/widgets/invoice-email-dialog.ts`;
    const tags = uses.get(file);
    expect(tags, file).toContain("wt-invoice-email-dialog");
    for (const inline of ["wt-dialog", "wt-input", "wt-form-actions"])
      expect(tags, file).not.toContain(inline);
  }
});

test("invoice entry uses shared identifiers and customer lookup uses a single field", () => {
  const entry = readFileSync(INVOICE_ENTRY, "utf8");
  expect(entry).toMatch(/\binvoiceIdentifierFields\(/);
  expect(entry).not.toMatch(/\bname="(?:taxId|identifierType|identifierCountryCode)"/);
  const lookup = readFileSync(
    join(ROOT, "apps/dashboard/src/widgets/invoice-customer-dialog.ts"),
    "utf8",
  );
  expect(lookup.match(/<wt-input\b/g)).toHaveLength(1);
  expect(lookup).not.toMatch(
    /invoiceIdentifierFields\(|<wt-combobox|name="(?:identifierType|identifierCountryCode)"/,
  );
  const dashboardWidgets = sourceFilesIn(join(ROOT, "apps/dashboard/src/widgets"));
  expect(dashboardWidgets.some((file) => file.endsWith("/invoice-tax-id.ts"))).toBe(false);
});

test("only the shared problem report builds and renders the report dialog", () => {
  const shared = INTERNAL_USERS.get("wt-report-dialog");
  const dialogs = [...uses].flatMap(([file, tags]) =>
    file !== shared && tags.has("wt-report-dialog") ? [file] : [],
  );
  expect([...new Set([...dialogs, ...reportCopies])].sort()).toEqual([]);
});

test("only the shared text preview draws a preformatted region", () => {
  expect(previewCopies.sort()).toEqual([]);
});

test("a string-built server page may draw its own preformatted region, and a screen may not", () => {
  const copy = '<pre tabindex="0" role="region" aria-label="Log">x</pre>';
  expect(
    [
      "apps/server/src/recovery-surface.ts",
      "packages/fiscal-verifactu/src/custodian/documents.ts",
      "apps/setup/src/screens/review-screen.ts",
      TEXT_PREVIEW,
    ].filter((name) => previewCopy(name, copy)),
  ).toEqual(["apps/setup/src/screens/review-screen.ts"]);
});

test("only the shared passkey routine imports the assertion, autofill and cancellation APIs", () => {
  expect([...new Set(passkeyCopies)].sort()).toEqual([]);
});
