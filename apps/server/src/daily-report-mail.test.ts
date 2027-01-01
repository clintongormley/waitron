import { setMailLogo } from "./testing/mail-logo.js";
import {
  expectedDailyReport,
  expectedGalicianDailyReport,
} from "./testing/i18n/report-mail-expected-words.js";
import { paidMailReaders } from "./paid-mail-retry.js";
import { Hono } from "hono";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { eq, sql } from "drizzle-orm";
import { expect, it, vi } from "vitest";
import {
  appendDrawerEntry,
  devices,
  finishDrawerClose,
  outgoingMail,
  readVenueClock,
  returnedRows,
  sales,
  saveDrawerCount,
  saveSettings,
  withTransaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedWorkingOrder } from "@waitron/db/testing/seed.js";
import { persons, startManagementSession } from "@waitron/identity";
import { seedPersons, setBuiltInRoleForTest } from "@waitron/identity/test/person-rows.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { payments } from "@waitron/payments";
import { paymentRefunds } from "@waitron/payments/src/schema/payment-refunds.js";
import { createPrinter } from "@waitron/printing";
import { seedSale, seedTender } from "@waitron/reporting/test/fixtures.js";
import { businessDayAt, decimal, deviceId, nodeId } from "@waitron/shared";
import { createDepartment } from "@waitron/venue-service";
import { dailyReportMail, queueDailyReportMail } from "./daily-report-mail.js";
import { DAILY_REPORT_MAIL_SETTINGS } from "./daily-report-mail-settings.js";
import { runMailPass } from "./mail-sender.js";
import { mountReportApi } from "./report-api.js";
import { DAILY_REPORT_EMAIL_WORDS } from "./i18n/daily-report-email.js";
import { provisionBillVenue } from "./testing/bill-venue.js";
import { recordSyntheticInvoice } from "./testing/synthetic-invoice.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});
const now = new Date("2026-10-13T06:00:00Z");
// The synthetic invoice is issued on this business day.
const businessDay = "2026-10-12";

function mailPass(nodeIdForMail: string, outsideHostname?: () => string | undefined) {
  const sent: { to: unknown; subject: unknown; text: unknown }[] = [];
  const deps = {
    db: suite.db,
    owners: [
      dailyReportMail({
        venueLanguage: "en",
        nodeId: nodeIdForMail,
        outsideHostname,
        signInMail: async () => true,
        managementOrigin: "https://box.test",
      }),
    ],
    now: () => now,
    isPrimary: () => true,
    signal: new AbortController().signal,
    resolveDelivery: async () => ({
      mode: "smtp" as const,
      smtp: { url: "smtps://smtp.example.test", from: "admin@example.test" },
    }),
    send: async (
      _smtp: unknown,
      { to, subject, text }: { to?: unknown; subject?: unknown; text?: unknown },
    ) => {
      sent.push({ to, subject, text });
      return { status: "sent" as const };
    },
    log: () => {},
  };
  return { deps, sent };
}

async function downloadReport(nodeId: string, token: string): Promise<string> {
  const app = new Hono();
  mountReportApi(app, { db: suite.db, cfg: { nodeId }, venueLocale: "es-ES" }, () => {});
  const response = await app.request(
    `/management-api/reports/daily-close?businessDay=${businessDay}&download=true`,
    { headers: { cookie: `${MANAGEMENT_COOKIE}=${token}` } },
  );
  expect(response.status).toBe(200);
  return response.text();
}

