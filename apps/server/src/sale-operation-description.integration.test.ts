import { takeReaderBillPayment, type ReaderBillPaymentDeps } from "./bill-reader-payment.js";
import { type CounterPaymentBasket } from "./bill-payment-types.js";
import {
  billShare,
  payFreshCounterInCash,
  paySavedBillInCash,
} from "./testing/bill-payment-fixture.js";
import { readBillEditState } from "./bill-editing.js";
import { settlePendingBillPayments } from "./bill-payments-loop.js";
import { openTillSession } from "./testing/session-device.js";
import { departments } from "@waitron/db";
import { seedDepartmentReceipt } from "@waitron/db/testing/seed.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { placeOrder } from "./testing/order-writer-fixture.js";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { withTransaction, floorZones } from "@waitron/db";
import { createDepartment, configureZone } from "@waitron/venue-service";
import { enabledModules, fiscalSlot, parseModuleConfig } from "@waitron/module";
import { ALL_MODULES } from "./modules.js";
import { venueModuleConfig } from "./provision.js";
import { SimulatorPaymentProvider } from "@waitron/payments";
import { loginWithPin } from "@waitron/identity";
import { creditWholeInvoice, readOrderInvoice } from "./cancel-credit.js";
import { createOpenOrder } from "./working-order-open.js";
import { issueOrderInvoice } from "./testing/issue-order.js";
import { provisionBillVenue, tabWith, send, type BillVenue } from "./testing/bill-venue.js";
import { offerProducts } from "./testing/zone-offers.js";
import { withoutRefundNeeds } from "./testing/refund-advice.js";

let venue: BillVenue;
let departmentId: string;
useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
    const [zone] = await db.select().from(floorZones).where(eq(floorZones.id, venue.zoneId));
    departmentId = zone!.departmentId;
    await authored("Dining meals");
  },
});

beforeEach(async () => {
  await withTransaction(venue.db, (tx) =>
    configureZone(tx, { zoneId: venue.zoneId, departmentId }),
  );
  await authored("Dining meals");
});

async function authored(description?: string) {
  const receipt = description === undefined ? {} : { operationDescription: description };
  await seedDepartmentReceipt(venue.db, departmentId, receipt);
}
function records(orderId: string) {
  return venue.db.all<{ description: string }>(sql`
    select r.descripcion_operacion as description from verifactu_records r
    join sales s on s.id = r.sale_id
    where s.working_order_id = ${orderId} or s.corrects_sale_id in
      (select id from sales where working_order_id = ${orderId})
    order by r.secuencia
  `);
}
function facts() {
  return {
    sales: venue.db.all(sql`select * from sales order by id`),
    fiscal: venue.db.all(sql`select * from verifactu_records order by id`),
    series: venue.db.all(sql`select * from invoice_series order by id`),
    payments: venue.db.all<Record<string, unknown>>(sql`select * from payments order by id`),
    billPayments: venue.db.all(sql`select * from bill_payments order by id`),
    jobs: venue.db.all(sql`select * from print_jobs order by id`),
    drawers: venue.db.all(sql`select * from drawer_opens order by id`),
  };
}
const deps = () => ({ db: venue.db, backend: venue.backend, clock: venue.clock });
async function paymentOperator() {
  const personId = venue.operatorId;
  return {
    personId,
    sessionId: await openTillSession(venue.db, { deviceId: venue.cfg.origin.deviceId, personId }),
  };
}
async function payOnReader(
  id: string,
  deps: ReaderBillPaymentDeps,
  cfg = venue.cfg,
  basket?: CounterPaymentBasket,
) {
  return takeReaderBillPayment(
    deps,
    cfg,
    id,
    {
      ...billShare("card", basket === undefined ? "3.00" : "0.00"),
      submissionId: id,
      expectedEdit: basket === undefined ? await readBillEditState(venue.db, id) : null,
      entry: "reader",
    },
    await paymentOperator(),
    basket,
  );
}
const request = (id = randomUUID()) => ({
  id,
  zoneId: venue.zoneId,
  lines: [{ menuItemId: venue.offerFor("Small beer"), quantity: "1" }],
  simulationOutcome: "captured" as const,
});
async function open() {
  const input = request();
  await withTransaction(venue.db, (tx) =>
    createOpenOrder(tx, venue.cfg, input.id, input.lines, null, { zoneId: venue.zoneId }),
  );
  return input.id;
}
const payBill = (id: string, method: "cash" | "card", entry?: "reader") =>
  send(venue.app, venue.cookie, "POST", `/api/working-orders/${id}/payments`, {
    submissionId: randomUUID(),
    kind: "contribution",
    amount: "3.00",
    applied: "3.00",
    tip: "0.00",
    method,
    ...(method === "cash" ? { tendered: "3.00" } : { entry }),
  });

