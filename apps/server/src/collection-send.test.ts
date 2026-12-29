import { createDepartment, updateDepartment, GUEST_MAIL_SETTINGS } from "@waitron/venue-service";
import { createPublicMenuView } from "./customer-menu-public-view.js";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  collectionSchedule,
  floorZones,
  openVenueDatabase,
  invoiceDeliveries,
  outgoingMail,
  readSettings,
  saveSettings,
  serviceCommands,
  withTransaction,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import { seedPerson } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { createMenu, addProductToMenu, menuItems, writeContentLanguages } from "@waitron/menu";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { payments, type PolledPaymentProvider } from "@waitron/payments";
import { AppError, decimal, guestMenuWords } from "@waitron/shared";
import { COLLECTION_SETTINGS, readCollectionTimes } from "@waitron/venue-service";
import { send as till } from "./testing/bill-venue.js";
import { collectionLive } from "./customer-menu-public-view.js";
import { invoiceMail } from "./invoice-mail.js";
import { readReceiptEmailDocument } from "./invoice-document.js";
import { verifyOrderKey } from "./collection-key.js";
import { checkCollection, placeCollectionOrder } from "./collection-send.js";
import { refreshOnlinePayment, startOnlinePayment } from "./online-payment.js";
import { readOrderDetail } from "./orders-detail.js";
import { abandonExpiredOrders } from "./online-payment-result.js";
import { runServiceCommand } from "./parties.js";
import { at, collectionLunch, addDeli } from "./testing/collection-lunch.js";
import { publishWorkingMenu } from "./testing/publish-menu.js";
import { testTradingAdmission } from "./testing/trading-admission.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});
const ring = { current: { version: 1, key: Buffer.alloc(32, 7) } };
const checkoutId = randomUUID();
const one = at("13:00").toISOString();
const quarterTo = at("12:45").toISOString();
const change = (what: string, now: string | null = null) => ({ key: null, what, now });
const changed = (...differences: ReturnType<typeof change>[]) => ({
  status: 409,
  error: { code: "order.changed", params: { differences } },
});

type Deps = Parameters<typeof placeCollectionOrder>[0];
let lunch: Awaited<ReturnType<typeof collectionLunch>>;
let deps: Deps;
let menuVersionId: string;
let revision: number;

beforeEach(async () => {
  vi.setSystemTime(at("12:30"));
  lunch = await collectionLunch(suite.db);
  revision = 0;
  await settings({});
  const pricing = await withTransaction(suite.db, (tx) => lunch.read(tx, lunch.wantedAt));
  menuVersionId = pricing!.offers.menus[0]!.versionId;
  deps = {
    db: suite.db,
    cfg: lunch.venue.cfg,
    ring,
    serving: () => true,
    now: () => new Date(),
  };
});
afterEach(() => {
  vi.useRealTimers();
});

const settings = (doc: {
  address?: string;
  enabled?: boolean;
  intervalMinutes?: number;
  zoneId?: string;
}) =>
  withTransaction(suite.db, (tx) =>
    saveSettings(tx, COLLECTION_SETTINGS, {
      personId: null,
      expectedRevision: revision++,
      doc: {
        [lunch.departmentId]: {
          enabled: true,
          zoneId: lunch.zoneId,
          preparationMinutes: 11,
          intervalMinutes: 15,
          limit: 1,
          ...doc,
        },
      },
    }),
  );

function order(wanted: string | null = null, collection: Record<string, unknown> = {}) {
  return {
    submissionId: randomUUID() as string,
    menuVersionId,
    expectedTotal: "25.00",
    dishes: [
      {
        key: "steak",
        kind: "dish",
        quantity: 1,
        menuItemId: lunch.venue.offerFor("Steak"),
        variantId: null,
        options: [],
        extras: [],
      },
    ],
    collection: {
      at: wanted,
      name: "Sam",
      email: "sam@example.org",
      language: "en",
      ...collection,
    },
  };
}

const send = (body: unknown, other: Partial<Deps> = {}) =>
  placeCollectionOrder({ ...deps, ...other }, body);

async function placed(body: unknown) {
  const reply = await send(body);
  if ("error" in reply) throw new Error(JSON.stringify(reply));
  return reply;
}

const saved = async () => ({
  orders: await suite.db.select().from(workingOrders),
  times: await suite.db.select().from(collectionSchedule),
  commands: await suite.db.select().from(serviceCommands),
});
const nothing = { orders: [], times: [], commands: [] };
const sweep = () => withTransaction(suite.db, (tx) => abandonExpiredOrders(tx, new Date()));

function payment(workingOrderId: string, initiate: PolledPaymentProvider["initiate"]) {
  const { cfg, backend, clock } = lunch.venue;
  const provider: PolledPaymentProvider = {
    provider: "sumup",
    initiate,
    lookup: async () => ({ state: "pending", checkoutId, declined: false }),
    cancel: async () => "cancelled",
  };
  const payDeps = {
    db: suite.db,
    backend,
    clock,
    admission: testTradingAdmission(),
    invoiceEmailAvailable: async () => true,
  };
  const request = {
    workingOrderId,
    submissionId: randomUUID(),
    applied: decimal("25"),
    tip: decimal("0"),
    receiptEmail: "sam@example.org",
  };
  return {
    start: () => startOnlinePayment(payDeps, cfg, request, provider, "https://example.org"),
    back: async () => {
      const [row] = await suite.db.select().from(payments);
      return refreshOnlinePayment(
        { ...payDeps, cfg },
        provider,
        workingOrderId,
        row!.paymentRef,
        "back",
      );
    },
  };
}

