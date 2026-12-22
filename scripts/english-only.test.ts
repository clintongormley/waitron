/**
 * The English-only guard's suite, over every tracked text file under `apps/` and `packages/` that
 * `isHome` does not place in a home for non-English text.
 *
 * The forbidden set is ASSEMBLED here: `packages/db/src/english-only.ts` holds only the base list
 * of generic Spanish no module owns, and every Spanish-by-design module declares its own terms on
 * its descriptor's `vocabulary` seat. `english-only.ts` lives under `packages/db/src` so that
 * package's `typecheck` covers it; the root config measures its coverage and `packages/db`'s config
 * excludes it.
 *
 * Weaker than its name: see conventions-data.md → "What the guard does not see".
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ALL_MODULES } from "../packages/composition/src/index.js";
import {
  KEEPS_NON_ENGLISH,
  SPANISH_WORDS,
  englishFileProblems,
  englishFindings,
  findAccented,
  findSpanish,
  isHome,
  readText,
} from "../packages/db/src/english-only.js";
import { forbiddenVocabulary, vocabularyOwners } from "../packages/module/src/vocabulary.js";
import { PRE_PUSH_WORDS } from "./check-english-only.js";
import { STILL_TO_CLEAN } from "./english-only-still-to-clean.js";

const OWNERS = vocabularyOwners(ALL_MODULES);
const FORBIDDEN = forbiddenVocabulary(SPANISH_WORDS, ALL_MODULES);

const repoRoot = join(import.meta.dirname, "..");

/**
 * `STILL_TO_CLEAN`'s length, pinned equal so a change in either direction fails: deleting entries
 * lowers this in the same change, and adding one has to raise it where the diff shows it.
 */
const STILL_TO_CLEAN_COUNT = 12;

// A per-call kill timeout for a hung `git` (Vitest's timer cannot interrupt a blocking child), and
// a per-test bound above it for the case that builds a repository.
const GIT_SPAWN_TIMEOUT_MS = 30_000;
const SPAWN_TEST_TIMEOUT_MS = 60_000;

const GIT_LOCATION_OVERRIDES = [
  "GIT_DIR",
  "GIT_WORK_TREE",
  "GIT_INDEX_FILE",
  "GIT_COMMON_DIR",
  "GIT_OBJECT_DIRECTORY",
  "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  "GIT_NAMESPACE",
];

function isolatedGitEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  for (const name of GIT_LOCATION_OVERRIDES) delete env[name];
  return env;
}

/** Every file `git ls-files` lists under `apps/` and `packages/` at `root`, repo-relative. */
function trackedFiles(root: string): string[] {
  return execFileSync("git", ["ls-files", "-z", "--", "apps", "packages"], {
    cwd: root,
    encoding: "utf8",
    env: isolatedGitEnv(),
    timeout: GIT_SPAWN_TIMEOUT_MS,
    maxBuffer: 64 * 1024 * 1024,
  })
    .split("\0")
    .filter(Boolean)
    .sort();
}

/** The scanned files at `root`: tracked, outside every home, and text (no NUL byte). */
function scannedTexts(root: string): Map<string, string> {
  const texts = new Map<string, string>();
  for (const path of trackedFiles(root)) {
    if (isHome(path)) continue;
    const text = readText(join(root, path));
    if (text !== undefined) texts.set(path, text);
  }
  return texts;
}

const TRACKED = trackedFiles(repoRoot);
const SCANNED = scannedTexts(repoRoot);
const STILL_LISTED: ReadonlySet<string> = new Set(STILL_TO_CLEAN);

/** The tokeniser's own tests run against a FIXED set, so a change to a module's declaration
 * cannot redden a test that is about tokenising. Assembly is tested separately. */
const FIXTURE: ReadonlySet<string> = new Set([
  "huella",
  "registros",
  "facturacion",
  "numero",
  "instalacion",
  "anulacion",
  "envio",
  "cadena",
  "serie",
  "importe",
  "alta",
  "tipo",
  "operacion",
  "mesa",
  "empleado",
  "fichaje",
  "descripcion",
]);

/**
 * Per-owner vacuous-pass anchors: terms each declaration MUST find in its owner's real source. A
 * new owner must add a row here (the "every owner has an anchor" test below insists). The
 * declaration file itself (`vocabulary.ts`) is excluded from the scan, so an anchor must occur in
 * the owner's REAL source.
 */
const ANCHORS: Record<string, readonly string[]> = {
  "fiscal-verifactu": ["huella", "registro", "facturacion"],
  "workforce-es": ["convenio", "jornada", "trabajador"],
};

