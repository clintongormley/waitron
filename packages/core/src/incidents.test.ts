import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError, backupOrigin, deviceOrigin, jobOrigin } from "@waitron/shared";
import type { DeviceId, NodeId, Origin, SaleId, SeriesId } from "@waitron/shared";
import { FakeFiscalBackend } from "@waitron/fiscal/src/testing/fake-backend.js";
import type { FiscalBackend, TrustedClock } from "@waitron/fiscal";
import {
  CORE_MIGRATIONS,
  devices,
  incidents,
  nowIso,
  persons,
  sales,
  withTransaction,
  withFoldedPersonKeys,
} from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedDevice, seedWorkingOrder } from "@waitron/db/testing/seed.js";
import {
  currentIncidentsOf,
  findIncident,
  listHandledIncidents,
  incidentRelease,
  listOpenIncidents,
  markIncidentHandled,
  openIncidents,
  recordIncident,
  recordIncidentOnce,
} from "./incidents.js";
import type { RecordIncidentInput } from "./incidents.js";
import { recordSale } from "./record-sale.js";
import type { RecordSaleInput } from "./record-sale.js";
import { seedTaxpayer } from "../test/fixtures.js";

let deviceId: DeviceId;
let nodeId: NodeId;
let seriesId: SeriesId;

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS],
  setup: (db) => FakeFiscalBackend.install(db),
  timeoutMs: 60_000,
});

beforeEach(async () => {
  ({ deviceId, nodeId, seriesId } = await seedTaxpayer(suite.db));
  await suite.db.insert(persons).values(
    withFoldedPersonKeys([
      { id: "00000000-0000-4000-8000-000000000001", displayName: "First manager" },
      { id: "00000000-0000-4000-8000-000000000002", displayName: "Second manager" },
    ]),
  );
});

const BASE = new Date("2026-03-01T13:05:00+01:00");

/** A `TrustedClock` from `now()` alone; `recordSale` calls nothing else on it. */
function fixedClock(now: TrustedClock["now"]): TrustedClock {
  return {
    now,
    anchor: () => {
      throw new Error("fixedClock: anchor() is not used by recordSale");
    },
    currentAnchor: () => null,
  };
}

/** Confident, fixed, +01:00 — the ordinary case. */
const steadyClock: TrustedClock = fixedClock(() => ({
  instant: BASE,
  offsetMinutes: 60,
  confident: true,
  confidence: "anchored",
  anchorAgeSeconds: 0,
}));

/**
 * Degraded, and carrying `warning` as the real clock does, because `recordSale` forwards
 * `now.warning` rather than building one. Reads `deviceId` lazily, after `beforeEach` has set it.
 */
const degradedClock: TrustedClock = fixedClock(() => ({
  instant: BASE,
  offsetMinutes: 60,
  confident: false,
  confidence: "degraded",
  anchorAgeSeconds: 999,
  warning: new AppError("clock.degraded", { deviceId, anchorAgeSeconds: 999 }),
}));

function input(overrides: Partial<RecordSaleInput> = {}): RecordSaleInput {
  return {
    operationDescription: "On-site sale",
    origin: deviceOrigin(deviceId),
    nodeId,
    seriesId,
    locale: "es-ES",
    invoiceLocales: ["es-ES"],
    total: "14.41",
    lines: [
      {
        lineNo: 1,
        name: "Espresso",
        descriptions: { "es-ES": "Espresso" },
        quantity: "2",
        unitPrice: "5.00",
        vatRate: "21.00",
        lineTotal: "10.00",
      },
      {
        lineNo: 2,
        name: "Agua",
        descriptions: { "es-ES": "Agua" },
        quantity: "1",
        unitPrice: "2.10",
        vatRate: "10.00",
        lineTotal: "2.10",
      },
    ],
    // sum(amount) 16.31 = total 14.41 + tip 1.90.
    settlement: {
      kind: "immediate",
      tenders: [{ method: "card", amount: "16.31", tipAmount: "1.90", settledAt: BASE }],
    },
    clock: steadyClock,
    ...overrides,
  };
}

/** A backend whose `checkIntegrity` reports one issue on the current test's node. */
function failingChain(): FakeFiscalBackend {
  const backend = new FakeFiscalBackend(suite.db);
  backend.breakIntegrity(nodeId, {
    code: "predecessor-hash-mismatch",
    params: { sequence: 7, expected: "ABC" },
  });
  return backend;
}

/**
 * Registers the node with the backend, then sells, in one transaction: the fake refuses
 * `recordSale` for a node it has not registered.
 */
async function sell(backend: FiscalBackend, overrides: Partial<RecordSaleInput> = {}) {
  return withTransaction(suite.db, async (tx) => {
    await backend.registerNode(tx, nodeId);
    return recordSale(tx, backend, input(overrides));
  });
}

/** Scoped to one device: several cases seed a second device and read only that one's rows. */
async function incidentsForDevice(device: DeviceId) {
  return suite.db.select().from(incidents).where(eq(incidents.deviceId, device));
}

async function seedDeviceForIncidents(): Promise<{ deviceId: DeviceId }> {
  const seeded = await seedTaxpayer(suite.db);
  return { deviceId: seeded.deviceId };
}

/** A raw insert, so the database's own checks are what refuse it. */
async function insertRaw(source: string, device: string | null): Promise<void> {
  await suite.db.execute(sql`
    insert into incidents (id, source, device_id, code, params, severity, detected_at)
    values (${crypto.randomUUID()}, ${source}, ${device}, 'chain.verification_failed', '{}',
            'error', ${BASE.toISOString()})
  `);
}