it("refuses collection at opening and reserves the first prepared time only once", async () => {
  vi.setSystemTime(at("11:00"));
  const opening = at("12:00").toISOString();
  const first = at("12:11").toISOString();
  expect(await send(order(opening))).toMatchObject(changed(change("time_closed")));
  await placed(order(first));
  expect((await saved()).times).toMatchObject([{ wantedAt: first, prepareAt: opening }]);
  expect(await send(order(first))).toMatchObject(changed(change("time_full")));
});

it("keeps a collection name on one line", async () => {
  await placed(order(null, { name: " Sam\r\n\tLee\u0000Ann\u2028May " }));
  expect(await saved()).toMatchObject({ times: [{ name: "Sam Lee Ann May" }] });
});

it("saves the order for the time asked and answers with its key", async () => {
  const body = order("2026-10-05T11:00:00Z", { name: "  Sam ", email: " sam@example.org " });
  const { workingOrderId, orderKey } = await placed(body);
  expect(
    await withTransaction(suite.db, (tx) => verifyOrderKey(tx, ring, orderKey, Date.now())),
  ).toMatchObject({ workingOrderId, receiptEmail: "sam@example.org" });
  expect(await send(body)).toEqual({ workingOrderId, orderKey });
  const { commands, ...rows } = await saved();
  const basket = commands.find((c) => c.scopeKind === "bill" && c.scopeId === workingOrderId);
  expect(basket?.result).toEqual({
    value: {
      wantedAt: one,
      menuVersionId,
      lines: [
        {
          quantity: 1,
          setMenuId: null,
          picks: [{ menuItemId: lunch.venue.offerFor("Steak"), options: [], extras: [] }],
        },
      ],
    },
  });
  expect({ ...rows, commands: commands.filter((c) => c !== basket) }).toMatchObject({
    orders: [{ id: workingOrderId, source: "customer", dining: "takeaway" }],
    times: [
      {
        orderId: workingOrderId,
        wantedAt: one,
        name: "Sam",
        email: "sam@example.org",
        language: "en",
      },
    ],
    commands: [
      {
        scopeKind: "guest",
        submissionId: body.submissionId,
        kind: "guest.collection",
        result: { value: { workingOrderId } },
      },
    ],
  });
  const detail = () =>
    withTransaction(suite.db, (tx) => readOrderDetail(tx, workingOrderId, "all", false));
  expect(await detail()).toMatchObject({ lines: [{ online: true, creditedTo: null }] });
  const creditedTo = await seedPerson(suite.db, { displayName: "Paul" });
  await suite.db.update(workingOrderLines).set({ creditedTo });
  const [line] = (await detail())!.lines;
  expect(line).toMatchObject({ creditedTo, creditedToName: "Paul" });
  expect(line).not.toHaveProperty("online");
});

it.each([
  ["Now is sent first", "12:30", null, quarterTo, at("12:41").toISOString()],
  ["a listed time is sent first", "12:30", quarterTo, null, quarterTo],
  ["the time is the one Now gives", "12:34", quarterTo, quarterTo, quarterTo],
])("gives the last place to one of two buyers when %s", async (_, now, first, second, wantedAt) => {
  vi.setSystemTime(at(now));
  const [winner, loser] = await Promise.all([send(order(first)), send(order(second))]);
  expect(winner).toHaveProperty("orderKey");
  expect(loser).toMatchObject(changed(change("time_full")));
  const { orders, times, commands } = await saved();
  expect([orders.length, times.length]).toEqual([1, 1]);
  expect(commands.map((c) => c.scopeKind).sort()).toEqual(first ? ["bill", "guest"] : ["guest"]);
  expect(times[0]).toMatchObject({ wantedAt, countedAt: quarterTo });
});

it("refuses an old guest page at two counters without placing an order", async () => {
  await addDeli(suite.db, lunch);
  const body = order(one);
  const refused = {
    status: 400,
    error: { code: "request.invalid", params: { field: "departmentId" } },
  };
  expect(await checkCollection(deps, body)).toEqual(refused);
  expect(await send(body)).toEqual(refused);
  expect(await saved()).toEqual(nothing);
});

it("finds a repeat from before a second department opened and keeps their limits separate", async () => {
  const original = order(one);
  const first = await placed(original);
  const deli = await addDeli(suite.db, lunch);
  expect(await send(original)).toEqual(first);
  expect(await send(order(one, { departmentId: lunch.departmentId }))).toMatchObject(
    changed(change("time_full")),
  );
  const second = order(one, { departmentId: deli.departmentId });
  expect(await checkCollection(deps, second)).toMatchObject({ differences: [] });
  const reply = await placed(second);
  expect((await saved()).orders).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        id: reply.workingOrderId,
        zoneId: deli.zoneId,
        departmentId: deli.departmentId,
      }),
      expect.objectContaining({
        id: first.workingOrderId,
        zoneId: lunch.zoneId,
        departmentId: lunch.departmentId,
      }),
    ]),
  );
  expect(
    await send({
      ...second,
      collection: { ...second.collection, departmentId: lunch.departmentId },
    }),
  ).toMatchObject({ status: 409, error: { code: "submission.id_reused" } });
});