describe("configuration", () => {
  it("uses the same forbidden words before push and in CI", () => {
    expect(PRE_PUSH_WORDS).toEqual(FORBIDDEN);
  });

  it(
    "reads tracked text files only: never an untracked screenshot or a file holding a NUL byte",
    () => {
      const root = mkdtempSync(join(tmpdir(), "waitron-vocabulary-"));
      try {
        const git = (...args: string[]) =>
          execFileSync(
            "git",
            [
              "-c",
              "user.name=t",
              "-c",
              "user.email=t@example.com",
              "-c",
              "commit.gpgsign=false",
              "-c",
              "core.hooksPath=/dev/null",
              ...args,
            ],
            { cwd: root, env: isolatedGitEnv(), timeout: GIT_SPAWN_TIMEOUT_MS, stdio: "pipe" },
          );
        const source = join(root, "packages", "x", "src");
        const screenshotDirectory = join(source, "__screenshots__", "widget.test.ts");
        mkdirSync(screenshotDirectory, { recursive: true });
        writeFileSync(join(source, "widget.test.ts"), "export const count = 1;\n");
        writeFileSync(join(screenshotDirectory, "nested.ts"), "export const total = 2;\n");
        writeFileSync(join(source, "binary.png"), Buffer.from([0x89, 0x50, 0x00, 0xc3, 0xa9]));
        git("init", "-q");
        git("add", "packages");
        git("commit", "-q", "-m", "fixture");
        writeFileSync(join(screenshotDirectory, "failure.png"), "Café\n");
        writeFileSync(join(source, "untracked.ts"), "const mesa = 1;\n");

        expect([...scannedTexts(root)]).toEqual([
          ["packages/x/src/__screenshots__/widget.test.ts/nested.ts", "export const total = 2;\n"],
          ["packages/x/src/widget.test.ts", "export const count = 1;\n"],
        ]);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    },
    SPAWN_TEST_TIMEOUT_MS,
  );

  it.each([
    ["packages/fiscal-verifactu/src/huella.ts", "packages/fiscal/src/chain.ts"],
    ["packages/country-es/src/holidays.ts", "packages/country-gb/src/holidays.ts"],
    ["packages/workforce-es/src/convenio.ts", "packages/workforce/src/shifts.ts"],
    ["packages/reporting/src/dr303-layout.ts", "packages/reporting-extra/src/form.ts"],
    ["packages/shared/src/i18n/nutrition-names.ts", "apps/till/src/i18n-helpers.ts"],
    ["packages/recovery-pack/src/i18n/pack-words.ts", "apps/till/src/i18n.ts"],
    [
      "packages/payments-stripe/src/dashboard/strings.ts",
      "packages/payments-stripe/src/dashboard/strings.test.ts",
    ],
    [
      "packages/payments-sumup/src/dashboard/strings.ts",
      "packages/dashboard-kit/src/table-strings.ts",
    ],
    ["apps/server/src/guide/es/orders.md", "apps/server/src/guide/en/orders.md"],
    ["apps/server/src/guide/ca/orders.md", "apps/server/src/guide/es.ts"],
    [
      "packages/adjustments/src/starter-content.ts",
      "packages/adjustments/src/dashboard/starter-content.ts",
    ],
    ["packages/menu/src/starter-content.ts", "packages/menu/src/starter-content.test.ts"],
    ["packages/menu/src/starter-content.ts", "packages/menu/src/my-starter-content.ts"],
    ["packages/menu/src/starter-content.ts", "apps/server/src/starter-content.ts"],
    ["packages/db/src/english-only.ts", "packages/core/src/english-only.ts"],
    ["packages/fiscal/src/no-regime-vocabulary.test.ts", "packages/db/src/english-only.test.ts"],
    [
      "packages/fiscal-verifactu/src/x.test.ts",
      "packages/provisioning/src/provisioning.e2e.test.ts",
    ],
  ])("treats %s as a home and still scans %s", (home, scanned) => {
    expect(isHome(home)).toBe(true);
    expect(isHome(scanned)).toBe(false);
  });

  it("would flag each home's real text if scanned, so its pass is the exclusion", () => {
    for (const path of [
      "packages/payments-stripe/src/dashboard/strings.ts",
      "packages/payments-sumup/src/dashboard/strings.ts",
      "packages/recovery-pack/src/i18n/pack-words.ts",
      "packages/adjustments/src/starter-content.ts",
    ]) {
      expect(TRACKED, path).toContain(path);
      expect(SCANNED.has(path), path).toBe(false);
      expect(
        englishFindings(readText(join(repoRoot, path))!, FORBIDDEN).length,
        path,
      ).toBeGreaterThan(0);
    }
  });

  it("scans the home packages' neighbours, provisioning's tests and apps", () => {
    for (const path of [
      "packages/adjustments/src/provisioning.ts",
      "packages/payments-stripe/src/index.ts",
      "apps/server/src/log-personal-data.ts",
    ]) {
      expect(SCANNED.has(path), path).toBe(true);
    }
    expect([...SCANNED.keys()].some((p) => /^packages\/provisioning\/.*\.test\.ts$/.test(p))).toBe(
      true,
    );
    expect([...SCANNED.keys()].some((p) => p.startsWith("apps/server/src/guide/en/"))).toBe(true);
  });

  it("scans something in every package and app that is not a home", () => {
    // A guard whose file list is empty passes every per-file case. This stops that.
    const owners = new Set(TRACKED.map((p) => p.split("/").slice(0, 2).join("/")));
    for (const owner of owners) {
      if (isHome(`${owner}/src/x.ts`)) continue;
      expect(
        [...SCANNED.keys()].some((p) => p.startsWith(`${owner}/`)),
        owner,
      ).toBe(true);
    }
    expect(owners.size).toBeGreaterThan(10);
  });

  it("cannot reach this suite or its list, so neither needs an exemption", () => {
    expect([...SCANNED.keys()].some((p) => p.startsWith("scripts/"))).toBe(false);
    expect(SCANNED.size).toBeGreaterThan(0);
  });

  it("derives the vocabulary owners from the descriptors, in ALL_MODULES order", () => {
    // The vacuous-pass anchor for the derivation itself: each descriptor `name` paired with the
    // package its `migrations.from` resolves to.
    expect(OWNERS.map((o) => [o.module, o.packageDir])).toEqual([
      ["workforce-es", "workforce-es"],
      ["fiscal-verifactu", "fiscal-verifactu"],
    ]);
  });

  it("never scans a vocabulary owner's package", () => {
    // A module's terms are legitimate inside its own package by definition.
    for (const owner of OWNERS) {
      const own = TRACKED.filter((p) => p.startsWith(`packages/${owner.packageDir}/`));
      expect(own.length, owner.module).toBeGreaterThan(0);
      expect(
        own.filter((p) => SCANNED.has(p)),
        owner.module,
      ).toEqual([]);
    }
  });
});

describe("the lists", () => {
  it("keeps exactly the files whose job needs non-English text, each with a reason", () => {
    expect(Object.keys(KEEPS_NON_ENGLISH).sort()).toEqual([
      "apps/dashboard/src/api/client.test.ts",
      "apps/dashboard/src/api/department-receipts.test.ts",
      "apps/dashboard/src/dashboard-app.a11y.test.ts",
      "apps/dashboard/src/dashboard-app.help.test.ts",
      "apps/dashboard/src/dashboard-app.test.ts",
      "apps/dashboard/src/dashboard-app.theme.test.ts",
      "apps/dashboard/src/nav-search.test.ts",
      "apps/dashboard/src/public-module-page.test.ts",
      "apps/dashboard/src/screens/alerts-screen.a11y.test.ts",
      "apps/dashboard/src/screens/alerts-screen.test.ts",
      "apps/dashboard/src/screens/approvals-screen.test.ts",
      "apps/dashboard/src/screens/attendance-corrections-screen.test.ts",
      "apps/dashboard/src/screens/backup-screen.test.ts",
      "apps/dashboard/src/screens/box-status-screen.test.ts",
      "apps/dashboard/src/screens/business-day-start-editor.test.ts",
      "apps/dashboard/src/screens/cloud-services-screen.billing.test.ts",
      "apps/dashboard/src/screens/cloud-services-screen.test.ts",
      "apps/dashboard/src/screens/cloud-services-screen.tunnel.test.ts",
      "apps/dashboard/src/screens/content-languages-screen.test.ts",
      "apps/dashboard/src/screens/content-languages-screen.translate-all.test.ts",
      "apps/dashboard/src/screens/dashboard-overview-screen.test.ts",
      "apps/dashboard/src/screens/dashboard-sales-screen.categories.test.ts",
      "apps/dashboard/src/screens/department-receipt-editor.retained.test.ts",
      "apps/dashboard/src/screens/device-profiles-screen.test.ts",
      "apps/dashboard/src/screens/devices-screen.test.ts",
      "apps/dashboard/src/screens/email-settings-panel.test.ts",
      "apps/dashboard/src/screens/floor-plan-add-joined-table.test.ts",
      "apps/dashboard/src/screens/floor-plan-editor.refusals.test.ts",
      "apps/dashboard/src/screens/floor-plan-editor.test.ts",
      "apps/dashboard/src/screens/floor-plan-table-panel.test.ts",
      "apps/dashboard/src/screens/floor-plan-tables-panel.test.ts",
      "apps/dashboard/src/screens/look-card.test.ts",
      "apps/dashboard/src/screens/menus-screen.heading.test.ts",
      "apps/dashboard/src/screens/menus-screen.home-tab.test.ts",
      "apps/dashboard/src/screens/menus-screen.test.ts",
      "apps/dashboard/src/screens/modifiers-screen.test.ts",
      "apps/dashboard/src/screens/my-schedule-screen.test.ts",
      "apps/dashboard/src/screens/payments-screen.bill-recovery.test.ts",
      "apps/dashboard/src/screens/payments-screen.delete.test.ts",
      "apps/dashboard/src/screens/payments-screen.held.test.ts",
      "apps/dashboard/src/screens/payments-screen.test.ts",
      "apps/dashboard/src/screens/planned-actual-screen.test.ts",
      "apps/dashboard/src/screens/printers-screen.test.ts",
      "apps/dashboard/src/screens/products-screen.test.ts",
      "apps/dashboard/src/screens/profile-screen.test.ts",
      "apps/dashboard/src/screens/recovery-pack-card.test.ts",
      "apps/dashboard/src/screens/servers-screen.test.ts",
      "apps/dashboard/src/screens/staff-screen.test.ts",
      "apps/dashboard/src/screens/stream-settings-panel.test.ts",
      "apps/dashboard/src/screens/units-screen.test.ts",
      "apps/dashboard/src/screens/venue-defaults-panel.test.ts",
      "apps/dashboard/src/screens/venue-details-form.test.ts",
      "apps/dashboard/src/screens/venue-details-panel.address-lookup.test.ts",
      "apps/dashboard/src/screens/venue-details-panel.test.ts",
      "apps/dashboard/src/widgets/alert-format.test.ts",
      "apps/dashboard/src/widgets/alerts-bell.a11y.test.ts",
      "apps/dashboard/src/widgets/alerts-bell.test.ts",
      "apps/dashboard/src/widgets/allergen-choices.test.ts",
      "apps/dashboard/src/widgets/allergen-dietary-picker.test.ts",
      "apps/dashboard/src/widgets/category-form.test.ts",
      "apps/dashboard/src/widgets/content-suggestions-bar.test.ts",
      "apps/dashboard/src/widgets/content-translations-dialog.a11y.test.ts",
      "apps/dashboard/src/widgets/content-translations-dialog.review.test.ts",
      "apps/dashboard/src/widgets/content-translations-dialog.test.ts",
      "apps/dashboard/src/widgets/content-translations-model.multilingual.test.ts",
      "apps/dashboard/src/widgets/content-translations-model.test.ts",
      "apps/dashboard/src/widgets/course-delete-copy.test.ts",
      "apps/dashboard/src/widgets/course-list.test.ts",
      "apps/dashboard/src/widgets/device-delete-copy.test.ts",
      "apps/dashboard/src/widgets/device-home-preview.a11y.test.ts",
      "apps/dashboard/src/widgets/device-home-preview.test.ts",
      "apps/dashboard/src/widgets/email-settings-form.test.ts",
      "apps/dashboard/src/widgets/extra-list-form.test.ts",
      "apps/dashboard/src/widgets/form-fields.test.ts",
      "apps/dashboard/src/widgets/image-upload.test.ts",
      "apps/dashboard/src/widgets/invoice-email-dialog.test.ts",
      "apps/dashboard/src/widgets/menu-document-tree.test.ts",
      "apps/dashboard/src/widgets/menu-patch-dialog.test.ts",
      "apps/dashboard/src/widgets/menu-patch-review.test.ts",
      "apps/dashboard/src/widgets/menu-preview-top.test.ts",
      "apps/dashboard/src/widgets/menu-preview-tree.test.ts",
      "apps/dashboard/src/widgets/menu-preview.test.ts",
      "apps/dashboard/src/widgets/menu-publications.test.ts",
      "apps/dashboard/src/widgets/menu-structure-table.test.ts",
      "apps/dashboard/src/widgets/option-list-form.test.ts",
      "apps/dashboard/src/widgets/order-detail-dialog.delivery.test.ts",
      "apps/dashboard/src/widgets/order-detail-dialog.test.ts",
      "apps/dashboard/src/widgets/order-reprint-dialog.test.ts",
      "apps/dashboard/src/widgets/person-form.test.ts",
      "apps/dashboard/src/widgets/price-source.test.ts",
      "apps/dashboard/src/widgets/printer-delete-copy.test.ts",
      "apps/dashboard/src/widgets/product-browser.test.ts",
      "apps/dashboard/src/widgets/product-editor.test.ts",
      "apps/dashboard/src/widgets/product-list.test.ts",
      "apps/dashboard/src/widgets/purchase-form.test.ts",
      "apps/dashboard/src/widgets/reader-delete-copy.test.ts",
      "apps/dashboard/src/widgets/receipt-language.test.ts",
      "apps/dashboard/src/widgets/recovery-pack-dialog.test.ts",
      "apps/dashboard/src/widgets/section-add-products.test.ts",
      "apps/dashboard/src/widgets/section-details-form.test.ts",
      "apps/dashboard/src/widgets/staff-list.test.ts",
      "apps/dashboard/src/widgets/theme-names.test.ts",
      "apps/dashboard/src/widgets/theme-text.test.ts",
      "apps/dashboard/src/widgets/unit-form.test.ts",
      "apps/dashboard/src/widgets/variant-form.test.ts",
      "apps/server/README.md",
      "apps/server/scripts/bench/grow-fiscal.test.ts",
      "apps/server/scripts/bench/grow-fiscal.ts",
      "apps/server/scripts/bench/measure.ts",
      "apps/server/scripts/bench/trading-day.test.ts",
      "apps/server/scripts/cloud-translation-vectors.ts",
      "apps/server/scripts/demo-seed/allocation.test.ts",
      "apps/server/scripts/demo-seed/data-set.test.ts",
      "apps/server/scripts/demo-seed/seed-floor.test.ts",
      "apps/server/scripts/demo-seed/seed-menus.test.ts",
      "apps/server/scripts/demo-seed/seed-names.test.ts",
      "apps/server/scripts/demo-seed/seed-option-lists.test.ts",
      "apps/server/scripts/demo-seed/seed-sales.golden.test.ts",
      "apps/server/scripts/demo-seed/seed-sales.test.ts",
      "apps/server/scripts/demo-seed/seed.integration.test.ts",
      "apps/server/scripts/demo-seed/seed.madrid-baseline.test.ts",
      "apps/server/scripts/demo-seed/seed.regional.test.ts",
      "apps/server/scripts/demo-seed/seed.test.ts",
      "apps/server/scripts/demo-seed/testing/madrid-semantics.ts",
      "apps/server/scripts/demo-seed/testing/spanish-practice-sales.golden.json",
      "apps/server/scripts/dev-setup.test.ts",
      "apps/server/scripts/fingerprint-refusal.test.ts",
      "apps/server/scripts/receipt-look.test.ts",
      "apps/server/scripts/receipt-look.ts",
      "apps/server/scripts/restore-allocation.test.ts",
      "apps/server/scripts/throwaway-venue.test.ts",
      "apps/server/src/account-email.test.ts",
      "apps/server/src/adjustments-bill-payments.test.ts",
      "apps/server/src/adopt.test.ts",
      "apps/server/src/aeat.preprod.test.ts",
      "apps/server/src/alerts-api.full-disk.test.ts",
      "apps/server/src/alerts-api.test.ts",
      "apps/server/src/alerts.brake-probe.test.ts",
      "apps/server/src/alerts.test.ts",
      "apps/server/src/archive-read-budget.test.ts",
      "apps/server/src/attendance-email.test.ts",
      "apps/server/src/attendance-export-api.test.ts",
      "apps/server/src/attendance-export-pdf.test.ts",
      "apps/server/src/attendance-export-xlsx.test.ts",
      "apps/server/src/attendance-rota.test.ts",
      "apps/server/src/awaiting-fiscal-cert.test.ts",
      "apps/server/src/backup-archive-file.test.ts",
      "apps/server/src/backup-verification.authority.test.ts",
      "apps/server/src/backup-verification.installed.test.ts",
      "apps/server/src/bill-payments-api.test.ts",
      "apps/server/src/bill-payments.test.ts",
      "apps/server/src/bill-refunds.card.test.ts",
      "apps/server/src/bill-reopen-close-first.test.ts",
      "apps/server/src/bill-reopen-full-invoice-close.test.ts",
      "apps/server/src/boot.backup-recovery-pack.test.ts",
      "apps/server/src/boot.clock-behind-wiring.test.ts",
      "apps/server/src/boot.fiscal-retry.test.ts",
      "apps/server/src/boot.invoice-delivery.test.ts",
      "apps/server/src/boot.mirror.test.ts",
      "apps/server/src/boot.producer-change.test.ts",
      "apps/server/src/boot.promote-endpoint.test.ts",
      "apps/server/src/boot.promote.test.ts",
      "apps/server/src/boot.setup-routes.test.ts",
      "apps/server/src/boot.test.ts",
      "apps/server/src/boot.till-clock.test.ts",
      "apps/server/src/box-alert-email.test.ts",
      "apps/server/src/box-host-api.join.test.ts",
      "apps/server/src/box-host-client.requests.test.ts",
      "apps/server/src/box-host-client.shell.test.ts",
      "apps/server/src/box-host-client.test.ts",
      "apps/server/src/cancel-invoiced-order.test.ts",
      "apps/server/src/category-sales-page.test.ts",
      "apps/server/src/certificate-reminder-mail.test.ts",
      "apps/server/src/chain-height.test.ts",
      "apps/server/src/chain-height.ts",
      "apps/server/src/clock-behind-stop.bills.test.ts",
      "apps/server/src/clock-behind-stop.charged.test.ts",
      "apps/server/src/clock-behind-stop.open.test.ts",
      "apps/server/src/clock-behind-stop.pay.test.ts",
      "apps/server/src/clock-behind-stop.records.test.ts",
      "apps/server/src/clock-behind-stop.refunds.test.ts",
      "apps/server/src/clock-set.route.test.ts",
      "apps/server/src/cloud-translation.test.ts",
      "apps/server/src/configuration-transfer.test.ts",
      "apps/server/src/conflict-issuance.test.ts",
      "apps/server/src/conflict-payment-recovery.test.ts",
      "apps/server/src/connection-bootstrap-page.test.ts",
      "apps/server/src/content-translations-api.test.ts",
      "apps/server/src/deferred-close.test.ts",
      "apps/server/src/demo-seed.db.test.ts",
      "apps/server/src/department-receipt-preview-api.test.ts",
      "apps/server/src/deployment-guard.test.ts",
      "apps/server/src/device-after-offline-restore.test.ts",
      "apps/server/src/device-api.test.ts",
      "apps/server/src/download-archive.test.ts",
      "apps/server/src/email-sender-name.test.ts",
      "apps/server/src/equipment-label-api.test.ts",
      "apps/server/src/equipment-label.test.ts",
      "apps/server/src/find-bill-bills.test.ts",
      "apps/server/src/find-bill-transactions.test.ts",
      "apps/server/src/fingerprint-refusal.implicit.test.ts",
      "apps/server/src/fingerprint-refusal.recovery.test.ts",
      "apps/server/src/fingerprint-refusal.sale.test.ts",
      "apps/server/src/first-fiscal-document-download.e2e.test.ts",
      "apps/server/src/first-fiscal-hour-configured.test.ts",
      "apps/server/src/first-fiscal-hour-readiness.test.ts",
      "apps/server/src/first-setup-resolution.boot.test.ts",
      "apps/server/src/first-setup-start-again-hour.test.ts",
      "apps/server/src/first-setup-unused-pdf.test.ts",
      "apps/server/src/fiscal-certificate-diagnosis-api.verifactu.test.ts",
      "apps/server/src/fiscal-certificate-diagnosis-bundle.test.ts",
      "apps/server/src/fiscal-certificate-diagnosis-runner.test.ts",
      "apps/server/src/fiscal-drain-wake.test.ts",
      "apps/server/src/fiscal-readiness-allocation.test.ts",
      "apps/server/src/fiscal-readiness-first-setup.test.ts",
      "apps/server/src/fiscal-readiness-runner.verifactu.test.ts",
      "apps/server/src/fiscal-remedy.staff-refund.test.ts",
      "apps/server/src/floor-today-name.test.ts",
      "apps/server/src/full-comp.fiscal-identity.test.ts",
      "apps/server/src/guide-box-word.test.ts",
      "apps/server/src/guide-pages.test.ts",
      "apps/server/src/guide/en/content-and-images.md",
      "apps/server/src/guide/en/data-protection.md",
      "apps/server/src/guide/en/opening-hours.md",
      "apps/server/src/guide/en/products.md",
      "apps/server/src/guide/en/table-service.md",
      "apps/server/src/handover-activation.test.ts",
      "apps/server/src/handover-compare.test.ts",
      "apps/server/src/handover-controlled.e2e.test.ts",
      "apps/server/src/handover-dormant-setup.test.ts",
      "apps/server/src/handover-minute-history.test.ts",
      "apps/server/src/handover-stepdown.crash.test.ts",
      "apps/server/src/handover-stepdown.real.test.ts",
      "apps/server/src/hour-promotion.test.ts",
      "apps/server/src/hour-recovery-placement-1.test.ts",
      "apps/server/src/hour-restore-retired-inputs.test.ts",
      "apps/server/src/invoice-corrections.test.ts",
      "apps/server/src/invoice-delivery.test.ts",
      "apps/server/src/invoice-document.test.ts",
      "apps/server/src/invoice-email.test.ts",
      "apps/server/src/invoice-language.test.ts",
      "apps/server/src/invoice-lookup-api.test.ts",
      "apps/server/src/invoice-recipient-builder.test.ts",
      "apps/server/src/issuance-pass.fiscal-identity.test.ts",
      "apps/server/src/kitchen-print.test.ts",
      "apps/server/src/kitchen-ticket.test.ts",
      "apps/server/src/kitchen.test.ts",
      "apps/server/src/live-conflict-recovery.test.ts",
      "apps/server/src/log-personal-data.ts",
      "apps/server/src/logger.test.ts",
      "apps/server/src/management-attendance-api.test.ts",
      "apps/server/src/menu-api.test.ts",
      "apps/server/src/mirror-bundle-fetch.test.ts",
      "apps/server/src/move-bill.dining.test.ts",
      "apps/server/src/move-merge.filing.test.ts",
      "apps/server/src/move-merge.test.ts",
      "apps/server/src/node-entry.test.ts",
      "apps/server/src/operation-authentication.fiscal.test.ts",
      "apps/server/src/order-creation-zone.test.ts",
      "apps/server/src/orders-api.test.ts",
      "apps/server/src/orders-invoice-deliveries.test.ts",
      "apps/server/src/orders-invoice-pdf.test.ts",
      "apps/server/src/orders-list.test.ts",
      "apps/server/src/page-test-page.test.ts",
      "apps/server/src/party-bill-actions.test.ts",
      "apps/server/src/party-move-bill.test.ts",
      "apps/server/src/pass-coverage.test.ts",
      "apps/server/src/payment-slip.test.ts",
      "apps/server/src/payments-api.clock-behind.test.ts",
      "apps/server/src/print-api.test.ts",
      "apps/server/src/print-job-preview.test.ts",
      "apps/server/src/printer-test-page.test.ts",
      "apps/server/src/promote-endpoint-e2e.test.ts",
      "apps/server/src/promote.test.ts",
      "apps/server/src/provision-allocation-input.test.ts",
      "apps/server/src/provision-seed-order.test.ts",
      "apps/server/src/provision-throwaway.test.ts",
      "apps/server/src/qr-link-range.test.ts",
      "apps/server/src/qr-matrix.test.ts",
      "apps/server/src/receipt-device-evidence.test.ts",
      "apps/server/src/receipt-document.test.ts",
      "apps/server/src/receipt-issuer.test.ts",
      "apps/server/src/receipt-language.test.ts",
      "apps/server/src/receipt-preview-api.test.ts",
      "apps/server/src/receipt-preview-drafts.test.ts",
      "apps/server/src/receipt-print.test.ts",
      "apps/server/src/receipt-styles.test.ts",
      "apps/server/src/receipt-ticket.test.ts",
      "apps/server/src/recovery-module-operation.fiscal.test.ts",
      "apps/server/src/recovery-operation.fiscal.test.ts",
      "apps/server/src/recovery-paper-source.fiscal.test.ts",
      "apps/server/src/recovery-start-again.test.ts",
      "apps/server/src/recovery-surface.test.ts",
      "apps/server/src/reissue-corrections.test.ts",
      "apps/server/src/report-api.categories.test.ts",
      "apps/server/src/reserved-identity.test.ts",
      "apps/server/src/reset-request.test.ts",
      "apps/server/src/rest-of-order.test.ts",
      "apps/server/src/restart-reset.test.ts",
      "apps/server/src/restore-command.file.test.ts",
      "apps/server/src/restore-emergency-attempts.test.ts",
      "apps/server/src/restore-emergency-crash.e2e.test.ts",
      "apps/server/src/restore-emergency.test.ts",
      "apps/server/src/restore-fiscal-e2e.test.ts",
      "apps/server/src/restore-fiscal-receipt.test.ts",
      "apps/server/src/restore-paper-export.test.ts",
      "apps/server/src/restore.test.ts",
      "apps/server/src/restricted-page.test.ts",
      "apps/server/src/retired-fiscal-operation-entry.test.ts",
      "apps/server/src/return-records.real.test.ts",
      "apps/server/src/sale-operation-description.integration.test.ts",
      "apps/server/src/sale-till-source.receipt.test.ts",
      "apps/server/src/sample-receipt.test.ts",
      "apps/server/src/served-at-fiscal-hash.test.ts",
      "apps/server/src/setup-api.recovery-input.test.ts",
      "apps/server/src/setup-api.throwaway.test.ts",
      "apps/server/src/setup-first-fiscal.route.test.ts",
      "apps/server/src/split-table.fiscal.test.ts",
      "apps/server/src/start-again-ring-copy.test.ts",
      "apps/server/src/start-full-disk.e2e.test.ts",
      "apps/server/src/station-outputs-down.test.ts",
      "apps/server/src/tabs.filing.test.ts",
      "apps/server/src/tax-office-list.kinds.e2e.test.ts",
      "apps/server/src/taxpayer-rename.filing.test.ts",
      "apps/server/src/tender-refund-receipt-api.test.ts",
      "apps/server/src/test-page.test.ts",
      "apps/server/src/testing-fixtures.test.ts",
      "apps/server/src/testing/adjustment-venue.ts",
      "apps/server/src/testing/bill-venue.ts",
      "apps/server/src/testing/deferred-close-fixture.ts",
      "apps/server/src/testing/dormant-contract.ts",
      "apps/server/src/testing/fiscal-fixtures.ts",
      "apps/server/src/testing/later-sale-date-fixture.ts",
      "apps/server/src/testing/order-venue.ts",
      "apps/server/src/testing/party-venue.ts",
      "apps/server/src/testing/signed-in-till.ts",
      "apps/server/src/testing/stream-loop-scenario.ts",
      "apps/server/src/testing/synthetic-invoice.ts",
      "apps/server/src/testing/venue-fixtures.ts",
      "apps/server/src/testing/zone-process-child.ts",
      "apps/server/src/text-order.test.ts",
      "apps/server/src/till-api.deliveries.test.ts",
      "apps/server/src/till-api.fiscal-sale-paths.test.ts",
      "apps/server/src/till-api.profile-actions.test.ts",
      "apps/server/src/till-api.profile-zones.test.ts",
      "apps/server/src/till-api.receipt.test.ts",
      "apps/server/src/till-api.test.ts",
      "apps/server/src/till-attendance-api.test.ts",
      "apps/server/src/till-box-clock-api.test.ts",
      "apps/server/src/till-money.write-session.test.ts",
      "apps/server/src/till-sale-integrated.db.test.ts",
      "apps/server/src/till-sale-integrated.test.ts",
      "apps/server/src/till-sale-reconciliation.test.ts",
      "apps/server/src/till-sale.test.ts",
      "apps/server/src/today-names.test.ts",
      "apps/server/src/transaction-receipt-api.test.ts",
      "apps/server/src/transactional-series.test.ts",
      "apps/server/src/translation-cloud-fixture.test.ts",
      "apps/server/src/units-api.test.ts",
      "apps/server/src/unpaid-departure.test.ts",
      "apps/server/src/upgrade-sale.test.ts",
      "apps/server/src/venue-details.test.ts",
      "apps/server/src/venue-settings-api.test.ts",
      "apps/server/src/waiting-page.test.ts",
      "apps/server/src/workforce-api.test.ts",
      "apps/server/src/working-order.pay-and-dispatch.test.ts",
      "apps/server/src/zone-bill-payment-boundaries.test.ts",
      "apps/server/src/zone-core-capabilities.test.ts",
      "apps/server/src/zone-economic-boundaries.test.ts",
      "apps/server/src/zone-preservation.restore.test.ts",
      "apps/server/src/zone-preservation.test.ts",
      "apps/server/src/zone-script-callers.test.ts",
      "apps/server/test/account-email-output.ts",
      "apps/server/test/attendance-export-fixture.ts",
      "apps/server/test/cloud-translation-vector.json",
      "apps/server/test/hour-recovery-host.ts",
      "apps/setup/src/mode-pill.test.ts",
      "apps/setup/src/screens/admin-screen.test.ts",
      "apps/setup/src/screens/cert-screen.test.ts",
      "apps/setup/src/screens/cloud-restore-screen.test.ts",
      "apps/setup/src/screens/configuration-preview-screen.test.ts",
      "apps/setup/src/screens/connection-screen.test.ts",
      "apps/setup/src/screens/email-screen.test.ts",
      "apps/setup/src/screens/fiscal-test-screen.test.ts",
      "apps/setup/src/screens/live-source-screen.test.ts",
      "apps/setup/src/screens/old-box-question.test.ts",
      "apps/setup/src/screens/provisioning-screen.test.ts",
      "apps/setup/src/screens/reset-screen.test.ts",
      "apps/setup/src/screens/restore-bucket-screen.test.ts",
      "apps/setup/src/screens/restore-preview.test.ts",
      "apps/setup/src/screens/restore-screen.test.ts",
      "apps/setup/src/screens/review-screen.test.ts",
      "apps/setup/src/screens/role-screen.test.ts",
      "apps/setup/src/screens/venue-screen.address-lookup.test.ts",
      "apps/setup/src/screens/venue-screen.test.ts",
      "apps/setup/src/server-fields.test.ts",
      "apps/setup/src/setup-app-resolution.test.ts",
      "apps/setup/src/setup-app.theme.test.ts",
      "apps/till/src/screens/service-periods.a11y.test.ts",
      "apps/till/src/screens/till-enrol-screen.test.ts",
      "apps/till/src/screens/till-find-bill-screen.test.ts",
      "apps/till/src/screens/till-floor-screen.a11y.test.ts",
      "apps/till/src/screens/till-floor-screen.layout.test.ts",
      "apps/till/src/screens/till-floor-screen.needs-moving.test.ts",
      "apps/till/src/screens/till-floor-screen.parties.test.ts",
      "apps/till/src/screens/till-floor-screen.rename.test.ts",
      "apps/till/src/screens/till-floor-screen.test.ts",
      "apps/till/src/screens/till-floor-screen.today.test.ts",
      "apps/till/src/screens/till-lock-screen.test.ts",
      "apps/till/src/screens/till-pass-screen.fire.test.ts",
      "apps/till/src/screens/till-pass-screen.levers.test.ts",
      "apps/till/src/screens/till-pass-screen.test.ts",
      "apps/till/src/screens/till-refund-acknowledgment.test.ts",
      "apps/till/src/screens/till-schedule-screen.test.ts",
      "apps/till/src/screens/till-station-screen.test.ts",
      "apps/till/src/screens/till-table-order-screen.others.test.ts",
      "apps/till/src/screens/till-table-order-screen.parties.test.ts",
      "apps/till/src/screens/till-table-order-screen.sent-actions.a11y.test.ts",
      "apps/till/src/screens/till-ticket-view.a11y.test.ts",
      "apps/till/src/screens/till-ticket-view.test.ts",
      "apps/till/src/state/bill-unsent.test.ts",
      "apps/till/src/state/floor-today.test.ts",
      "apps/till/src/state/printer-order.test.ts",
      "apps/till/src/till-app-bill-payments.test.ts",
      "apps/till/src/till-app-boot-and-counter.test.ts",
      "apps/till/src/till-app-chain-handed-over.test.ts",
      "apps/till/src/till-app-counter-adjustments.test.ts",
      "apps/till/src/till-app-late-send.test.ts",
      "apps/till/src/till-app-menu-timetable.test.ts",
      "apps/till/src/till-app-move-dishes.test.ts",
      "apps/till/src/till-app-parties.test.ts",
      "apps/till/src/till-app-split-table.reads.test.ts",
      "apps/till/src/till-app-table-service.test.ts",
      "apps/till/src/till-app.a11y.test.ts",
      "apps/till/src/till-app.test.ts",
      "apps/till/src/widgets/basket-refresh-dialog.test.ts",
      "apps/till/src/widgets/bill-pay-dialog.test.ts",
      "apps/till/src/widgets/bill-pay-dialog.unsent.test.ts",
      "apps/till/src/widgets/cancel-credit-dialog.test.ts",
      "apps/till/src/widgets/dead-ends-section.test.ts",
      "apps/till/src/widgets/find-bill-dialog.test.ts",
      "apps/till/src/widgets/finish-table-dialog.a11y.test.ts",
      "apps/till/src/widgets/floor-zone-menu.test.ts",
      "apps/till/src/widgets/invoice-details-screen.address-lookup.test.ts",
      "apps/till/src/widgets/invoice-details-screen.saving.test.ts",
      "apps/till/src/widgets/invoice-email-dialog.test.ts",
      "apps/till/src/widgets/late-send-dialog.test.ts",
      "apps/till/src/widgets/menu-browser.test.ts",
      "apps/till/src/widgets/modifier-picker.test.ts",
      "apps/till/src/widgets/notice-strip.test.ts",
      "apps/till/src/widgets/pass-board.dishes.test.ts",
      "apps/till/src/widgets/pass-board.test.ts",
      "apps/till/src/widgets/pay-equipment.test.ts",
      "apps/till/src/widgets/portion-picker.test.ts",
      "apps/till/src/widgets/reprint-language-dialog.test.ts",
      "apps/till/src/widgets/split-picker.test.ts",
      "apps/till/src/widgets/station-choice-dialog.test.ts",
      "apps/till/src/widgets/station-queue.test.ts",
      "apps/till/src/widgets/station-today.test.ts",
      "apps/till/src/widgets/table-details-sheet.actions.test.ts",
      "apps/till/src/widgets/table-details-sheet.test.ts",
      "apps/till/src/widgets/tender-pay.outcome.test.ts",
      "apps/till/src/widgets/tender-pay.test.ts",
      "apps/till/src/widgets/today-name-dialog.a11y.test.ts",
      "apps/till/src/widgets/today-name-dialog.test.ts",
      "packages/adjustments/src/dashboard/reasons-screen.test.ts",
      "packages/bookings/src/dashboard/booking-form.validation.test.ts",
      "packages/bookings/src/dashboard/bookings-screen.test.ts",
      "packages/bookings/src/dashboard/index.test.ts",
      "packages/country-packs/src/registry.test.ts",
      "packages/country-packs/src/starter-languages.test.ts",
      "packages/dashboard-kit/src/alert-messages.test.ts",
      "packages/dashboard-kit/src/codes.test.ts",
      "packages/dashboard-kit/src/date-format.test.ts",
      "packages/dashboard-kit/src/table-strings.test.ts",
      "packages/db/src/configuration-transfer.test.ts",
      "packages/db/src/table-short-names.test.ts",
      "packages/handover/src/envelope.test.ts",
      "packages/identity/src/fold.test.ts",
      "packages/identity/src/passkey-providers.ts",
      "packages/identity/src/persons.accented-case.test.ts",
      "packages/layouts/src/theme-store.test.ts",
      "packages/media/src/dashboard/image-library.files.test.ts",
      "packages/media/src/dashboard/image-library.test.ts",
      "packages/media/src/dashboard/image-picker.test.ts",
      "packages/media/src/images.test.ts",
      "packages/menu/src/configuration-transfer.test.ts",
      "packages/menu/src/content-suggestion-collect.job.test.ts",
      "packages/menu/src/content-translation-pages.test.ts",
      "packages/menu/src/content-translation-save.test.ts",
      "packages/menu/src/content-translations.test.ts",
      "packages/menu/src/menu-names.test.ts",
      "packages/menu/src/name-uniqueness.test.ts",
      "packages/menu/src/optional-editor-maps.test.ts",
      "packages/menu/src/optional-translations.test.ts",
      "packages/menu/src/product-editor.test.ts",
      "packages/menu/src/product-name-key.db.test.ts",
      "packages/menu/src/provisioning.test.ts",
      "packages/menu/src/units.staff-identity.test.ts",
      "packages/module/src/personal-data.test.ts",
      "packages/orders-sales/src/receipt-table.test.ts",
      "packages/orders-sales/test/full-invoice-fixture.ts",
      "packages/payments-sumup/src/dashboard/sumup-connect-form.test.ts",
      "packages/printing/src/escpos.test.ts",
      "packages/printing/src/raster-text.test.ts",
      "packages/printing/src/text.test.ts",
      "packages/provisioning/src/backup-archive.test.ts",
      "packages/provisioning/src/configuration-transfer.content-languages.test.ts",
      "packages/provisioning/src/fingerprint-refusal.test.ts",
      "packages/provisioning/src/first-setup-empty-database.test.ts",
      "packages/provisioning/src/first-setup-runtime.test.ts",
      "packages/provisioning/src/fiscal-readiness-runner.test.ts",
      "packages/provisioning/src/module-preparation-state.test.ts",
      "packages/provisioning/src/throwaway-allocation.test.ts",
      "packages/provisioning/src/venue-apply.e2e.test.ts",
      "packages/provisioning/src/venue-operation.fiscal.test.ts",
      "packages/provisioning/test/allocated-venue.ts",
      "packages/recovery-pack/src/render-pack.test.ts",
      "packages/shared/src/capitalise.test.ts",
      "packages/shared/src/compare-label-sort.test.ts",
      "packages/shared/src/compare-labels.test.ts",
      "packages/shared/src/content-languages.test.ts",
      "packages/shared/src/email.test.ts",
      "packages/shared/src/index.test.ts",
      "packages/shared/src/locales.test.ts",
      "packages/shared/src/locales.ts",
      "packages/shared/src/source-comments.test.ts",
      "packages/shared/src/station-names.test.ts",
      "packages/shared/src/table-short-name.test.ts",
      "packages/shared/src/text-search.test.ts",
      "packages/staffing/src/dashboard/open-slots-menu.test.ts",
      "packages/staffing/src/dashboard/role-initials.test.ts",
      "packages/staffing/src/dashboard/rota-view.test.ts",
      "packages/staffing/src/dashboard/staff-role-dialog.test.ts",
      "packages/staffing/src/dashboard/staff-roles-screen.test.ts",
      "packages/staffing/src/dashboard/staffing-grid.test.ts",
      "packages/staffing/src/dashboard/staffing-month.test.ts",
      "packages/staffing/src/dashboard/staffing-season-painter.test.ts",
      "packages/staffing/src/dashboard/staffing-special-day-painter.test.ts",
      "packages/staffing/src/dashboard/strings.test.ts",
      "packages/staffing/src/paint.test.ts",
      "packages/staffing/src/staff-roles.test.ts",
      "packages/store/src/search-function.test.ts",
      "packages/ui-core/src/theme/names.test.ts",
      "packages/ui/src/components/wt-colour-chooser.test.ts",
      "packages/ui/src/components/wt-combobox.test.ts",
      "packages/ui/src/components/wt-data-table.test.ts",
      "packages/ui/src/components/wt-language-chooser.a11y.test.ts",
      "packages/ui/src/components/wt-language-chooser.test.ts",
      "packages/ui/src/components/wt-relative-time.test.ts",
      "packages/ui/src/components/wt-segmented-control.test.ts",
      "packages/ui/src/components/wt-unsaved-changes.a11y.test.ts",
      "packages/ui/src/components/wt-unsaved-changes.integration.test.ts",
      "packages/ui/src/nutrition-icons.a11y.test.ts",
      "packages/ui/src/url-state.test.ts",
      "packages/venue-service/src/configuration-transfer.test.ts",
      "packages/venue-service/src/dashboard/add-dates-calendar.test.ts",
      "packages/venue-service/src/dashboard/calendar-day-names.test.ts",
      "packages/venue-service/src/dashboard/clock-change-conflict.test.ts",
      "packages/venue-service/src/dashboard/department-settings.test.ts",
      "packages/venue-service/src/dashboard/departments-list-readiness.a11y.test.ts",
      "packages/venue-service/src/dashboard/floor-plan-set-delete-dialog.test.ts",
      "packages/venue-service/src/dashboard/floor-plan-set-dialog.test.ts",
      "packages/venue-service/src/dashboard/opening-hours-day.test.ts",
      "packages/venue-service/src/dashboard/opening-hours-month.test.ts",
      "packages/venue-service/src/dashboard/opening-hours-screen.test.ts",
      "packages/venue-service/src/dashboard/opening-hours-week.test.ts",
      "packages/venue-service/src/dashboard/opening-hours-year.test.ts",
      "packages/venue-service/src/dashboard/paint-grid.test.ts",
      "packages/venue-service/src/dashboard/painter-frame.test.ts",
      "packages/venue-service/src/dashboard/periods-list.test.ts",
      "packages/venue-service/src/dashboard/prep-stations-screen.a11y.test.ts",
      "packages/venue-service/src/dashboard/prep-stations-screen.test.ts",
      "packages/venue-service/src/dashboard/routing-cell-editor.test.ts",
      "packages/venue-service/src/dashboard/routing-grid-model.test.ts",
      "packages/venue-service/src/dashboard/routing-grid.test.ts",
      "packages/venue-service/src/dashboard/season-painter.test.ts",
      "packages/venue-service/src/dashboard/service-delete-copy.test.ts",
      "packages/venue-service/src/dashboard/service-edit-dialog.legacy.test.ts",
      "packages/venue-service/src/dashboard/special-day-painter.paint.test.ts",
      "packages/venue-service/src/dashboard/special-day-painter.test.ts",
      "packages/venue-service/src/dashboard/station-show.test.ts",
      "packages/venue-service/src/dashboard/station-table.test.ts",
      "packages/venue-service/src/dashboard/strings.test.ts",
      "packages/venue-service/src/dashboard/venue-operations-loader.test.ts",
      "packages/venue-service/src/dashboard/week-rows.test.ts",
      "packages/venue-service/src/department-receipts.test.ts",
      "packages/venue-service/src/holidays-routes.test.ts",
      "packages/venue-service/src/holidays.test.ts",
      "packages/venue-service/src/kitchen-screens.test.ts",
      "packages/venue-service/src/opening-hours-calendar.test.ts",
      "packages/venue-service/src/order-kitchen-notes.test.ts",
      "packages/venue-service/src/routing-store.test.ts",
      "packages/venue-service/src/station-times.test.ts",
      "packages/workforce/src/hours-ui/attendance-questions.test.ts",
    ]);
    for (const [path, keep] of Object.entries(KEEPS_NON_ENGLISH)) {
      expect(keep.reason, path).toMatch(/^[^\n]{10,}$/);
      expect(Number.isInteger(keep.findings) && keep.findings >= 1, path).toBe(true);
    }
  });

  it("keeps the still-to-clean list sorted and free of duplicates", () => {
    expect(STILL_TO_CLEAN).toEqual([...new Set(STILL_TO_CLEAN)].sort());
  });

  it("names only tracked, scanned text files, and no file on both lists", () => {
    const unscanned = [...STILL_TO_CLEAN, ...Object.keys(KEEPS_NON_ENGLISH)].filter(
      (p) => !SCANNED.has(p),
    );
    expect(unscanned).toEqual([]);
    expect(STILL_TO_CLEAN.filter((p) => p in KEEPS_NON_ENGLISH)).toEqual([]);
  });

  it("holds the still-to-clean list at its pinned count", () => {
    expect(
      STILL_TO_CLEAN.length,
      "STILL_TO_CLEAN_COUNT must equal the list's length. After deleting cleaned entries, lower it " +
        "to match. Do not add a file to the list: clean the file instead. An addition only passes by " +
        "raising the count, which the diff shows.",
    ).toBe(STILL_TO_CLEAN_COUNT);
  });
});

describe("each module's vocabulary declaration", () => {
  it("is non-empty, guard-shaped and free of duplicates", () => {
    // The tokeniser emits lowercase unaccented a–z runs; a declared term of any other shape can
    // never match and would be dead weight. An empty declaration is a mistake, not a module with
    // nothing to say (a module with nothing to say omits the seat).
    expect(OWNERS.length).toBeGreaterThan(0);
    for (const owner of OWNERS) {
      expect(owner.terms.length, owner.module).toBeGreaterThan(0);
      for (const term of owner.terms) expect(term, owner.module).toMatch(/^[a-z]+$/);
      expect(new Set(owner.terms).size, owner.module).toBe(owner.terms.length);
    }
  });

  it("has one declaring home per word: the base list re-absorbs no module's term", () => {
    // Two MODULES may share a word (a second fiscal regime will also say `huella`); the base list
    // may not — that is what stops the central list quietly growing back.
    const clashes = OWNERS.flatMap((o) =>
      o.terms.filter((t) => SPANISH_WORDS.has(t)).map((t) => `${t} (owned by ${o.module})`),
    );
    expect(clashes).toEqual([]);
  });

  it("every owner has a vacuous-pass anchor", () => {
    expect(Object.keys(ANCHORS).sort()).toEqual(OWNERS.map((o) => o.module).sort());
  });

  it.each(OWNERS.map((o) => [o.module, o] as const))(
    "%s: fires on its owner's own source, so the declaration is not decorative",
    (module, owner) => {
      // The declaration matches vocabulary that occurs in the owner's REAL source, and the owner is
      // excluded by SCOPE, not by a list too weak to fire on it. The declaration file is excluded:
      // every declared term is a literal there.
      const files = TRACKED.filter(
        (f) =>
          f.startsWith(`packages/${owner.packageDir}/src/`) &&
          f.endsWith(".ts") &&
          !f.endsWith("/vocabulary.ts"),
      );
      expect(files.length).toBeGreaterThan(0);
      const own = new Set(owner.terms);
      const fired = new Set(
        files.flatMap((f) => findSpanish(readText(join(repoRoot, f))!, own)).map((v) => v.word),
      );
      expect([...fired]).toEqual(expect.arrayContaining([...ANCHORS[module]!]));
    },
  );
});

describe("findSpanish", () => {
  const located = (source: string): string[] =>
    findSpanish(source, FIXTURE).map((v) => `${v.line}: ${v.word}`);

  it("flags a Spanish identifier", () => {
    const found = findSpanish("const ultimaHuella = head.lastHash;", FIXTURE);
    expect(found.map((v) => v.word)).toEqual(["huella"]);
  });

  it("flags a Spanish table name inside a string literal", () => {
    // No ESLint selector can see into this string, and this is the mistake that reaches a migration
    // and then a database.
    const found = findSpanish(
      'export const records = pgTable("registros_facturacion", {});',
      FIXTURE,
    );
    expect(found.map((v) => v.word)).toEqual(["registros", "facturacion"]);
  });

  it("flags a Spanish column name inside an object key", () => {
    const found = findSpanish('  numeroInstalacion: text("numero_instalacion"),', FIXTURE);
    expect(found.map((v) => v.word)).toEqual(["numero", "instalacion", "numero", "instalacion"]);
  });

  it("flags accented forms as well as unaccented", () => {
    // Both spellings occur in the sources — the XSDs are accented, the column names are not.
    expect(findSpanish("const anulación = 1;", FIXTURE).map((v) => v.word)).toEqual(["anulacion"]);
    expect(findSpanish("const anulacion = 1;", FIXTURE).map((v) => v.word)).toEqual(["anulacion"]);
    expect(findSpanish("const envío = 1;", FIXTURE).map((v) => v.word)).toEqual(["envio"]);
  });

  it("reports the line number", () => {
    const found = findSpanish("const ok = 1;\nconst cadena = 2;\n", FIXTURE);
    expect(found).toEqual([{ line: 2, word: "cadena", text: "const cadena = 2;" }]);
  });

  it("does not flag English words that contain a Spanish word", () => {
    // `series` contains `serie`; `imported` contains `importe`; `delta` contains `alta`.
    expect(
      findSpanish(
        "import { invoiceSeries } from './series.js';\n" +
          "const importedRows = delta.filter((r) => r.renumbered);\n",
        FIXTURE,
      ),
    ).toEqual([]);
  });

  it("does not flag words shared by both languages", () => {
    // total, base, local, error, real: identical in Spanish and English. On the ASSEMBLED set:
    // no module declares one of these, which is a different claim from the tokeniser skipping them.
    expect(findSpanish("const { total, base, locale, error } = row;", FORBIDDEN)).toEqual([]);
  });

  it("does not flag NIF", () => {
    // taxpayer.nif is a legal identifier and an acronym, not vocabulary. On the ASSEMBLED set: the
    // claim is that no module declares `nif`.
    expect(findSpanish('nif: text("nif").notNull(),', FORBIDDEN)).toEqual([]);
  });

  it("flags bare Spanish prose in a line comment", () => {
    // Generic code describes regime-neutral operations, so its comments must be English too.
    expect(findSpanish("// the cadena head is per node", FIXTURE).map((v) => v.word)).toEqual([
      "cadena",
    ]);
  });

  it("flags bare Spanish prose in a block comment", () => {
    expect(
      findSpanish("/*\n * mirrors the huella chain shape\n */", FIXTURE).map((v) => v.word),
    ).toEqual(["huella"]);
  });

  it("exempts a Spanish term quoted in guillemets in a comment", () => {
    // «…» is a verbatim regulatory quote — the source's own words.
    expect(findSpanish("// AEAT: «se conserva la cadena original»", FIXTURE)).toEqual([]);
  });

  it("exempts a Spanish term in a backtick citation in a comment", () => {
    // A backticked term cites a specific identifier, wire field or owned term.
    expect(findSpanish("// the `cadena` row is owned by the fiscal module", FIXTURE)).toEqual([]);
  });

  it("exempts a multi-line guillemet quote spanning a block comment", () => {
    // A quote that wraps across lines, so quotation blanking runs on the whole source before the
    // line split.
    expect(findSpanish("/*\n * AEAT: «la cadena\n * y su huella»\n */", FIXTURE)).toEqual([]);
  });

  it("still flags a Spanish table name in a sql template literal in code", () => {
    // The backtick exemption is COMMENT-ONLY. In code a backtick opens a TEMPLATE LITERAL, and a
    // Spanish table name in `sql`…`` is the case the guard exists to catch.
    expect(
      findSpanish("await db.execute(sql`select from registros_facturacion`);", FIXTURE).map(
        (v) => v.word,
      ),
    ).toEqual(["registros", "facturacion"]);
  });

  it("still flags code on a line that also carries a comment", () => {
    const found = findSpanish("const cadena = 1; // the chain head", FIXTURE);
    expect(found.map((v) => v.word)).toEqual(["cadena"]);
  });

  it("flags Spanish in BOTH the code and the comment on one line", () => {
    // Comment prose is scanned, so a line's code hit and its comment hit are both reported.
    expect(findSpanish("const mesa = 1; // the mesa number", FIXTURE).map((v) => v.word)).toEqual([
      "mesa",
      "mesa",
    ]);
  });

  it("does not read a glob path in a line comment as a block comment's opener", () => {
    const source = [
      "// reads drizzle/meta/*_snapshot.json",
      "const query = sql`select from registros_facturacion`;",
      "/* a real block comment */",
    ].join("\n");
    expect(located(source)).toEqual(["2: registros", "2: facturacion"]);
  });

  it("keeps a cited word cited when a glob path in a line comment precedes it", () => {
    const source = [
      "// reads drizzle/meta/*_snapshot.json",
      'const tick = "`";',
      "// the `cadena` row is owned by the fiscal module",
      "/* a real block comment */",
    ].join("\n");
    expect(findSpanish(source, FIXTURE)).toEqual([]);
  });

  it("does not read a comment opener inside a string as a comment", () => {
    const blockOpener = [
      'const opener = "/*";',
      "const query = sql`select from registros`;",
      'const closer = "*/";',
    ].join("\n");
    expect(located(blockOpener)).toEqual(["2: registros"]);
    const lineOpener = "const path = 'a//b'; const query = sql`select from registros`;";
    expect(findSpanish(lineOpener, FIXTURE).map((v) => v.word)).toEqual(["registros"]);
  });

  it("does not read a comment opener inside a template literal as a comment", () => {
    expect(findSpanish("const path = `a//b`; // the `cadena` row", FIXTURE)).toEqual([]);
    const nested = "const query = `${'/*'}`; const later = sql`select from registros`; // */";
    expect(findSpanish(nested, FIXTURE).map((v) => v.word)).toEqual(["registros"]);
    // The template resumes after its `${…}`, so the `//` inside it is still not a comment.
    expect(findSpanish("const path = `${root}//x`; // the `cadena` row", FIXTURE)).toEqual([]);
  });

  it("does not read a comment opener inside a regular expression as a comment", () => {
    const source = [
      "const opener = /[/*]/;",
      "const query = sql`select from registros`;",
      "/* a real block comment */",
    ].join("\n");
    expect(located(source)).toEqual(["2: registros"]);
    // A `/` inside a character class does not end the expression.
    expect(findSpanish("const tick = /[/`]/;\n// the `cadena` row", FIXTURE)).toEqual([]);
    // After a keyword such as `return`, a `/` opens an expression rather than dividing.
    expect(findSpanish("return /`/;\n// the `cadena` row", FIXTURE)).toEqual([]);
    expect(findSpanish("return\u00a0/`/;\n// the `cadena` row", FIXTURE)).toEqual([]);
  });

  it("does not end a string or template at an escaped quote or backtick", () => {
    expect(findSpanish('const s = "say \\"`\\""; // the `cadena` row', FIXTURE)).toEqual([]);
    expect(findSpanish("const t = `a\\`b // c`; // the `cadena` row", FIXTURE)).toEqual([]);
  });

  it("does not end a template's `${…}` part at a brace nested inside it", () => {
    const nested = "const t = `${ { a: 1 }.a // the `cadena` field\n}`;";
    expect(findSpanish(nested, FIXTURE)).toEqual([]);
  });

  it("ends an unterminated string at its line and an unterminated comment or template at the end", () => {
    expect(findSpanish('const s = "unclosed\n// the `cadena` row', FIXTURE)).toEqual([]);
    expect(findSpanish("/* the `cadena` row", FIXTURE)).toEqual([]);
    expect(findSpanish("const t = `the cadena", FIXTURE).map((v) => v.word)).toEqual(["cadena"]);
  });

  it("reads a slash after a value as division, not as a regular expression", () => {
    expect(findSpanish("const half = total / 2; // the `cadena` row", FIXTURE)).toEqual([]);
    expect(findSpanish("const half = count(ok) / 2; // the `cadena` row", FIXTURE)).toEqual([]);
    expect(findSpanish("const half = list[0] / 2; // the `cadena` row", FIXTURE)).toEqual([]);
    expect(findSpanish("const o = { if: (a) / 2 }; // the `cadena` row", FIXTURE)).toEqual([]);
    expect(
      findSpanish("const v = obj.value\nreturn /`/.test(s); // the `cadena` row", FIXTURE),
    ).toEqual([]);
    for (const literal of ['"4"', "`4`", "/4/"]) {
      const source = `const half = ${literal} / 2; // the \`cadena\` row`;
      expect(findSpanish(source, FIXTURE), literal).toEqual([]);
    }
    expect(findSpanish("const cafè = 1;\ncafè / 2; // the `cadena` row", FIXTURE)).toEqual([]);
  });

  it.each(["if", "while", "for", "with"])(
    "opens a regular expression after the parenthesised head of `%s`",
    (head) => {
      const backtick = [
        `${head} (ok) /\`/.test(value);`,
        "const path = `https://${sql`registros`}`;",
      ].join("\n");
      expect(located(backtick)).toEqual(["2: registros"]);
      const opener = [`${head} (check(ok)) /\\/*/.test(value);`, "const q = sql`registros`;"];
      expect(located(opener.join("\n"))).toEqual(["2: registros"]);
    },
  );

  it("opens a regular expression after a closing brace", () => {
    const source = ["if (ok) {}", "/`/.test(value);", "const path = `https://${sql`registros`}`;"];
    expect(located(source.join("\n"))).toEqual(["3: registros"]);
  });

  it.each(["const m = [...await /`/.exec(s)];", "f(...typeof /`/);"])(
    "opens a regular expression after a keyword that follows a spread: %s",
    (spread) => {
      const source = [spread, "const path = `https://${sql`registros`}`;"];
      expect(located(source.join("\n"))).toEqual(["2: registros"]);
    },
  );

  it("opens a regular expression at the start of a template's `${…}` part", () => {
    const opener = ['const s = String.raw`${/\\/*/.source}` + "`";', "const q = sql`registros`;"];
    expect(located(opener.join("\n"))).toEqual(["2: registros"]);
    const backtick = [
      "function f() {",
      "  const s = String.raw`${/`/.source}`;",
      "}",
      "const path = `https://${sql`registros`}`;",
    ];
    expect(located(backtick.join("\n"))).toEqual(["4: registros"]);
  });

  it.each(["value!", "value++", "value--", "obj.return", "obj?.return", "x.in"])(
    "reads a slash after `%s` as division",
    (value) => {
      expect(findSpanish(`const half = ${value} / 2; // the \`cadena\` row`, FIXTURE)).toEqual([]);
    },
  );

  it("opens a regular expression after a prefix `!` or `+`", () => {
    expect(findSpanish("!/`/.test(s); // the `cadena` row", FIXTURE)).toEqual([]);
    expect(findSpanish("return!/`/.test(s); // the `cadena` row", FIXTURE)).toEqual([]);
    expect(findSpanish("value\n!/`/.test(s); // the `cadena` row", FIXTURE)).toEqual([]);
    expect(findSpanish("const n = 1 + /`/.source.length; // the `cadena` row", FIXTURE)).toEqual(
      [],
    );
  });

  it.each([
    ["CR", "\r"],
    ["U+2028", "\u2028"],
    ["U+2029", "\u2029"],
  ])("ends a line comment and a regular expression at line terminator %s", (_name, terminator) => {
    expect(located(`// note${terminator}const q = sql\`registros\`;`)).toEqual(["1: registros"]);
    expect(findSpanish(`const r = /abc${terminator}// the \`cadena\` row`, FIXTURE)).toEqual([]);
  });

  it("ends a string at a carriage return, but not at U+2028, and continues it after an escaped CRLF", () => {
    expect(findSpanish('const s = "unclosed\r// the `cadena` row', FIXTURE)).toEqual([]);
    expect(findSpanish('const s = "a\u2028`"; // the `cadena` row', FIXTURE)).toEqual([]);
    expect(findSpanish('const s = "a\\\r\n`"; // the `cadena` row', FIXTURE)).toEqual([]);
  });

  it("reports an uncited word at its own line after a glob path in a line comment", () => {
    const source = [
      "// drizzle/meta/*_snapshot.json",
      'const tick = "`";',
      "const count = 1;",
      "// the cadena head is per node",
      "// owned by `registros`",
      "/* a real block comment */",
    ].join("\n");
    expect(located(source)).toEqual(["4: cadena"]);
  });

  it("scans with exactly the set it is handed — the base list alone knows no fiscal term", () => {
    // The parameter is required, with no default, so a caller can never silently narrow to the
    // base list: here the narrowing is deliberate. `mesa` is base vocabulary, `huella` fiscal's.
    expect(
      findSpanish("const mesa = 1; const huella = 2;", SPANISH_WORDS).map((v) => v.word),
    ).toEqual(["mesa"]);
    expect(findSpanish("const mesa = 1; const huella = 2;", FORBIDDEN).map((v) => v.word)).toEqual([
      "mesa",
      "huella",
    ]);
  });

  it("flags a labour term, so packages/workforce (English, under workforce-es) is guarded", () => {
    expect(
      findSpanish("const empleado = 1; const fichaje = 2;", FORBIDDEN).map((v) => v.word),
    ).toEqual(["empleado", "fichaje"]);
  });

  it("permits the operation_description column named in the naming contract", () => {
    // Passes on its own merits rather than through an exception list: the column was renamed out of
    // Spanish, so it tokenises to `operation` and `description` and there is nothing to forgive.
    expect(findSpanish('operationDescription: text("operation_description"),', FIXTURE)).toEqual(
      [],
    );
    // And the Spanish form it replaced is still caught, which stops the rename being reverted.
    expect(
      findSpanish('descriptionOperacion: text("description_operacion"),', FIXTURE).map(
        (v) => v.word,
      ),
    ).toEqual(["operacion", "operacion"]);
    expect(
      findSpanish('tipoOperacion: text("tipo_operacion"),', FIXTURE).map((v) => v.word),
    ).toEqual(["tipo", "operacion", "tipo", "operacion"]);
  });
});

describe("findAccented", () => {
  it.each([
    "á",
    "é",
    "í",
    "ó",
    "ú",
    "ñ",
    "Á",
    "É",
    "Í",
    "Ó",
    "Ú",
    "Ñ",
    "¿",
    "¡",
    "à",
    "è",
    "ò",
    "ç",
    "À",
    "È",
    "Ò",
    "Ç",
    "ü",
    "Ü",
  ])("flags %s", (letter) => {
    expect(findAccented(`const label = "x${letter}y";`).map((v) => v.word)).toEqual([letter]);
  });

  it("reports each line once, with its number and text", () => {
    expect(findAccented('const ok = 1;\nconst s = "Café niño";\n')).toEqual([
      { line: 2, word: "é", text: 'const s = "Café niño";' },
    ]);
  });

  it("flags a decomposed accent as well as a composed one", () => {
    expect(findAccented('const s = "Café";').map((v) => v.word)).toEqual(["é"]);
  });

  it("does not flag plain ASCII or letters outside the set", () => {
    expect(findAccented("const s = 'naïve façade'.length; // ø ß → ê")).toEqual([
      expect.objectContaining({ word: "ç" }),
    ]);
    expect(findAccented("const s = 'naive facade'; // o s -> e")).toEqual([]);
  });

  it("flags accented prose in a comment", () => {
    expect(findAccented("// the año is fixed").map((v) => v.line)).toEqual([1]);
  });

  it("exempts a guillemet quote and a backtick citation in a comment", () => {
    expect(findAccented("// AEAT: «Facturación»\n// the `año` field")).toEqual([]);
  });

  it("still flags an accented letter in a template literal in code", () => {
    expect(findAccented("const q = sql`select año`;").map((v) => v.word)).toEqual(["ñ"]);
  });
});

describe("per-file English rules", () => {
  it("explains a finding in an unlisted file", () => {
    const path = "packages/example/src/main.ts";
    const problems = englishFileProblems(path, "// Heading\nconst mesa = 1;", FORBIDDEN, false);
    expect(problems).toContain(`${path}:2: mesa — const mesa = 1;`);
    expect(problems.join("\n")).toContain("Use English");
  });

  it.each([
    ["const mesa = 1; const mesas = 2;", 2],
    ["const table = 1;", 0],
  ])("refuses a kept file with %s (%i findings)", (source, count) => {
    const path = "apps/dashboard/src/screens/alerts-screen.a11y.test.ts";
    expect(englishFileProblems(path, source, FORBIDDEN, false).join("\n")).toContain(
      `${path}: expected 1 finding(s), found ${count}`,
    );
  });

  it("asks for both list changes after cleaning a still-listed file", () => {
    const path = "apps/example/src/sample.test.ts";
    const problems = englishFileProblems(path, "const table = 1;", FORBIDDEN, true).join("\n");
    expect(problems).toContain(path);
    expect(problems).toContain("scripts/english-only-still-to-clean.ts");
    expect(problems).toContain("STILL_TO_CLEAN_COUNT");
  });
});

describe.each([...SCANNED])("%s", (path, source) => {
  const keep = KEEPS_NON_ENGLISH[path];
  const stillToClean = STILL_LISTED.has(path);
  const name = keep
    ? "holds exactly its kept number of findings"
    : stillToClean
      ? "still holds non-English text, so it stays listed"
      : "uses English only";
  it(name, () => {
    expect(englishFileProblems(path, source, FORBIDDEN, stillToClean)).toEqual([]);
  });
});