it.each([
  ["ca-ES", expectedDailyReport],
  ["ca-ES-valencia", expectedDailyReport],
  ["gl-ES", expectedGalicianDailyReport],
] as const)("sends the selected manager the %s report", async (locale, expected) => {
  const venue = await provisionBillVenue(suite.db);
  await recordSyntheticInvoice(suite.db, venue.cfg.nodeId, {
    full: false,
    operationDescription: "Coffee sale",
    quantity: "1.5",
  });
  await withTransaction(suite.db, async (tx) => {
    const [manager] = await seedPersons(tx, [
      { displayName: "Alex", email: "alex@example.test", role: "supervisor", locale },
    ]);
    await saveSettings(tx, DAILY_REPORT_MAIL_SETTINGS, {
      doc: { enabled: true, recipientIds: [manager!.id] },
      expectedRevision: 0,
      personId: null,
    });
    await queueDailyReportMail(tx, businessDay, now);
  });
  const { deps, sent } = mailPass(venue.cfg.nodeId);
  const [report] = await suite.db
    .select()
    .from(outgoingMail)
    .where(eq(outgoingMail.kind, "daily_report"));
  const owner = deps.owners[0]!;
  const claim = await owner.claim(suite.db, report!, now);
  if (!claim || !("prepared" in claim)) throw new Error("Missing regional report");
  expect((await owner.compose(claim.prepared, report!)).staffNotice?.locale).toBe(locale);
  await runMailPass(deps);
  expect(sent).toEqual([
    {
      to: "alex@example.test",
      subject: expected.split("\n").slice(1, 3).join(" · "),
      text: expected,
    },
  ]);
});
it("says in the box's own email, not in Waitron Cloud's, what an old box brought back that day", async () => {
  const venue = await provisionBillVenue(suite.db);
  await recordSyntheticInvoice(suite.db, venue.cfg.nodeId, {
    full: false,
    operationDescription: "Coffee sale",
    quantity: "1.5",
  });
  const [mail] = await withTransaction(suite.db, async (tx) => {
    const [sale] = await tx.select({ rowId: sales.id }).from(sales);
    await tx.insert(returnedRows).values({ ...sale!, returnedAt: now.toISOString() });
    const [manager] = await seedPersons(tx, [
      { displayName: "Alex", email: "alex@example.test", role: "supervisor", locale: "en-GB" },
    ]);
    await saveSettings(tx, DAILY_REPORT_MAIL_SETTINGS, {
      doc: { enabled: true, recipientIds: [manager!.id] },
      expectedRevision: 0,
      personId: null,
    });
    await queueDailyReportMail(tx, businessDayAt(await readVenueClock(tx), now), now);
    return tx.select().from(outgoingMail);
  });
  const [owner] = mailPass(venue.cfg.nodeId).deps.owners;
  const claim = await owner!.claim(suite.db, mail!, now);
  if (!claim || !("prepared" in claim)) throw new Error("The report was not claimed");
  const { text, staffNotice } = await owner!.compose(claim.prepared, mail!);
  expect(text).toContain("Includes older sales of €1.50 synced from the old box.");
  expect(JSON.stringify(staffNotice)).toContain('"gross":"1.50"');
  expect(JSON.stringify(staffNotice)).not.toContain("fromOldBox");
});

