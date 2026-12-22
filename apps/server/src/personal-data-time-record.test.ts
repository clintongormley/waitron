import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { Hono } from "hono";
import { unzipSync } from "fflate";
import { worksheetText } from "./testing/xlsx-rows.js";
import { mountPersonalDataExportApi, personalDataServerParts } from "./personal-data-export-api.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ALL_MODULES } from "@waitron/composition";
import { CORE_MIGRATIONS, withTransaction, type Database } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedNode, seedVenue } from "@waitron/db/testing/seed.js";
import { registerModulePermissions, startManagementSession } from "@waitron/identity";
import {
  personalDataParts,
  selectTimeRecordExport,
  validatePersonalDataParts,
  type PersonalDataFile,
  type PersonalDataSubject,
  type WaitronModule,
} from "@waitron/module";
import { BOOKINGS_MIGRATIONS } from "@waitron/bookings";
import { PAYMENTS_MIGRATIONS } from "@waitron/payments";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { eq } from "drizzle-orm";
import { jobOrigin } from "@waitron/shared";
import type { OutputLanguage } from "./i18n/output-language.js";
import {
  approveAttendanceDay,
  readAttendanceDay,
  WORKFORCE_MIGRATIONS,
  WORKFORCE_PERMISSIONS,
  WorkforceBackend,
  timeEntries,
} from "@waitron/workforce";
import { WORKFORCE_ES_MIGRATIONS } from "@waitron/workforce-es";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { mountAttendanceExportApi } from "./attendance-export-api.js";
import { TIME_RECORD_FILES, timeRecordPersonalData } from "./personal-data-time-record.js";
import { regionalLocales } from "./testing/regional-locales.js";

vi.mock("@waitron/shared", async (importOriginal) =>
  (await import("./testing/regional-locales.js")).withRegionalLocales(await importOriginal()),
);

registerModulePermissions(WORKFORCE_PERMISSIONS);

const suite = useVenueDb({
  migrations: [
    CORE_MIGRATIONS,
    WORKFORCE_MIGRATIONS,
    WORKFORCE_ES_MIGRATIONS,
    PAYMENTS_MIGRATIONS,
    BOOKINGS_MIGRATIONS,
  ],
});
/** The venue's date is 2026-03-10; Martha's last entry is on 2026-03-20, after it. */
const AT = new Date("2026-03-10T12:00:00Z");
/** Her first entry's local day is 2026-01-01 (offset -120); its UTC date is 2026-01-02. */
const START = "2026-01-01";
const END = "2026-03-21";
const COLLEAGUE_NAME = "Colleague Canary";
const logger = vi.fn();
let marthaId: string, colleagueId: string, cookie: string;

beforeEach(async () => {
  regionalLocales.supported = false;
  await seedVenue(suite.db, {
    name: "Venue",
    invoiceLocales: ["es"],
    timeZone: "Europe/Madrid",
  });
  const nodeId = await seedNode(suite.db);
  const [martha, colleague] = await seedPersons(suite.db, [
    { displayName: "Martha Lewis", email: "marta@example.test", role: "staff" },
    { displayName: COLLEAGUE_NAME, email: "colleague@example.test", role: "staff" },
  ]);
  marthaId = martha!.id;
  colleagueId = colleague!.id;
  const backend = new WorkforceBackend();
  const origin = jobOrigin("dashboard");
  const event = (personId: string, at: string, offsetMinutes: number) => ({
    nodeId,
    personId,
    offsetMinutes,
    origin,
    at,
  });
  const shift = async (personId: string, from: string, to: string, offset: number) => {
    await withTransaction(suite.db, (tx) => backend.clockIn(tx, event(personId, from, offset)));
    await withTransaction(suite.db, (tx) => backend.clockOut(tx, event(personId, to, offset)));
  };
  // The files print each entry's recording time, so it must never spell a colleague probe below.
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-04-01T12:00:00Z") });
  try {
    await shift(marthaId, "2026-01-02T00:30:00.000Z", "2026-01-02T06:00:00.000Z", -120);
    await shift(colleagueId, "2026-01-03T10:07:00.000Z", "2026-01-03T18:43:00.000Z", 60);
    await shift(marthaId, "2026-02-10T09:00:00.000Z", "2026-02-10T17:00:00.000Z", 60);
    await shift(marthaId, "2026-03-20T09:00:00.000Z", "2026-03-20T17:00:00.000Z", 60);
  } finally {
    vi.useRealTimers();
  }
  cookie = await withTransaction(
    suite.db,
    async (tx) =>
      `${MANAGEMENT_COOKIE}=${(await startManagementSession(tx, { method: "password", personId: marthaId })).token}`,
  );
});

