import {
  VENUE_SETTINGS,
  BUSINESS_DAY_SETTINGS,
  RECOVERY_PACK_SETTINGS,
  EQUIPMENT_NOT_NEEDED,
  VENUE_PRINTERS,
  DEPARTMENT_PRINTERS,
} from "@waitron/db";
import { CARD_PROVIDERS, STAYING_PAYMENT_PROVIDER } from "./card-providers.js";
import { CREDENTIALS_BOX_TRANSFER } from "@waitron/credentials";
import { MEDIA_MODULE } from "@waitron/media";
import { CREDENTIALS_BACKUP_VERIFICATION } from "./credentials-backup-verification.js";
import { CORE_BACKUP_VERIFICATION } from "./core-backup-verification.js";
import { NODE_BACKUP_VERIFICATION } from "./node-backup-verification.js";
import {
  ADJUSTMENTS_BACKUP_VERIFICATION,
  ADJUSTMENTS_CHANGE_SOURCES,
  ADJUSTMENTS_CONFIGURATION_TRANSFER,
  ADJUSTMENTS_PERMISSIONS,
  ADJUSTMENTS_PERSONAL_DATA,
  ADJUSTMENTS_PROVISIONING,
  ADJUSTMENTS_ROUTES,
  ADJUSTMENTS_SETTINGS,
  ADJUSTMENT_REASON_TRANSLATIONS,
} from "@waitron/adjustments";
import { NODE_CLASSIFICATION } from "@waitron/node-db";
import {
  MENU_BACKUP_VERIFICATION,
  MENU_BOX_TRANSFER,
  MENU_CHANGE_SOURCES,
  MENU_CONFIGURATION_TRANSFER,
  MENU_PROVISIONING,
  MENU_PERSONAL_DATA,
  MENU_SETTINGS,
} from "@waitron/menu";
import {
  CORE_ALERTS,
  CORE_BOX_TRANSFER,
  CORE_CLASSIFICATION,
  CORE_CONFIGURATION_TRANSFER,
  CORE_CHANGE_SOURCES,
} from "@waitron/db";
import { FISCAL_NONE_SLOT, FISCAL_NONE_BACKUP_VERIFICATION } from "@waitron/fiscal-none";
import {
  FISCAL_ALERTS,
  FISCAL_CLASSIFICATION,
  FISCAL_START_AGAIN_DELETABLE,
  FISCAL_PROVISIONING,
  FISCAL_OPERATIONS,
  FISCAL_RESTORE,
  FISCAL_HOUR_BACKUP_STATE,
  FISCAL_BACKUP_VERIFICATION,
  VERIFACTU_HANDOVER,
  FISCAL_ROUTES,
  FISCAL_PERMISSIONS,
  FISCAL_SLOT,
  FISCAL_VOCABULARY,
  FISCAL_STAFF_NOTICES,
} from "@waitron/fiscal-verifactu";
import {
  bookingGuests,
  BOOKINGS_CLASSIFICATION,
  BOOKINGS_CONFIGURATION_TRANSFER,
  BOOKINGS_CUSTOMERS,
  BOOKINGS_BACKUP_VERIFICATION,
  BOOKINGS_CHANGE_SOURCES,
  BOOKINGS_FLOOR_ANNOTATIONS,
  BOOKINGS_GUEST_SAVES,
  BOOKINGS_PAYMENTS,
  BOOKINGS_TABLE_REMOVAL,
  BOOKINGS_PERMISSIONS,
  BOOKINGS_PERSONAL_DATA,
  BOOKINGS_ROUTES,
  BOOKINGS_SEARCH_SOURCE,
  ONLINE_BOOKING_PAUSE,
  ONLINE_BOOKING_SETTINGS,
} from "@waitron/bookings";
import { HANDOVER_BACKUP_VERIFICATION, HANDOVER_PERSONAL_DATA } from "@waitron/handover";
import {
  IDENTITY_BACKUP_VERIFICATION,
  IDENTITY_BOX_TRANSFER,
  IDENTITY_CONFIGURATION_TRANSFER,
  IDENTITY_CHANGE_SOURCES,
  IDENTITY_PERSONAL_DATA,
} from "@waitron/identity";
import { validateThemeConfiguration } from "@waitron/layouts";
import {
  combineBackupVerification,
  type ModuleConfigurationTransfer,
  type WaitronModule,
} from "@waitron/module";
import {
  PAYMENTS_PROVISIONING,
  PAYMENTS_SETTINGS,
  PAYMENTS_PERMISSIONS,
  PAYMENTS_ALERTS,
  PAYMENTS_CLASSIFICATION,
  paymentsBackupVerification,
  paymentsBoxTransfer,
  PAYMENTS_CHANGE_SOURCES,
  PAYMENTS_HANDOVER,
  PAYMENTS_PERSONAL_DATA,
  SCHEDULER_BACKUP_VERIFICATION,
} from "@waitron/payments";
import {
  STAFFING_BACKUP_VERIFICATION,
  STAFFING_CHANGE_SOURCES,
  STAFFING_CONFIGURATION_TRANSFER,
  STAFFING_PERMISSIONS,
  STAFFING_PERSONAL_DATA,
  STAFFING_ROUTES,
  describeShifts,
} from "@waitron/staffing";
import {
  WORKFORCE_BACKUP_VERIFICATION,
  WORKFORCE_BOX_TRANSFER,
  WORKFORCE_CLASSIFICATION,
  WORKFORCE_CONFIGURATION_TRANSFER,
  WORKFORCE_CHANGE_SOURCES,
  WORKFORCE_HANDOVER,
  WORKFORCE_PERMISSIONS,
  WORKFORCE_ROUTES,
  WORKFORCE_SETTINGS,
  WORKFORCE_PERSONAL_DATA,
} from "@waitron/workforce";
import {
  GUEST_MAIL_SETTINGS,
  COLLECTION_SETTINGS,
  COLLECTION_PAUSE,
  VENUE_SERVICE,
  VENUE_SERVICE_HANDOVER,
  VENUE_SERVICE_ALERTS,
  VENUE_SERVICE_BACKUP_VERIFICATION,
  VENUE_SERVICE_CHANGE_SOURCES,
  VENUE_SERVICE_BOX_TRANSFER,
  VENUE_SERVICE_CONFIGURATION_TRANSFER,
  VENUE_SERVICE_PERMISSIONS,
  VENUE_SERVICE_PERSONAL_DATA,
  VENUE_SERVICE_PROVISIONING,
  VENUE_SERVICE_ROUTES,
} from "@waitron/venue-service";
import { WORKFORCE_ES_RECORD_EXPORT, WORKFORCE_ES_VOCABULARY } from "@waitron/workforce-es";