describe("incidents — chain verification failure", () => {
  it("records an incident and still completes the sale", async () => {
    const backend = failingChain();
    const { saleId } = await sell(backend);

    const rows = await incidentsForDevice(deviceId);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.code).toBe("chain.verification_failed");
    expect(rows[0]?.severity).toBe("error");
    expect(rows[0]?.saleId).toBe(saleId);
    // Both halves matter: asserting only the incident would pass an implementation that recorded
    // it and then aborted.
    expect(await suite.db.select().from(sales).where(eq(sales.id, saleId))).toHaveLength(1);
    expect(await backend.recordsFor(nodeId)).toHaveLength(1);
  });

  it("carries the module's structured issue detail, not a rendered message", async () => {
    // One stable code, with the module's own issues nested under `params.issues`.
    await sell(failingChain());
    const [row] = await incidentsForDevice(deviceId);
    expect(row?.params).toEqual({
      deviceId,
      issues: [
        {
          issueCode: "predecessor-hash-mismatch",
          recordId: null,
          issueParams: { sequence: 7, expected: "ABC" },
        },
      ],
    });
  });

  it("aggregates multiple issues from one failed check into a SINGLE incident", async () => {
    // Two issues for one sale. `incidents_open_dedup` allows one open incident per
    // (source, device, code, sale, bill), so one row per issue would lose the second; both must be carried in the
    // one incident's `params.issues`.
    const backend = new FakeFiscalBackend(suite.db);
    backend.breakIntegrity(nodeId, {
      code: "predecessor-hash-mismatch",
      recordId: "rec-1",
      params: { expected: "ABC", found: "XYZ" },
    });
    backend.breakIntegrity(nodeId, {
      code: "predecessor-link-mismatch",
      recordId: "rec-1",
      params: { expected: "DEF", found: "GHI" },
    });
    const { saleId } = await sell(backend);

    const rows = await incidentsForDevice(deviceId);
    // EXACTLY one row — not two — even though two issues were reported for the one sale.
    expect(rows).toHaveLength(1);
    expect(rows[0]?.code).toBe("chain.verification_failed");
    expect(rows[0]?.saleId).toBe(saleId);
    // Both issues, in order.
    expect(rows[0]?.params).toEqual({
      deviceId,
      issues: [
        {
          issueCode: "predecessor-hash-mismatch",
          recordId: "rec-1",
          issueParams: { expected: "ABC", found: "XYZ" },
        },
        {
          issueCode: "predecessor-link-mismatch",
          recordId: "rec-1",
          issueParams: { expected: "DEF", found: "GHI" },
        },
      ],
    });
  });

  it("writes the incident in the same transaction as the sale", async () => {
    // Force a rollback after recordSale returns: neither the incident nor the sale may survive.
    const backend = failingChain();
    await expect(
      withTransaction(suite.db, async (tx) => {
        await backend.registerNode(tx, nodeId);
        await recordSale(tx, backend, input());
        throw new Error("simulated crash before commit");
      }),
    ).rejects.toThrow("simulated crash");

    expect(await incidentsForDevice(deviceId)).toHaveLength(0);
    expect(await suite.db.select().from(sales).where(eq(sales.deviceId, deviceId))).toHaveLength(0);
  });
});

describe("incidents — clock degradation", () => {
  it("records a warning, not an error", async () => {
    // At error severity it would share a channel with chain failures and train staff to ignore
    // both.
    await sell(new FakeFiscalBackend(suite.db), { clock: degradedClock });
    const [row] = await incidentsForDevice(deviceId);
    expect(row?.code).toBe("clock.degraded");
    expect(row?.severity).toBe("warning");
    expect(await suite.db.select().from(sales).where(eq(sales.deviceId, deviceId))).toHaveLength(1);
  });

  it("records both incidents when the chain fails and the clock is degraded", async () => {
    await sell(failingChain(), { clock: degradedClock });
    const rows = await incidentsForDevice(deviceId);
    expect(rows.map((r) => r.code).sort()).toEqual(["chain.verification_failed", "clock.degraded"]);
  });

  it("records nothing when verification passes and the clock is confident", async () => {
    // Without this, an implementation that always records an incident passes every test above.
    await sell(new FakeFiscalBackend(suite.db));
    expect(await incidentsForDevice(deviceId)).toHaveLength(0);
  });
});