it("queues a report once per day and recipient and rechecks each recipient at send time", async () => {
  const venue = await provisionBillVenue(suite.db);
  await recordSyntheticInvoice(suite.db, venue.cfg.nodeId, {
    full: false,
    operationDescription: "Coffee sale",
    quantity: "1.5",
  });
  const [retained, revoked] = await withTransaction(suite.db, async (tx) => {
    const people = await seedPersons(tx, [
      { displayName: "Alex", email: "alex@example.test", role: "supervisor" },
      { displayName: "Sam", email: "sam@example.test", role: "manager" },
    ]);
    await tx.update(persons).set({ locale: "es-ES" }).where(eq(persons.id, people[0]!.id));
    await saveSettings(tx, DAILY_REPORT_MAIL_SETTINGS, {
      doc: { enabled: true, recipientIds: people.map(({ id }) => id) },
      expectedRevision: 0,
      personId: null,
    });
    await queueDailyReportMail(tx, businessDay, now);
    await queueDailyReportMail(tx, businessDay, now);
    await setBuiltInRoleForTest(tx, people[1]!.id, "staff");
    return people;
  });
  const queued = () =>
    suite.db.select().from(outgoingMail).where(eq(outgoingMail.kind, "daily_report"));
  expect((await queued()).map(({ personId }) => personId).sort()).toEqual(
    [retained!.id, revoked!.id].sort(),
  );
  const { deps, sent } = mailPass(venue.cfg.nodeId);
  const [owner] = deps.owners;
  const report = (await queued()).find((mail) => mail.personId === retained!.id)!;
  const calculateReport = vi.fn(owner!.claim);
  const available = paidMailReaders(
    [{ ...owner!, readRetry: calculateReport }],
    deps.now,
  ).available();
  expect(await available(suite.db, { ...report, recipient: "alex@example.test" })).toBe(true);
  expect(await available(suite.db, { ...report, recipient: "previous@example.test" })).toBe(false);
  await withTransaction(suite.db, (tx) =>
    saveSettings(tx, DAILY_REPORT_MAIL_SETTINGS, {
      doc: { enabled: true, recipientIds: [revoked!.id] },
      expectedRevision: 1,
      personId: null,
    }),
  );
  expect(await available(suite.db, { ...report, recipient: "alex@example.test" })).toBe(false);
  await withTransaction(suite.db, (tx) =>
    saveSettings(tx, DAILY_REPORT_MAIL_SETTINGS, {
      doc: { enabled: true, recipientIds: [retained!.id, revoked!.id] },
      expectedRevision: 2,
      personId: null,
    }),
  );
  expect(calculateReport).not.toHaveBeenCalled();
  await setMailLogo(suite.db);
  const claim = await owner!.claim(suite.db, report, now);
  if (!claim || !("prepared" in claim)) throw new Error("The report was not claimed");
  const example = await owner!.compose(
    {
      ...claim.prepared,
      facts: {
        ...claim.prepared.facts,
        totals: {
          received: decimal("0.00"),
          tips: "9.50",
          gross: "17.00",
          deferredPayments: decimal("6.00"),
          billsClosed: { count: 2, total: decimal("21.00") },
        },
      },
    },
    report,
  );
  expect(example.attachments).toMatchObject([{ cid: "logo@waitron" }]);
  expect(example.html).toContain("cid:logo@waitron");
  expect(example.html).toMatch(
    /17,00.*<tr>.*2 · 21,00.*<tr>.*0,00.*<tr>.*9,50.*<tr>.*6,00.*href="https:\/\/box.test\/sales\/daily-report\/2026-10-12"/s,
  );
  const notice = (await owner!.compose(claim.prepared, report)).staffNotice;
  if (notice?.class !== "daily_report") throw new Error("Missing Cloud report template");
  expect(notice.facts).toEqual({
    businessDay,
    salesUrl: "https://box.test/sales/daily-report/2026-10-12",
    totals: {
      received: "0.00",
      deferredPayments: "0.00",
      billsClosed: { count: 0, total: "0.00" },
      gross: "1.50",
      tips: "0.00",
    },
  });
  for (let pass = 0; pass < 2; pass++) await runMailPass(deps);
  expect(await runMailPass(deps)).toEqual({ processed: false });
  expect(sent).toEqual([
    {
      to: "alex@example.test",
      subject: DAILY_REPORT_EMAIL_WORDS.es.mailTitle + " · 12 oct 2026",
      text: expect.stringContaining("0,00"),
    },
  ]);
  const spanish = DAILY_REPORT_EMAIL_WORDS.es;
  expect(String(sent[0]?.text).split("\n").slice(1)).toEqual([
    spanish.mailTitle,
    "12 oct 2026",
    spanish.gross,
    "1,50 €",
    "",
    `${spanish.billsClosed}  0 · 0,00 €`,
    `${spanish.received}  0,00 €`,
    `${spanish.tips}  0,00 €`,
    `${spanish.deferred}  0,00 €`,
    "",
    `${spanish.fullReport}:`,
    "https://box.test/sales/daily-report/2026-10-12",
  ]);
  expect(sent[0]?.text).not.toContain("Coffee");
  expect(await queued()).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ personId: retained!.id, status: "sent" }),
      expect.objectContaining({ personId: revoked!.id, status: "cancelled" }),
    ]),
  );
});