it("does not send to a counter that moved out of the selected department", async () => {
  const deli = await withTransaction(suite.db, (tx) => createDepartment(tx, { name: "Deli" }));
  await suite.db
    .update(floorZones)
    .set({ departmentId: deli.id })
    .where(eq(floorZones.id, lunch.zoneId));
  const off = { status: 409, error: { code: "ordering.not_open", params: { state: "off" } } };
  expect(await send(order(one))).toMatchObject(off);
  expect(await send(order(one, { departmentId: lunch.departmentId }))).toMatchObject(off);
  expect(await collectionLive(suite.db, "en", deps.now)()).toMatchObject({
    ordering: { state: "off" },
    times: [],
  });
  expect(await saved()).toEqual(nothing);
});

it("refuses a second dish naming another department even with a shared menu", async () => {
  const deli = await addDeli(suite.db, lunch);
  const body = order(one, { departmentId: deli.departmentId });
  const mixed = {
    ...body,
    dishes: [...body.dishes, { ...body.dishes[0], key: "other", departmentId: lunch.departmentId }],
  };
  expect(await send(mixed)).toMatchObject({
    status: 400,
    error: { code: "request.invalid", params: { field: "departmentId" } },
  });
  expect(await saved()).toEqual(nothing);
});

it("rejects a basket mixing two departments' menu items for the same product", async () => {
  const { menuId, itemId, version } = await withTransaction(suite.db, async (tx) => {
    const [steak] = await tx
      .select()
      .from(menuItems)
      .where(eq(menuItems.id, lunch.venue.offerFor("Steak")));
    const { id: menuId } = await createMenu(tx, { name: "Deli specials" });
    const item = await addProductToMenu(tx, { menuId, productId: steak!.productId! });
    return { menuId, itemId: item.id, version: await publishWorkingMenu(tx, menuId) };
  });
  const deli = await addDeli(suite.db, { ...lunch, menuId });
  const body = order(one, { departmentId: deli.departmentId });
  const local = { ...body.dishes[0]!, key: "local", menuItemId: itemId };
  const mixed = { ...body, menuVersionId: version, dishes: [local, ...body.dishes] };
  const differences = [{ key: "steak", what: "not_on_menu", now: null }];
  expect(await checkCollection(deps, mixed)).toMatchObject({ total: "25.00", differences });
  expect(await send(mixed)).toMatchObject({ status: 409, error: { params: { differences } } });
  expect(await saved()).toEqual(nothing);
});

it("keeps a timed pause in place when another department pauses", async () => {
  const deli = await addDeli(suite.db, lunch);
  const { app, cookie } = lunch.venue;
  const route = "/api/orders/collection/pause";
  for (const change of [
    { zoneId: deli.zoneId, minutes: 30 },
    { zoneId: lunch.zoneId, minutes: null },
  ]) {
    expect((await till(app, cookie, "POST", route, change)).status).toBe(200);
  }
  expect(await collectionLive(suite.db, "en", deps.now)()).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        departmentId: deli.departmentId,
        ordering: { state: "paused", opensAt: one },
      }),
      expect.objectContaining({
        departmentId: lunch.departmentId,
        ordering: { state: "paused", opensAt: null },
      }),
    ]),
  );
});

it("shares one live read and pauses only the till's department", async () => {
  const deli = await addDeli(suite.db, lunch);
  const { app, cookie } = lunch.venue;
  const route = "/api/orders/collection/pause";
  expect(
    (await till(app, cookie, "POST", route, { zoneId: deli.zoneId, minutes: null })).status,
  ).toBe(200);
  expect((await till(app, cookie, "GET", route + "/" + lunch.zoneId)).json).toMatchObject({
    enabled: true,
    paused: false,
  });
  const live = collectionLive(suite.db, "en", deps.now);
  const pending = live();
  expect(live()).toBe(pending);
  expect(await pending).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        departmentId: deli.departmentId,
        ordering: { state: "paused", opensAt: null },
        times: [],
      }),
      expect.objectContaining({
        departmentId: lunch.departmentId,
        ordering: { state: "open" },
        now: { readyAt: at("12:41").toISOString(), menuVersionId },
      }),
    ]),
  );
  expect(await send(order(one, { departmentId: deli.departmentId }))).toMatchObject({
    status: 409,
    error: { code: "ordering.not_open", params: { state: "paused" } },
  });
  await placed(order(one, { departmentId: lunch.departmentId }));
});

