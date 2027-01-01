import { randomUUID } from "node:crypto";
import { builtInRoleForTest, seedPersons } from "@waitron/identity/test/person-rows.js";
import { describe, expect, it } from "vitest";
import { and, eq, isNull, sql } from "drizzle-orm";
import { ALL_MODULES } from "@waitron/composition";
import {
  captureError,
  CORE_BOX_TRANSFER,
  engineErrorMessage,
  printAgents,
  insertMasterKey,
  invoiceSeries,
  saveVenueFields,
  withTransaction,
  type Transaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import {
  enabledModules,
  type ConfigurationTransferTable,
  type WaitronModule,
} from "@waitron/module";
import { noPrinterDelete } from "../test/no-printer-delete.js";
import { configurationBundle } from "../test/configuration-bundle.js";
import { request } from "../test/first-setup-request.js";
import {
  buildConfigurationBundle,
  encodeConfigurationBundleAsync,
  decodeConfigurationBundle,
  exportConfigurationTables,
  importConfigurationTables,
  validateConfigurationBundle,
} from "./configuration-transfer.js";
import { boxBundle, copyVenue } from "./go-live-copy.js";
import { applyVenue } from "./venue-apply.js";
import { planVenue } from "./venue-plan.js";
import { venueFiscalSelection } from "./venue-fiscal.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const modules = enabledModules(ALL_MODULES, venueFiscalSelection(ALL_MODULES, "GB-vat").config);
const now = new Date("2026-10-16T11:40:00Z");
const invalid = (field: string) => ({ code: "setup.request_invalid", params: { field } });

function transfer(tables: readonly ConfigurationTransferTable[]): WaitronModule {
  return {
    ...ALL_MODULES.find((module) => module.name === "fiscal-none")!,
    name: "synthetic-transfer",
    configurationTransfer: { kind: "tables", tables },
  };
}

function seed(db = suite.db) {
  return applyVenue(
    planVenue(
      {
        ...request,
        country: "GB",
        taxId: "123456789",

        fiscalTerritory: "GB-vat",
        timeZone: "Europe/London",
        admin: {
          displayName: "Target owner",
          email: "target@example.test",
          pinHash: "synthetic-target-pin",
          passwordHash: "synthetic-target-password",
        },
      },
      modules,
    ),
    { db, modules },
  );
}

const agents = {
  ...transfer([]),
  boxTransfer: { tables: CORE_BOX_TRANSFER.tables.filter(({ name }) => name === "print_agents") },
};

it("keeps saved tips when the live copy changes the payment providers", async () => {
  const { nodeId: practiceNodeId } = await seed();
  const definition = modules.find(({ name }) => name === "payments")!.settings![0]!;
  const copy = {
    practiceNodeId,
    liveNodeId: randomUUID(),
    sessionId: randomUUID(),
    today: "2026-10-16",
    now,
  };
  const bundle = await suite.db.withReadTransaction((tx) =>
    boxBundle(tx, copy, false, {
      modules: [agents],
      versions: { "synthetic-transfer": 1 },
      documents: [
        {
          definition,
          fields: ["providers"],
          change: (doc, context) => ({ ...doc, providers: { sumup: context.sameTaxpayer } }),
        },
      ],
    }),
  );
  expect(bundle.settings.payments?.doc).toMatchObject({
    tipsEnabled: true,
    providers: { sumup: false },
  });
});

describe("going live", () => {
  const live = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });

  it("keeps the manual print agent active, leaves the revoked one off and disables another box's agent", async () => {
    const { nodeId: practiceNodeId } = await seed();
    const { nodeId: liveNodeId } = await seed(live.db);
    const remoteNodeId = randomUUID();
    await suite.db.insert(printAgents).values([
      { name: "Manual", tokenHash: "manual" },
      { name: "Local", tokenHash: "local", nodeId: practiceNodeId, active: false },
      { name: "Remote", tokenHash: "remote", nodeId: remoteNodeId },
    ]);
    const copy = { practiceNodeId, liveNodeId, sessionId: randomUUID(), today: "2026-10-16", now };
    await withTransaction(live.db, (tx) =>
      copyVenue(suite.db, tx, copy, {
        modules: [agents],
        documents: [],
        versions: { "synthetic-transfer": 1 },
      }),
    );

    const { name, active, nodeId } = printAgents;
    expect(await live.db.select({ name, active, nodeId }).from(printAgents).orderBy(name)).toEqual([
      { name: "Local", active: false, nodeId: liveNodeId },
      { name: "Manual", active: true, nodeId: null },
      { name: "Remote", active: false, nodeId: remoteNodeId },
    ]);
  });
});