it("reports a department's takings and the amount refunded on an outside payment", async () => {
  const venue = await provisionBillVenue(suite.db);
  const department = await withTransaction(suite.db, (tx) =>
    createDepartment(tx, { name: "Terrace" }),
  );
  const at = "2026-10-12T10:00:00.000Z";
  const saleId = await seedSale(
    suite.db,
    {
      nodeId: nodeId(venue.cfg.nodeId),
      deviceId: deviceId(venue.deviceId),
      seriesId: venue.seriesId,
    },
    {
      invoiceNumber: 1,
      issuedAt: at,
      total: "24.00",
      lines: [{ vatRate: "0.00", lineTotal: "24.00" }],
      receipt: {
        receiptDepartmentId: department.id,
        receiptTradingName: department.tradingName,
        receiptPrintsTradingName: true,
      },
    },
  );
  await seedTender(suite.db, { saleId }, { method: "cash", amount: "24.00", settledAt: at });

  const token = await withTransaction(suite.db, async (tx) => {
    await tx.update(devices).set({ label: "Terrace till" }).where(eq(devices.id, venue.deviceId));
    const order = await seedWorkingOrder(tx, {
      source: "device",
      deviceId: venue.deviceId,
      orderNumber: 77,
    });
    const [payment] = await tx
      .insert(payments)
      .values({
        workingOrderId: order.id,
        source: "device",
        deviceId: venue.deviceId,
        nodeId: venue.cfg.nodeId,
        provider: "manual",
        paymentRef: order.id,
        amount: 1234,
        state: "partially_refunded",
        settledAt: at,
        externalProvider: "other",
      })
      .returning();
    await tx.insert(paymentRefunds).values([
      { paymentId: payment!.id, amount: 303, state: "succeeded", createdAt: at },
      { paymentId: payment!.id, amount: 400, state: "failed" },
    ]);
    const [manager] = await seedPersons(tx, [
      { displayName: "Manager", email: "manager@example.test", role: "manager" },
    ]);
    await tx.update(persons).set({ locale: "en-GB" }).where(eq(persons.id, manager!.id));
    await saveSettings(tx, DAILY_REPORT_MAIL_SETTINGS, {
      doc: { enabled: true, recipientIds: [manager!.id] },
      expectedRevision: 0,
      personId: null,
    });
    await queueDailyReportMail(tx, businessDay, now);
    return (await startManagementSession(tx, { method: "password", personId: manager!.id })).token;
  });

  const text = await downloadReport(venue.cfg.nodeId, token);
  expect(text).toContain("\nTerrace till\nCash  €24.00  (Tips €0.00)");
  expect(text).toContain("\nTerrace\nBills closed  0 · €0.00\nCash  €24.00");
  expect(text).toContain("\nOutside payments\n#77  €12.34  (Refunded €3.03)");
  const { deps, sent } = mailPass(venue.cfg.nodeId);
  await runMailPass(deps);
  expect(sent.map(({ to }) => to)).toEqual(["manager@example.test"]);
  expect(sent[0]?.text).toMatch(
    /Total including VAT\n€24\.00\n\nBills closed[^\n]*\nPayments received[^\n]*\nTips[^\n]*\nDeferred payments[^\n]*\n\nView full report:\nhttps:\/\/box\.test\/sales\/daily-report\/2026-10-12$/,
  );
  expect(sent[0]?.text).not.toContain("Terrace till");

  await seedSale(
    suite.db,
    {
      nodeId: nodeId(venue.cfg.nodeId),
      deviceId: deviceId(venue.deviceId),
      seriesId: venue.seriesId,
    },
    {
      invoiceNumber: 2,
      issuedAt: "2026-10-12T11:00:00.000Z",
      total: "-4.00",
      correctsSaleId: saleId,
      lines: [{ vatRate: "0.00", lineTotal: "-4.00", quantity: "-0.167" }],
    },
  );
  const revised = await downloadReport(venue.cfg.nodeId, token);
  expect(text).toContain("Total including VAT  €24.00");
  expect(revised).toContain("Total including VAT  €20.00");
  expect(revised).toContain("Correctives  1");
});

it("downloads drawer counts and differences even on a day without sales", async () => {
  const venue = await provisionBillVenue(suite.db);
  const [esToken, enToken] = await withTransaction(suite.db, async (tx) => {
    const people = await seedPersons(tx, [
      { displayName: "Alex", email: "alex@example.test", role: "manager" },
      { displayName: "Sam", email: "sam@example.test", role: "manager" },
    ]);
    await tx.update(persons).set({ locale: "es-ES" }).where(eq(persons.id, people[0]!.id));
    await tx.update(persons).set({ locale: "en-GB" }).where(eq(persons.id, people[1]!.id));
    const actor = {
      nodeId: venue.cfg.nodeId,
      personId: people[0]!.id,
      recordedAt: "2026-10-12T15:00:00.000Z",
    };
    const drawer = await createPrinter(tx, {
      name: "History drawer",
      transport: "network_tcp",
      host: "history-drawer.test",
      hasCashDrawer: true,
    });
    const onDrawer = { ...actor, printerId: drawer.id, deviceId: null };
    const movement = await appendDrawerEntry(tx, { ...onDrawer, kind: "cash_in", amount: 1000 });
    const count = await saveDrawerCount(tx, onDrawer, {
      startSequence: movement.sequence,
      counted: decimal("8.00"),
    });
    await finishDrawerClose(tx, onDrawer, {
      firstCountId: count.first.id,
      counted: count.first.counted,
      expected: count.first.expected,
      confirmSequence: count.confirmSequence,
      amountLeft: decimal("0.00"),
    });
    const late = await createPrinter(tx, {
      name: "Back bar",
      transport: "network_tcp",
      host: "back-bar.test",
      hasCashDrawer: true,
    });
    await appendDrawerEntry(tx, { ...actor, printerId: late.id, kind: "cash_in", amount: 1000 });
    const later = await createPrinter(tx, {
      name: "Later drawer",
      transport: "network_tcp",
      host: "later-drawer.test",
      hasCashDrawer: true,
    });
    await appendDrawerEntry(tx, {
      ...actor,
      printerId: later.id,
      recordedAt: "2026-10-13T07:00:00.000Z",
      kind: "cash_in",
      amount: 1000,
    });
    return [
      (await startManagementSession(tx, { method: "password", personId: people[0]!.id })).token,
      (await startManagementSession(tx, { method: "password", personId: people[1]!.id })).token,
    ];
  });
  const en = await downloadReport(venue.cfg.nodeId, enToken!);
  const es = await downloadReport(venue.cfg.nodeId, esToken!);
  expect(en).toMatch(
    /Sales +0.*\n[\s\S]*Drawer closes\nHistory drawer.*Counted.*8\.00.*Difference.*−\u2060€2\.00/,
  );
  const spanish = DAILY_REPORT_EMAIL_WORDS.es;
  expect(es).toContain(`${spanish.sales}  0  `);
  expect(es).toContain(
    `\n${spanish.drawerCloses}\nHistory drawer · ${spanish.drawerCounted} 8,00\u00a0€ · ${spanish.drawerDifference} −2,00\u00a0€`,
  );
  expect(en).not.toContain("Back bar");
  expect(en).not.toContain("Later drawer");
});

