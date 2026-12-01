import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { strFromU8, unzipSync } from "fflate";
import { Hono } from "hono";
import { beforeEach, describe, expect, it } from "vitest";
import { CORE_MIGRATIONS, takeawayVatCorrections, withTransaction } from "@waitron/db";
import { createProduct } from "@waitron/menu";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { startManagementSession } from "@waitron/identity";
import { seedSale, seedVenueWithSeries, TICKET } from "@waitron/reporting/test/fixtures.js";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import type { SupportedLocale } from "@waitron/shared";
import { CORRECTIONS_REPORT_WORDS } from "./i18n/corrections-report.js";
import { fixturePinHash } from "./testing/known-secret-hashes.js";
import { mountReportApi } from "./report-api.js";
import { row, sheetNamed, worksheetRows } from "./testing/xlsx-rows.js";

describe("corrections download", () => {
  let nodeId = "";
  let managerCookie = "";
  let supervisorCookie = "";
  let managerId = "";
  const suite = useVenueDb({ migrations: [CORE_MIGRATIONS], timeoutMs: 60_000 });

  beforeEach(async () => {
    const db = suite.db;
    const venue = await seedVenueWithSeries(db);
    nodeId = venue.nodeId;
    // The August example: stamped 1 April, really 31 March, its replacement made in August.
    const ticket = await seedSale(db, venue, {
      ...TICKET,
      invoiceNumber: 1,
      issuedAt: "2026-04-01T10:00:00.000Z",
    });
    await seedSale(db, venue, {
      ...TICKET,
      invoiceNumber: 2,
      issuedAt: "2026-08-12T10:00:00.000Z",
      correctsSaleId: ticket,
      replacesOriginal: true,
      supplyDay: "2026-03-31",
    });
    // A late ticket: issued in April for a sale on 30 March.
    await seedSale(db, venue, {
      ...TICKET,
      invoiceNumber: 3,
      issuedAt: "2026-04-02T10:00:00.000Z",
      supplyDay: "2026-03-30",
    });
    await withTransaction(db, async (tx) => {
      for (const role of ["manager", "supervisor"] as const) {
        const [person] = await seedPersons(tx, {
          displayName: `The ${role}`,
          pinHash: fixturePinHash("1234"),
          role,
        });
        const session = await startManagementSession(tx, {
          method: "password",
          personId: person!.id,
        });
        const cookie = `${MANAGEMENT_COOKIE}=${session.token}`;
        if (role === "manager") {
          managerCookie = cookie;
          managerId = person!.id;
        } else supervisorCookie = cookie;
      }
    });
  });

  const send = (
    query: string,
    cookie: string,
    venueLocale: SupportedLocale = "en-GB",
    report = "corrections",
  ) => {
    const app = new Hono();
    mountReportApi(app, { db: suite.db, cfg: { nodeId }, venueLocale }, () => {});
    return app.request(`/management-api/reports/${report}?${query}`, { headers: { cookie } });
  };

  const RECORDING = "0b5f2b9e-7c1d-4d0e-9a51-3f7a3d2c9e10";
  const recordWine = () =>
    withTransaction(suite.db, async (tx) => {
      const wine = await createProduct(tx, {
        categoryId: null,
        name: "Bottle of house red",
        pricingUnit: "each",
        unitPrice: "8.00",
        takeawayVatRate: "10.00",
      });
      await tx.insert(takeawayVatCorrections).values({
        recordingId: RECORDING,
        recordingSeq: 1,
        productId: wine.id,
        rate: 2100,
        startsOn: "2026-09-15",
        recordedOn: "2026-11-29",
        recordedAt: "2026-11-29T10:00:00.000Z",
        recordedBy: managerId,
      });
    });

  const sheets = async (response: Response) => {
    const files = unzipSync(new Uint8Array(await response.arrayBuffer()));
    return {
      workbook: strFromU8(files["xl/workbook.xml"]!),
      summary: strFromU8(files["xl/worksheets/sheet1.xml"]!),
      rows: strFromU8(files["xl/worksheets/sheet2.xml"]!),
      free: files["xl/worksheets/sheet3.xml"] && strFromU8(files["xl/worksheets/sheet3.xml"]),
    };
  };

  it.each([
    ["en-GB", "Summary", "Corrections", "Date moved out", "Date moved in", "Reduction", "Addition"],
    [
      "es-ES",
      CORRECTIONS_REPORT_WORDS.es.summarySheet,
      CORRECTIONS_REPORT_WORDS.es.rowsSheet,
      CORRECTIONS_REPORT_WORDS.es.kinds.date_moved_out,
      CORRECTIONS_REPORT_WORDS.es.kinds.date_moved_in,
      CORRECTIONS_REPORT_WORDS.es.directions.reduction,
      CORRECTIONS_REPORT_WORDS.es.directions.addition,
    ],
  ] as const)(
    "serves a manager the August example's corrections for the third quarter (%s)",
    async (locale, summaryName, rowsName, movedOut, movedIn, reduction, addition) => {
      const response = await send("year=2026&period=3T", managerCookie, locale);
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toBe(
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      );
      expect(response.headers.get("content-disposition")).toBe(
        'attachment; filename="corrections-2026-3T.xlsx"',
      );
      expect(response.headers.get("cache-control")).toBe("no-store");
      const { workbook, summary, rows } = await sheets(response);
      expect(workbook).toContain(`<sheet name="${summaryName}"`);
      expect(workbook).toContain(`<sheet name="${rowsName}"`);
      expect(row(summary, 2)).toEqual(["2026-3T", "2026-1T", "10.00", addition, "11.00", "1.10"]);
      expect(row(summary, 3)).toEqual([
        "2026-3T",
        "2026-2T",
        "10.00",
        reduction,
        "-11.00",
        "-1.10",
      ]);
      expect(summary.match(/<row /g)).toHaveLength(3);
      expect(row(rows, 2)).toEqual([
        "2026-08-12",
        movedOut,
        "A/2",
        "A/1",
        "2026-04-01",
        "2026-2T",
        "10.00",
        "-11.00",
        "-1.10",
        reduction,
      ]);
      expect(row(rows, 3)).toEqual([
        "2026-08-12",
        movedIn,
        "A/2",
        "A/1",
        "2026-04-01",
        "2026-1T",
        "10.00",
        "11.00",
        "1.10",
        addition,
      ]);
      expect(rows.match(/<row /g)).toHaveLength(3);
    },
  );

  it.each([
    ["en-GB", "Issued after its sale&apos;s period"],
    ["es-ES", CORRECTIONS_REPORT_WORDS.es.kinds.issued_late],
  ] as const)("names a late ticket's row by its kind (%s)", async (locale, late) => {
    const response = await send("year=2026&period=2t", managerCookie, locale);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toBe(
      'attachment; filename="corrections-2026-2T.xlsx"',
    );
    const { rows } = await sheets(response);
    expect(rows.match(/<row /g)).toHaveLength(2);
    expect(row(rows, 2).slice(0, 6)).toEqual(["2026-04-02", late, "A/3", "", "", "2026-1T"]);
  });

  it.each(["en-GB", "es-ES"] as const)(
    "carries the Given free sheet, its columns alone when nothing was given free (%s)",
    async (locale) => {
      const words = CORRECTIONS_REPORT_WORDS[locale === "en-GB" ? "en" : "es"];
      const response = await send("year=2026&period=3T", managerCookie, locale);
      expect(response.status).toBe(200);
      const { workbook, free } = await sheets(response);
      expect(workbook).toContain(`<sheet name="${words.freeSheet}"`);
      expect(row(free!, 1)).toEqual(words.freeColumns);
      expect(free!.match(/<row /g)).toHaveLength(1);
    },
  );

  it("refuses a person without report.export, a missing session, and a bad year or period", async () => {
    for (const [query, cookie, status, code, field] of [
      ["year=2026&period=3T", supervisorCookie, 403, "authorization.not_permitted", undefined],
      ["year=2026&period=3T", "", 401, "management_session.required", undefined],
      ["year=2026&period=13", managerCookie, 400, "management.request_invalid", "period"],
      ["year=2026", managerCookie, 400, "management.request_invalid", "period"],
      ["year=26&period=3T", managerCookie, 400, "management.request_invalid", "year"],
      ["year=9999&period=4T", managerCookie, 400, "management.request_invalid", "year"],
    ] as const) {
      const response = await send(query, cookie);
      expect(response.status).toBe(status);
      expect(response.headers.get("content-disposition")).toBeNull();
      const body = (await response.json()) as { error: { code: string; params?: unknown } };
      expect(body.error.code).toBe(code);
      if (field !== undefined) expect(body.error.params).toEqual({ field });
    }
  });

  describe("wrong VAT rates", () => {
    it.each([
      ["en-GB", "en"],
      ["es-ES", "es"],
    ] as const)(
      "serves the instant download of one recording as its sheet alone (%s)",
      async (locale, language) => {
        const words = CORRECTIONS_REPORT_WORDS[language];
        await recordWine();
        const response = await send(
          `recording=${RECORDING}`,
          managerCookie,
          locale,
          "wrong-vat-rates",
        );
        expect(response.status).toBe(200);
        expect(response.headers.get("content-disposition")).toBe(
          'attachment; filename="wrong-vat-rates-2026-11-29.xlsx"',
        );
        expect(response.headers.get("cache-control")).toBe("no-store");
        const files = unzipSync(new Uint8Array(await response.arrayBuffer()));
        expect(strFromU8(files["xl/workbook.xml"]!).match(/<sheet /g)).toHaveLength(1);
        const rows = worksheetRows(sheetNamed(files, words.wrongSheet)!);
        expect(rows[0]).toEqual([words.wrongTitle("Bottle of house red")]);
        expect(rows).toHaveLength(3);
      },
    );

    it("adds the sheet to the corrections workbook of the quarter it was recorded in, and says nothing was recorded in another", async () => {
      await recordWine();
      const words = CORRECTIONS_REPORT_WORDS.en;
      const fourth = unzipSync(
        new Uint8Array(await (await send("year=2026&period=4T", managerCookie)).arrayBuffer()),
      );
      expect(worksheetRows(sheetNamed(fourth, words.wrongSheet)!)[0]).toEqual([
        words.wrongTitle("Bottle of house red"),
      ]);
      const third = unzipSync(
        new Uint8Array(await (await send("year=2026&period=3T", managerCookie)).arrayBuffer()),
      );
      expect(worksheetRows(sheetNamed(third, words.wrongSheet)!)).toEqual([[words.wrongNothing]]);
    });

    it("refuses a person without report.export, a missing session, and a missing, malformed or unknown recording", async () => {
      await recordWine();
      for (const [query, cookie, status, code, field] of [
        [`recording=${RECORDING}`, supervisorCookie, 403, "authorization.not_permitted", undefined],
        [`recording=${RECORDING}`, "", 401, "management_session.required", undefined],
        ["", managerCookie, 400, "management.request_invalid", "recording"],
        ["recording=wine", managerCookie, 400, "management.request_invalid", "recording"],
        [
          "recording=7e0c1a52-4b3f-4f8e-8d2a-1c9b0e6f5a43",
          managerCookie,
          400,
          "management.request_invalid",
          "recording",
        ],
      ] as const) {
        const response = await send(query, cookie, "en-GB", "wrong-vat-rates");
        expect(response.status).toBe(status);
        expect(response.headers.get("content-disposition")).toBeNull();
        const body = (await response.json()) as { error: { code: string; params?: unknown } };
        expect(body.error.code).toBe(code);
        if (field !== undefined) expect(body.error.params).toEqual({ field });
      }
    });
  });
});