it("exports the current business-day cutover without retaining an obsolete setting", async () => {
  const target = await seed();

  await withTransaction(suite.db, (tx) =>
    tx.execute(sql`insert into day_cutover_changes
      ( effective_business_day, day_cutover)
      values ('2026-10-16', '04:30:00')`),
  );
  const bundle = await buildConfigurationBundle(suite.db, target, [], now, {});
  expect(bundle.venue.dayCutover).toBe("04:30:00");
  expect(bundle.venue.invoiceLocales).toEqual(["es-ES"]);
  expect(bundle.sourceOperatorId).toBe("");
});

it("keeps Cloud and stream identities out of configuration exports", async () => {
  const target = await seed();
  await withTransaction(suite.db, (tx) =>
    saveVenueFields(
      tx,
      {
        cloudVenueId: "44444444-4444-4444-8444-444444444444",
        streamId: "55555555-5555-4555-8555-555555555555",
      },
      null,
    ),
  );
  const bundle = await buildConfigurationBundle(suite.db, target, modules, now, {});
  expect(bundle.venue).not.toHaveProperty("cloudVenueId");
  expect(bundle.venue).not.toHaveProperty("streamId");
  expect(bundle.settings).not.toHaveProperty("venue");
});

it("a configuration export carries no master_keys row", async () => {
  const target = await seed();
  const checkValue = "c".repeat(64);
  await withTransaction(suite.db, (tx) =>
    insertMasterKey(tx, {
      name: "2026-10-16 · ABCD",
      checkValue,
      publicKey: new Uint8Array([1, 2, 3]),
      madeAt: now,
      madeBy: null,
    }),
  );
  const bundle = await buildConfigurationBundle(suite.db, target, modules, now, {});
  expect(Object.keys(bundle.tables)).not.toEqual([]);
  expect(bundle.tables).not.toHaveProperty("master_keys");
  expect(JSON.stringify(bundle)).not.toContain(checkValue);
});

it("refuses export while a future cutover change would be lost", async () => {
  const target = await seed();

  await withTransaction(suite.db, (tx) =>
    tx.execute(sql`insert into day_cutover_changes
      ( effective_business_day, day_cutover)
      values ('2026-10-17', '04:30:00')`),
  );
  await expect(buildConfigurationBundle(suite.db, target, [], now, {})).rejects.toMatchObject(
    invalid("businessDayStart"),
  );
  expect(
    (
      await suite.db.execute(
        sql`select day_cutover from day_cutover_changes where effective_business_day > '2000-01-01'`,
      )
    ).rows,
  ).toEqual([{ day_cutover: "04:30:00" }]);
});

it.each(["standard", "full", "corrective", "full_corrective"])(
  "refuses export without an active %s series",
  async (purpose) => {
    const target = await seed();
    await withTransaction(suite.db, (tx) =>
      tx.execute(sql`update invoice_series set retired_at = ${now.toISOString()}
        where purpose = ${purpose}`),
    );
    await expect(buildConfigurationBundle(suite.db, target, [], now, {})).rejects.toMatchObject(
      invalid("venue"),
    );
  },
);

