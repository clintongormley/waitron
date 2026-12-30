import { mountStillToDo, STILL_TO_DO } from "./still-to-do.js";
import { eq, ne } from "drizzle-orm";
import { Hono } from "hono";
import { expect, it } from "vitest";
import { putCredential } from "@waitron/credentials";
import {
  dashboardSessions,
  departments,
  devices,
  printers,
  RECOVERY_PACK_SETTINGS,
  saveSettings,
  withTransaction,
} from "@waitron/db";
import {
  seedDepartmentReceipt,
  seedDeviceProfiles,
  seedDevice,
  seedVenue,
} from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { openManagementSession } from "@waitron/identity/test/fixtures.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { paidEmailRouting } from "./paid-email-routing.js";
import { writeStreamSettings } from "./stream-host.js";
import { writeArchiveSettings } from "./archive-settings.js";
import { PACK_ARCHIVES, PACK_BUCKET, PACK_RING } from "./testing/recovery-pack-make.js";
import { saveSmtpForTest } from "./testing/saved-smtp.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const url = "/management-api/still-to-do";

async function setup(live = true) {
  const db = suite.db;
  await seedVenue(db);
  const admin = await openManagementSession(db, "admin");
  const app = new Hono();
  let cloud = false;
  const mail = paidEmailRouting(
    db,
    PACK_RING,
    { onboardingIntent: "live", devMode: false },
    {
      paidEmailRelayEnabled: async () => cloud,
    },
  );
  mountStillToDo(
    app,
    { db, live, invoiceEmailAvailableIn: mail.invoiceEmailAvailableIn },
    () => {},
  );
  const request = (body?: unknown, token = admin.token) =>
    app.request(url, {
      headers: { cookie: MANAGEMENT_COOKIE + "=" + token, "Content-Type": "application/json" },
      ...(body === undefined ? {} : { method: "PUT", body: JSON.stringify(body) }),
    });
  return {
    request,
    read: async (token?: string) => {
      const response = await request(undefined, token);
      expect(response.status).toBe(200);
      return response.json();
    },
    enableCloud: () => {
      cloud = true;
    },
  };
}

it("reports unfinished setup and drops completed rows, even after the first till was deleted", async () => {
  const { read } = await setup();
  expect(await read()).toEqual(["tills", "cards", "email", "backups"]);
  await withTransaction(suite.db, (tx) =>
    saveSettings(tx, STILL_TO_DO, {
      doc: { dismissed: [], hadStripe: true },
      expectedRevision: 0,
      personId: null,
    }),
  );
  await withTransaction(suite.db, (tx) =>
    writeArchiveSettings(
      tx,
      PACK_RING,
      {
        ...PACK_ARCHIVES,
        destinations: [{ kind: "local-fs", id: "primary", dir: "/var/backups" }],
      },
      null,
    ),
  );
  expect(await read()).toEqual(["tills", "stripe", "email", "backups"]);
  await seedDevice(suite.db);
  await suite.db
    .update(devices)
    .set({ active: false, deletedAt: new Date().toISOString(), tokenHash: "" });
  await withTransaction(suite.db, async (tx) => {
    await saveSettings(tx, RECOVERY_PACK_SETTINGS, {
      doc: { pending: true },
      expectedRevision: 0,
      personId: null,
    });
    await saveSmtpForTest(tx, PACK_RING, {
      url: "smtp://mail.example.test",
      from: "venue@example.test",
    });
    await writeStreamSettings(tx, PACK_RING, PACK_BUCKET, null);
    await putCredential(tx, PACK_RING, {
      personId: null,
      purpose: "payments.stripe",
      value: {
        secretKey: "sk_test_probe",
        webhookSecret: "whsec_probe",
        successUrl: "https://example.test/ok",
        cancelUrl: "https://example.test/no",
      },
    });
  });
  expect(await read()).toEqual(["pack"]);
});

it("shares dismissals across administrators and undoes only the selected row", async () => {
  const { request, read, enableCloud } = await setup();
  const other = await openManagementSession(suite.db, "admin");
  enableCloud();
  expect(await read()).toEqual(["tills", "cards", "backups"]);
  for (const row of ["cards", "backups"]) {
    expect((await request({ row, dismissed: true })).status).toBe(200);
  }
  expect(await read(other.token)).toEqual(["tills"]);
  expect((await request({ row: "cards", dismissed: false }, other.token)).status).toBe(200);
  expect(await read()).toEqual(["tills", "cards"]);
  for (const row of ["pack", "tills"]) {
    expect((await request({ row, dismissed: true })).status).toBe(400);
  }
});

it.each(["staff", "manager"] as const)("refuses both operations for %s", async (role) => {
  const { request } = await setup();
  const staff = await openManagementSession(suite.db, role);
  for (const body of [undefined, { row: "email", dismissed: true }]) {
    expect.soft((await request(body, staff.token)).status).toBe(403);
  }
});