type TransferValidate = NonNullable<
  Extract<ModuleConfigurationTransfer, { kind: "tables" }>["validate"]
>;

// The custom_themes rows' check lives in @waitron/layouts, which packages/db does not depend on,
// so it joins the core module's check here.
const validateCore: TransferValidate = CORE_CONFIGURATION_TRANSFER.validate;

const CORE_TRANSFER: ModuleConfigurationTransfer = {
  ...CORE_CONFIGURATION_TRANSFER,
  validate: (tables, bundle) => {
    validateCore(tables, bundle);
    validateThemeConfiguration(tables);
  },
};

/**
 * Every Waitron module, in composition order. The one place that names every module package: the
 * server, the provisioning CLI and the root guards all read this list. What
 * `scripts/module-seams.test.ts` enforces is narrower than "nothing else imports a module package":
 * the boundary is the swappable fiscal REGIME (`@waitron/fiscal-verifactu`, `@waitron/verifactu`),
 * which nothing under `packages/provisioning/src` may import (its `bin.ts` is the CLI's composition
 * root and imports this list instead) and which no file under `apps/server/src` may import. Test
 * files and `testing/` directories are outside the guard.
 * `@waitron/identity` and `@waitron/layouts` are ordinary dependencies of the packages that use them,
 * not slots, and the guard says nothing about them.
 *
 * Each `migrations` object carries the exact `{ name, table, from }`, and `database` where set, from
 * `packages/migrations/migrations.manifest.json`; `composition.test.ts` pins the two byte-for-byte
 * while both exist. A module with a set of its own names in `requires` every other set whose table
 * its SQL `REFERENCES`, puts a trigger `ON`, names inside a trigger body, or writes at top level; a
 * module whose tables live in another module's set (`tablesIn`) has no SQL of its own. Two modules
 * fill the `fiscal` slot — `fiscal-verifactu` and the no-regime `fiscal-none` — so exactly one is
 * enabled per deployment (`fiscalSlot`); provisioning selects it from the venue's territory.
 */
