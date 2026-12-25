import { randomUUID } from "node:crypto";
import { seedModuleSettings } from "../test/module-settings.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { setFreshManagementSignIn } from "./testing/fresh-management-sign-in.js";
import { mkdtemp, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { eq, sql } from "drizzle-orm";
import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { drawerOpens, personStaffRoles, stampDeployment, withTransaction } from "@waitron/db";
import { seedWorkingOrder } from "@waitron/db/testing/seed.js";
import { bookings } from "@waitron/bookings";
import { createMenu, previewMenu, publishMenu } from "@waitron/menu";
import { payments } from "@waitron/payments";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { startManagementSession } from "@waitron/identity";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { ALL_MODULES } from "./modules.js";
import type { StartedServer } from "./boot.js";
import { createClockVenue } from "./testing/clock-venue.js";
import { ephemeralServerFixture } from "./testing/ephemeral-server-fixture.js";
import { copyMigrationsRoot, awaitListening } from "./testing/boot-harness.js";
import { freePorts } from "./testing/free-ports.js";

vi.mock("@hono/node-server", async () => {
  const { ephemeralHttpMock } = await import("./testing/ephemeral-listener.js");
  return ephemeralHttpMock();
});

const { beforeServerStarts, startServer, httpPort } = ephemeralServerFixture();
const disabled = new Set(["fiscal-none"]);
const modules = ALL_MODULES.filter((m) => !disabled.has(m.name));
const suite = useVenueDb({
  migrations: migrationOptionsFor(
    manifestSets().filter((s) => !disabled.has(s.name)),
    null,
  ),
});

describe("the personal-data downloads in a real start", () => {
  it("answers a signed-in person with their own profile, gives an administrator another person's, and refuses a manager, in primary mode", async () => {
    beforeServerStarts();
    const venue = await createClockVenue(suite.db, () => new Date(), modules);
    const session = await withTransaction(suite.db, (tx) =>
      startManagementSession(tx, { method: "password", personId: venue.personId }),
    );
    const clockedIn = await venue.app.request("/api/clock/in", {
      method: "POST",
      headers: { cookie: venue.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ expectedEntryId: null }),
    });
    expect(clockedIn.status).toBe(200);
    await suite.db.insert(drawerOpens).values({
      reason: "manual",
      personId: venue.personId,
      deviceId: venue.deviceId,
      openedAt: new Date("2026-05-01T09:30:00.000Z"),
    });
    const order = await seedWorkingOrder(suite.db, { orderNumber: 41 });
    const decidedAt = "2026-05-01T09:50:00.000Z";
    await suite.db.insert(payments).values({
      workingOrderId: order.id,
      source: "device",
      deviceId: venue.deviceId,
      provider: "stripe",
      paymentRef: "held-payment",
      requestedBy: venue.personId,
      createdAt: decidedAt,
      amount: 1800,
      state: "captured",
      heldAt: "2026-05-01T09:45:00.000Z",
      holdProviderAmount: 1700,
      holdOutcome: "put_on_bill",
      holdDecidedAt: decidedAt,
      holdDecidedBy: venue.personId,
    });
    const menu = await withTransaction(suite.db, async (tx) => {
      const { id } = await createMenu(tx, { name: "Lunch Menu" });
      const { hash } = await previewMenu(tx, id);
      await publishMenu(tx, id, hash, venue.personId, { at: new Date(decidedAt) });
      return id;
    });
    const [booking] = await suite.db
      .insert(bookings)
      .values({
        bookingDate: "2026-05-10",
        bookingTime: "19:00",
        partySize: 2,
        contactName: "Private guest",
        createdBy: venue.personId,
        createdAt: decidedAt,
      })
      .returning({ id: bookings.id });
    await suite.db.delete(personStaffRoles).where(eq(personStaffRoles.personId, venue.personId));
    const [admin, manager] = await seedPersons(suite.db, [
      { displayName: "Ada Admin", email: "ada@example.test", role: "admin" },
      { displayName: "Mia Manager", email: "mia@example.test", role: "manager" },
    ]);
    const [adminSession, managerSession] = await withTransaction(suite.db, async (tx) => {
      const adminSession = await startManagementSession(tx, {
        method: "password",
        personId: admin!.id,
      });
      await setFreshManagementSignIn(tx, adminSession.token);
      return [
        adminSession,
        await startManagementSession(tx, { method: "password", personId: manager!.id }),
      ];
    });
    await stampDeployment(suite.db, "preproduction");
    const scratch = await mkdtemp(join(tmpdir(), "waitron-personal-data-boot-"));
    let server: StartedServer | undefined;
    try {
      await copyMigrationsRoot(join(scratch, "migrations"));
      await seedModuleSettings(suite.db, Object.fromEntries([...disabled].map((m) => [m, false])));
      const database = suite.db.all<{ file: string }>(sql`pragma database_list`)[0]!.file;
      const [port] = await freePorts(1);
      server = await startServer({
        WAITRON_HTTP_LANDING_PORT: "0",
        WAITRON_HTTP_PORT: String(port),
        WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 5).toString("base64"),
        WAITRON_CREDENTIALS_KEY_VERSION: "1",
        WAITRON_STATE_DIR: scratch,
        WAITRON_VENUE_DIR: dirname(database),
        WAITRON_NODE_ID: venue.cfg.nodeId,
        WAITRON_MIGRATIONS_DIR: join(scratch, "migrations"),
        WAITRON_ENV: "preproduction",
      });
      await awaitListening(httpPort());
      const ownUrl = `http://127.0.0.1:${httpPort()}/management-api/me/personal-data/export`;
      const response = await fetch(ownUrl, {
        headers: { cookie: `${MANAGEMENT_COOKIE}=${session.token}` },
      });
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toBe("application/zip");
      const files = unzipSync(new Uint8Array(await response.arrayBuffer()));
      const profile = JSON.parse(strFromU8(files["profile.json"]!)) as Record<string, unknown>;
      expect([profile.id, profile.displayName]).toEqual([venue.personId, "Anna"]);
      expect(strFromU8(files["README.txt"]!).split("\n")[0]).toContain("Clock venue SL");
      expect([
        Object.hasOwn(files, "time-record.xlsx"),
        Object.hasOwn(files, "time-record.pdf"),
        Object.hasOwn(files, "staff-roles.json"),
        Object.hasOwn(files, "actions.json"),
      ]).toEqual([true, true, false, true]);
      const actions = JSON.parse(strFromU8(files["actions.json"]!)) as {
        drawerOpenings: { reason: string; at: string; yourPart: string[] }[];
      };
      expect(
        actions.drawerOpenings.map(({ reason, at, yourPart }) => ({ reason, at, yourPart })),
      ).toEqual([{ reason: "manual", at: "2026-05-01T09:30:00.000Z", yourPart: ["opened"] }]);

      expect(JSON.parse(strFromU8(files["payment-actions.json"]!))).toEqual({
        requests: [{ order: 41, amount: "18.00", at: decidedAt }],
        resolutions: [],
        refunds: [],
      });
      expect(strFromU8(files["README.txt"]!)).toContain("- payment-actions.json: ");
      expect(JSON.parse(strFromU8(files["payment-holds.json"]!))).toEqual({
        entries: [{ order: 41, decision: "put_on_bill", at: decidedAt }],
      });
      expect(strFromU8(files["README.txt"]!)).toContain("- payment-holds.json: ");

      const menuFile = "menu-publications.json";
      const bookingFile = "bookings-created.json";
      expect(files).toHaveProperty([menuFile]);
      expect(files).toHaveProperty([bookingFile]);
      expect(JSON.parse(strFromU8(files[menuFile]!))).toEqual({
        entries: [
          { menuId: menu, menuName: "Lunch Menu", edition: 1, action: "created", at: decidedAt },
        ],
      });
      expect(JSON.parse(strFromU8(files[bookingFile]!))).toEqual({
        entries: [{ bookingId: booking!.id, at: decidedAt }],
      });

      const url = `http://127.0.0.1:${httpPort()}/management-api/staff/${venue.personId}/personal-data/export`;
      const other = await fetch(url, {
        headers: { cookie: `${MANAGEMENT_COOKIE}=${adminSession.token}` },
      });
      expect(other.status).toBe(200);
      expect(other.headers.get("content-type")).toBe("application/zip");
      const otherFiles = unzipSync(new Uint8Array(await other.arrayBuffer()));
      const otherProfile = JSON.parse(strFromU8(otherFiles["profile.json"]!)) as Record<
        string,
        unknown
      >;
      expect([otherProfile.id, otherProfile.displayName]).toEqual([venue.personId, "Anna"]);
      expect(otherFiles["payment-actions.json"]).toEqual(files["payment-actions.json"]);
      expect(otherFiles["payment-holds.json"]).toEqual(files["payment-holds.json"]);

      expect(otherFiles[menuFile]).toEqual(files[menuFile]);
      expect(otherFiles[bookingFile]).toEqual(files[bookingFile]);

      const colleague = await fetch(ownUrl, {
        headers: { cookie: `${MANAGEMENT_COOKIE}=${managerSession.token}` },
      });
      expect(colleague.status).toBe(200);
      const colleagueFiles = unzipSync(new Uint8Array(await colleague.arrayBuffer()));
      expect(JSON.parse(strFromU8(colleagueFiles["profile.json"]!))).toMatchObject({
        id: manager!.id,
      });
      expect(Object.keys(colleagueFiles)).not.toContain("payment-actions.json");
      expect(Object.keys(colleagueFiles)).not.toContain("payment-holds.json");
      expect(Object.keys(colleagueFiles)).not.toContain("actions.json");
      expect(colleagueFiles).not.toHaveProperty([menuFile]);
      expect(colleagueFiles).not.toHaveProperty([bookingFile]);

      const refused = await fetch(url, {
        headers: { cookie: `${MANAGEMENT_COOKIE}=${managerSession.token}` },
      });
      expect(refused.status).toBe(403);
      expect(await refused.json()).toEqual({
        error: {
          code: "authorization.not_permitted",
          params: { permission: "personal_data.export" },
        },
      });

      const invoiceCustomers = `http://127.0.0.1:${httpPort()}/management-api/invoice-customers/personal-data`;
      const search = `${invoiceCustomers}?taxId=12345678Z`;
      const download = `${invoiceCustomers}/export?taxId=12345678Z`;
      const adminCookie = { cookie: `${MANAGEMENT_COOKIE}=${adminSession.token}` };
      const found = await fetch(search, { headers: adminCookie });
      expect(found.status).toBe(200);
      expect(await found.json()).toEqual({ taxId: "12345678Z", invoices: [] });
      const missing = await fetch(download, { headers: adminCookie });
      expect(missing.status).toBe(404);
      expect(await missing.json()).toEqual({
        error: { code: "invoice_customer.not_found", params: {} },
      });
      const managerCookie = { cookie: `${MANAGEMENT_COOKIE}=${managerSession.token}` };
      for (const target of [search, download]) {
        const managerRefused = await fetch(target, { headers: managerCookie });
        expect(managerRefused.status).toBe(403);
        expect(await managerRefused.json()).toEqual({
          error: {
            code: "authorization.not_permitted",
            params: { permission: "personal_data.export" },
          },
        });
      }
      const copy = (cookie: Record<string, string>) =>
        fetch(`http://127.0.0.1:${httpPort()}/management-api/customers/copy`, {
          method: "POST",
          headers: { ...cookie, "content-type": "application/json" },
          body: JSON.stringify({ visitIds: [randomUUID()] }),
        });
      expect((await copy(managerCookie)).status).toBe(403);
      const noVisit = await copy(adminCookie);
      expect(noVisit.status).toBe(404);
      expect(await noVisit.json()).toEqual({
        error: { code: "invoice_customer.not_found", params: {} },
      });
    } finally {
      await server?.close();
      await rm(scratch, { recursive: true, force: true });
    }
    beforeServerStarts();
  }, 60_000);
});