function subject(patch: Partial<PersonalDataSubject> = {}): PersonalDataSubject {
  return {
    personId: marthaId,
    language: "en",
    at: AT,
    timeZone: "Europe/Madrid",
    ...patch,
  };
}
async function files(
  patch: Partial<PersonalDataSubject> = {},
  modules: readonly WaitronModule[] = ALL_MODULES,
): Promise<readonly PersonalDataFile[]> {
  const [entry, ...rest] = timeRecordPersonalData(modules);
  expect(rest).toEqual([]);
  const build = await suite.db.withWriteLock(() => entry!.part.prepare(suite.db, subject(patch)));
  return build();
}
function named(list: readonly PersonalDataFile[], name: string) {
  const file = list.find((f) => f.name === name);
  if (file === undefined) throw new Error(`no ${name}`);
  return file.content;
}
const xlsxBytes = (list: readonly PersonalDataFile[]) => {
  const content = named(list, "time-record.xlsx");
  return typeof content === "string" ? new TextEncoder().encode(content) : new Uint8Array(content);
};
const text = (content: string | Uint8Array) =>
  typeof content === "string" ? content : new TextDecoder().decode(content);
function existingExportRequest(from: string, before: string, locale: OutputLanguage) {
  const app = new Hono();
  mountAttendanceExportApi(
    app,
    { db: suite.db, exporter: selectTimeRecordExport(ALL_MODULES) },
    logger,
  );
  const query = new URLSearchParams({
    from,
    before,
    format: "xlsx",
    audience: "standard",
    locale,
  });
  return app.request(`/management-api/me/attendance/export?${query}`, { headers: { cookie } });
}
async function existingExport(from: string, before: string, locale: OutputLanguage) {
  const response = await existingExportRequest(from, before, locale);
  expect(response.status).toBe(200);
  return new Uint8Array(await response.arrayBuffer());
}
async function pdfText(content: string | Uint8Array) {
  const data = typeof content === "string" ? new TextEncoder().encode(content) : content;
  const loading = getDocument({ data: new Uint8Array(data), useSystemFonts: false });
  try {
    const pdf = await loading.promise;
    const pages = [];
    for (let i = 1; i <= pdf.numPages; i++)
      pages.push(
        (await (await pdf.getPage(i)).getTextContent()).items
          .flatMap((v) => ("str" in v ? [v.str] : []))
          .join(" "),
      );
    return pages.join("\n");
  } finally {
    await loading.destroy();
  }
}

describe("the server's working-time part", () => {
  it("declares the two time-record files under the owner server", () => {
    expect(TIME_RECORD_FILES).toEqual(["time-record.pdf", "time-record.xlsx"]);
    const parts = timeRecordPersonalData(ALL_MODULES);
    expect(parts.map((p) => [p.owner, p.part.files])).toEqual([["server", TIME_RECORD_FILES]]);
  });

  it("gives the same workbook parts as the existing own export, in each output language", async () => {
    regionalLocales.supported = true;
    for (const language of ["en", "es", "ca-ES", "ca-ES-valencia", "gl-ES"] as const) {
      const built = await files({ language });
      expect(built.map((f) => f.name)).toEqual(["time-record.pdf", "time-record.xlsx"]);
      const xlsx = xlsxBytes(built);
      expect(worksheetText(xlsx)).toContain("Martha Lewis");
      expect(unzipSync(xlsx)).toEqual(unzipSync(await existingExport(START, END, language)));
      const pdf = named(built, "time-record.pdf");
      expect(pdf).toBeInstanceOf(Uint8Array);
      expect(text(pdf).startsWith("%PDF-")).toBe(true);
    }
  });

  it.each(["ca-ES", "ca-ES-valencia", "gl-ES"] as const)(
    "refuses the own export in %s while the apps do not offer it",
    async (language) => {
      const response = await existingExportRequest(START, END, language);
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        error: { code: "management.request_invalid", params: { field: "locale" } },
      });
    },
  );

  it("writes the regional workbooks in their own words, not English or Catalan", async () => {
    const workbook = async (language: OutputLanguage) =>
      unzipSync(xlsxBytes(await files({ language })));
    const english = await workbook("en");
    const catalan = await workbook("ca-ES");
    expect(catalan).not.toEqual(english);
    expect(await workbook("ca-ES-valencia")).not.toEqual(catalan);
  });

  it("starts at her first local day and ends the day after her last entry", async () => {
    const xlsx = unzipSync(xlsxBytes(await files()));
    expect(xlsx).toEqual(unzipSync(await existingExport("2026-01-01", END, "en")));
    expect(xlsx).not.toEqual(unzipSync(await existingExport("2026-01-02", END, "en")));
    expect(xlsx).not.toEqual(unzipSync(await existingExport(START, "2026-03-20", "en")));
    expect(xlsx).not.toEqual(unzipSync(await existingExport("2025-12-15", END, "en")));
    expect(text(xlsx["xl/worksheets/sheet1.xml"]!)).toContain("2026-03-20");
  });

  it("runs to the day after the venue's date when that is later than her last entry", async () => {
    const xlsx = unzipSync(xlsxBytes(await files({ at: new Date("2026-05-01T12:00:00Z") })));
    expect(xlsx).toEqual(unzipSync(await existingExport(START, "2026-05-02", "en")));
    expect(xlsx).not.toEqual(unzipSync(await existingExport(START, END, "en")));
  });

  it("holds only her record", async () => {
    const built = await files();
    const sheet = worksheetText(xlsxBytes(built));
    expect(sheet).toContain("Martha Lewis");
    const pdf = await pdfText(named(built, "time-record.pdf"));
    expect(pdf).toContain("Martha Lewis");
    for (const content of [sheet, pdf]) {
      expect(content).not.toContain(COLLEAGUE_NAME);
      expect(content).not.toContain(colleagueId);
      expect(content).not.toContain("10:07");
      expect(content).not.toContain("11:07");
      expect(content).not.toContain("18:43");
      expect(content).not.toContain("19:43");
    }
  });

  it("adds no part without workforce, nor without workforce-es", () => {
    expect(timeRecordPersonalData(ALL_MODULES.filter((m) => m.name === "workforce-es"))).toEqual(
      [],
    );
    expect(timeRecordPersonalData(ALL_MODULES.filter((m) => m.name !== "workforce"))).toEqual([]);
    expect(timeRecordPersonalData(ALL_MODULES.filter((m) => m.name !== "workforce-es"))).toEqual(
      [],
    );
  });

  it("declares names that are valid and unique beside every module part", () => {
    expect(() =>
      validatePersonalDataParts([
        ...personalDataParts(ALL_MODULES),
        ...personalDataServerParts(ALL_MODULES, {} as Database),
      ]),
    ).not.toThrow();
  });
});

