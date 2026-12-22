import { Hono } from "hono";
import { eq } from "drizzle-orm";
import { beforeEach, expect, it } from "vitest";
import { CORE_MIGRATIONS, withTransaction, workingOrders } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { startManagementSession } from "@waitron/identity";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import {
  seedOpenOrder,
  seedVenueDevice,
  seedVenueWithSeries,
} from "@waitron/reporting/test/fixtures.js";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import type { SupportedLocale } from "@waitron/shared";
import { fixturePinHash } from "./testing/known-secret-hashes.js";
import { worksheetRows, worksheetText } from "./testing/xlsx-rows.js";
import { leaveOpenBillsForStaffTx } from "./bills-left-for-staff.js";
import { mountReportApi } from "./report-api.js";
import { COPIED_BILLS_REPORT_WORDS } from "./i18n/copied-bills-report.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });
const path = "/management-api/reports/copied-bills";
const cookies: Record<"staff" | "supervisor" | "manager", string> = {
  staff: "",
  supervisor: "",
  manager: "",
};
let app: Hono;
let nodeId: string;

beforeEach(async () => {
  const venue = await seedVenueWithSeries(suite.db);
  nodeId = venue.nodeId;
  await withTransaction(suite.db, async (tx) => {
    for (const role of ["staff", "supervisor", "manager"] as const) {
      const [person] = await seedPersons(tx, {
        displayName: role,
        role,
        pinHash: fixturePinHash("1234"),
      });
      const session = await startManagementSession(tx, {
        method: "password",
        personId: person!.id,
      });
      cookies[role] = `${MANAGEMENT_COOKIE}=${session.token}`;
    }
  });
  app = new Hono();
  mountReportApi(app, { db: suite.db, cfg: { nodeId }, venueLocale: "en-GB" }, () => {});
});

/** Open bills numbered `numbers`, each opened a minute after the one before, then marked by a
 * restore. */
async function markedBills(...numbers: number[]): Promise<void> {
  const deviceId = await seedVenueDevice(suite.db);
  for (const [index, number] of numbers.entries()) {
    const { orderId } = await seedOpenOrder(
      suite.db,
      { deviceId, nodeId: nodeId as never },
      number,
    );
    await suite.db
      .update(workingOrders)
      .set({ openedAt: `2026-11-30T20:0${index}:00.000Z` })
      .where(eq(workingOrders.id, orderId));
  }
  await withTransaction(suite.db, (tx) => leaveOpenBillsForStaffTx(tx, "restore"));
}

it("a supervisor reads the list", async () => {
  await markedBills(7);
  const res = await app.request(path, { headers: { cookie: cookies.supervisor } });
  expect(res.status).toBe(200);
  expect(res.headers.get("cache-control")).toBe("no-store");
  const body = (await res.json()) as { rows: { orderNumber: number; ending: string }[] };
  expect(body).toMatchObject({ timeZone: "Europe/Madrid" });
  expect(body.rows).toHaveLength(1);
  expect(body.rows[0]).toMatchObject({
    orderNumber: 7,
    ending: "not_answered",
    markedBy: "restore",
  });
});

it("staff without report.view is refused", async () => {
  const res = await app.request(path, { headers: { cookie: cookies.staff } });
  expect(res.status).toBe(403);
  expect(await res.json()).toMatchObject({ error: { code: "authorization.not_permitted" } });
});

it("a supervisor cannot download it", async () => {
  const res = await app.request(`${path}/download`, { headers: { cookie: cookies.supervisor } });
  expect(res.status).toBe(403);
});

it("a manager downloads the same bills as the list", async () => {
  await markedBills(1, 2, 3);
  const list = (await (
    await app.request(path, { headers: { cookie: cookies.manager } })
  ).json()) as { rows: { orderNumber: number }[] };
  const res = await app.request(`${path}/download`, { headers: { cookie: cookies.manager } });
  expect(res.status).toBe(200);
  expect(res.headers.get("content-disposition")).toMatch(
    /^attachment; filename="copied-bills-\d{4}-\d{2}-\d{2}\.xlsx"$/,
  );
  const bytes = new Uint8Array(await res.arrayBuffer());
  const rows = worksheetRows(worksheetText(bytes));
  expect(rows).toHaveLength(list.rows.length + 1);
  expect(rows.slice(1).map((row) => row[2])).toEqual(
    list.rows.map((row) => `No. ${row.orderNumber}`),
  );
  expect(list.rows.map((row) => row.orderNumber)).toEqual([3, 2, 1]);
});

it.each(["ca-ES", "ca-ES-valencia", "gl-ES"] as const)(
  "a %s venue downloads the workbook in its language",
  async (venueLocale) => {
    await markedBills(1);
    const regional = new Hono();
    // Staged: not yet a supported locale, so the venue's setting is forced here.
    const locale = venueLocale as unknown as SupportedLocale;
    mountReportApi(regional, { db: suite.db, cfg: { nodeId }, venueLocale: locale }, () => {});
    const res = await regional.request(`${path}/download`, {
      headers: { cookie: cookies.manager },
    });
    expect(res.status).toBe(200);
    const rows = worksheetRows(worksheetText(new Uint8Array(await res.arrayBuffer())));
    const words = COPIED_BILLS_REPORT_WORDS[venueLocale];
    expect(rows[0]).toEqual([...words.columns]);
    expect(rows[1]![2]).toBe(words.orderNumber(1));
  },
);