const BASES = {
  seriesCode: request.seriesCode,
  fullSeriesCode: request.fullSeriesCode,
  correctiveSeriesCode: request.correctiveSeriesCode,
  fullCorrectiveSeriesCode: request.fullCorrectiveSeriesCode,
};

const SUFFIX = "-0CNM2";

/** A series seat that adds {@link SUFFIX} to the codes it creates, so its bases drop it. */
const suffixingSeries = {
  bases: async (tx: Transaction, node: { nodeId: string }) =>
    (
      await tx
        .select({ code: invoiceSeries.code, purpose: invoiceSeries.purpose })
        .from(invoiceSeries)
        .where(and(eq(invoiceSeries.nodeId, node.nodeId), isNull(invoiceSeries.retiredAt)))
    ).map(({ code, purpose }) => ({ code: code.slice(0, -SUFFIX.length), purpose })),
  resolve: async () => [],
};

/** The venue's filing module (`fiscal-none`, for GB-vat) owning its series. */
function filingModuleOwningSeries(): WaitronModule[] {
  const filing = venueFiscalSelection(ALL_MODULES, "GB-vat").contribution?.id;
  return modules.map((module) =>
    module.fiscal?.id === filing
      ? {
          ...module,
          provisioning: {
            ...module.provisioning,
            seed: { summary: "", run: async () => "", series: suffixingSeries },
          },
        }
      : module,
  );
}

/** A module that owns series but is not the venue's filing module, answering codes nobody stored. */
function otherSeriesOwner(name: string): WaitronModule {
  return {
    ...transfer([]),
    fiscal: undefined,
    name,
    provisioning: {
      seed: {
        summary: "",
        run: async () => "",
        series: {
          bases: async () =>
            ["standard", "full", "corrective", "full_corrective"].map((purpose) => ({
              code: "NOT-STORED",
              purpose,
            })),
          resolve: async () => [],
        },
      },
    },
  };
}

it("exports the series owner's configured bases, not the box's suffixed live codes", async () => {
  const target = await seed();
  await withTransaction(suite.db, async (tx) => {
    const live = await tx.select().from(invoiceSeries).where(isNull(invoiceSeries.retiredAt));
    await tx.update(invoiceSeries).set({ retiredAt: now }).where(isNull(invoiceSeries.retiredAt));
    await tx
      .insert(invoiceSeries)
      .values(live.map(({ nodeId, code, purpose }) => ({ nodeId, code: code + SUFFIX, purpose })));
  });
  const owned = await buildConfigurationBundle(
    suite.db,
    target,
    filingModuleOwningSeries(),
    now,
    {},
  );
  expect(owned.venue).toMatchObject(BASES);
});

it("exports the stored codes unchanged when no module owns the venue's series", async () => {
  const target = await seed();
  const unowned = await buildConfigurationBundle(suite.db, target, [], now, {});
  expect(unowned.venue).toMatchObject(BASES);
});

it("asks only the venue's filing module for its series bases", async () => {
  const target = await seed();
  const bundle = await buildConfigurationBundle(
    suite.db,
    target,
    [...modules, otherSeriesOwner("other-series-owner")],
    now,
    {},
  );
  expect(bundle.venue).toMatchObject(BASES);
});

it("asks no module without a fiscal seat for the bases when the filing module is absent", async () => {
  const target = await seed();
  const bundle = await buildConfigurationBundle(
    suite.db,
    target,
    [otherSeriesOwner("other-series-owner")],
    now,
    {},
  );
  expect(bundle.venue).toMatchObject(BASES);
});

it("refuses an export when two of the venue's filing modules own its series", async () => {
  const target = await seed();
  const twice = filingModuleOwningSeries();
  const filing = twice.find((module) => module.provisioning?.seed?.series !== undefined)!;
  await expect(
    buildConfigurationBundle(suite.db, target, [...twice, { ...filing, name: "copy" }], now, {}),
  ).rejects.toMatchObject(invalid("venue"));
});