it("answers a repeat with the same key after the place fills, the invoice limit drops, Now moves on and collection stops", async () => {
  const body = order();
  const reply = await placed(body);
  expect(await send(order())).toMatchObject(changed(change("time_full")));
  expect(await send(body)).toEqual(reply);
  expect(
    await send(body, { cfg: { ...deps.cfg, simplifiedInvoiceLimit: decimal("20.00") } }),
  ).toEqual(reply);
  vi.setSystemTime(at("14:58"));
  expect(await send(order())).toMatchObject({ status: 409 });
  expect(await send(body)).toEqual(reply);
  await settings({ enabled: false });
  expect(await send(body)).toEqual(reply);
  expect((await saved()).orders).toHaveLength(1);
});

it("keeps an indefinite pause on reopening and resumes only at the configured counter", async () => {
  const { app, cookie } = lunch.venue;
  const changePause = (minutes: number | null, zoneId = lunch.zoneId) =>
    till(app, cookie, "POST", "/api/orders/collection/pause", { zoneId, minutes });
  const read = () => till(app, cookie, "GET", `/api/orders/collection/pause/${lunch.zoneId}`);
  expect(await read()).toEqual({
    status: 200,
    json: { enabled: true, paused: false, opensAt: null, timeZone: "Europe/Madrid" },
  });
  expect((await changePause(null)).status).toBe(200);
  expect((await read()).json).toEqual({
    enabled: true,
    paused: true,
    opensAt: null,
    timeZone: "Europe/Madrid",
  });
  await settings({ enabled: false });
  expect((await read()).json).toEqual({ enabled: false, paused: false });
  await settings({});
  expect((await changePause(0, randomUUID())).status).toBe(400);
  expect((await changePause(20)).status).toBe(400);
  const file = suite.db.all<{ file: string }>(sql`pragma database_list`)[0]!.file;
  const reopened = await openVenueDatabase(dirname(file), { exclusive: false });
  try {
    const live = collectionLive(reopened.venue, "en", deps.now);
    vi.setSystemTime(at("13:45"));
    expect(await live()).toMatchObject({ ordering: { state: "paused", opensAt: null } });
    expect((await changePause(0)).status).toBe(200);
    expect(await live()).toMatchObject({ ordering: { state: "open" } });
  } finally {
    await reopened.close();
  }
});

it("keeps the pause when collection moves and the resume when it moves back", async () => {
  const { app, cookie } = lunch.venue;
  const [first] = await suite.db.select().from(floorZones).where(eq(floorZones.id, lunch.zoneId));
  const zoneId = randomUUID();
  await suite.db
    .insert(floorZones)
    .values({ id: zoneId, name: "Deli", departmentId: first!.departmentId, orderStart: "counter" });
  const route = "/api/orders/collection/pause";
  await till(app, cookie, "POST", route, { zoneId: lunch.zoneId, minutes: null });
  await settings({ zoneId });
  expect((await till(app, cookie, "GET", `${route}/${zoneId}`)).json).toMatchObject({
    paused: true,
  });
  expect((await till(app, cookie, "POST", route, { zoneId, minutes: 0 })).status).toBe(200);
  await settings({});
  expect((await till(app, cookie, "GET", `${route}/${lunch.zoneId}`)).json).toMatchObject({
    enabled: true,
    paused: false,
  });
});

it("stops offering a pause when the counter becomes a table area", async () => {
  const { app, cookie } = lunch.venue;
  await suite.db
    .update(floorZones)
    .set({ orderStart: "table" })
    .where(eq(floorZones.id, lunch.zoneId));
  const route = "/api/orders/collection/pause";
  const read = await till(app, cookie, "GET", `${route}/${lunch.zoneId}`);
  expect(read.json).toEqual({ enabled: false, paused: false });
  const write = await till(app, cookie, "POST", route, { zoneId: lunch.zoneId, minutes: 15 });
  expect(write).toEqual({
    status: 400,
    json: { code: "management.request_invalid", params: { field: "zoneId" } },
  });
});

it("gives guests the next opening when a pause runs past closing", async () => {
  vi.setSystemTime(at("14:50"));
  const { app, cookie } = lunch.venue;
  const reply = await till(app, cookie, "POST", "/api/orders/collection/pause", {
    zoneId: lunch.zoneId,
    minutes: 60,
  });
  expect(reply.json).toEqual({ paused: true, opensAt: at("15:50").toISOString() });
  const paused = { state: "paused", opensAt: "2026-10-06T10:00:00.000Z" };
  expect(await collectionLive(suite.db, "en", deps.now)()).toMatchObject({ ordering: paused });
  expect(await checkCollection(deps, order())).toMatchObject({ error: { params: paused } });
});

it("does not restart a timed pause when a copy is opened after expiry", async () => {
  const { app, cookie } = lunch.venue;
  const reply = await till(app, cookie, "POST", "/api/orders/collection/pause", {
    zoneId: lunch.zoneId,
    minutes: 30,
  });
  expect(reply.json).toEqual({ paused: true, opensAt: one });
  expect(
    (await till(app, cookie, "GET", `/api/orders/collection/pause/${lunch.zoneId}`)).json,
  ).toMatchObject({ paused: true, opensAt: one, timeZone: "Europe/Madrid" });
  const directory = await mkdtemp(join(tmpdir(), "collection-pause-"));
  try {
    suite.db.run(sql`vacuum into ${join(directory, "venue.db")}`);
    vi.setSystemTime(at("13:01"));
    const copy = await openVenueDatabase(directory);
    try {
      const live = collectionLive(copy.venue, "en", deps.now);
      expect(await live()).toMatchObject({ ordering: { state: "open" } });
    } finally {
      await copy.close();
    }
  } finally {
    await rm(directory, { recursive: true });
  }
});