describe("recordIncident — origin", () => {
  it("stores a device alert as ('device', D)", async () => {
    await withTransaction(suite.db, async (tx) => {
      await recordIncident(tx, {
        origin: deviceOrigin(deviceId),
        error: new AppError("clock.degraded", { deviceId, anchorAgeSeconds: 999 }),
        severity: "warning",
        detectedAt: BASE,
      });
    });
    const [row] = await incidentsForDevice(deviceId);
    expect(row).toMatchObject({ source: "device", deviceId });
  });

  it("stores a job alert as ('fiscal_filing', null)", async () => {
    await withTransaction(suite.db, async (tx) => {
      await recordIncident(tx, {
        origin: jobOrigin("fiscal_filing"),
        error: new AppError("clock.degraded", { deviceId, anchorAgeSeconds: 999 }),
        severity: "warning",
        detectedAt: BASE,
      });
    });
    const rows = await suite.db
      .select({ source: incidents.source, deviceId: incidents.deviceId })
      .from(incidents)
      .where(eq(incidents.source, "fiscal_filing"));
    expect(rows).toEqual([{ source: "fiscal_filing", deviceId: null }]);
  });

  it("keeps an operator script warning attributed to that script", async () => {
    await withTransaction(suite.db, (tx) =>
      recordIncident(tx, {
        origin: jobOrigin("operator_script"),
        error: new AppError("clock.degraded", { deviceId, anchorAgeSeconds: 999 }),
        severity: "warning",
        detectedAt: BASE,
      }),
    );
    const rows = await suite.db
      .select({ source: incidents.source, deviceId: incidents.deviceId })
      .from(incidents);
    expect(rows).toEqual([{ source: "operator_script", deviceId: null }]);
  });

  it("keeps a backup job's warning attributed to the backup job", async () => {
    await withTransaction(suite.db, (tx) =>
      recordIncidentOnce(tx, {
        origin: backupOrigin(),
        error: new AppError("clock.degraded", { deviceId, anchorAgeSeconds: 999 }),
        severity: "warning",
        detectedAt: BASE,
      }),
    );
    const [open] = await withTransaction(suite.db, (tx) => openIncidents(tx, backupOrigin()));
    expect(open).toMatchObject({ source: "backup", deviceId: null, code: "clock.degraded" });
    const listed = await withTransaction(suite.db, (tx) => listOpenIncidents(tx));
    expect(listed.map((incident) => [incident.source, incident.deviceId])).toEqual([
      ["backup", null],
    ]);
  });

  it("refuses a job source that names a device", async () => {
    await expect(insertRaw("dashboard", deviceId)).rejects.toThrow(/incidents_source_device_ck/);
  });

  it("refuses a source that is not on the list", async () => {
    await expect(insertRaw("system", null)).rejects.toThrow(/incidents_source_ck/);
  });

  it("refuses a device source that names no device", async () => {
    await expect(insertRaw("device", null)).rejects.toThrow(/incidents_source_device_ck/);
  });
});

describe("recordIncident — no sale attached", () => {
  it("records an incident with a null sale_id when the caller supplies no saleId", async () => {
    await withTransaction(suite.db, async (tx) => {
      await recordIncident(tx, {
        origin: deviceOrigin(deviceId),
        error: new AppError("clock.degraded", { deviceId, anchorAgeSeconds: 999 }),
        severity: "warning",
        detectedAt: BASE,
      });
    });
    const [row] = await incidentsForDevice(deviceId);
    expect(row?.saleId).toBeNull();
  });
});

describe("openIncidents", () => {
  it("returns unacknowledged incidents for a device, newest first", async () => {
    // Two DISTINCT instants, not one fixed `BASE` shared by both sells: with an identical
    // `detected_at` on both rows, "newest first" is unverifiable rather than merely untested.
    const later: TrustedClock = fixedClock(() => ({
      instant: new Date(BASE.getTime() + 60_000),
      offsetMinutes: 60,
      confident: true,
      confidence: "anchored",
      anchorAgeSeconds: 0,
    }));
    await sell(failingChain());
    await sell(failingChain(), { clock: later });
    const rows = await withTransaction(suite.db, async (tx) => {
      return openIncidents(tx, deviceOrigin(deviceId));
    });
    expect(rows).toHaveLength(2);
    expect(rows[0]!.detectedAt.getTime()).toBeGreaterThan(rows[1]!.detectedAt.getTime());
  });

  it("excludes acknowledged incidents", async () => {
    await sell(failingChain());
    await withTransaction(suite.db, async (tx) => {
      // Acknowledges the fixture rows, so the read below has something to exclude.
      await tx.update(incidents).set({ acknowledgedAt: new Date().toISOString() });
    });
    const rows = await withTransaction(suite.db, async (tx) => {
      return openIncidents(tx, deviceOrigin(deviceId));
    });
    expect(rows).toHaveLength(0);
  });

  it("scopes incidents to one device", async () => {
    const other = await seedDevice(suite.db);
    await sell(failingChain());
    const rows = await withTransaction(suite.db, async (tx) => {
      return openIncidents(tx, deviceOrigin(other.deviceId));
    });
    expect(rows).toHaveLength(0);
  });

  it("reads a job source's incidents, which name no device", async () => {
    await withTransaction(suite.db, async (tx) => {
      await recordIncident(tx, {
        origin: jobOrigin("payment_check"),
        error: new AppError("clock.degraded", { deviceId, anchorAgeSeconds: 999 }),
        severity: "warning",
        detectedAt: BASE,
      });
    });
    await sell(failingChain());
    const rows = await withTransaction(suite.db, async (tx) => {
      return openIncidents(tx, jobOrigin("payment_check"));
    });
    expect(rows.map((r) => [r.source, r.deviceId, r.code])).toEqual([
      ["payment_check", null, "clock.degraded"],
    ]);
  });
});