it("refuses an export whose requested node does not belong to the stored venue", async () => {
  const target = await seed();
  await expect(
    buildConfigurationBundle(suite.db, { ...target, nodeId: "absent-node" }, [], now, {}),
  ).rejects.toMatchObject(invalid("venue"));
});

it("refuses a receipt-language list containing a non-string stored value", async () => {
  const target = await seed();
  await withTransaction(suite.db, (tx) =>
    tx.execute(
      sql`update settings set doc = json_set(doc, '$.invoiceLocales', json('[1]')) where module = 'venue'`,
    ),
  );
  await expect(buildConfigurationBundle(suite.db, target, [], now, {})).rejects.toMatchObject({
    code: "settings.invalid",
    params: { module: "venue", field: "invoiceLocales" },
  });
});

it.each(["missing-table", "unknown-column"])(
  "refuses %s before deleting any existing imported table",
  async (change) => {
    await withTransaction(suite.db, async (tx) => {
      await tx.execute(sql`create table zz_transfer_rows (id text primary key, name text)`);
      await tx.execute(sql`insert into zz_transfer_rows values ('retained', 'Keep this')`);
    });
    try {
      const bundle = configurationBundle();
      bundle.modules = { "synthetic-transfer": 1 };
      bundle.tables = {
        zz_transfer_rows: [{ id: randomUUID(), name: "Replacement" }],
        ...(change === "missing-table" ? { zz_missing: [] } : {}),
      };
      if (change === "unknown-column") bundle.tables.zz_transfer_rows![0]!.unknown = "unsafe";
      const module = transfer([
        { name: "zz_transfer_rows" },
        ...(change === "missing-table" ? [{ name: "zz_missing" }] : []),
      ]);
      await expect(
        withTransaction(suite.db, (tx) =>
          importConfigurationTables(tx, bundle, [module], bundle.modules, noPrinterDelete),
        ),
      ).rejects.toMatchObject(
        invalid(change === "missing-table" ? "table:zz_missing" : "table:zz_transfer_rows"),
      );
      expect((await suite.db.execute(sql`select * from zz_transfer_rows`)).rows).toEqual([
        { id: "retained", name: "Keep this" },
      ]);
    } finally {
      await withTransaction(suite.db, (tx) => tx.execute(sql`drop table zz_transfer_rows`));
    }
  },
);

it("imports staff without their source login credentials and preserves the target owner", async () => {
  await seed();
  const administrators = async () => {
    const admins = [];
    for (const person of (await suite.db.execute<{ id: string }>(sql`select * from persons`))
      .rows) {
      if ((await builtInRoleForTest(suite.db, person.id)) === "admin") admins.push(person);
    }
    return admins;
  };
  const ownerBefore = await administrators();
  await withTransaction(suite.db, (tx) =>
    seedPersons(tx, {
      id: "old-target-staff",
      displayName: "Old staff",
      role: "staff",
      status: "active",
      createdAt: now.toISOString(),
    }),
  );
  const bundle = configurationBundle();
  bundle.modules = { "synthetic-transfer": 1 };
  const staff = {
    id: randomUUID(),
    display_name: "Imported staff",
    display_name_folded: "imported staff",
    status: "active",
    created_at: now.toISOString(),
    pin_hash: "synthetic-source-pin",
    password_hash: "synthetic-source-password",
    totp_secret: "synthetic-source-totp",
    email: "staff@example.test",
    email_folded: "staff@example.test",
    email_verified_at: now.toISOString(),
    google_subject: "synthetic-source-google",
    pending_email: "pending@example.test",
  };
  bundle.tables = {
    persons: [
      {
        ...staff,
        id: bundle.sourceOperatorId,
        display_name: "Source operator",
        display_name_folded: "source operator",
        email: "source-owner@example.test",
        email_folded: "source-owner@example.test",
      },
      staff,
    ],
  };
  await withTransaction(suite.db, (tx) =>
    importConfigurationTables(
      tx,
      bundle,
      [transfer([{ name: "persons" }])],
      bundle.modules,
      noPrinterDelete,
    ),
  );
  expect(await administrators()).toEqual(ownerBefore);
  const imported = (
    await suite.db.execute(sql`select id, display_name, pin_hash, password_hash,
    totp_secret, email, email_verified_at, google_subject, pending_email, status
    from persons where id <> ${ownerBefore[0]!.id}`)
  ).rows;
  expect(imported).toEqual([
    {
      id: staff.id,
      display_name: "Imported staff",
      pin_hash: expect.stringMatching(
        /^disabled-import:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      ),
      password_hash: null,
      totp_secret: null,
      email: "staff@example.test",
      email_verified_at: null,
      google_subject: null,
      pending_email: null,
      status: "suspended",
    },
  ]);
});