it("pauses new orders without losing the menu, an open settings edit or a guest's payment", async () => {
  const body = order(one);
  const reply = await placed(body);
  const { app, cookie } = lunch.venue;
  const live = collectionLive(suite.db, "en", deps.now);
  const pause = await till(app, cookie, "POST", "/api/orders/collection/pause", {
    zoneId: lunch.zoneId,
    minutes: 15,
  });
  expect(pause.status).toBe(200);
  await settings({ intervalMinutes: 10 });
  const paused = { state: "paused", opensAt: quarterTo };
  expect(await live()).toMatchObject({
    ordering: paused,
    menuVersionId,
    times: [],
    now: null,
  });
  const refusal = { status: 409, error: { code: "ordering.not_open", params: paused } };
  expect(await checkCollection(deps, order())).toEqual(refusal);
  expect(await send(order())).toEqual(refusal);
  expect(await send(body)).toEqual(reply);
  const { start } = payment(reply.workingOrderId, async () => ({
    state: "paid",
    checkoutId,
    externalRef: randomUUID(),
  }));
  expect(await start()).toEqual({ state: "paid" });
  expect((await saved()).times).toHaveLength(1);
  vi.setSystemTime(at("12:45"));
  expect(await live()).toMatchObject({ ordering: { state: "open" } });
});

it("answers a repeat with the same key after payment", async () => {
  const body = order();
  const reply = await placed(body);
  const { start } = payment(reply.workingOrderId, async () => ({
    state: "paid",
    checkoutId,
    externalRef: randomUUID(),
  }));
  expect(await start()).toEqual({ state: "paid" });
  expect(await send(body)).toEqual(reply);
  expect((await saved()).orders).toHaveLength(1);
});

it("links the paid collection receipt and its retry only for the guest while the key works", async () => {
  const { workingOrderId, orderKey } = await placed(order());
  const { start } = payment(workingOrderId, async () => ({
    state: "paid",
    checkoutId,
    externalRef: randomUUID(),
  }));
  expect(await start()).toEqual({ state: "paid" });
  const [delivery] = await suite.db
    .select()
    .from(invoiceDeliveries)
    .where(eq(invoiceDeliveries.medium, "email"));
  const [mail] = await suite.db
    .select()
    .from(outgoingMail)
    .where(eq(outgoingMail.subjectId, delivery!.id));
  const { backend, cfg } = lunch.venue;
  let origin: string | undefined = "https://lunch.example.org";
  const log = vi.fn();
  const collection = { ring, origin: async () => origin };
  const owner = invoiceMail({
    log,
    db: suite.db,
    collection,
    readDocument: (tx, row) => readReceiptEmailDocument(backend, tx, cfg, row.saleId),
  });
  await withTransaction(suite.db, (tx) =>
    saveSettings(tx, GUEST_MAIL_SETTINGS, {
      personId: null,
      expectedRevision: 0,
      doc: { ready: {}, receipt: { "es-ES": "Thanks & enjoy {number}\n{venue} {amount}" } },
    }),
  );
  const message = await owner.compose(delivery!, mail!);
  expect(message.text).toContain("Thanks & enjoy A/1\n");
  expect(message.html).toContain("Thanks &amp; enjoy A/1<br>");
  expect(message.attachments?.[0]?.contentType).toBe("application/pdf");
  const url = origin + "/_order/o/" + orderKey;
  const label = guestMenuWords("es", "en").text.viewOrder;
  expect.soft(message.text).toContain(label + ":\n" + url);
  expect
    .soft(message.html?.match(/<a [^>]*href="([^"]+)"[^>]*>([^<]+)<\/a>/)?.slice(1))
    .toEqual([url, label]);
  expect(message.staffNotice).toMatchObject({ class: "invoice" });
  expect.soft(message.staffNotice).toHaveProperty("facts.orderUrl", url);
  expect(JSON.stringify(mail)).not.toContain(orderKey);
  const retry = await withTransaction(suite.db, (tx) => owner.readRetry(tx, mail!));
  origin = "https://new.example.org";
  const resent = await owner.compose(retry!.prepared, mail!);
  expect(resent.text).toContain("Thanks & enjoy A/1");
  expect(resent.text).toContain(origin + "/_order/o/" + orderKey);
  expect(resent.staffNotice).toHaveProperty("facts.orderUrl", origin + "/_order/o/" + orderKey);
  const other = await owner.compose({ ...delivery!, recipient: "other@example.org" }, mail!);
  expect(other.text).not.toContain("Thanks & enjoy");
  expect(other.html).toContain("A/1");
  expect(other.html).not.toContain(orderKey);
  expect(other.html).not.toContain("/_order/o/");
  expect(other.text).not.toContain(orderKey);
  expect(other.staffNotice).not.toHaveProperty("facts.orderUrl");
  collection.ring = { current: { version: 1, key: Buffer.alloc(32, 8) } };
  const withoutKey = await owner.compose(delivery!, mail!);
  expect(log).toHaveBeenCalledExactlyOnceWith("warn", "invoice.order_link_unavailable");
  expect(withoutKey.attachments).toHaveLength(1);
  expect(withoutKey.html).not.toContain("/_order/o/");
  expect(withoutKey.text).not.toContain("/_order/o/");
  expect(withoutKey.staffNotice).not.toHaveProperty("facts.orderUrl");
  collection.ring = ring;
  origin = undefined;
  expect((await owner.compose(delivery!, mail!)).text).not.toContain(orderKey);
  origin = "https://lunch.example.org";
  vi.setSystemTime(Date.now() + 26 * 3600_000);
  expect((await owner.compose(delivery!, mail!)).text).not.toContain(orderKey);
});

