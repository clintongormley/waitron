import { afterEach, expect, it, vi } from "vitest";
import { invoiceSeries, stampDeployment, taxpayer, type Transaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { B2_CODES, expectFirstB2Invoice } from "../test/first-invoice.js";
import { TEST_MIGRATIONS } from "../test/migrations.js";
import { seedTaxpayers, TAXPAYER_A } from "../test/fixtures.js";
import * as release from "./hour-release.js";
import { verifactuIdentities } from "./schema/verifactu-identities.js";
import * as changes from "./tax-id-change.js";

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
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function preparation(
  codes: readonly { code: string; purpose: string }[] = [{ code: "F", purpose: "standard" }],
) {
  await seedTaxpayers(suite.db);
  await stampDeployment(suite.db, "preproduction");
  await suite.db.insert(verifactuIdentities).values({
    nodeId,
    nif: "89890001K",
    idSistemaInformatico: "W1",
    numeroInstalacion: "00010",
  });
  await suite.db
    .insert(invoiceSeries)
    .values(codes.map(({ code, purpose }) => ({ nodeId, code: `${code}-00010`, purpose })));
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
});

it("keeps a venue's prefix on the first invoice and in the box number it files", async () => {
  await changes.changePreparationTaxId(suite.db, await preparation(B2_CODES));
  await expectFirstB2Invoice(suite.db, nodeId, "001D0");
});

it("opens no installation for the tax ID it already has", async () => {
  const change = await preparation();
  const same = { ...change, taxId: change.expected };
  await expect(changes.changePreparationTaxId(suite.db, same)).rejects.toMatchObject({
    params: { reason: "unchanged" },
  });
  expect(await suite.db.select().from(verifactuIdentities)).toMatchObject([
    { numeroInstalacion: "00010", revocadoEn: null },
  ]);
});

it("leaves the old ID alone without checked time", async () => {
  const change = await preparation();
  change.readClock.mockResolvedValue(false);
  await expect(changes.changePreparationTaxId(suite.db, change)).rejects.toMatchObject({
    params: { reason: "second_clock_missing" },
  });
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

it("refuses a clock step inside the write", async () => {
  const change = await preparation();
  change.check.mockResolvedValueOnce(undefined).mockImplementationOnce(async () => {
    vi.setSystemTime(Date.now() + 60_000);
  });
  await expect(changes.changePreparationTaxId(suite.db, change)).rejects.toMatchObject({
    params: { reason: "clock_corrected" },
  });
});

const stored = async () => ({
  taxpayers: await suite.db.select().from(taxpayer),
  installations: await suite.db.select().from(verifactuIdentities),
  series: await suite.db.select().from(invoiceSeries),
});
async function refusesUnchanged(change: ReturnType<typeof input>, reason: string) {
  const before = await stored();
  await expect(changes.changePreparationTaxId(suite.db, change)).rejects.toMatchObject({
    code: "sif.identity_change_waiting",
    params: { reason },
  });
  expect(await stored()).toEqual(before);
}
const installation = (nif: string, numeroInstalacion: string, revocadoEn: Date | null = null) => ({
  nodeId,
  nif,
  idSistemaInformatico: "W1",
  numeroInstalacion,
  revocadoEn,
});

it("refuses before asking the clock when the open installation is for another tax ID", async () => {
  const change = { ...(await preparation()), expected: "22222222J" };
  await suite.db.update(taxpayer).set({ taxId: change.expected });
  await refusesUnchanged(change, "head_moved");
  expect(change.readClock).not.toHaveBeenCalled();
});

it("refuses when another installation was opened while awaiting the clock", async () => {
  const change = await preparation();
  let opened: Awaited<ReturnType<typeof stored>> | undefined;
  change.readClock.mockImplementation(async () => {
    await suite.db.update(verifactuIdentities).set({ revocadoEn: new Date() });
    await suite.db.insert(verifactuIdentities).values(installation(change.expected, "00011"));
    opened = await stored();
    return true;
  });
  await expect(changes.changePreparationTaxId(suite.db, change)).rejects.toMatchObject({
    code: "sif.identity_change_waiting",
    params: { reason: "head_moved" },
  });
  expect(opened!.installations).toHaveLength(2);
  expect(await stored()).toEqual(opened);
});

it("refuses when a stored series belongs to no installation the box knows", async () => {
  const change = await preparation();
  await suite.db.insert(invoiceSeries).values({ nodeId, code: "F-00099", purpose: "standard" });
  await refusesUnchanged(change, "history_invalid");
});

it("refuses the minute an earlier installation of the new tax ID already used", async () => {
  const change = await preparation();
  await suite.db
    .insert(verifactuIdentities)
    .values(installation(change.taxId, "001D0", new Date("2026-01-02T00:00:10Z")));
  await refusesUnchanged(change, "minute_in_use");
});