it("integrated capture files the department description and replay keeps its filed facts", async () => {
  const provider = new SimulatorPaymentProvider(venue.db);
  const input = request();
  const filing = { admission: testTradingAdmission(), ...deps(), provider };
  const pay = () => payOnReader(input.id, filing, venue.cfg, input);
  const first = await pay();
  expect(first.outcome).toBe("received");
  expect(records(input.id)).toEqual([{ description: "Dining meals" }]);
  const before = facts();
  await authored("New dining menu");
  expect(await pay()).toEqual(withoutRefundNeeds(first));
  expect(facts()).toEqual(before);
  expect(records(input.id)).toEqual([{ description: "Dining meals" }]);
});

it("a counter sale sent without a zone records the selected zone and files that department's description", async () => {
  const counter = await withTransaction(venue.db, async (tx) => {
    const offers = await offerProducts(tx, { zone: "counter" });
    const [zone] = await tx.select().from(floorZones).where(eq(floorZones.id, offers.zoneId));
    await tx
      .update(departments)
      .set({ operationDescription: "Counter drinks" })
      .where(eq(departments.id, zone!.departmentId));
    return { ...offers, departmentId: zone!.departmentId };
  });
  const product = venue.db.all<{ id: string }>(
    sql`select product_id as id from menu_items where id = ${venue.offerFor("Small beer")}`,
  )[0]!;
  const id = randomUUID();
  const result = await send(venue.app, venue.cookie, "POST", `/api/working-orders/${id}/payments`, {
    dining: "eat_in",
    submissionId: id,
    kind: "share",
    shareOf: 1,
    method: "cash",
    tendered: "3.00",
    basket: { lines: [{ menuItemId: counter.offerFor(product.id), quantity: "1" }] },
  });
  expect(result.status).toBe(200);
  expect(
    venue.db.all(
      sql`select zone_id as zoneId, department_id as departmentId from working_orders where id = ${id}`,
    ),
  ).toEqual([{ zoneId: counter.zoneId, departmentId: counter.departmentId }]);
  expect(records(id)).toEqual([{ description: "Counter drinks" }]);
});