it("answers a repeat with the same key after expiry, taking no new place", async () => {
  const body = order(one);
  const reply = await placed(body);
  vi.setSystemTime(at("12:40"));
  await sweep();
  expect(await send(body)).toEqual(reply);
  expect((await saved()).orders).toMatchObject([{ status: "abandoned" }]);
  await placed(order(one));
});

it("refuses a repeat whose name, email, language, dish or time changed, or another command's id", async () => {
  const body = order();
  await placed(body);
  const { collection } = body;
  const reused = {
    status: 409,
    error: { code: "submission.id_reused", params: { submissionId: body.submissionId } },
  };
  for (const other of [
    { collection: { ...collection, name: "Ann" } },
    { collection: { ...collection, email: "ann@example.org" } },
    { collection: { ...collection, language: "es" } },
    { collection: { ...collection, at: one } },
    { dishes: [{ ...body.dishes[0]!, quantity: 2 }] },
  ])
    expect(await send({ ...body, ...other }), JSON.stringify(other)).toEqual(reused);
  expect((await saved()).orders).toHaveLength(1);

  const table = order(one);
  await withTransaction(suite.db, (tx) =>
    runServiceCommand(
      tx,
      { kind: "guest" },
      table.submissionId,
      "guest.table",
      table,
      async () => null,
    ),
  );
  expect(await send(table)).toMatchObject({ error: { code: "submission.id_reused" } });
});

it("reports a false total and saves nothing", async () => {
  const body = { ...order(), expectedTotal: "20.00" };
  expect(await send(body)).toEqual({
    status: 409,
    error: {
      code: "order.changed",
      params: {
        total: "25.00",
        lines: [{ key: "steak", price: "25.00" }],
        differences: [change("price", "25.00")],
        warnings: [],
      },
    },
  });
  expect(await saved()).toEqual(nothing);
  expect(await send({ ...body, expectedTotal: "25.00" })).toHaveProperty("orderKey");
});

it("refuses a basket that costs nothing, unless a dish in it is refused", async () => {
  const { menuId, venue } = lunch;
  await withTransaction(suite.db, async (tx) => {
    const steak = eq(menuItems.id, venue.offerFor("Steak"));
    await tx.update(menuItems).set({ grossPrice: 0 }).where(steak);
    menuVersionId = await publishWorkingMenu(tx, menuId);
  });
  const free = { ...order(), expectedTotal: "0.00" };
  const refusal = { status: 400, error: { code: "request.invalid", params: { field: "dishes" } } };
  expect(await checkCollection(deps, free)).toEqual(refusal);
  expect(await send(free)).toEqual(refusal);
  expect(await send({ ...free, expectedTotal: "25.00" })).toEqual(refusal);
  const gone = { ...free, dishes: [{ ...free.dishes[0]!, menuItemId: randomUUID() }] };
  const differences = [{ key: "steak", what: "not_on_menu", now: null }];
  expect(await checkCollection(deps, gone)).toMatchObject({ total: "0.00", differences });
  expect(await send(gone)).toMatchObject({ status: 409, error: { params: { differences } } });
  expect(await saved()).toEqual(nothing);
});

it("frees the place for another guest at ten minutes when payment never started", async () => {
  await placed(order(one));
  vi.setSystemTime(at("12:40").getTime() - 1);
  await sweep();
  expect(await send(order(one))).toMatchObject(changed(change("time_full")));
  vi.setSystemTime(at("12:40"));
  await sweep();
  await placed(order(one));
});

it("keeps the place past ten minutes until the unresolved checkout is confirmed cancelled", async () => {
  const { workingOrderId } = await placed(order(one));
  const { start, back } = payment(workingOrderId, async () => ({
    state: "pending",
    checkoutId,
    url: "https://pay.example.org",
    declined: false,
  }));
  expect(await start()).toMatchObject({ state: "pending" });
  vi.setSystemTime(at("12:41"));
  await sweep();
  expect(await send(order(one))).toMatchObject(changed(change("time_full")));
  expect(await back()).toBe("cancelled");
  await sweep();
  await placed(order(one));
});