it("omits the source operator's dependent rows while preserving another person's settings", async () => {
  await seed();
  await withTransaction(suite.db, (tx) =>
    tx.execute(sql`create table zz_transfer_rows (id text primary key, person_id text, name text)`),
  );
  try {
    const bundle = configurationBundle();
    bundle.modules = { "synthetic-transfer": 1 };
    bundle.tables = {
      zz_transfer_rows: [
        { id: randomUUID(), person_id: bundle.sourceOperatorId, name: "Private operator" },
        { id: randomUUID(), person_id: "source-staff", name: "Staff setting" },
      ],
    };
    await withTransaction(suite.db, (tx) =>
      importConfigurationTables(
        tx,
        bundle,
        [transfer([{ name: "zz_transfer_rows" }])],
        bundle.modules,
        noPrinterDelete,
      ),
    );
    expect(
      (await suite.db.execute(sql`select person_id, name from zz_transfer_rows`)).rows,
    ).toEqual([{ person_id: "source-staff", name: "Staff setting" }]);
  } finally {
    await withTransaction(suite.db, (tx) => tx.execute(sql`drop table zz_transfer_rows`));
  }
});

const officePrinter = {
  kind: "a4",
  transport: "ipp",
  paper_width: null,
  resolution: null,
  picks_up_receipts: 0,
  picks_up_payment_slips: 0,
  host: "192.0.2.11",
  port: 631,
  resource_path: "/ipp/print",
  document_format: "application/pdf",
  supported_formats: '["application/pdf"]',
  media: "iso_a4_210x297mm",
  resolution_dpi: 300,
};

/** Imports one printer row, adding each printer the import deletes to `deletes`. */
async function importPrinter(row: Record<string, unknown>, deletes: string[]) {
  const bundle = configurationBundle();
  bundle.modules = { "synthetic-transfer": 1 };
  bundle.tables = { printers: [row] };
  await withTransaction(suite.db, (tx) =>
    importConfigurationTables(tx, bundle, [transfer([{ name: "printers" }])], bundle.modules, {
      deletePrinter: async (_tx, printerId) => deletes.push(printerId),
    }),
  );
}

it.each<[name: string, fields: Record<string, unknown>, active: 0 | 1, deleted: boolean]>([
  ["network", { transport: "network_tcp", host: "192.0.2.10" }, 1, false],
  ["USB", { transport: "usb", local_key: "USB-1" }, 1, false],
  ["Bluetooth", { transport: "bluetooth", local_key: "00:00:5E:00:53:01" }, 1, false],
  ["switched-off network", { transport: "network_tcp", host: "192.0.2.10", active: 0 }, 0, true],
  ["cloud", { transport: "cloud_poll", poll_id: "source-poll" }, 0, true],
  ["demo", { transport: "usb", local_key: "WAITRON-DEMO-PRINTER" }, 0, true],
  ["office", officePrinter, 0, false],
  ["switched-off office", { ...officePrinter, active: 0 }, 0, false],
])(
  "imports a %s printer switched on only if it works here, deleting a receipt printer that does not",
  async (_name, fields, active, deleted) => {
    await seed();
    const id = randomUUID();
    const deletes: string[] = [];
    await importPrinter({ id, name: "Source printer", active: 1, ...fields }, deletes);
    expect(deletes).toEqual(deleted ? [id] : []);
    expect(
      (await suite.db.execute(sql`select kind, name, active, agent_id from printers`)).rows,
    ).toEqual([{ kind: fields.kind ?? "receipt", name: "Source printer", active, agent_id: null }]);
    expect((await suite.db.execute(sql`pragma foreign_key_check`)).rows).toEqual([]);
  },
);