it.each(["cash", "card"] as const)(
  "an immediate %s sale files the department value rather than the venue value",
  async (method) => {
    const input = request();
    const paid = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${input.id}/payments`,
      {
        submissionId: input.id,
        kind: "share",
        shareOf: 1,
        method,
        ...(method === "cash" ? { tendered: "3.00" } : { entry: "manual" }),
        dining: "eat_in",
        basket: { zoneId: input.zoneId, lines: input.lines },
      },
    );
    expect(paid).toMatchObject({ status: 200, json: { invoice: { total: "3.00" } } });
    expect(records(input.id)).toEqual([{ description: "Dining meals" }]);
  },
);

it("a zone moved before capture selects the same current department for description and receipt header", async () => {
  const id = await open();
  const next = await withTransaction(venue.db, async (tx) => {
    const department = await createDepartment(tx, {
      name: `Terrace ${randomUUID()}`,
      orderStart: "table",
    });
    await seedDepartmentReceipt(tx, department.id, { operationDescription: "Terrace drinks" });
    await configureZone(tx, { zoneId: venue.zoneId, departmentId: department.id });
    return department.id;
  });
  const result = await payOnReader(id, {
    admission: testTradingAdmission(),
    ...deps(),
    provider: venue.card,
  });
  expect(result.outcome).toBe("received");
  expect(
    venue.db.all<{ departmentId: string }>(
      sql`select receipt_department_id as departmentId from sales where working_order_id = ${id}`,
    ),
  ).toEqual([{ departmentId: next }]);
  expect(records(id)).toEqual([{ description: "Terrace drinks" }]);
});

it("recovery files the current department description without charging the card again", async () => {
  const id = await open();
  const beforeCharge = venue.card.collectCalls.length;
  venue.card.crashNextCollect("captured");
  const filing = { admission: testTradingAdmission(), ...deps(), provider: venue.card };
  await expect(payOnReader(id, filing)).rejects.toThrow(
    "fake provider: the process stopped after writing a captured row",
  );
  await authored("Recovered dining meals");
  expect(await settlePendingBillPayments({ ...filing, cfg: venue.cfg })).toMatchObject({
    received: 1,
  });
  expect(records(id)).toEqual([{ description: "Recovered dining meals" }]);
  const before = facts();
  await authored();
  expect((await payOnReader(id, filing)).outcome).toBe("received");
  expect(venue.card.collectCalls).toHaveLength(beforeCharge + 1);
  expect(facts()).toEqual(before);
});

it("a whole credit repeats the description its invoice was filed with, after the wording and the zone's department change", async () => {
  const id = await open();
  await issueOrderInvoice(
    { ...deps(), admission: testTradingAdmission() },
    venue.cfg,
    id,
    venue.operatorId,
  );
  expect(records(id)).toEqual([{ description: "Dining meals" }]);
  await authored("Corrected dining service");
  await withTransaction(venue.db, async (tx) => {
    const next = await createDepartment(tx, {
      name: `Terrace ${randomUUID()}`,
      orderStart: "table",
    });
    await seedDepartmentReceipt(tx, next.id, { operationDescription: "Terrace drinks" });
    await configureZone(tx, { zoneId: venue.zoneId, departmentId: next.id });
  });
  const session = await withTransaction(venue.db, (tx) =>
    loginWithPin(tx, { deviceId: venue.deviceId, personId: venue.adminId, pin: "1234" }),
  );
  await withTransaction(venue.db, async (tx) => {
    const invoice = await readOrderInvoice(tx, id);
    await creditWholeInvoice(
      tx,
      { ...deps(), admission: testTradingAdmission() },
      venue.cfg,
      invoice!,
      { sessionId: session.id },
      { reason: "article_80", personId: session.personId },
    );
  });
  expect(records(id)).toEqual([{ description: "Dining meals" }, { description: "Dining meals" }]);
});

it("a department with no description files the fiscal seat's default for the sale, and its correction repeats it", async () => {
  await authored();
  const cfg = { ...venue.cfg, operationDescriptionDefault: "Seat default" };
  const id = await open();
  await issueOrderInvoice(
    { ...deps(), admission: testTradingAdmission() },
    cfg,
    id,
    venue.operatorId,
  );
  expect(records(id)).toEqual([{ description: "Seat default" }]);
  await authored("Department wording added later");
  const session = await withTransaction(venue.db, (tx) =>
    loginWithPin(tx, { deviceId: venue.deviceId, personId: venue.adminId, pin: "1234" }),
  );
  await withTransaction(venue.db, async (tx) => {
    const invoice = await readOrderInvoice(tx, id);
    await creditWholeInvoice(
      tx,
      { ...deps(), admission: testTradingAdmission() },
      cfg,
      invoice!,
      {
        sessionId: session.id,
      },
      { reason: "article_80", personId: session.personId },
    );
  });
  expect(records(id)).toEqual([{ description: "Seat default" }, { description: "Seat default" }]);
});

it("where the seat keeps no filed description, a correction refuses a missing retained-department description without a new record", async () => {
  const none = vi.spyOn(venue.backend, "filedOperationDescription").mockResolvedValue(undefined);
  onTestFinished(() => none.mockRestore());
  const id = await open();
  await issueOrderInvoice(
    { ...deps(), admission: testTradingAdmission() },
    venue.cfg,
    id,
    venue.operatorId,
  );
  const session = await withTransaction(venue.db, (tx) =>
    loginWithPin(tx, { deviceId: venue.deviceId, personId: venue.adminId, pin: "1234" }),
  );
  await authored();
  const before = facts();
  await expect(
    withTransaction(venue.db, async (tx) =>
      creditWholeInvoice(
        tx,
        { ...deps(), admission: testTradingAdmission() },
        venue.cfg,
        (await readOrderInvoice(tx, id))!,
        {
          sessionId: session.id,
        },
        { reason: "article_80", personId: session.personId },
      ),
    ),
  ).rejects.toMatchObject({ code: "department.operation_description_required" });
  expect(facts()).toEqual(before);
});

it("a description cleared during capture leaves payment recovery pending, then resumes without a second charge", async () => {
  const provider = new SimulatorPaymentProvider(venue.db);
  const collect = provider.collect.bind(provider);
  const charged = vi.spyOn(provider, "collect").mockImplementationOnce(async (input) => {
    const result = await collect(input);
    await authored();
    return result;
  });
  const input = request();
  const before = facts();
  const filing = { admission: testTradingAdmission(), ...deps(), provider };
  await expect(payOnReader(input.id, filing, venue.cfg, input)).rejects.toMatchObject({
    code: "department.operation_description_required",
  });
  const after = facts();
  expect(after.sales).toEqual(before.sales);
  expect(after.fiscal).toEqual(before.fiscal);
  expect(after.series).toEqual(before.series);
  expect(after.jobs).toEqual(before.jobs);
  expect(after.drawers).toEqual(before.drawers);
  expect(after.payments).toHaveLength(before.payments.length + 1);
  expect(after.payments.find((row) => row.working_order_id === input.id)).toMatchObject({
    state: "captured",
    sale_id: null,
  });
  await authored("Recovered new menu");
  expect(await settlePendingBillPayments({ ...filing, cfg: venue.cfg })).toMatchObject({
    received: 1,
  });
  expect(records(input.id)).toEqual([{ description: "Recovered new menu" }]);
  expect(charged).toHaveBeenCalledTimes(1);
});

it("replays a card receipt after its department description is cleared", async () => {
  const id = await tabWith(venue, "Small beer");
  await placeOrder(
    { ...deps(), admission: testTradingAdmission() },
    venue.cfg,
    id,
    venue.operatorId,
  );
  const provider = new SimulatorPaymentProvider(venue.db);
  const charged = vi.spyOn(provider, "collect");
  const filing = { admission: testTradingAdmission(), ...deps(), provider };
  const pay = () => payOnReader(id, filing);
  const first = await pay();
  expect(first.outcome).toBe("received");
  const winningFacts = facts();
  await authored();
  expect(await pay()).toEqual(withoutRefundNeeds(first));
  expect(charged).toHaveBeenCalledTimes(1);
  expect(records(id)).toEqual([{ description: "Dining meals" }]);
  expect(facts()).toEqual(winningFacts);
});

it.each(["cash", "integrated"] as const)(
  "a no-description fiscal contribution issues a %s sale with no department or venue fallback",
  async (method) => {
    await authored();
    const modules = enabledModules(
      ALL_MODULES,
      venueModuleConfig(parseModuleConfig({}, ALL_MODULES), "GB-vat"),
    );
    const fiscal = fiscalSlot(modules, null);
    expect(fiscal.venueFields).toBeUndefined();
    const backend = fiscal.makeBackend({
      db: venue.db,
      clock: venue.clock,
      environment: "preproduction",
    });
    const filed = vi.spyOn(backend, "recordSale");
    const cfg = { ...venue.cfg, operationDescriptionRequired: false };
    const input = request();
    if (method === "cash") {
      await payFreshCounterInCash(
        { admission: testTradingAdmission(), ...deps(), backend },
        cfg,
        await paymentOperator(),
        input.id,
        { lines: input.lines },
        "3.00",
      );
    } else {
      await payOnReader(
        input.id,
        {
          admission: testTradingAdmission(),
          ...deps(),
          backend,
          provider: new SimulatorPaymentProvider(venue.db),
        },
        cfg,
        input,
      );
    }
    expect(filed).toHaveBeenCalledTimes(1);
    expect(filed.mock.calls[0]![1].descriptionOfOperation).toBe("");
    expect(
      venue.db.all(
        sql`select total, fiscal_backend from sales where working_order_id = ${input.id}`,
      ),
    ).toEqual([{ total: 300, fiscal_backend: "none" }]);
    expect(records(input.id)).toEqual([]);
  },
);

it.each(["cash", "card"] as const)(
  "a fully funded %s bill files its department description",
  async (method) => {
    const id = await tabWith(venue, "Small beer");
    const answer = await payBill(id, method, method === "card" ? "reader" : undefined);
    expect(answer.status).toBe(200);
    expect(records(id)).toEqual([{ description: "Dining meals" }]);
  },
);

it.each(["cash", "integrated"] as const)(
  "a fiscal contribution with no description field still refuses a damaged %s order before money or filing",
  async (method) => {
    const id = await open();
    await venue.db.run(
      sql`update working_orders set zone_id = null, department_id = null, service_mode = null where id = ${id}`,
    );
    const modules = enabledModules(
      ALL_MODULES,
      venueModuleConfig(parseModuleConfig({}, ALL_MODULES), "GB-vat"),
    );
    const backend = fiscalSlot(modules, null).makeBackend({
      db: venue.db,
      clock: venue.clock,
      environment: "preproduction",
    });
    const cfg = { ...venue.cfg, operationDescriptionRequired: false };
    const provider = new SimulatorPaymentProvider(venue.db);
    const collect = vi.spyOn(provider, "collect");
    const before = facts();
    const pay =
      method === "cash"
        ? paySavedBillInCash(
            { admission: testTradingAdmission(), ...deps(), backend },
            cfg,
            await paymentOperator(),
            id,
            "3.00",
          )
        : payOnReader(id, { admission: testTradingAdmission(), ...deps(), backend, provider }, cfg);
    await expect(pay).rejects.toMatchObject({
      code: "order.service_context_missing",
      params: { workingOrderId: id },
    });
    expect(collect).not.toHaveBeenCalled();
    expect(facts()).toEqual(before);
    expect(venue.db.all(sql`select status from working_orders where id = ${id}`)).toEqual([
      { status: "open" },
    ]);
  },
);

it.each([undefined, "", "   "])(
  "a missing/blank description (%j) refuses before integrated dispatch",
  async (description) => {
    await authored(description);
    const provider = new SimulatorPaymentProvider(venue.db);
    const collect = vi.spyOn(provider, "collect");
    const before = facts();
    const input = request();
    await expect(
      payOnReader(
        input.id,
        { admission: testTradingAdmission(), ...deps(), provider },
        venue.cfg,
        input,
      ),
    ).rejects.toMatchObject({ code: "department.operation_description_required" });
    expect(collect).not.toHaveBeenCalled();
    expect(facts()).toEqual(before);
  },
);

it.each(["cash", "card"] as const)(
  "a missing description refuses a new %s bill payment before money or drawer work",
  async (method) => {
    const id = await tabWith(venue, "Small beer");
    await authored();
    const before = facts();
    const calls = venue.card.collectCalls.length;
    const answer = await payBill(id, method, method === "card" ? "reader" : undefined);
    expect(answer.json).toMatchObject({ code: "department.operation_description_required" });
    expect(facts()).toEqual(before);
    expect(venue.card.collectCalls).toHaveLength(calls);
  },
);

it("missing description refuses unpaid issuance without allocating an invoice", async () => {
  const id = await open();
  await authored();
  const before = facts();
  await expect(
    issueOrderInvoice(
      { ...deps(), admission: testTradingAdmission() },
      venue.cfg,
      id,
      venue.operatorId,
    ),
  ).rejects.toMatchObject({
    code: "department.operation_description_required",
  });
  expect(facts()).toEqual(before);
});

it("missing description leaves an unfiled capture recoverable without touching the reader", async () => {
  const id = await open();
  const beforeCharge = venue.card.collectCalls.length;
  venue.card.crashNextCollect("captured");
  const filing = { admission: testTradingAdmission(), ...deps(), provider: venue.card };
  await expect(payOnReader(id, filing)).rejects.toThrow(
    "fake provider: the process stopped after writing a captured row",
  );
  await authored();
  const before = facts();
  const pass = await settlePendingBillPayments({ ...filing, cfg: venue.cfg });
  expect(pass).toMatchObject({
    received: 0,
    pending: 1,
    errors: [{ error: "AppError: department.operation_description_required" }],
  });
  expect(facts()).toEqual(before);
  expect(venue.card.collectCalls).toHaveLength(beforeCharge + 1);
});

it.each(["cash", "card"] as const)(
  "a missing department refuses a %s bill payment with its own code and unchanged records",
  async (method) => {
    const id = await tabWith(venue, "Small beer");
    await venue.db.run(
      sql`update working_orders set zone_id = null, department_id = null, service_mode = null where id = ${id}`,
    );
    const before = facts();
    const calls = venue.card.collectCalls.length;
    const answer = await payBill(id, method, method === "card" ? "reader" : undefined);
    expect(answer.status).toBe(400);
    expect(answer.json).toEqual({ code: "sale.department_missing", params: {} });
    expect(facts()).toEqual(before);
    expect(venue.card.collectCalls).toHaveLength(calls);
  },
);