it("makes one order, reservation and checkout from two sends and two payment starts", async () => {
  const body = order();
  const [first, second] = await Promise.all([placed(body), placed(body)]);
  expect(second).toEqual(first);
  const initiate = vi.fn<PolledPaymentProvider["initiate"]>(async () => ({
    state: "pending",
    checkoutId,
    url: "https://pay.example.org",
    declined: false,
  }));
  const { start } = payment(first.workingOrderId, initiate);
  await start();
  await start();
  expect(initiate).toHaveBeenCalledTimes(1);
  expect(await suite.db.select().from(payments)).toHaveLength(1);
  const { orders, times, commands } = await saved();
  expect([orders.length, times.length, commands.length]).toEqual([1, 1, 1]);
});

async function whileLocked(change: () => void, ...sent: Parameters<typeof send>) {
  let release!: () => void;
  let held!: () => void;
  const holding = new Promise<void>((resolve) => (held = resolve));
  const blocker = withTransaction(suite.db, () => {
    held();
    return new Promise<void>((resolve) => (release = resolve));
  });
  await holding;
  const reply = send(...sent);
  change();
  release();
  await blocker;
  return reply;
}

it("refuses a send that was waiting for the lock when the box stopped serving", async () => {
  let serving = true;
  const stop = () => (serving = false);
  expect(await whileLocked(stop, order(), { serving: () => serving })).toEqual({
    status: 503,
    error: { code: "venue.unavailable", params: {} },
  });
  expect(await saved()).toEqual(nothing);
});

it("refuses a time that became too soon while the send waited for the lock", async () => {
  vi.setSystemTime(at("12:33"));
  const body = order(quarterTo);
  expect(await checkCollection(deps, body)).toMatchObject({ differences: [] });
  const later = () => vi.setSystemTime(at("12:35"));
  expect(await whileLocked(later, body)).toMatchObject(changed(change("time_closed")));
  expect(await saved()).toEqual(nothing);
});

it("throws an error it has no answer for", async () => {
  const error = new AppError("cloud.unavailable", {});
  const serving = () => {
    throw error;
  };
  await expect(send(order(), { serving })).rejects.toBe(error);
});

it("accepts Now a minute after the guest read the times", async () => {
  const body = order();
  expect(await checkCollection(deps, body)).toMatchObject({ differences: [] });
  vi.setSystemTime(at("12:31"));
  await placed(body);
  expect((await saved()).times).toMatchObject([{ wantedAt: at("12:42").toISOString() }]);
});

it("names the field of a request that is not in the agreed shape or is over the invoice limit", async () => {
  const body = order();
  const { collection, ...rest } = body;
  const guest = (values: Record<string, unknown>) => ({
    ...body,
    collection: { ...collection, ...values },
  });
  for (const [bad, field] of [
    [{ ...body, submissionId: "5B0E6C1E-6D0A-4F6E-9F0C-2F4A5B8F3C11" }, "submissionId"],
    [{ ...body, submissionId: undefined }, "submissionId"],
    [guest({ name: "𠮷".repeat(81) }), "name"],
    [guest({ name: "  " }), "name"],
    [guest({ name: undefined }), "name"],
    [guest({ email: "sam" }), "email"],
    [guest({ email: undefined }), "email"],
    [guest({ email: `${"a".repeat(309)}@example.org` }), "email"],
    [guest({ language: "" }), "language"],
    [guest({ language: "e" }), "language"],
    [guest({ language: "a".repeat(36) }), "language"],
    [guest({ language: "en_GB" }), "language"],
    [guest({ language: undefined }), "language"],
    [guest({ at: "soon" }), "at"],
    [guest({ at: "2026-10-05T13:00:00" }), "at"],
    [guest({ at: "1Z" }), "at"],
    [guest({ at: "2026-02-30T11:00:00Z" }), "at"],
    [guest({ at: "Mon, 5 Oct 2026 11:00:00 Z" }), "at"],
    [guest({ at: undefined }), "at"],
    [guest({ departmentId: null }), "departmentId"],
    [guest({ departmentId: "deli" }), "departmentId"],
    [guest({ phone: "600000000" }), "phone"],
    [rest, "collection"],
    [{ ...body, table: {} }, "table"],
    [{ ...body, dishes: [] }, "dishes"],
    [{ ...body, dishes: [{ ...body.dishes[0], options: "none" }] }, "optionSelections"],
    [{ ...body, dishes: [{ ...body.dishes[0], extras: "x" }] }, "extraSelections"],
    [null, "body"],
  ] as const)
    expect(await send(bad), field).toEqual({
      status: 400,
      error: { code: "request.invalid", params: { field } },
    });
  const cfg = { ...deps.cfg, simplifiedInvoiceLimit: decimal("20.00") };
  const overLimit = {
    status: 400,
    error: { code: "request.invalid", params: { field: "dishes" } },
  };
  expect(await send(body, { cfg })).toEqual(overLimit);
  expect(await checkCollection({ ...deps, cfg }, body)).toEqual(overLimit);
  expect(await saved()).toEqual(nothing);
  await placed(
    guest({
      name: ` ${"𠮷".repeat(80)} `,
      email: `${"a".repeat(308)}@example.org`,
      language: "a".repeat(35),
    }),
  );
});