it("lists who still held a float at the business day boundary", async () => {
  const venue = await provisionBillVenue(suite.db);
  const token = await withTransaction(suite.db, async (tx) => {
    const [manager, late, early, nextDay] = await seedPersons(tx, [
      { displayName: "Manager", email: "manager@example.test", role: "manager" },
      { displayName: "Returned late", role: "staff" },
      { displayName: "Returned early", role: "staff" },
      { displayName: "Started later", role: "staff" },
    ]);
    const drawer = await createPrinter(tx, {
      name: "Drawer",
      transport: "network_tcp",
      host: "drawer.test",
      hasCashDrawer: true,
    });
    tx.run(sql`insert into waiter_floats (id, person_id, opened_at, settled_at,
      settlement_drawer_id, first_count, expected_at_settlement) values
      ('late', ${late!.id}, '2026-10-12T12:00:00.000Z', '2026-10-13T05:00:00.000Z', ${drawer.id}, 5000, 5000),
      ('early', ${early!.id}, '2026-10-12T12:00:00.000Z', '2026-10-13T02:00:00.000Z', ${drawer.id}, 5000, 5000)`);
    tx.run(sql`insert into waiter_floats (id, person_id, opened_at) values
      ('next', ${nextDay!.id}, '2026-10-13T03:00:00.000Z')`);
    await tx.update(persons).set({ locale: "en-GB" }).where(eq(persons.id, manager!.id));
    return (await startManagementSession(tx, { method: "password", personId: manager!.id })).token;
  });
  const text = await downloadReport(venue.cfg.nodeId, token);
  expect(text).toContain("Open waiter floats\nReturned late");
  expect(text).not.toContain("Returned early");
  expect(text).not.toContain("Started later");
});

it("sends the outside report link only to the manager with a password", async () => {
  const venue = await provisionBillVenue(suite.db);
  await withTransaction(suite.db, async (tx) => {
    const managers = await seedPersons(tx, [
      { displayName: "Alex", email: "alex@example.test", role: "manager", passwordHash: "hash" },
      { displayName: "Sam", email: "sam@example.test", role: "manager" },
    ]);
    await saveSettings(tx, DAILY_REPORT_MAIL_SETTINGS, {
      doc: { enabled: true, recipientIds: managers.map((p) => p.id) },
      expectedRevision: 0,
      personId: null,
    });
    await queueDailyReportMail(tx, businessDay, now);
  });
  const { deps, sent } = mailPass(venue.cfg.nodeId, () => "staff.test");
  await runMailPass(deps);
  await runMailPass(deps);
  expect(sent.find((m) => m.to === "alex@example.test")?.text).toContain(
    "https://staff.test/sales/daily-report/2026-10-12",
  );
  expect(sent.find((m) => m.to === "sam@example.test")?.text).toContain(
    "https://box.test/sales/daily-report/2026-10-12",
  );
});