describe("recordIncidentOnce", () => {
  // `packages/core` does not depend on the packages that register the reconcile or payment codes,
  // so these cases use `chain.verification_failed` and `clock.degraded`; the dedup key needs only
  // two distinct real codes.

  function chainFailed(): RecordIncidentInput["error"] {
    return new AppError("chain.verification_failed", {
      deviceId,
      issues: [
        {
          issueCode: "predecessor-hash-mismatch",
          recordId: null,
          issueParams: { sequence: 7, expected: "ABC" },
        },
      ],
    });
  }

  it.each([
    ["recordIncident", recordIncident],
    ["recordIncidentOnce", recordIncidentOnce],
  ] as const)(
    "%s keeps the release that first recorded an open incident",
    async (_name, record) => {
      const input: RecordIncidentInput = {
        origin: jobOrigin("payment_check"),
        error: chainFailed(),
        severity: "error",
        detectedAt: BASE,
      };
      const raise = (incident: RecordIncidentInput) =>
        withTransaction(suite.db, async (tx) => {
          await record(tx, incident);
        });
      try {
        vi.stubGlobal("__WAITRON_RELEASE_VERSION__", { version: "1.10.0" });
        await raise(input);
        vi.stubGlobal("__WAITRON_RELEASE_VERSION__", { version: "1.11.0" });
        await raise(input);
        vi.stubGlobal("__WAITRON_RELEASE_VERSION__", { version: "1.12.0-rc.1" });
        await raise({ ...input, origin: jobOrigin("fiscal_filing") });
        const { rows } = await suite.db.execute(sql`select * from incidents order by source`);
        expect(rows.map((row) => [row.source, row.release_version])).toEqual([
          ["fiscal_filing", null],
          ["payment_check", "1.10.0"],
        ]);
      } finally {
        vi.unstubAllGlobals();
      }
    },
  );

  it("names the release a bundled release build stamps on its incidents, and none otherwise", () => {
    expect(incidentRelease()).toBeNull();
    try {
      vi.stubGlobal("__WAITRON_RELEASE_VERSION__", { version: "1.10.0" });
      expect(incidentRelease()).toBe("1.10.0");
      vi.stubGlobal("__WAITRON_RELEASE_VERSION__", { version: "1.12.0-rc.1" });
      expect(incidentRelease()).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("inserts the first time and returns true", async () => {
    await withTransaction(suite.db, async (tx) => {
      const inserted = await recordIncidentOnce(tx, {
        origin: deviceOrigin(deviceId),
        saleId: undefined,
        error: chainFailed(),
        severity: "error",
        detectedAt: BASE,
      });
      expect(inserted).toBe(true);
      expect(await openIncidents(tx, deviceOrigin(deviceId))).toHaveLength(1);
    });
  });

  it("de-dups a second raise for the same open (origin, code, sale) and returns false", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId } = await sell(backend);
    await withTransaction(suite.db, async (tx) => {
      const input: RecordIncidentInput = {
        origin: deviceOrigin(deviceId),
        saleId,
        error: chainFailed(),
        severity: "error",
        detectedAt: BASE,
      };
      const first = await recordIncidentOnce(tx, input);
      expect(first).toBe(true);
      const second = await recordIncidentOnce(tx, {
        ...input,
        detectedAt: new Date(BASE.getTime() + 3_600_000),
      });
      expect(second).toBe(false);
      expect(await openIncidents(tx, deviceOrigin(deviceId))).toHaveLength(1);
    });
  });

  it("does not de-dup the same code and sale raised on two different devices", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId } = await sell(backend);
    const other = await seedTaxpayer(suite.db);
    await withTransaction(suite.db, async (tx) => {
      const base = { saleId, error: chainFailed(), severity: "error" as const, detectedAt: BASE };
      expect(await recordIncidentOnce(tx, { ...base, origin: deviceOrigin(deviceId) })).toBe(true);
      expect(await recordIncidentOnce(tx, { ...base, origin: deviceOrigin(other.deviceId) })).toBe(
        true,
      );
    });
    const rows = await suite.db.select().from(incidents).where(eq(incidents.saleId, saleId));
    expect(rows.map((r) => r.deviceId).sort()).toEqual([deviceId, other.deviceId].sort());
  });

  it("de-dups two raises of the same code by one job source with no sale", async () => {
    await withTransaction(suite.db, async (tx) => {
      const input: RecordIncidentInput = {
        origin: jobOrigin("payment_check"),
        error: chainFailed(),
        severity: "error",
        detectedAt: BASE,
      };
      expect(await recordIncidentOnce(tx, input)).toBe(true);
      expect(await recordIncidentOnce(tx, input)).toBe(false);
      expect(await openIncidents(tx, jobOrigin("payment_check"))).toHaveLength(1);
    });
  });

  it("does not de-dup the same code with no sale raised by two different job sources", async () => {
    await withTransaction(suite.db, async (tx) => {
      const base = { error: chainFailed(), severity: "error" as const, detectedAt: BASE };
      expect(await recordIncidentOnce(tx, { ...base, origin: jobOrigin("payment_check") })).toBe(
        true,
      );
      expect(await recordIncidentOnce(tx, { ...base, origin: jobOrigin("fiscal_filing") })).toBe(
        true,
      );
    });
    expect(await suite.db.select().from(incidents)).toHaveLength(2);
  });

  describe("an alert that names the refund the payment check found", () => {
    // Core registers no refund code, so a clock code carries the names the index reads.
    const naming = (params: object, saleId?: SaleId): RecordIncidentInput => ({
      origin: jobOrigin("payment_check"),
      saleId,
      error: new AppError("clock.degraded", { deviceId, anchorAgeSeconds: 999, ...params }),
      severity: "warning",
      detectedAt: BASE,
    });
    const raise = (input: RecordIncidentInput) =>
      withTransaction(suite.db, (tx) => recordIncidentOnce(tx, input));

    it.each(["one receipt", "open bills"])(
      "stays open beside another found refund's on %s",
      async (where) => {
        const { saleId } =
          where === "one receipt"
            ? await sell(new FakeFiscalBackend(suite.db))
            : { saleId: undefined };
        expect(await raise(naming({ foundRefundId: "r1" }, saleId))).toBe(true);
        expect(await raise(naming({ foundRefundId: "r2" }, saleId))).toBe(true);
        expect(await raise(naming({ foundRefundId: "r1" }, saleId))).toBe(false);

        const [first] = await listOpenIncidents(suite.db);
        await withTransaction(suite.db, (tx) =>
          markIncidentHandled(tx, { id: first!.id, personId: null, handledAt: BASE }),
        );
        expect(await listOpenIncidents(suite.db)).toHaveLength(1);
      },
    );

    it("leaves an alert naming a refund as refundId to one for each sale", async () => {
      expect(await raise(naming({ refundId: "r1" }))).toBe(true);
      expect(await raise(naming({ refundId: "r2" }))).toBe(false);
    });
  });

  it("raises a fresh one after the prior incident is acknowledged", async () => {
    await withTransaction(suite.db, async (tx) => {
      const input: RecordIncidentInput = {
        origin: deviceOrigin(deviceId),
        saleId: undefined,
        error: chainFailed(),
        severity: "error",
        detectedAt: BASE,
      };
      await recordIncidentOnce(tx, input);
      // The caller stamps `acknowledged_at`; only "not null" matters here.
      await tx.execute(
        sql`update incidents set acknowledged_at = ${nowIso()} where device_id = ${deviceId}`,
      );
      const again = await recordIncidentOnce(tx, {
        ...input,
        detectedAt: new Date(BASE.getTime() + 2 * 3_600_000),
      });
      expect(again).toBe(true);
      // The acknowledged row stays acknowledged; only the fresh raise is open.
      expect(await openIncidents(tx, deviceOrigin(deviceId))).toHaveLength(1);
    });
  });

  it("does not de-dup a different code for the same device", async () => {
    await withTransaction(suite.db, async (tx) => {
      const base = {
        origin: deviceOrigin(deviceId),
        saleId: undefined,
        severity: "error" as const,
        detectedAt: BASE,
      };
      const first = await recordIncidentOnce(tx, { ...base, error: chainFailed() });
      expect(first).toBe(true);
      const otherCode = await recordIncidentOnce(tx, {
        ...base,
        error: new AppError("clock.degraded", { deviceId, anchorAgeSeconds: 999 }),
      });
      expect(otherCode).toBe(true);
      expect(await openIncidents(tx, deviceOrigin(deviceId))).toHaveLength(2);
    });
  });

  it("does not de-dup the same code for a different sale", async () => {
    // Two real sales (`incidents.sale_id` is a foreign key): the key is per sale, not per device.
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: saleA } = await sell(backend);
    const { saleId: saleB } = await sell(backend);

    await withTransaction(suite.db, async (tx) => {
      const error = new AppError("clock.degraded", { deviceId, anchorAgeSeconds: 999 });
      const forSaleA = await recordIncidentOnce(tx, {
        origin: deviceOrigin(deviceId),
        saleId: saleA,
        error,
        severity: "warning",
        detectedAt: BASE,
      });
      expect(forSaleA).toBe(true);
      const forSaleB = await recordIncidentOnce(tx, {
        origin: deviceOrigin(deviceId),
        saleId: saleB,
        error,
        severity: "warning",
        detectedAt: BASE,
      });
      expect(forSaleB).toBe(true);
      expect(await openIncidents(tx, deviceOrigin(deviceId))).toHaveLength(2);
    });
  });
});