it("has no list outside Live", async () => {
  const { read, request } = await setup(false);
  expect((await request({ row: "cards", dismissed: true })).status).toBe(400);
  expect(await read()).toEqual([]);
});

it("a kitchen display leaves Tills open and the read does not extend the session", async () => {
  const { read } = await setup();
  const [profile] = await seedDeviceProfiles(suite.db, { name: "Kitchen", formFactor: "kds" });
  await seedDevice(suite.db, { profileId: profile!.id });
  const lastSeenAt = new Date(Date.now() - 120000).toISOString();
  await suite.db.update(dashboardSessions).set({ lastSeenAt });
  expect(await read()).toContain("tills");
  expect(
    await suite.db.select({ lastSeenAt: dashboardSessions.lastSeenAt }).from(dashboardSessions),
  ).toEqual([{ lastSeenAt }]);
});

async function saveMailServer() {
  await withTransaction(suite.db, (tx) =>
    saveSmtpForTest(tx, PACK_RING, {
      url: "smtp://mail.example.test",
      from: "venue@example.test",
    }),
  );
}

async function addDepartment(
  name: string,
  values: { isDefault?: boolean; active?: boolean; email?: string } = {},
) {
  const { email, ...rest } = values;
  const [row] = await suite.db
    .insert(departments)
    .values({ name, tradingName: name + " trading", ...rest })
    .returning();
  if (email !== undefined) await seedDepartmentReceipt(suite.db, row!.id, { email });
  return { id: row!.id, name };
}

async function addTill(printing: boolean) {
  const { deviceId } = await seedDevice(suite.db);
  if (printing) {
    const [printer] = await suite.db
      .insert(printers)
      .values({ name: "Bar printer", transport: "network_tcp", host: "10.0.0.9" })
      .returning({ id: printers.id });
    await suite.db
      .update(devices)
      .set({ receiptPrinterId: printer!.id })
      .where(eq(devices.id, deviceId));
  }
  return deviceId;
}

const emailRowsOf = (rows: unknown[]) =>
  rows.filter((row) => !["pack", "tills", "cards", "stripe", "backups"].includes(row as string));

it("names the default department while it has no contact email", async () => {
  const { read } = await setup();
  await saveMailServer();
  await addTill(true);
  await addDepartment("Bar", { email: "bar@example.test" });
  const restaurant = await addDepartment("Restaurant", { isDefault: true });
  expect(await read()).toEqual(["cards", { row: "contact", department: restaurant }, "backups"]);
  await seedDepartmentReceipt(suite.db, restaurant.id, { email: "hello@example.test" });
  expect(await read()).toEqual(["cards", "backups"]);
});

it("asks for a mail server before a contact email", async () => {
  const { read } = await setup();
  await addTill(true);
  await addDepartment("Restaurant", { isDefault: true });
  expect(emailRowsOf(await read())).toEqual(["email"]);
});

it("has no contact row without an active default department", async () => {
  const { read } = await setup();
  await saveMailServer();
  await addTill(false);
  await addDepartment("Restaurant", { isDefault: true, active: false });
  expect(emailRowsOf(await read())).toEqual([]);
});

it("dismisses a missing contact email as Email", async () => {
  const { read, request } = await setup();
  await saveMailServer();
  await addTill(true);
  await addDepartment("Restaurant", { isDefault: true });
  expect((await request({ row: "email", dismissed: true })).status).toBe(200);
  expect(emailRowsOf(await read())).toEqual([]);
});

it.each(["mail server", "contact email"])(
  "brings a dismissed Email back for a missing %s while no till has a receipt printer",
  async (missing) => {
    const { read, request } = await setup();
    const restaurant = await addDepartment("Restaurant", { isDefault: true });
    if (missing === "contact email") await saveMailServer();
    await request({ row: "email", dismissed: true });
    expect(emailRowsOf(await read())).toEqual([]);
    const deviceId = await addTill(false);
    expect(emailRowsOf(await read())).toEqual([
      missing === "mail server"
        ? "email_unprinted"
        : { row: "contact_unprinted", department: restaurant },
    ]);
    await addTill(true);
    expect(emailRowsOf(await read())).toEqual([]);
    await request({ row: "email", dismissed: false });
    expect(emailRowsOf(await read())).toEqual([
      missing === "mail server" ? "email" : { row: "contact", department: restaurant },
    ]);
    await suite.db.update(devices).set({ active: false }).where(ne(devices.id, deviceId));
    expect(emailRowsOf(await read())).toEqual([
      missing === "mail server"
        ? "email_unprinted"
        : { row: "contact_unprinted", department: restaurant },
    ]);
  },
);

it("keeps Dismiss once every till is retired", async () => {
  const { read } = await setup();
  await addTill(false);
  await suite.db.update(devices).set({ active: false });
  expect(emailRowsOf(await read())).toEqual(["email"]);
});
