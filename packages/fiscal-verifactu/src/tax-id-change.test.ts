import { afterEach, expect, it, vi } from "vitest";
import { invoiceSeries, stampDeployment, taxpayer, type Transaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { TEST_MIGRATIONS } from "../test/migrations.js";
import { seedTaxpayers, TAXPAYER_A } from "../test/fixtures.js";
import * as release from "./hour-release.js";
import { verifactuIdentities } from "./schema/verifactu-identities.js";
import * as changes from "./tax-id-change.js";
import { FISCAL_SLOT } from "./slot.js";

const suite = useVenueDb({ migrations: TEST_MIGRATIONS });
const { nodeId } = TAXPAYER_A;
const input = () => ({
  nodeId,
  expected: "89890001K",
  taxId: "11111111H",
  operatorId: "manager",
  readClock: vi.fn(async () => true),
  check: vi.fn(async () => undefined),
  setTaxId: async (tx: Transaction, taxId: string) => {
    await tx.update(taxpayer).set({ taxId });
  },
  clearSettings: vi.fn(async () => undefined),
});

it("refuses Live before consulting the host or looking for an installation", async () => {
  await stampDeployment(suite.db, "production");
  const change = input();
  await expect(async () => changes.changePreparationTaxId(suite.db, change)).rejects.toMatchObject({
    code: "sif.identity_change_waiting",
    params: { reason: "live" },
  });
  expect(change.readClock).not.toHaveBeenCalled();
  expect(change.check).not.toHaveBeenCalled();
  expect(change.clearSettings).not.toHaveBeenCalled();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function preparation() {
  await seedTaxpayers(suite.db);
  await stampDeployment(suite.db, "preproduction");
  await suite.db.insert(verifactuIdentities).values({
    nodeId,
    nif: "89890001K",
    idSistemaInformatico: "W1",
    numeroInstalacion: "00010",
  });
  await suite.db.insert(invoiceSeries).values({ nodeId, code: "F-00010", purpose: "standard" });
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-01-02T00:00:20Z"));
  vi.spyOn(release, "readHourRelease").mockReturnValue({
    sourceCommit: "a".repeat(40),
    instantMs: Date.parse("2026-01-01T00:00:00Z"),
    committedAt: "2026-01-01T00:00:00.000Z",
    generator: "scripts/generate-hour-release.mjs:v1",
    generatorSha256: "b".repeat(64),
  });
  return input();
}

it("opens the new installation before the first invoice and retires only the old series", async () => {
  const change = await preparation();
  await changes.changePreparationTaxId(suite.db, change);
  expect(await suite.db.select().from(taxpayer)).toMatchObject([{ taxId: change.taxId }]);
  expect(await suite.db.select().from(verifactuIdentities)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        nif: change.expected,
        numeroInstalacion: "00010",
        revocadoEn: expect.any(Date),
      }),
      expect.objectContaining({
        nif: change.taxId,
        numeroInstalacion: "001D0",
        revocadoEn: null,
        environment: "preproduction",
      }),
    ]),
  );
  expect(await suite.db.select().from(invoiceSeries).orderBy(invoiceSeries.code)).toMatchObject([
    { code: "F-00010", retiredAt: expect.any(Date) },
    { code: "F-001D0", retiredAt: null },
  ]);
  expect(change.clearSettings).toHaveBeenCalledOnce();
});

it("leaves the old ID and settings alone without checked time", async () => {
  const change = await preparation();
  change.readClock.mockResolvedValue(false);
  await expect(changes.changePreparationTaxId(suite.db, change)).rejects.toMatchObject({
    params: { reason: "second_clock_missing" },
  });
  expect(change.clearSettings).not.toHaveBeenCalled();
  expect(await suite.db.select().from(taxpayer)).toMatchObject([{ taxId: change.expected }]);
});

it("checks again if another session changed the ID while awaiting the clock", async () => {
  const change = await preparation();
  change.readClock.mockImplementation(async () => {
    await suite.db.update(taxpayer).set({ taxId: "22222222J" });
    return true;
  });
  await expect(changes.changePreparationTaxId(suite.db, change)).rejects.toMatchObject({
    params: { reason: "head_moved" },
  });
  expect(change.clearSettings).not.toHaveBeenCalled();
});

it("rolls the whole change back when the minute's series already exists under a different ID", async () => {
  const change = await preparation();
  await changes.changePreparationTaxId(suite.db, change);
  await expect(
    changes.changePreparationTaxId(suite.db, {
      ...change,
      expected: change.taxId,
      taxId: "22222222J",
    }),
  ).rejects.toMatchObject({ params: { reason: "series_collision" } });
  expect(await suite.db.select().from(taxpayer)).toMatchObject([{ taxId: change.taxId }]);
  expect(await suite.db.select().from(verifactuIdentities)).toHaveLength(2);
});

it("keeps the previous installation and series if clearing payment settings fails", async () => {
  const change = await preparation();
  change.clearSettings.mockRejectedValue(new Error("payment settings unavailable"));
  await expect(async () => FISCAL_SLOT.changePreparationTaxId!(suite.db, change)).rejects.toThrow(
    "payment settings unavailable",
  );
  expect(await suite.db.select().from(taxpayer)).toMatchObject([{ taxId: change.expected }]);
  expect(await suite.db.select().from(verifactuIdentities)).toMatchObject([
    { nif: change.expected, revocadoEn: null },
  ]);
  expect(await suite.db.select().from(invoiceSeries)).toMatchObject([
    { code: "F-00010", retiredAt: null },
  ]);
});

it("refuses a clock step inside the write", async () => {
  const change = await preparation();
  change.check.mockResolvedValueOnce(undefined).mockImplementationOnce(async () => {
    vi.setSystemTime(Date.now() + 60_000);
  });
  await expect(changes.changePreparationTaxId(suite.db, change)).rejects.toMatchObject({
    params: { reason: "clock_corrected" },
  });
});