export const ALL_MODULES: readonly WaitronModule[] = [
  {
    name: "core",
    version: "0.0.0",
    tier: "mandatory",
    migrations: { name: "core", table: "__drizzle_migrations_db", from: "../db/drizzle" },
    alerts: CORE_ALERTS,
    classification: CORE_CLASSIFICATION,
    changes: CORE_CHANGE_SOURCES,
    configurationTransfer: CORE_TRANSFER,
    boxTransfer: CORE_BOX_TRANSFER,
    settings: [
      VENUE_SETTINGS,
      BUSINESS_DAY_SETTINGS,
      RECOVERY_PACK_SETTINGS,
      EQUIPMENT_NOT_NEEDED,
      VENUE_PRINTERS,
      DEPARTMENT_PRINTERS,
    ],
    backup: { verification: CORE_BACKUP_VERIFICATION },
    // An unfinished setup's master key is thrown away with it; the setup that follows makes a new one.
    startAgainDeletable: ["master_keys"],
  },
  {
    name: "node",
    version: "0.0.0",
    tier: "mandatory",
    migrations: {
      name: "node",
      table: "__drizzle_migrations_node",
      from: "../node-db/drizzle",
      database: "node",
    },
    classification: NODE_CLASSIFICATION,
    backup: { verification: NODE_BACKUP_VERIFICATION },
    configurationTransfer: { kind: "none" },
  },
  {
    name: "handover",
    version: "0.0.0",
    tier: "mandatory",
    requires: { core: "*" },
    tablesIn: "core",
    backup: { verification: HANDOVER_BACKUP_VERIFICATION },
    personalData: HANDOVER_PERSONAL_DATA,
    configurationTransfer: { kind: "none" },
  },
  {
    name: "menu",
    version: "0.0.0",
    tier: "mandatory",
    requires: { core: "*" },
    tablesIn: "core",
    backup: { verification: MENU_BACKUP_VERIFICATION },
    changes: MENU_CHANGE_SOURCES,
    configurationTransfer: MENU_CONFIGURATION_TRANSFER,
    boxTransfer: MENU_BOX_TRANSFER,
    provisioning: MENU_PROVISIONING,
    personalData: MENU_PERSONAL_DATA,
    settings: [MENU_SETTINGS],
  },
  {
    name: "venue-service",
    version: "0.0.0",
    tier: "mandatory",
    requires: { core: "*", modules: { menu: "*" } },
    tablesIn: "core",
    backup: { verification: VENUE_SERVICE_BACKUP_VERIFICATION },
    changes: VENUE_SERVICE_CHANGE_SOURCES,
    settings: [COLLECTION_SETTINGS, COLLECTION_PAUSE, GUEST_MAIL_SETTINGS],
    venueService: VENUE_SERVICE,
    handover: VENUE_SERVICE_HANDOVER,
    configurationTransfer: VENUE_SERVICE_CONFIGURATION_TRANSFER,
    boxTransfer: VENUE_SERVICE_BOX_TRANSFER,
    provisioning: VENUE_SERVICE_PROVISIONING,
    routes: VENUE_SERVICE_ROUTES,
    permissions: VENUE_SERVICE_PERMISSIONS,
    personalData: VENUE_SERVICE_PERSONAL_DATA,
    alerts: VENUE_SERVICE_ALERTS,
  },
  MEDIA_MODULE,
  {
    name: "identity",
    version: "0.0.0",
    tier: "mandatory",
    requires: { core: "*" },
    tablesIn: "core",
    backup: { verification: IDENTITY_BACKUP_VERIFICATION },
    changes: IDENTITY_CHANGE_SOURCES,
    configurationTransfer: IDENTITY_CONFIGURATION_TRANSFER,
    boxTransfer: IDENTITY_BOX_TRANSFER,
    personalData: IDENTITY_PERSONAL_DATA,
  },
  {
    name: "workforce",
    version: "0.0.0",
    tier: "mandatory",
    requires: { core: "*", modules: { identity: "*" } },
    migrations: {
      name: "workforce",
      table: "__drizzle_migrations_workforce",
      from: "../workforce/drizzle",
    },
    backup: { verification: WORKFORCE_BACKUP_VERIFICATION },
    classification: WORKFORCE_CLASSIFICATION,
    changes: WORKFORCE_CHANGE_SOURCES,
    permissions: WORKFORCE_PERMISSIONS,
    routes: WORKFORCE_ROUTES,
    settings: [WORKFORCE_SETTINGS],
    configurationTransfer: WORKFORCE_CONFIGURATION_TRANSFER,
    boxTransfer: WORKFORCE_BOX_TRANSFER,
    personalData: WORKFORCE_PERSONAL_DATA,
    handover: WORKFORCE_HANDOVER,
  },
  {
    name: "workforce-es",
    version: "0.0.0",
    tier: "toggleable",
    requires: { core: "*" },
    tablesIn: "core",
    configurationTransfer: { kind: "none" },
    backup: {
      verification: {
        version: 1,
        publicEvidenceDigest: null,
        data: { kind: "database_only", tables: [], immutableTables: [], checks: ["data"] },
        secrets: [],
        entries: [],
        effects: [],
        zeroSchema: "absent_tables_and_entries",
        targetOnly: "empty_after_migration",
        async verifyRestoredData() {
          return { status: "passed", checks: [{ code: "data", status: "passed" }] };
        },
      },
    },
    vocabulary: WORKFORCE_ES_VOCABULARY,
    timeRecordExport: WORKFORCE_ES_RECORD_EXPORT,
  },
  {
    name: "payments",
    version: "0.0.0",
    tier: "toggleable",
    requires: { core: "*" },
    migrations: {
      name: "payments",
      table: "__drizzle_migrations_payments",
      from: "../payments/drizzle",
      migrationTriggers: ["payments_guard_update", "payments_no_delete"],
    },
    classification: PAYMENTS_CLASSIFICATION,
    backup: {
      verification: combineBackupVerification(paymentsBackupVerification(CARD_PROVIDERS), [
        SCHEDULER_BACKUP_VERIFICATION,
      ]),
    },
    changes: PAYMENTS_CHANGE_SOURCES,
    configurationTransfer: { kind: "none" },
    boxTransfer: paymentsBoxTransfer(STAYING_PAYMENT_PROVIDER),
    alerts: PAYMENTS_ALERTS,
    handover: PAYMENTS_HANDOVER,
    personalData: PAYMENTS_PERSONAL_DATA,
    settings: [PAYMENTS_SETTINGS],
    provisioning: PAYMENTS_PROVISIONING,
    permissions: PAYMENTS_PERMISSIONS,
  },
  {
    name: "credentials",
    version: "0.0.0",
    tier: "mandatory",
    requires: { core: "*" },
    tablesIn: "core",
    backup: { verification: CREDENTIALS_BACKUP_VERIFICATION },
    configurationTransfer: { kind: "none" },
    boxTransfer: CREDENTIALS_BOX_TRANSFER,
  },
  {
    name: "fiscal-verifactu",
    version: "0.0.0",
    tier: "provision-only",
    requires: { core: "*" },
    migrations: {
      name: "fiscal-verifactu",
      table: "__drizzle_migrations_fiscal",
      from: "../fiscal-verifactu/drizzle",
      migrationTriggers: [
        "verifactu_submissions_guard_update",
        "verifactu_submissions_no_delete",
        "verifactu_identities_guard_update",
        "verifactu_identities_no_delete",
      ],
    },
    classification: FISCAL_CLASSIFICATION,
    startAgainDeletable: FISCAL_START_AGAIN_DELETABLE,
    vocabulary: FISCAL_VOCABULARY,
    provisioning: FISCAL_PROVISIONING,
    operations: FISCAL_OPERATIONS,
    fiscal: FISCAL_SLOT,
    routes: FISCAL_ROUTES,
    permissions: FISCAL_PERMISSIONS,
    backup: {
      restore: FISCAL_RESTORE,
      nonDbState: [FISCAL_HOUR_BACKUP_STATE],
      verification: FISCAL_BACKUP_VERIFICATION,
    },
    handover: VERIFACTU_HANDOVER,
    alerts: FISCAL_ALERTS,
    staffNotices: FISCAL_STAFF_NOTICES,
    configurationTransfer: { kind: "none" },
  },
  {
    name: "fiscal-none",
    version: "0.0.0",
    tier: "provision-only",
    requires: { core: "*" },
    migrations: {
      name: "fiscal-none",
      table: "__drizzle_migrations_fiscal_none",
      from: "../fiscal-none/drizzle",
    },
    fiscal: FISCAL_NONE_SLOT,
    backup: { verification: FISCAL_NONE_BACKUP_VERIFICATION },
    configurationTransfer: { kind: "none" },
  },
  {
    name: "bookings",
    version: "0.0.0",
    tier: "toggleable",
    requires: { core: "*" },
    migrations: {
      name: "bookings",
      table: "__drizzle_migrations_bookings",
      from: "../bookings/drizzle",
    },
    classification: BOOKINGS_CLASSIFICATION,
    settings: [ONLINE_BOOKING_SETTINGS, ONLINE_BOOKING_PAUSE],
    backup: { verification: BOOKINGS_BACKUP_VERIFICATION },
    changes: BOOKINGS_CHANGE_SOURCES,
    routes: BOOKINGS_ROUTES,
    permissions: BOOKINGS_PERMISSIONS,
    floorAnnotations: BOOKINGS_FLOOR_ANNOTATIONS,
    alerts: {
      events: [
        {
          prefix: "booking.no_table",
          area: "bookings",
          permission: "booking.manage",
          screen: "bookings",
        },
      ],
    },
    bookingPayments: BOOKINGS_PAYMENTS,
    bookingGuests,
    bookingGuestSaves: BOOKINGS_GUEST_SAVES,
    customerBookings: BOOKINGS_CUSTOMERS,
    tableRemoval: BOOKINGS_TABLE_REMOVAL,
    personalData: BOOKINGS_PERSONAL_DATA,
    searchSource: BOOKINGS_SEARCH_SOURCE,
    configurationTransfer: BOOKINGS_CONFIGURATION_TRANSFER,
  },
  {
    name: "adjustments",
    settings: [ADJUSTMENTS_SETTINGS],
    version: "0.0.0",
    tier: "mandatory",
    requires: { core: "*" },
    tablesIn: "core",
    backup: { verification: ADJUSTMENTS_BACKUP_VERIFICATION },
    changes: ADJUSTMENTS_CHANGE_SOURCES,
    routes: ADJUSTMENTS_ROUTES,
    contentTranslations: ADJUSTMENT_REASON_TRANSLATIONS,
    permissions: ADJUSTMENTS_PERMISSIONS,
    provisioning: ADJUSTMENTS_PROVISIONING,
    configurationTransfer: ADJUSTMENTS_CONFIGURATION_TRANSFER,
    personalData: ADJUSTMENTS_PERSONAL_DATA,
  },
  {
    name: "staffing",
    version: "0.0.0",
    tier: "mandatory",
    requires: { core: "*", modules: { identity: "*", "venue-service": "*", workforce: "*" } },
    tablesIn: "workforce",
    backup: { verification: STAFFING_BACKUP_VERIFICATION },
    changes: STAFFING_CHANGE_SOURCES,
    routes: STAFFING_ROUTES,
    permissions: STAFFING_PERMISSIONS,
    describeShifts,
    configurationTransfer: STAFFING_CONFIGURATION_TRANSFER,
    personalData: STAFFING_PERSONAL_DATA,
  },
];