const networkPrinter = { name: "Source printer", transport: "network_tcp", host: "192.0.2.10" };

it("imports a printer whose file leaves out whether it is on as switched on", async () => {
  await seed();
  const id = randomUUID();
  const deletes: string[] = [];
  await importPrinter({ id, ...networkPrinter }, deletes);
  expect(deletes).toEqual([]);
  expect((await suite.db.execute(sql`select id, active from printers`)).rows).toEqual([
    { id, active: 1 },
  ]);
});

it("refuses an altered file with null for whether a printer is on, importing and deleting nothing", async () => {
  await seed();
  const deletes: string[] = [];
  const error = await captureError(() =>
    importPrinter({ id: randomUUID(), ...networkPrinter, active: null }, deletes),
  );
  expect(engineErrorMessage(error)).toBe("NOT NULL constraint failed: printers.active");
  expect(deletes).toEqual([]);
  expect((await suite.db.execute(sql`select id from printers`)).rows).toEqual([]);
});

it("bounds both export and import row counts while permitting the exact maximum", async () => {
  const module = transfer([{ name: "zz_transfer_rows" }]);
  await withTransaction(suite.db, (tx) =>
    tx.execute(sql`create table zz_transfer_rows (id integer primary key)`),
  );
  try {
    await withTransaction(suite.db, (tx) =>
      tx.execute(sql`
      with recursive n(x) as (values(1) union all select x+1 from n where x < 100000)
      insert into zz_transfer_rows select x from n`),
    );
    const exported = await exportConfigurationTables(suite.db, [module]);
    expect(exported.tables.zz_transfer_rows).toHaveLength(100000);
    expect(exported.tables.zz_transfer_rows![0]).toEqual({ id: 1 });
    expect(exported.tables.zz_transfer_rows!.at(-1)).toEqual({ id: 100000 });
    const bundle = configurationBundle();
    bundle.modules = { "synthetic-transfer": 1 };
    bundle.tables = exported.tables;
    expect(() => validateConfigurationBundle(bundle, [module], bundle.modules)).not.toThrow();
    await withTransaction(suite.db, (tx) =>
      tx.execute(sql`insert into zz_transfer_rows values (100001)`),
    );
    await expect(exportConfigurationTables(suite.db, [module])).rejects.toMatchObject(
      invalid("table:zz_transfer_rows"),
    );
    bundle.tables.zz_transfer_rows!.push({ id: 100001 });
    expect(() => validateConfigurationBundle(bundle, [module], bundle.modules)).toThrow(
      expect.objectContaining(invalid("table:zz_transfer_rows")),
    );
  } finally {
    await withTransaction(suite.db, (tx) => tx.execute(sql`drop table zz_transfer_rows`));
  }
});

it("encodes an asynchronously encrypted bundle readable by the existing decoder", async () => {
  const bundle = configurationBundle();
  const encoded = await encodeConfigurationBundleAsync(bundle, "twelve chars");
  expect(decodeConfigurationBundle(encoded, "twelve chars")).toEqual(bundle);
});

it("refuses a short passphrase", async () => {
  await expect(
    encodeConfigurationBundleAsync(configurationBundle(), "elevenchar!"),
  ).rejects.toMatchObject(invalid("passphrase"));
});