describe("incidents open-dedup invariant (partial unique index)", () => {
  it("recordIncident (unconditional) de-dups a second OPEN same-key raise to one row", async () => {
    const { deviceId } = await seedDeviceForIncidents(); // reuse the suite's existing seeding
    const input: RecordIncidentInput = {
      origin: deviceOrigin(deviceId),
      error: new AppError("chain.verification_failed", {
        deviceId,
        issues: [
          {
            issueCode: "predecessor-hash-mismatch",
            recordId: null,
            issueParams: { sequence: 7, expected: "ABC" },
          },
        ],
      }),
      severity: "error",
      detectedAt: new Date("2026-07-24T10:00:00Z"),
    };
    await withTransaction(suite.db, async (tx) => {
      await recordIncident(tx, input);
    });
    await withTransaction(suite.db, async (tx) => {
      await recordIncident(tx, input);
    });
    const rows = await incidentsForDevice(deviceId);
    expect(rows).toHaveLength(1);
  });

  it("de-dups two orphan (sale_id NULL) raises: the second records nothing and one row remains", async () => {
    const { deviceId } = await seedDeviceForIncidents();
    const raise = () =>
      withTransaction(suite.db, async (tx) => {
        return recordIncidentOnce(tx, {
          origin: deviceOrigin(deviceId),
          // no saleId — orphan
          error: new AppError("clock.degraded", { deviceId, anchorAgeSeconds: 999 }),
          severity: "error",
          detectedAt: new Date("2026-07-24T10:00:00Z"),
        });
      });
    const first = await raise();
    const second = await raise();
    expect(first).toBe(true);
    expect(second).toBe(false);
    const rows = await incidentsForDevice(deviceId);
    expect(rows.filter((r) => r.saleId === null)).toHaveLength(1);
  });

  it.each([
    ["recordIncidentOnce", recordIncidentOnce],
    ["recordIncident", recordIncident],
  ])("keeps one open alert per bill without a receipt (%s)", async (_name, record) => {
    const [first, second] = [await seedWorkingOrder(suite.db), await seedWorkingOrder(suite.db)];
    const raise = (workingOrderId: string) =>
      withTransaction(suite.db, async (tx) =>
        record(tx, {
          origin: jobOrigin("business_day_close"),
          workingOrderId,
          error: new AppError("clock.degraded", { deviceId, anchorAgeSeconds: 999 }),
          severity: "warning",
          detectedAt: BASE,
        }),
      );
    const answers = [];
    for (const { id } of [first, second, first]) answers.push(await raise(id));
    if (record === recordIncidentOnce) expect(answers).toEqual([true, true, false]);
    const rows = await suite.db.select().from(incidents);
    expect(rows.map((row) => row.workingOrderId).sort()).toEqual([first.id, second.id].sort());
  });

  it("frees the key after acknowledgement (a recurring condition resurfaces)", async () => {
    const { deviceId } = await seedDeviceForIncidents();
    const input: RecordIncidentInput = {
      origin: deviceOrigin(deviceId),
      error: new AppError("clock.degraded", { deviceId, anchorAgeSeconds: 999 }),
      severity: "error",
      detectedAt: new Date("2026-07-24T10:00:00Z"),
    };
    const raise = () =>
      withTransaction(suite.db, async (tx) => {
        return recordIncidentOnce(tx, input);
      });
    expect(await raise()).toBe(true);
    await suite.db.execute(
      sql`update incidents set acknowledged_at = ${nowIso()} where device_id = ${deviceId}`,
    );
    expect(await raise()).toBe(true);
  });
});

