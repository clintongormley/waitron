import { allocationRows } from "../test/allocation-rows.js";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deployment, invoiceSeries, nodes, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { recordSale } from "@waitron/core";
import { prepareIssueClock, type TrustedClock } from "@waitron/fiscal";
import { computeHuella } from "@waitron/verifactu";
import { nodeId, seriesId, type SaleId } from "@waitron/shared";
import * as fiscal from "./index.js";
import { withOperationAuthority } from "@waitron/module";
import { withHourAdmission } from "./allocation-envelope.js";
import { encodeMinuteIdentity } from "./hour-identity.js";
import { decodeRegistroRow } from "./registro-row.js";
import { TEST_MIGRATIONS } from "../test/migrations.js";
import { seedTaxpayerWithSif, type SeededNodeWithSif } from "../test/fixtures.js";
import { saleInput, steadyClock } from "../test/write-path-fixtures.js";

const suite = useVenueDb({ migrations: TEST_MIGRATIONS });
const AT = "2026-10-14T23:30:00.000Z";
let seededNode: SeededNodeWithSif;
afterEach(() => {
  vi.useRealTimers();
});
const source: TrustedClock = {
  ...steadyClock,
  now: () => ({ ...steadyClock.now(), instant: new Date(AT), offsetMinutes: 0 }),
};
const backend = (clock = source) =>
  fiscal.FISCAL_SLOT.makeBackend({ db: suite.db, clock, environment: "preproduction" });
beforeEach(async () => {
  seededNode = await seedTaxpayerWithSif(suite.db);
  await suite.db.run(
    sql`update settings set doc = json_set(doc, '$.timeZone', ${"Europe/Madrid"}) where module = 'business_day'`,
  );
});
const original = () =>
  withTransaction(suite.db, (tx) =>
    recordSale(
      tx,
      backend(),
      saleInput({ ...seededNode, clock: source, settlement: { kind: "deferred" } }),
    ),
  );
const annul = (id: SaleId) =>
  withTransaction(suite.db, (tx) =>
    backend().recordVoid(tx, id, "Operator error", seededNode.nodeId),
  );
function snapshot() {
  return Object.fromEntries(
    ["sales", "invoice_series", "verifactu_records", "verifactu_submissions"].map((name) => [
      name,
      suite.db.all(sql`select * from ${sql.identifier(name)} order by rowid`),
    ]),
  );
}
function records(id: string) {
  return suite.db
    .all<fiscal.RegistroRow>(
      sql`select * from verifactu_records where sale_id = ${id} order by secuencia`,
    )
    .map((r) => fiscal.fromRegistroRow(decodeRegistroRow(r)));
}

describe("the venue's zone across a daylight-saving change", () => {
  it("keeps both repeated local times and the annulment in the saved Canary zone", async () => {
    await suite.db.execute(
      sql`update settings set doc = json_set(doc, '$.timeZone', 'Atlantic/Canary') where module = 'business_day'`,
    );
    const sourceAt = (instant: string): TrustedClock => ({
      ...source,
      now: () => ({ ...source.now(), instant: new Date(instant) }),
    });
    const issue = (instant: string) =>
      withTransaction(suite.db, async (tx) => {
        const clock = await prepareIssueClock(tx, { nodeId: seededNode.nodeId }, sourceAt(instant));
        return recordSale(
          tx,
          backend(clock),
          saleInput({ ...seededNode, clock, settlement: { kind: "deferred" } }),
        );
      });
    const firstSale = await issue("2026-10-25T00:30:00.000Z");
    const secondSale = await issue("2026-10-25T01:30:00.000Z");
    await withTransaction(suite.db, (tx) =>
      backend(sourceAt("2026-10-25T01:30:00.000Z")).recordVoid(
        tx,
        firstSale.saleId,
        "Operator error",
        seededNode.nodeId,
      ),
    );
    const [first, annulment] = records(firstSale.saleId);
    const [second] = records(secondSale.saleId);
    const offsets = suite.db
      .all<{ issued_offset_minutes: number }>(
        sql`select issued_offset_minutes from sales order by rowid`,
      )
      .map((row) => row.issued_offset_minutes);
    expect(first!.FechaHoraHusoGenRegistro).toBe("2026-10-25T01:30:00+01:00");
    expect(second!.FechaHoraHusoGenRegistro).toBe("2026-10-25T01:30:00+00:00");
    expect(offsets).toEqual([60, 0]);
    expect(annulment!.FechaHoraHusoGenRegistro).toBe("2026-10-25T01:30:00+00:00");
    expect(annulment!.IDFactura).toMatchObject({ FechaExpedicionFacturaAnulada: "25-10-2026" });
    const storedRows = suite.db.all<fiscal.RegistroRow>(
      sql`select * from verifactu_records order by secuencia`,
    );
    expect(storedRows).toHaveLength(3);
    for (const raw of storedRows)
      expect(computeHuella(fiscal.fromRegistroRow(decodeRegistroRow(raw)))).toBe(raw.huella);
  });
});