it("says collection is off or closed, but calls a fully booked day full", async () => {
  await settings({ enabled: false });
  const refusal = (state: string, opensAt: string | null) => ({
    status: 409,
    error: { code: "ordering.not_open", params: { state, opensAt } },
  });
  const both = async (body = order()) => [await checkCollection(deps, body), await send(body)];
  expect(await both()).toEqual([refusal("off", null), refusal("off", null)]);
  await settings({ intervalMinutes: 180 });
  await placed(order());
  expect(await both()).toMatchObject([
    { differences: [change("time_full")] },
    changed(change("time_full")),
  ]);
  const opensAt = "2026-10-06T10:00:00.000Z";
  const shown = await withTransaction(suite.db, (tx) =>
    readCollectionTimes(tx, new Date(), { live: true }),
  );
  expect(shown).toMatchObject({ times: [], full: [{ now: true }], reopensAt: opensAt });
  vi.setSystemTime(at("15:30"));
  const tomorrow = refusal("closed", opensAt);
  expect(await both()).toEqual([tomorrow, tomorrow]);
});

it("checks a basket without a name, email or id, and saves nothing", async () => {
  const body = order(null, { name: undefined, email: undefined });
  expect(await checkCollection(deps, { ...body, submissionId: undefined })).toEqual({
    total: "25.00",
    lines: [{ key: "steak", price: "25.00" }],
    differences: [],
    warnings: [],
  });
  expect(await saved()).toEqual(nothing);
});

it("saves the guest's language for the receipt when the venue offers it", async () => {
  await withTransaction(suite.db, (tx) =>
    writeContentLanguages(tx, { defaultLanguage: "es", languages: ["es", "ca", "en"] }),
  );
  const receiptLocale = async (time: string, language: string) => {
    const { workingOrderId } = await placed(order(at(time).toISOString(), { language }));
    const [row] = await suite.db
      .select({ locale: workingOrders.receiptLocale })
      .from(workingOrders)
      .where(eq(workingOrders.id, workingOrderId));
    return row!.locale;
  };
  expect(await receiptLocale("13:00", "ca")).toBe("ca-ES");
  expect(await receiptLocale("13:15", "es")).toBe("es-ES");
  expect(await receiptLocale("13:30", "en")).toBeNull();
  await withTransaction(suite.db, (tx) =>
    writeContentLanguages(tx, { defaultLanguage: "ca", languages: ["es", "ca", "en", "fr"] }),
  );
  expect(await receiptLocale("13:45", "fr")).toBe("ca-ES");
});

it("reads only the collection time belonging to the signed order", async () => {
  const first = await placed(order(one));
  const second = await placed(order(quarterTo));
  const view = createPublicMenuView(
    suite.db,
    deps.cfg.locale,
    { zoneId: lunch.zoneId, now: deps.now, collection: { ring } },
    deps.cfg,
  );
  try {
    const read = view.ordering!.collection!.order;
    for (const [key, readyAt] of [
      [first.orderKey, one],
      [second.orderKey, quarterTo],
    ] as const) {
      const result = await read(key);
      expect(result).toMatchObject({ order: { readyAt } });
      expect(JSON.stringify(result)).not.toMatch(/Sam|sam@example|orderKey/);
    }
    for (const key of [first.workingOrderId, first.orderKey + "x"]) {
      expect(await read(key)).toEqual({ status: 401, error: "pass.invalid" });
    }
  } finally {
    view.close();
  }
});

it("identifies the collection department and its saved address before and after a second opens", async () => {
  await settings({ address: "terrace" });
  const terrace = { departmentId: lunch.departmentId, departmentAddress: "terrace" };
  expect(await collectionLive(suite.db, "en", deps.now)()).toMatchObject(terrace);
  const deli = await addDeli(suite.db, lunch);
  expect(await collectionLive(suite.db, "en", deps.now)()).toEqual(
    expect.arrayContaining([
      expect.objectContaining(terrace),
      expect.objectContaining({ departmentId: deli.departmentId, departmentName: "Deli" }),
    ]),
  );
  const view = createPublicMenuView(
    suite.db,
    deps.cfg.locale,
    { zoneId: lunch.zoneId, now: deps.now, collection: { ring } },
    deps.cfg,
  );
  try {
    const placedDeli = await placed(order(one, { departmentId: deli.departmentId }));
    await withTransaction(suite.db, (tx) =>
      updateDepartment(tx, deli.departmentId, { name: "Bakery" }),
    );
    expect(await view.ordering!.collection!.order(placedDeli.orderKey)).toMatchObject({
      order: { departmentName: "Deli" },
    });
    await withTransaction(suite.db, async (tx) => {
      const current = await readSettings(tx, COLLECTION_SETTINGS);
      await saveSettings(tx, COLLECTION_SETTINGS, {
        expectedRevision: current.revision,
        personId: null,
        doc: {
          ...current.doc,
          [deli.departmentId]: { ...current.doc[deli.departmentId]!, enabled: false },
        },
      });
    });
    expect(await view.ordering!.collection!.order(placedDeli.orderKey)).toMatchObject({
      order: { departmentName: "Deli" },
    });
    const first = await view.ordering!.menu(undefined, "en", true, lunch.departmentId);
    expect(first?.menu.ordering?.edition).toBe(menuVersionId);
    expect(first?.menu.members.length).toBeGreaterThan(0);
  } finally {
    view.close();
  }
});
