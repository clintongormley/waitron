import { eq, sql } from "drizzle-orm";
import { expect, it } from "vitest";
import {
  appendDrawerEntry,
  devices,
  finishDrawerClose,
  outgoingMail,
  saveDrawerCount,
  saveSettings,
  withTransaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedWorkingOrder } from "@waitron/db/testing/seed.js";
import { persons } from "@waitron/identity";
import { seedPersons, setBuiltInRoleForTest } from "@waitron/identity/test/person-rows.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { payments } from "@waitron/payments";
import { paymentRefunds } from "@waitron/payments/src/schema/payment-refunds.js";
import { createPrinter } from "@waitron/printing";
import { seedSale, seedTender } from "@waitron/reporting/test/fixtures.js";
import { decimal, deviceId, nodeId } from "@waitron/shared";
import { createDepartment } from "@waitron/venue-service";
import { dailyReportMail, queueDailyReportMail } from "./daily-report-mail.js";
import { DAILY_REPORT_MAIL_SETTINGS } from "./daily-report-mail-settings.js";
import { runMailPass } from "./mail-sender.js";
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

function mailPass(nodeIdForMail: string, sendAt = now) {
  const sent: { to: unknown; subject: unknown; text: unknown }[] = [];
  const deps = {
    db: suite.db,
    owners: [
      dailyReportMail({
        venueLanguage: "en",
        nodeId: nodeIdForMail,
        managementOrigin: "https://box.test",
      }),
    ],
    now: () => sendAt,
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
  const claim = await owner!.claim(suite.db, report, now);
  if (!claim || !("prepared" in claim)) throw new Error("The report was not claimed");
  const notice = (await owner!.compose(claim.prepared, report)).staffNotice;
  if (notice?.class !== "daily_report") throw new Error("Missing Cloud report template");
  expect(notice.facts).toEqual({
    businessDay,
    salesUrl: "https://box.test/sales",
    totals: {
      received: "0.00",
      deferredPayments: "0.00",
      billsClosed: { count: 0, total: "0.00" },
      gross: "1.50",
      tips: "0.00",
    },
    counts: { sales: 1, corrections: 0, voids: 0 },
    vat: {
      baseTotal: "1.50",
      taxTotal: "0.00",
      byRate: [{ rate: "0.00", base: "1.50", tax: "0.00" }],
    },
    byOrigin: [],
    outsidePayments: [],
    drawerCloses: [],
    drawerReminders: [],
    openFloats: [],
    departments: [],
    topSellers: [{ name: "Coffee", quantity: "1.500", total: "1.50", variants: [] }],
  });
  for (let pass = 0; pass < 2; pass++) await runMailPass(deps);
  expect(await runMailPass(deps)).toEqual({ processed: false });
  expect(sent).toEqual([
    {
      to: "alex@example.test",
      subject: expect.stringContaining("2026-10-12"),
      text: expect.stringContaining("0,00"),
    },
  ]);
  expect(sent[0]?.text).toContain("Coffee  1,5  ");
  expect(sent[0]?.text).not.toContain(DAILY_REPORT_EMAIL_WORDS.es.drawerCloses);
  expect(sent[0]?.text).toContain("\n0%  ");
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

  await withTransaction(suite.db, async (tx) => {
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
      { paymentId: payment!.id, amount: 303, state: "succeeded" },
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
  });

  const { deps, sent } = mailPass(venue.cfg.nodeId);
  const [owner] = deps.owners;
  const [report] = await suite.db
    .select()
    .from(outgoingMail)
    .where(eq(outgoingMail.kind, "daily_report"));
  const claim = await owner!.claim(suite.db, report!, now);
  if (!claim || !("prepared" in claim)) throw new Error("The report was not claimed");
  const notice = (await owner!.compose(claim.prepared, report!)).staffNotice;
  if (notice?.class !== "daily_report") throw new Error("Missing Cloud report template");
  const cash = { method: "cash", amount: "24.00", tip: "0.00" };
  expect(notice.facts.byOrigin).toEqual([{ deviceName: "Terrace till", byMethod: [cash] }]);
  expect(notice.facts.departments).toEqual([
    { departmentName: "Terrace", byMethod: [cash], billsClosed: { count: 0, total: "0.00" } },
  ]);
  expect(notice.facts.outsidePayments).toEqual([
    { orderNumber: 77, amount: "12.34", refunded: "3.03" },
  ]);
  await runMailPass(deps);
  expect(sent.map(({ to }) => to)).toEqual(["manager@example.test"]);
  expect(sent[0]?.text).toContain("\nTerrace till\nCash  €24.00  (Tips €0.00)");
  expect(sent[0]?.text).toContain("\nTerrace\nBills closed  0 · €0.00\nCash  €24.00");
  expect(sent[0]?.text).toContain("\nOutside payments\n#77  €12.34  (Refunded €3.03)");
});

it("emails drawer counts and differences even on a day without sales", async () => {
  const venue = await provisionBillVenue(suite.db);
  await withTransaction(suite.db, async (tx) => {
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
    await saveSettings(tx, DAILY_REPORT_MAIL_SETTINGS, {
      doc: { enabled: true, recipientIds: people.map(({ id }) => id) },
      expectedRevision: 0,
      personId: null,
    });
    await queueDailyReportMail(tx, businessDay, now);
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
  });
  const { deps, sent } = mailPass(venue.cfg.nodeId, new Date("2026-10-14T03:00:00Z"));
  await runMailPass(deps);
  await runMailPass(deps);
  expect(await runMailPass(deps)).toEqual({ processed: false });
  const es = sent.find(({ to }) => to === "alex@example.test")?.text;
  const en = sent.find(({ to }) => to === "sam@example.test")?.text;
  expect(en).toMatch(
    /Sales +0.*\n[\s\S]*Drawer closes\nHistory drawer.*Counted.*8\.00.*Difference.*−\u2060€2\.00/,
  );
  const spanish = DAILY_REPORT_EMAIL_WORDS.es;
  expect(es).toContain(`${spanish.sales}  0  `);
  expect(es).toContain(
    `\n${spanish.drawerCloses}\nHistory drawer · ${spanish.drawerCounted} 8,00\u00a0€ · ${spanish.drawerDifference} −2,00\u00a0€`,
  );
  expect(en).toContain("Back bar needs a close. Assign it to a till so staff can close it.");
  expect(es).toContain(spanish.drawerNeedsTill("Back bar"));
  expect(en).not.toContain("Later drawer");
  expect(en).toContain("https://box.test/sales");
  expect(es).toContain("https://box.test/sales");
});

it("lists who still held a float at the business day boundary", async () => {
  const venue = await provisionBillVenue(suite.db);
  await withTransaction(suite.db, async (tx) => {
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
    await saveSettings(tx, DAILY_REPORT_MAIL_SETTINGS, {
      doc: { enabled: true, recipientIds: [manager!.id] },
      expectedRevision: 0,
      personId: null,
    });
    await queueDailyReportMail(tx, businessDay, now);
  });
  const { deps, sent } = mailPass(venue.cfg.nodeId);
  await runMailPass(deps);
  expect(sent[0]?.text).toContain("Open waiter floats\nReturned late");
  expect(sent[0]?.text).not.toContain("Returned early");
  expect(sent[0]?.text).not.toContain("Started later");
});
