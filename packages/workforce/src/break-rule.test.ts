import { expect, it } from "vitest";
import {
  CORE_MIGRATIONS,
  readSettings,
  saveSettings,
  taxpayer,
  withTransaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import * as api from "./index.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS, api.WORKFORCE_MIGRATIONS] });
const standard = { minutes: 15, overMinutes: 360, counts: false };
const save = (rule: typeof standard | null) =>
  withTransaction(suite.db, (tx) => api.setBreakRule(tx, rule));

it("uses the venue country until a break is saved and again after reset", async () => {
  await suite.db
    .insert(taxpayer)
    .values({ id: 1, country: "ES", taxId: "X0000000", legalName: "Example" });
  expect(await api.readBreakRule(suite.db)).toEqual(standard);
  expect(await api.readPaidBreakPolicy(suite.db)).toBeNull();
  await save({ ...standard, minutes: 0, counts: true });
  expect((await api.readBreakRule(suite.db)).minutes).toBe(0);
  expect(await api.readPaidBreakPolicy(suite.db)).toBeNull();
  await save(null);
  expect(await api.readBreakRule(suite.db)).toEqual(standard);
});

it("gives no break for a country without work rules", async () => {
  await suite.db
    .insert(taxpayer)
    .values({ id: 1, country: "GB", taxId: "AB123456", legalName: "Example" });
  expect((await api.readBreakRule(suite.db)).minutes).toBe(0);
});

it("preserves the other setting in either save order", async () => {
  await save({ minutes: 120, overMinutes: 0, counts: true });
  await withTransaction(suite.db, (tx) => api.setPayPeriodCloseGraceDays(tx, 7));
  expect(await api.readPaidBreakPolicy(suite.db)).toEqual({
    allowanceMinutes: 120,
    thresholdMinutes: 0,
  });
  await save({ minutes: 1, overMinutes: 1440, counts: false });
  expect(await api.readPayPeriodCloseGraceDays(suite.db)).toBe(7);
  expect(await api.readPaidBreakPolicy(suite.db)).toBeNull();
});

it.each([
  { minutes: -1 },
  { minutes: 121 },
  { minutes: 0.5 },
  { overMinutes: -1 },
  { overMinutes: 1441 },
  { overMinutes: 1.5 },
  { counts: 1 },
  { extra: true },
])("rejects a malformed break %j on import", (change) => {
  expect(
    api.WORKFORCE_SETTINGS.parse({ closeGraceDays: 3, break: { ...standard, ...change } }),
  ).toEqual({ ok: false, field: "break" });
});

it("imports a counted break alongside the closing days", () => {
  const doc = {
    socialSecurityBasisPoints: null,
    closeGraceDays: 2,
    break: { ...standard, counts: true },
  };
  expect(api.WORKFORCE_SETTINGS.parse(doc)).toEqual({ ok: true, doc });
});

it("keeps the venue contribution when the break and closing days change", async () => {
  await withTransaction(suite.db, (tx) =>
    saveSettings(tx, api.WORKFORCE_SETTINGS, {
      expectedRevision: 0,
      personId: null,
      doc: { closeGraceDays: 3, break: null, socialSecurityBasisPoints: 3150 },
    }),
  );
  await save(standard);
  await withTransaction(suite.db, (tx) => api.setPayPeriodCloseGraceDays(tx, 5));
  expect((await readSettings(suite.db, api.WORKFORCE_SETTINGS)).doc).toEqual({
    closeGraceDays: 5,
    break: standard,
    socialSecurityBasisPoints: 3150,
  });
});

it.each([-1, 10001, 1.5, "0"])("rejects an invalid venue contribution %j", (value) => {
  expect(
    api.WORKFORCE_SETTINGS.parse({
      closeGraceDays: 3,
      break: null,
      socialSecurityBasisPoints: value,
    }),
  ).toEqual({ ok: false, field: "socialSecurityBasisPoints" });
});