it.each([false, true])(
  "keeps own clock-entry JSON with Spanish rules enabled=%s",
  async (enabled) => {
    const original = await withTransaction(
      suite.db,
      async (tx) =>
        (await tx.select().from(timeEntries).where(eq(timeEntries.personId, marthaId)))[0]!,
    );
    await withTransaction(suite.db, (tx) =>
      new WorkforceBackend().requestCorrection(tx, {
        nodeId: original.nodeId,
        correctsEntryId: original.id,
        at: "2026-01-02T00:35:00.000Z",
        offsetMinutes: -120,
        reason: "Correct clock-in time",
        actorPersonId: marthaId,
        origin: jobOrigin("dashboard"),
      }),
    );
    const [manager] = await seedPersons(suite.db, [{ displayName: "Manager", role: "manager" }]);
    const day = { personId: marthaId, date: "2026-03-20" };
    const { approval } = await withTransaction(suite.db, (tx) => readAttendanceDay(tx, day));
    await withTransaction(suite.db, (tx) =>
      approveAttendanceDay(tx, {
        ...day,
        actorPersonId: manager!.id,
        nodeId: original.nodeId,
        digest: approval!.digest,
        origin: jobOrigin("dashboard"),
        now: new Date("2026-04-01T14:00:00Z"),
      }),
    );
    const modules = ALL_MODULES.filter((module) => enabled || module.name !== "workforce-es");
    const app = new Hono();
    mountPersonalDataExportApi(
      app,
      {
        db: suite.db,
        modules,
        serverParts: timeRecordPersonalData(modules),
        venueLocale: "en-GB",
        now: () => AT,
      },
      logger,
    );
    const response = await app.request("/management-api/me/personal-data/export", {
      headers: { cookie },
    });
    expect(response.status).toBe(200);
    const archive = unzipSync(new Uint8Array(await response.arrayBuffer()));
    expect(!!archive["time-record.xlsx"]).toBe(enabled);
    const payload = text(archive["clock-entries.json"]!);
    const { entries } = JSON.parse(payload);
    expect(entries).toHaveLength(8);
    expect(Object.keys(entries[0]).sort()).toEqual([
      "authorKind",
      "capturedBySource",
      "correctionActorId",
      "correctionDirection",
      "correctionReason",
      "correctionStatus",
      "correctsEntryId",
      "entryKind",
      "eventAt",
      "eventOffsetMinutes",
      "id",
      "missingEntryKind",
      "payPeriodClosureId",
      "personId",
      "recordedAt",
      "recordedByPersonId",
      "respondsToEntryId",
      "selfApproved",
    ]);
    expect(entries.map((entry: { personId: string }) => entry.personId)).toEqual(
      Array(8).fill(marthaId),
    );
    expect(entries[0]).toMatchObject({
      eventAt: "2026-01-02T00:30:00.000Z",
      eventOffsetMinutes: -120,
      entryKind: "in",
      capturedBySource: "dashboard",
    });
    expect(
      entries.find((entry: { entryKind: string }) => entry.entryKind === "correction"),
    ).toMatchObject({
      correctsEntryId: original.id,
      correctionReason: "Correct clock-in time",
      correctionStatus: "requested",
      correctionActorId: marthaId,
      recordedByPersonId: marthaId,
      selfApproved: false,
      authorKind: "worker",
      correctionDirection: "worker_request",
      missingEntryKind: null,
      respondsToEntryId: null,
      payPeriodClosureId: null,
    });
    expect(entries.filter((entry: object) => "approvalDigest" in entry)).toEqual([
      expect.objectContaining({
        entryKind: "day_approval",
        recordedByPersonId: manager!.id,
        approvalDigest: approval!.digest,
      }),
    ]);
    expect(payload).not.toContain(colleagueId);
    expect(payload).not.toContain(COLLEAGUE_NAME);
    expect(payload).not.toContain("Martha Lewis");
  },
);
