import { receiptLabelsFor } from "@waitron/country-packs";
import { randomUUID } from "node:crypto";
import { beforeEach, expect, it, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import {
  billPayments,
  devices,
  deviceProfiles,
  drawerOpens,
  invoiceDeliveries,
  printJobs,
  receiptReprints,
  saleReissues,
  sales,
  refunds,
  tenders,
  floorZones,
  workingOrders,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { payments } from "@waitron/payments";
import { setProfileServiceAccess } from "@waitron/venue-service";
import { inTx, refundAsManager, send } from "./testing/bill-venue.js";
import {
  billlessSale,
  collect,
  contribute,
  parked,
  placedIssuedBill,
  provisionOrderVenue,
  type OrderVenue,
} from "./testing/order-venue.js";
import { renderSavedPrintJobDocument } from "./print-job-document.js";
import { decodeTicket, opensDrawer, commandNames, printedLines } from "./testing/decode-ticket.js";
import { readOrderDetail } from "./orders-detail.js";
import { issueOrderInvoice } from "./testing/issue-order.js";
import { placeOrder } from "./testing/order-writer-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";

const store = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
let venue: OrderVenue;
beforeEach(async () => {
  venue = await provisionOrderVenue(store.db);
  const id = await profile();
  await inTx(venue, async (tx) => {
    const [row] = await tx.select().from(deviceProfiles).where(eq(deviceProfiles.id, id));
    await tx
      .update(deviceProfiles)
      .set({ capabilities: [...(row!.capabilities as string[]), "print-receipt"] })
      .where(eq(deviceProfiles.id, id));
  });
});
async function profile() {
  return (await store.db.select().from(devices).where(eq(devices.id, venue.deviceId)))[0]!
    .deviceProfileId;
}
async function target(values: Partial<typeof refunds.$inferInsert> = {}, saleId?: string) {
  saleId ??= await billlessSale(venue);
  const [tender] = await store.db.select().from(tenders).where(eq(tenders.saleId, saleId));
  const [row] = await inTx(venue, (tx) =>
    tx
      .insert(refunds)
      .values({
        saleId,
        tenderId: tender!.id,
        submissionId: randomUUID(),
        fingerprint: randomUUID(),
        appliedAmount: 200,
        tipAmount: 30,
        reason: "Goodwill",
        authorizedBy: venue.supervisorId,
        requestedBy: venue.operatorId,
        source: "device",
        deviceId: venue.deviceId,
        nodeId: venue.cfg.nodeId,
        method: "cash",
        state: "completed",
        createdAt: "2026-10-15T11:00:00.000Z",
        completedAt: "2026-10-16T10:00:00.000Z",
        ...values,
      })
      .returning(),
  );
  return { ...row!, saleId: row!.saleId! };
}
const get = (id: string, cookie = venue.cookie) =>
  send(venue.app, cookie, "GET", `/api/tender-refunds/${id}/receipt`);
const print = (id: string, body: unknown = {}, cookie = venue.cookie) =>
  send(venue.app, cookie, "POST", `/api/tender-refunds/${id}/reprint`, body);
async function immutable() {
  return inTx(venue, async (tx) => ({
    sales: await tx.select().from(sales),
    tenders: await tx.select().from(tenders),
    refunds: await tx.select().from(refunds),
    fiscal: (await tx.execute(sql`select * from verifactu_records order by id`)).rows,
    drawers: await tx.select().from(drawerOpens),
    deliveries: await tx.select().from(invoiceDeliveries),
  }));
}
async function printed() {
  return {
    jobs: await store.db.select().from(printJobs),
    audits: await store.db.select().from(receiptReprints),
  };
}
it("reads a separate payment acknowledgment with the filed issuer and immutable refund facts", async () => {
  const row = await target();
  vi.spyOn(venue.backend, "filedReceiptFor").mockResolvedValue({
    verificationUrl: "https://fiscal.test/original",
    vatBreakdown: [],
    issuer: { legalName: "Filed issuer", taxId: "61000002T" },
  });
  const before = await immutable(),
    jobs = await printed();
  expect(await get(row.id)).toMatchObject({
    status: 200,
    json: {
      refund: {
        id: row.id,
        saleId: row.saleId,
        tenderId: row.tenderId,
        state: "completed",
        appliedAmount: "2.00",
        tipAmount: "0.30",
        createdAt: row.createdAt,
        completedAt: row.completedAt,
      },
      invoiceNumber: "A/1",
      issuer: { venueName: "Filed issuer", nif: "61000002T" },
      customerName: null,
      method: "cash",
      last4: null,
    },
  });
  const result = (await get(row.id)).json;
  expect(Object.keys(result).sort()).toEqual([
    "customerName",
    "invoiceNumber",
    "issuer",
    "last4",
    "method",
    "parent",
    "printQueued",
    "refund",
  ]);
  expect(await immutable()).toEqual(before);
  expect(await printed()).toEqual(jobs);
});
it("retains only the returned capture's card suffix", async () => {
  const order = await placedIssuedBill(venue, "Small beer");
  expect((await collect(venue, order, "3.00")).status).toBe(200);
  const [sale] = await store.db.select().from(sales).where(eq(sales.workingOrderId, order));
  const row = await target(
    { method: "card", provider: "fake", providerPaymentRef: "returned-capture" },
    sale!.id,
  );
  await inTx(venue, async (tx) => {
    await tx.insert(payments).values({
      saleId: row.saleId,
      workingOrderId: order,
      source: "device",
      deviceId: venue.deviceId,
      provider: "fake",
      paymentRef: "returned-capture",
      amount: 230,
      state: "refunded",
      cardLast4: "3210",
    });
    await tx.insert(payments).values({
      saleId: row.saleId,
      workingOrderId: order,
      source: "device",
      deviceId: venue.deviceId,
      provider: "fake",
      paymentRef: "other-capture",
      amount: 230,
      state: "captured",
      cardLast4: "0091",
    });
  });
  expect(await get(row.id)).toMatchObject({
    status: 200,
    json: { method: "card", last4: "3210", invoiceNumber: `A/${sale!.invoiceNumber}` },
  });
});
it.each(["pending", "failed"] as const)(
  "%s attempts remain status-only and cannot print",
  async (state) => {
    const row = await target({
      state,
      completedAt: null,
      ...(state === "failed" ? { failedAt: "2026-10-16T10:00:00.000Z" } : {}),
    });
    const before = await printed();
    expect(await get(row.id)).toMatchObject({
      status: 409,
      json: { code: "tender.refund_unavailable" },
    });
    expect(await print(row.id)).toMatchObject({
      status: 409,
      json: { code: "tender.refund_unavailable" },
    });
    expect(
      await send(venue.app, venue.cookie, "GET", `/api/tender-refunds/${row.id}`),
    ).toMatchObject({ status: 200, json: { state } });
    expect(await printed()).toEqual(before);
  },
);
it("prints one audited payment document without invoice delivery, fiscal QR or drawer effects", async () => {
  const row = await target(),
    before = await immutable(),
    existing = await printed();
  expect((await print(row.id)).status).toBe(200);
  const after = await printed();
  expect(after.jobs).toHaveLength(existing.jobs.length + 1);
  expect(after.audits).toHaveLength(1);
  const job = after.jobs.at(-1)!;
  expect(job).toMatchObject({
    kind: "document",
    saleId: null,
    receiptCopy: null,
    tenderRefundId: row.id,
  });
  expect(after.audits[0]).toMatchObject({
    saleId: row.saleId,
    printJobId: job.id,
    personId: venue.operatorId,
  });
  const text = decodeTicket(job.payload);
  expect(text).toContain("JUSTIFICANTE DE DEVOLUCIÓN");
  expect(text).toContain("La factura original no cambia");
  expect(text).toContain("A/1");
  expect(text).toContain(row.id);
  expect(text).toContain("2,30");
  expect(text).toContain("0,30");
  expect(opensDrawer(job.payload)).toBe(false);
  expect(commandNames(job.payload)).not.toContain("GS ( k");
  expect(await immutable()).toEqual(before);
  const detail = await inTx(venue, (tx) => readOrderDetail(tx, row.saleId, "all", false));
  expect(detail.reprints).toEqual([]);
});
it("queues only the first till print even when two requests arrive together", async () => {
  const row = await target();
  const before = await printed();
  const attempts = await Promise.all([print(row.id), print(row.id)]);
  expect(attempts.map((answer) => answer.status)).toEqual([200, 200]);
  const after = await printed();
  expect(after.jobs).toHaveLength(before.jobs.length + 1);
  expect(after.audits).toHaveLength(before.audits.length + 1);
  expect(await get(row.id)).toMatchObject({ status: 200, json: { printQueued: true } });
});

it("keeps a bill refund's payment reference when the bill is later invoiced", async () => {
  const order = await parked(venue, "Small beer");
  const deps = {
    db: store.db,
    backend: venue.backend,
    clock: venue.clock,
    admission: testTradingAdmission(),
  };
  await inTx(venue, (tx) =>
    tx.update(workingOrders).set({ receiptLocale: "en-GB" }).where(eq(workingOrders.id, order)),
  );
  await placeOrder(deps, venue.cfg, order, venue.operatorId);
  await contribute(venue, order, "1.00");
  const [payment] = await store.db
    .select()
    .from(billPayments)
    .where(eq(billPayments.workingOrderId, order));
  const answer = await send(
    venue.app,
    venue.supervisorTill,
    "POST",
    `/api/working-orders/${order}/payments/${payment!.id}/refunds`,
    { submissionId: randomUUID(), appliedAmount: "1.00", tipAmount: "0.00", reason: "Goodwill" },
  );
  expect(answer).toMatchObject({ status: 200, json: { refund: { state: "completed" } } });
  const { id } = answer.json.refund as { id: string };
  const reference = {
    parent: "bill",
    workingOrderId: order,
    paymentReference: payment!.id,
    refund: { id, paymentId: payment!.id, appliedAmount: "1.00" },
  };
  expect(await get(id)).toMatchObject({ status: 200, json: reference });
  await issueOrderInvoice(deps, venue.cfg, order, venue.operatorId);
  expect(
    await send(venue.app, venue.supervisorTill, "GET", "/api/transactions?preset=any&type=refund"),
  ).toMatchObject({
    status: 200,
    json: {
      rows: [expect.objectContaining({ refundId: id, workingOrderId: order, amount: "-1.00" })],
    },
  });
  const before = await immutable(),
    jobs = await printed();
  expect(await get(id)).toMatchObject({ status: 200, json: reference });
  expect(await print(id)).toMatchObject({ status: 200 });
  const after = await printed();
  const job = after.jobs.at(-1)!;
  expect(job).toMatchObject({ kind: "document", saleId: null, tenderRefundId: id });
  expect(decodeTicket(job.payload)).toContain("REFUND ACKNOWLEDGMENT");
  expect(decodeTicket(job.payload)).not.toContain("The original invoice is unchanged");
  expect(job.reprintDocument).toMatchObject({
    version: 1,
    builder: "tender_refund",
    input: reference,
    language: "en-GB",
  });
  expect(after.audits).toEqual(jobs.audits);
  expect(await immutable()).toEqual(before);
  await inTx(venue, async (tx) => {
    const [zone] = await tx.select().from(floorZones).where(eq(floorZones.id, venue.zoneId));
    await setProfileServiceAccess(tx, await profile(), {
      departmentId: zone!.departmentId,
      allowedZoneIds: [venue.zoneId],
      startingZoneId: venue.zoneId,
    });
  });
  for (const action of [get, print])
    expect(await action(id)).toMatchObject({
      status: 403,
      json: { code: "service_zone.not_allowed" },
    });
  expect(await printed()).toEqual(after);
});
it("prints the refund time in UTC with a two-digit hour", async () => {
  const row = await target({ completedAt: "2026-10-16T09:05:00.000Z" });
  expect((await print(row.id)).status).toBe(200);
  expect(decodeTicket((await printed()).jobs.at(-1)!.payload)).toContain("16 oct 2026, 09:05 UTC");
});
it("prints the stored English language and offered Spanish without changing the invoice", async () => {
  venue.cfg.locale = "en-GB";
  [venue.cfg.locale] = ["en-GB"];
  const row = await target(),
    second = await target(),
    before = await immutable();
  expect((await print(row.id, { language: "en-GB" })).status).toBe(200);
  const job = (await printed()).jobs.at(-1)!;
  expect(decodeTicket(job.payload)).toContain("REFUND ACKNOWLEDGMENT");
  expect(decodeTicket(job.payload)).toContain("The original invoice is unchanged");
  expect(decodeTicket(job.payload)).toContain("2.30");
  expect(job.reprintDocument).toMatchObject({
    version: 1,
    builder: "tender_refund",
    language: "en-GB",
    input: { parent: "sale", refund: { id: row.id, tipAmount: "0.30" } },
  });
  expect(decodeTicket(job.payload)).toContain("Total refunded");
  expect(decodeTicket(job.payload)).toContain("Tip refunded");
  expect((await print(second.id, { language: "es-ES" })).status).toBe(200);
  expect(decodeTicket((await printed()).jobs.at(-1)!.payload)).toContain(
    "JUSTIFICANTE DE DEVOLUCIÓN",
  );
  expect(await immutable()).toEqual(before);
});
it.each([null, 42, [], "", "xx-XX"])(
  "refuses unsupported print language %j before writing",
  async (language) => {
    const row = await target(),
      before = await printed();
    expect(await print(row.id, { language })).toMatchObject({
      status: 400,
      json: { code: "management.request_invalid", params: { field: "language" } },
    });
    expect(await printed()).toEqual(before);
  },
);
it.each([
  { paid: "other", back: "cash", shown: null },
  { paid: "other", back: "outside_waitron", shown: null },
  { paid: "cash", back: "cash", shown: "cash" },
] as const)(
  "says a payment stored as $paid and given back by $back was paid by $shown",
  async ({ paid, back, shown }) => {
    venue.cfg.locale = "en-GB";
    const { id } = await target({ method: back }, await billlessSale(venue, { paidBy: paid }));
    expect((await get(id)).json).toMatchObject({ method: shown });
    expect((await print(id)).status).toBe(200);
    const { payload, reprintDocument } = (await printed()).jobs.at(-1)!;
    const again = renderSavedPrintJobDocument(reprintDocument, {
      paperWidth: "80mm",
      resolution: "180dpi",
    });
    for (const slip of [payload, again!])
      expect(
        printedLines(slip).filter((line) => /^(Cash|Card|Outside Waitron|null)( |$)/.test(line)),
      ).toEqual(shown === null ? [] : ["Cash"]);
  },
);
it.each([
  { by: "cash", line: "Efectivo" },
  { by: "reader", line: "Tarjeta **** 4242" },
  { by: "manual", line: "Tarjeta" },
] as const)(
  "prints '$line' for a $by payment refunded outside Waitron, as for its own refund",
  async ({ by, line }) => {
    const own = by === "manual" ? { manualConfirmed: true } : {};
    for (const amount of ["2.00", "3.00"]) {
      const order = await parked(venue, "Small beer");
      const path = `/api/working-orders/${order}/payments`;
      const paid = await send(venue.app, venue.supervisorTill, "POST", path, {
        submissionId: randomUUID(),
        kind: "contribution",
        amount,
        applied: amount,
        tip: "0.00",
        ...(by === "cash" ? { method: by, tendered: amount } : { method: "card", entry: by }),
      });
      expect(paid.status, JSON.stringify(paid.json)).toBe(200);
      const { id: paymentId } = paid.json.payment as { id: string };
      if (by === "reader") await store.db.update(payments).set({ cardLast4: "4242" });
      for (const way of [own, { outside: true as const }]) {
        const back = await refundAsManager(venue, order, paymentId, "1.00", way);
        expect(back.status, JSON.stringify(back.json)).toBe(200);
        const { id } = back.json.refund as { id: string };
        expect((await get(id)).json.parent).toBe(amount === "2.00" ? "bill" : "sale");
        expect((await print(id)).status).toBe(200);
        const lines = printedLines((await printed()).jobs.at(-1)!.payload);
        expect(lines[lines.findIndex((text) => text.endsWith("UTC")) + 1]).toBe(line);
      }
    }
  },
);
it("GET needs no payment or print capability while POST requires print-receipt", async () => {
  const row = await target();
  expect(await get(row.id, "")).toMatchObject({ status: 401, json: { code: "session.required" } });
  expect(await print(row.id, {}, "")).toMatchObject({
    status: 401,
    json: { code: "session.required" },
  });
  const id = await profile();
  await inTx(venue, (tx) =>
    tx.update(deviceProfiles).set({ capabilities: [] }).where(eq(deviceProfiles.id, id)),
  );
  expect((await get(row.id)).status).toBe(200);
  expect(await print(row.id)).toMatchObject({
    status: 403,
    json: { code: "device.forbidden_action", params: { action: "reprint" } },
  });
});
it("refuses a removed session or deactivated device on read and reprint", async () => {
  const row = await target();
  await inTx(venue, (tx) =>
    tx.update(devices).set({ active: false }).where(eq(devices.id, venue.deviceId)),
  );
  expect(await get(row.id)).toMatchObject({ status: 401, json: { code: "device.unauthorized" } });
  expect(await print(row.id)).toMatchObject({ status: 401, json: { code: "device.unauthorized" } });
});
it("checks every original source zone on read and reprint and admits the allowed case", async () => {
  const order = await placedIssuedBill(venue, "Small beer");
  expect((await collect(venue, order, "3.00")).status).toBe(200);
  const [sale] = await store.db.select().from(sales).where(eq(sales.workingOrderId, order));
  const row = await target({}, sale!.id);
  expect((await get(row.id)).status).toBe(200);
  expect((await print(row.id)).status).toBe(200);
  const id = await profile();
  await inTx(venue, async (tx) => {
    const [policy] = await tx.select().from(floorZones).where(eq(floorZones.id, venue.zoneId));
    await setProfileServiceAccess(tx, id, {
      departmentId: policy!.departmentId,
      allowedZoneIds: [venue.zoneId],
      startingZoneId: venue.zoneId,
    });
  });
  for (const action of [get, print])
    expect(await action(row.id)).toMatchObject({
      status: 403,
      json: { code: "service_zone.not_allowed" },
    });
});
it("refuses unknown or malformed refund ids without a print", async () => {
  for (const id of ["bad", randomUUID()])
    for (const action of [get, print])
      expect(await action(id)).toMatchObject({
        status: 404,
        json: { code: "tender.refund_not_found" },
      });
  expect((await printed()).audits).toEqual([]);
});

it("uses a full invoice's recorded customer and domicile without inventing another invoice", async () => {
  const source = await billlessSale(venue);
  const [sale] = await store.db.select().from(sales).where(eq(sales.id, source));
  const saleId = randomUUID();
  await inTx(venue, async (tx) => {
    await tx.insert(sales).values({
      ...sale!,
      id: saleId,
      invoiceNumber: 900001,
      workingOrderId: null,
      counterpartyTaxId: "B12345674",
      counterpartyLegalName: "Recorded customer",
      counterpartyAddress: "Recorded customer address",
      counterpartyCountryCode: "ES",
      taxpayerDomicile: "Recorded issuer domicile",
      fiscalState: "not_applicable",
    });
    await tx
      .insert(tenders)
      .values({ saleId, method: "cash", amount: 1210, settledAt: "2026-10-15T11:00:00.000Z" });
  });
  const row = await target({}, saleId),
    before = await immutable();
  expect(await get(row.id)).toMatchObject({
    status: 200,
    json: {
      invoiceNumber: "A/900001",
      customerName: "Recorded customer",
      issuer: { domicile: "Recorded issuer domicile" },
      refund: { saleId },
    },
  });
  expect((await print(row.id)).status).toBe(200);
  expect(await immutable()).toEqual(before);
});
it("names the customer as a correction of their details left them", async () => {
  const source = await billlessSale(venue);
  const [sale] = await store.db.select().from(sales).where(eq(sales.id, source));
  const saleId = randomUUID();
  const recorded = {
    counterpartyTaxId: "B12345674",
    counterpartyAddress: "Recorded customer address",
    counterpartyCountryCode: "ES",
    taxpayerDomicile: "Recorded issuer domicile",
    fiscalState: "not_applicable" as const,
  };
  await inTx(venue, async (tx) => {
    await tx.insert(sales).values({
      ...sale!,
      ...recorded,
      id: saleId,
      invoiceNumber: 900001,
      workingOrderId: null,
      counterpartyLegalName: "Recorded customer",
    });
    await tx
      .insert(tenders)
      .values({ saleId, method: "cash", amount: 1210, settledAt: "2026-10-15T11:00:00.000Z" });
    await tx.insert(sales).values({
      ...sale!,
      ...recorded,
      id: randomUUID(),
      invoiceNumber: 900002,
      workingOrderId: null,
      total: 0,
      vatBreakdown: [],
      correctsSaleId: saleId,
      correctionReason: "other",
      restatesSaleId: saleId,
      restatedTotal: sale!.total,
      restatedVatBreakdown: sale!.vatBreakdown,
      counterpartyLegalName: "Corrected customer",
      counterpartyAddress: "Corrected customer address",
    });
  });
  const row = await target({}, saleId);
  expect(await get(row.id)).toMatchObject({
    status: 200,
    json: { invoiceNumber: "A/900001", customerName: "Corrected customer" },
  });
});
it("names the customer as a correction of a replaced invoice's replacement left them", async () => {
  const source = await billlessSale(venue);
  const [sale] = await store.db.select().from(sales).where(eq(sales.id, source));
  const saleId = randomUUID();
  const replacementId = randomUUID();
  const recorded = {
    counterpartyTaxId: "B12345674",
    counterpartyAddress: "Recorded customer address",
    counterpartyCountryCode: "ES",
    taxpayerDomicile: "Recorded issuer domicile",
    fiscalState: "not_applicable" as const,
    workingOrderId: null,
  };
  await inTx(venue, async (tx) => {
    await tx.insert(sales).values({
      ...sale!,
      ...recorded,
      id: saleId,
      invoiceNumber: 900001,
      counterpartyLegalName: "Recorded customer",
    });
    await tx
      .insert(tenders)
      .values({ saleId, method: "cash", amount: 1210, settledAt: "2026-10-15T11:00:00.000Z" });
    await tx.insert(sales).values({
      ...sale!,
      ...recorded,
      id: replacementId,
      invoiceNumber: 900002,
      correctsSaleId: saleId,
      correctionReason: "other",
      replacesOriginal: true,
      counterpartyLegalName: "Recorded customer",
    });
    await tx.insert(sales).values({
      ...sale!,
      ...recorded,
      id: randomUUID(),
      invoiceNumber: 900003,
      total: 0,
      vatBreakdown: [],
      correctsSaleId: replacementId,
      correctionReason: "other",
      restatesSaleId: replacementId,
      restatedTotal: sale!.total,
      restatedVatBreakdown: sale!.vatBreakdown,
      counterpartyLegalName: "Corrected customer",
      counterpartyAddress: "Corrected customer address",
    });
  });
  const row = await target({}, saleId);
  expect(await get(row.id)).toMatchObject({
    status: 200,
    json: { invoiceNumber: "A/900001", customerName: "Corrected customer" },
  });
  expect((await print(row.id)).status).toBe(200);
  const text = decodeTicket((await printed()).jobs.at(-1)!.payload);
  expect(text).toContain("Corrected customer");
  expect(text).not.toContain("Recorded customer");
});
it("names no customer on a receipt's slip after the receipt was reissued as a full invoice", async () => {
  const receiptId = await billlessSale(venue);
  const [receipt] = await store.db.select().from(sales).where(eq(sales.id, receiptId));
  const creditId = randomUUID();
  const invoiceId = randomUUID();
  await inTx(venue, async (tx) => {
    await tx.insert(sales).values({
      ...receipt!,
      id: creditId,
      invoiceNumber: 900001,
      workingOrderId: null,
      fiscalState: "not_applicable",
      total: -receipt!.total,
      creditsSaleId: receiptId,
    });
    await tx.insert(sales).values({
      ...receipt!,
      id: invoiceId,
      invoiceNumber: 900002,
      workingOrderId: null,
      fiscalState: "not_applicable",
      counterpartyTaxId: "B12345674",
      counterpartyLegalName: "Full invoice customer",
      counterpartyAddress: "Full invoice customer address",
      counterpartyCountryCode: "ES",
    });
    await tx
      .insert(saleReissues)
      .values({ originalSaleId: receiptId, creditSaleId: creditId, invoiceSaleId: invoiceId });
  });
  const row = await target({}, receiptId);
  expect(await get(row.id)).toMatchObject({
    status: 200,
    json: { invoiceNumber: "A/1", customerName: null },
  });
});
it("refuses with receipt.no_printer, printing and auditing nothing, when the device has no active receipt printer", async () => {
  const row = await target();
  await inTx(venue, (tx) =>
    tx.update(devices).set({ receiptPrinterId: null }).where(eq(devices.id, venue.deviceId)),
  );
  const before = await printed();
  expect(await print(row.id)).toMatchObject({ status: 409, json: { code: "receipt.no_printer" } });
  expect(await printed()).toEqual(before);
});
it("rolls the document job back when its audit cannot commit", async () => {
  const row = await target(),
    before = await printed();
  await store.db.execute(
    sql`create trigger refuse_refund_print_audit before insert on receipt_reprints begin select raise(abort,'audit refused'); end`,
  );
  try {
    expect((await print(row.id)).status).toBe(500);
    expect(await printed()).toEqual(before);
  } finally {
    await store.db.execute(sql`drop trigger refuse_refund_print_audit`);
  }
});

it("A965 payment language defaults to the sale language with conflicting current config", async () => {
  const row = await target();
  const before = await immutable();
  const [saved] = await store.db.select().from(sales).where(eq(sales.id, row.saleId));
  venue.cfg.locale = "en-GB";
  [venue.cfg.locale] = ["en-GB"];
  expect((await print(row.id)).status).toBe(200);
  const text = decodeTicket((await printed()).jobs.at(-1)!.payload);
  expect(text).toContain(receiptLabelsFor(saved!.locale).refundHeading);
  expect(text).toContain(receiptLabelsFor(saved!.locale).refundNotice);
  expect(await immutable()).toEqual(before);
});