describe("a cancellation's time zone", () => {
  it("keeps the offset-zero original day and prepares the new annulment from Madrid", async () => {
    const old = await original();
    const before = records(old.saleId)[0];
    const numbers = await suite.db.select().from(invoiceSeries);
    expect(await annul(old.saleId)).toMatchObject({ issuedAt: new Date(AT), offsetMinutes: 120 });
    expect(records(old.saleId)).toHaveLength(2);
    expect(records(old.saleId)[0]).toEqual(before);
    expect(records(old.saleId)[1]).toMatchObject({
      IDFactura: { FechaExpedicionFacturaAnulada: "14-10-2026" },
      FechaHoraHusoGenRegistro: "2026-10-15T01:30:00+02:00",
      Encadenamiento: { RegistroAnterior: { Huella: before!.Huella } },
    });
    expect(await suite.db.select().from(invoiceSeries)).toEqual(numbers);
  });
  it.each(["", "  ", "Invalid/Zone", "+02:00"])(
    "refuses unusable venue zone %j without appending or allocating",
    async (timeZone) => {
      const old = await original();
      await suite.db.run(
        sql`update settings set doc = json_set(doc, '$.timeZone', ${timeZone}) where module = 'business_day'`,
      );
      const before = snapshot();
      await expect(annul(old.saleId)).rejects.toMatchObject({
        code: "venue.time_zone_invalid",
        params: { reason: timeZone.trim() === "" ? "missing" : "invalid" },
      });
      expect(snapshot()).toEqual(before);
    },
  );
});

it("an active hour identity uses the caller's issue instant rather than allocation time", async () => {
  const [freshNode] = await suite.db.insert(nodes).values({ name: "Emergency node" }).returning();
  const node = { nodeId: nodeId(freshNode!.id) };
  await suite.db.insert(invoiceSeries).values({ nodeId: node.nodeId, code: "A" });
  await suite.db.insert(deployment).values({ id: 1, environment: "preproduction" });
  const binding = {
    module: "fiscal-verifactu",
    action: "restore",
    eventId: "clock-emergency",
    sourceId: "archive-clock",
    targetNodeId: node.nodeId,
  };
  const operatorId = {
    kind: "recovery-key" as const,
    nodeId: node.nodeId,
    eventId: binding.eventId,
  };
  const bases = [{ code: "A", purpose: "standard" }];
  const approval = {
    version: 1,
    eventId: binding.eventId,
    operatorId,
    sourceId: binding.sourceId,
    targetNodeId: node.nodeId,
    oldMachineOffline: true,
    oldMachineAbsent: false,
    noParallelRecovery: true,
    confirmedAt: "2026-10-13T10:00:00.000Z",
    incidentEvidence: "fixture/emergency-clock",
  };
  const current = await withTransaction(suite.db, (tx) => fiscal.currentSif(tx, seededNode.nodeId));
  const identity = encodeMinuteIdentity(Date.parse(approval.confirmedAt));
  const allocation = {
    version: 1,
    allocationId: "hour/clock",
    taxpayerNif: current.nif,
    softwareId: "W1",
    environment: "preproduction",
    installationIdentity: identity,
    series: [{ code: `A-${identity}`, purpose: "standard" }],
    source: "hour",
    reservationEvidence: null,
    issuedAt: approval.confirmedAt,
  };
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-10-13T10:00:00.000Z") });
  const activation = await withOperationAuthority(binding, operatorId, (authority) =>
    withHourAdmission(
      { binding, authority, input: { allocation, approval } },
      { requiredBases: bases, priorActivation: "none" },
      (evidence) =>
        fiscal
          .createAllocationPreparation(async (request) => ({ ...request, evidence }))
          .prepare({ binding, authority, input: { allocation, approval } }, (operation) =>
            withTransaction(suite.db, (tx) =>
              fiscal.activatePreparedModuleAllocation(tx, node, operation),
            ),
          ),
    ),
  );
  vi.useRealTimers();
  const allocations = await allocationRows(suite.db);
  expect(allocations).toHaveLength(1);
  expect(allocations[0]).toMatchObject({
    allocation: { source: "hour", issuedAt: "2026-10-13T10:00:00.000Z" },
    activatedAt: new Date("2026-10-13T10:00:00.000Z"),
  });
  const active = await withTransaction(suite.db, (tx) => fiscal.currentSif(tx, node.nodeId));
  expect(active.numeroInstalacion).toBe(identity);
  const issued = await withTransaction(suite.db, async (tx) => {
    const clock = await prepareIssueClock(tx, node, source);
    return recordSale(
      tx,
      backend(clock),
      saleInput({
        ...seededNode,
        nodeId: node.nodeId,
        seriesId: seriesId(activation.series[0]!.id),
        clock,
        settlement: { kind: "deferred" },
      }),
    );
  });
  expect(records(issued.saleId)[0]).toMatchObject({
    IDFactura: {
      FechaExpedicionFactura: "15-10-2026",
      NumSerieFactura: `${activation.series[0]!.code}/1`,
    },
    FechaHoraHusoGenRegistro: "2026-10-15T01:30:00+02:00",
    SistemaInformatico: { NumeroInstalacion: active.numeroInstalacion },
  });
  expect(await allocationRows(suite.db)).toEqual(allocations);
});