describe("taxpayer incident reads", () => {
  function chainFailed(forDevice: DeviceId): RecordIncidentInput["error"] {
    return new AppError("chain.verification_failed", {
      deviceId: forDevice,
      issues: [{ issueCode: "predecessor-hash-mismatch", recordId: null, issueParams: {} }],
    });
  }

  async function raise(origin: Origin, detectedAt: Date): Promise<void> {
    await withTransaction(suite.db, async (tx) => {
      await recordIncident(tx, {
        origin,
        error: chainFailed(deviceId),
        severity: "error",
        detectedAt,
      });
    });
  }

  function asApp<T>(fn: (tx: Transaction) => Promise<T>): Promise<T> {
    return withTransaction(suite.db, async (tx) => {
      return fn(tx);
    });
  }

  it("lists this taxpayer's open incidents across devices, newest first", async () => {
    const second = await seedTaxpayer(suite.db);
    await raise(deviceOrigin(deviceId), BASE);
    await raise(deviceOrigin(second.deviceId), new Date(BASE.getTime() + 60_000));
    const rows = await asApp((tx) => listOpenIncidents(tx));
    expect(rows.map((r) => r.deviceId)).toEqual([second.deviceId, deviceId]);
    expect(rows[0]).toMatchObject({ acknowledgedAt: null, acknowledgedBy: null });
  });

  it("names a device alert's device and leaves a job alert's name empty", async () => {
    const [device] = await suite.db
      .select({ label: devices.label })
      .from(devices)
      .where(eq(devices.id, deviceId));
    await raise(deviceOrigin(deviceId), BASE);
    await raise(jobOrigin("fiscal_filing"), new Date(BASE.getTime() + 60_000));
    const rows = await asApp((tx) => listOpenIncidents(tx));
    expect(rows.map((r) => [r.source, r.deviceId, r.deviceName])).toEqual([
      ["fiscal_filing", null, null],
      ["device", deviceId, device!.label],
    ]);
    const found = await asApp((tx) => findIncident(tx, rows[1]!.id));
    expect(found?.deviceName).toBe(device!.label);
  });

  it("finds an incident by id, and reads an unknown id as null", async () => {
    await raise(deviceOrigin(deviceId), BASE);
    const [mine] = await asApp((tx) => listOpenIncidents(tx));
    expect((await asApp((tx) => findIncident(tx, mine!.id)))?.id).toBe(mine!.id);
    expect(
      await asApp((tx) => findIncident(tx, "00000000-0000-4000-8000-000000000000")),
    ).toBeNull();
  });

  it("marks an incident handled once; a second mark keeps the first time and person", async () => {
    await raise(deviceOrigin(deviceId), BASE);
    const [open] = await asApp((tx) => listOpenIncidents(tx));
    const first = new Date(BASE.getTime() + 1_000);
    const firstPerson = "00000000-0000-4000-8000-000000000001";
    await asApp((tx) =>
      markIncidentHandled(tx, { id: open!.id, personId: firstPerson, handledAt: first }),
    );
    await asApp((tx) =>
      markIncidentHandled(tx, {
        id: open!.id,
        personId: "00000000-0000-4000-8000-000000000002",
        handledAt: new Date(BASE.getTime() + 9_000),
      }),
    );
    expect(await asApp((tx) => listOpenIncidents(tx))).toEqual([]);
    const handled = await asApp((tx) => findIncident(tx, open!.id));
    expect(handled?.acknowledgedAt?.toISOString()).toBe(first.toISOString());
    expect(handled?.acknowledgedBy).toBe(firstPerson);
  });

  it("lists handled incidents inside the window, newest handled first", async () => {
    const second = await seedTaxpayer(suite.db);
    const third = await seedTaxpayer(suite.db);
    await raise(deviceOrigin(deviceId), BASE);
    await raise(deviceOrigin(second.deviceId), BASE);
    await raise(deviceOrigin(third.deviceId), BASE);
    const open = await asApp((tx) => listOpenIncidents(tx));
    const byDevice = new Map(open.map((r) => [r.deviceId, r.id]));
    const person = "00000000-0000-4000-8000-000000000001";
    const mark = (device: DeviceId, at: Date) =>
      asApp((tx) =>
        markIncidentHandled(tx, {
          id: byDevice.get(device)!,
          personId: person,
          handledAt: at,
        }),
      );
    await mark(deviceId, new Date("2026-03-10T10:00:00Z"));
    await mark(second.deviceId, new Date("2026-03-12T10:00:00Z"));
    await mark(third.deviceId, new Date("2026-02-01T10:00:00Z"));
    const rows = await asApp((tx) => listHandledIncidents(tx, new Date("2026-03-01T00:00:00Z")));
    expect(rows.map((r) => r.deviceId)).toEqual([second.deviceId, deviceId]);
  });

  // Each call mints fresh ids, inserted in ascending order: a read with no second sort key tends to
  // hand tied rows back in that order, which fails the descending expectation.
  async function insertTied(acknowledgedAt: string | null): Promise<string[]> {
    const prefix = crypto.randomUUID().slice(0, -2);
    const ids = ["0a", "0b", "0c"].map((suffix) => `${prefix}${suffix}`);
    for (const [index, id] of ids.entries()) {
      await suite.db.insert(incidents).values({
        id,
        source: "device",
        deviceId,
        code: `test.tied_${index}`,
        params: {},
        severity: "error",
        detectedAt: BASE.toISOString(),
        acknowledgedAt,
        acknowledgedBy: acknowledgedAt === null ? null : "00000000-0000-4000-8000-000000000001",
      });
    }
    return ids;
  }
  it("orders open incidents detected at the same instant by id, highest first", async () => {
    const ids = await insertTied(null);
    const rows = await asApp((tx) => listOpenIncidents(tx));
    expect(rows.map((r) => r.id)).toEqual(ids.reverse());
  });

  it("orders incidents handled at the same instant by id, highest first", async () => {
    const ids = await insertTied("2026-03-10T10:00:00.000Z");
    const rows = await asApp((tx) => listHandledIncidents(tx, new Date("2026-03-01T00:00:00Z")));
    expect(rows.map((r) => r.id)).toEqual(ids.reverse());
  });

  it("includes an incident handled exactly at the cut-off and excludes one a millisecond before", async () => {
    const cutOff = new Date("2026-03-10T10:00:00.000Z");
    await raise(deviceOrigin(deviceId), BASE);
    const second = await seedTaxpayer(suite.db);
    await raise(deviceOrigin(second.deviceId), BASE);
    const open = await asApp((tx) => listOpenIncidents(tx));
    const byDevice = new Map(open.map((r) => [r.deviceId, r.id]));
    const person = "00000000-0000-4000-8000-000000000001";
    await asApp((tx) =>
      markIncidentHandled(tx, {
        id: byDevice.get(deviceId)!,
        personId: person,
        handledAt: cutOff,
      }),
    );
    await asApp((tx) =>
      markIncidentHandled(tx, {
        id: byDevice.get(second.deviceId)!,
        personId: person,
        handledAt: new Date(cutOff.getTime() - 1),
      }),
    );
    const rows = await asApp((tx) => listHandledIncidents(tx, cutOff));
    expect(rows.map((r) => r.deviceId)).toEqual([deviceId]);
  });

  async function insertIncident(row: {
    id?: string;
    deviceId?: DeviceId;
    code?: string;
    detectedAt: string;
    acknowledgedAt: string | null;
  }): Promise<string> {
    const id = row.id ?? crypto.randomUUID();
    await suite.db.insert(incidents).values({
      id,
      source: "device",
      deviceId: row.deviceId ?? deviceId,
      code: row.code ?? "test.current",
      params: { id },
      severity: "error",
      detectedAt: row.detectedAt,
      acknowledgedAt: row.acknowledgedAt,
      acknowledgedBy: row.acknowledgedAt === null ? null : "00000000-0000-4000-8000-000000000001",
    });
    return id;
  }

  it("answers the open incident of a code and the last one handled", async () => {
    const second = await seedTaxpayer(suite.db);
    await insertIncident({
      code: "test.other",
      detectedAt: "2026-03-05T10:00:00.000Z",
      acknowledgedAt: null,
    });
    await insertIncident({
      code: "test.other",
      detectedAt: "2026-03-01T10:00:00.000Z",
      acknowledgedAt: "2026-03-09T10:00:00.000Z",
    });
    await insertIncident({
      deviceId: second.deviceId,
      detectedAt: "2026-03-05T10:00:00.000Z",
      acknowledgedAt: null,
    });
    await insertIncident({
      deviceId: second.deviceId,
      detectedAt: "2026-03-01T10:00:00.000Z",
      acknowledgedAt: "2026-03-09T10:00:00.000Z",
    });
    const prefix = crypto.randomUUID().slice(0, -2);
    await insertIncident({
      id: `${prefix}0b`,
      detectedAt: "2026-03-01T10:00:00.000Z",
      acknowledgedAt: "2026-03-02T10:00:00.000Z",
    });
    const later = await insertIncident({
      id: `${prefix}0a`,
      detectedAt: "2026-03-01T09:00:00.000Z",
      acknowledgedAt: "2026-03-03T10:00:00.000Z",
    });
    const open = await insertIncident({
      detectedAt: "2026-03-04T10:00:00.000Z",
      acknowledgedAt: null,
    });

    const current = await asApp((tx) =>
      currentIncidentsOf(tx, { origin: deviceOrigin(deviceId), code: "test.current" }),
    );
    expect(current.open?.id).toBe(open);
    expect(current.open?.params).toEqual({ id: open });
    expect(current.open?.acknowledgedAt).toBeNull();
    expect(current.lastHandled?.id).toBe(later);
    expect(current.lastHandled?.params).toEqual({ id: later });
    expect(current.lastHandled?.acknowledgedAt?.toISOString()).toBe("2026-03-03T10:00:00.000Z");
    expect(
      await asApp((tx) =>
        currentIncidentsOf(tx, { origin: deviceOrigin(deviceId), code: "test.unused" }),
      ),
    ).toEqual({ open: null, lastHandled: null });
  });

  it("answers no handled incident when a code's only incident is open", async () => {
    const open = await insertIncident({ detectedAt: BASE.toISOString(), acknowledgedAt: null });
    const current = await asApp((tx) =>
      currentIncidentsOf(tx, { origin: deviceOrigin(deviceId), code: "test.current" }),
    );
    expect(current.open?.id).toBe(open);
    expect(current.lastHandled).toBeNull();
  });

  it("picks the open incident, not a handled one detected at the same instant", async () => {
    const prefix = crypto.randomUUID().slice(0, -2);
    const open = await insertIncident({
      id: `${prefix}0a`,
      detectedAt: BASE.toISOString(),
      acknowledgedAt: null,
    });
    const handled = await insertIncident({
      id: `${prefix}0b`,
      detectedAt: BASE.toISOString(),
      acknowledgedAt: BASE.toISOString(),
    });
    const current = await asApp((tx) =>
      currentIncidentsOf(tx, { origin: deviceOrigin(deviceId), code: "test.current" }),
    );
    expect(current.open?.id).toBe(open);
    expect(current.lastHandled?.id).toBe(handled);
  });

  it("picks the later-detected of two incidents handled at the same instant, whatever their ids", async () => {
    const prefix = crypto.randomUUID().slice(0, -2);
    const handledAt = new Date(BASE.getTime() + 60_000).toISOString();
    await insertIncident({
      id: `${prefix}0b`,
      detectedAt: BASE.toISOString(),
      acknowledgedAt: handledAt,
    });
    const successor = await insertIncident({
      id: `${prefix}0a`,
      detectedAt: new Date(BASE.getTime() + 30_000).toISOString(),
      acknowledgedAt: handledAt,
    });
    const current = await asApp((tx) =>
      currentIncidentsOf(tx, { origin: deviceOrigin(deviceId), code: "test.current" }),
    );
    expect(current.lastHandled?.id).toBe(successor);
  });

  it("marks an incident handled by no one", async () => {
    const origin = deviceOrigin(deviceId);
    const raised = {
      origin,
      error: chainFailed(deviceId),
      severity: "error" as const,
      detectedAt: BASE,
    };
    await asApp((tx) => recordIncidentOnce(tx, raised));
    const [open] = await asApp((tx) => listOpenIncidents(tx));
    const handledAt = new Date(BASE.getTime() + 1_000);
    await asApp((tx) => markIncidentHandled(tx, { id: open!.id, personId: null, handledAt }));
    const handled = await asApp((tx) => findIncident(tx, open!.id));
    expect(handled?.acknowledgedAt?.toISOString()).toBe(handledAt.toISOString());
    expect(handled?.acknowledgedBy).toBeNull();
    expect(await asApp((tx) => recordIncidentOnce(tx, raised))).toBe(true);
  });

  describe("marking handled", () => {
    const firstPerson = "00000000-0000-4000-8000-000000000001";
    const firstAt = new Date(BASE.getTime() + 1_000);

    async function openId(): Promise<string> {
      await raise(deviceOrigin(deviceId), BASE);
      const [open] = await asApp((tx) => listOpenIncidents(tx));
      return open!.id;
    }

    async function stored(id: string) {
      const [row] = await suite.db
        .select({
          acknowledgedAt: incidents.acknowledgedAt,
          acknowledgedBy: incidents.acknowledgedBy,
          acknowledgedNote: incidents.acknowledgedNote,
        })
        .from(incidents)
        .where(eq(incidents.id, id));
      return row;
    }

    it("answers false when marking again, and keeps the first handler and time", async () => {
      const id = await openId();
      await asApp((tx) =>
        markIncidentHandled(tx, { id, personId: firstPerson, handledAt: firstAt }),
      );
      expect(
        await asApp((tx) =>
          markIncidentHandled(tx, {
            id,
            personId: "00000000-0000-4000-8000-000000000002",
            handledAt: new Date(BASE.getTime() + 9_000),
          }),
        ),
      ).toBe(false);
      expect(await stored(id)).toEqual({
        acknowledgedAt: firstAt.toISOString(),
        acknowledgedBy: firstPerson,
        acknowledgedNote: null,
      });
    });

    it("stores the handler and time, and answers that it changed the incident", async () => {
      const id = await openId();
      expect(
        await asApp((tx) =>
          markIncidentHandled(tx, { id, personId: firstPerson, handledAt: firstAt }),
        ),
      ).toBe(true);
      expect(await stored(id)).toEqual({
        acknowledgedAt: firstAt.toISOString(),
        acknowledgedBy: firstPerson,
        acknowledgedNote: null,
      });
    });
  });
});
