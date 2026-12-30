import { TORTE } from "./testing/venue-dessert.js";
import {
  ACME,
  fullInvoice,
  setReceiptLanguage,
  invoiceOf,
} from "./testing/bill-invoice-fixture.js";
import { ensureOperator } from "./testing/cancel-line.js";
import { VENUE_SERVICE } from "./modules.js";
import { addOptionList, addExtraList } from "./testing/working-order.test-support.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { sessionCookieForTest } from "./testing/session-device.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { eq, sql } from "drizzle-orm";
import { afterEach, expect, it, vi } from "vitest";
import {
  taxpayer,
  workingOrders,
  devices,
  deviceProfiles,
  lineServiceCancellations,
  workingOrderLines,
} from "@waitron/db";
import { partyAllergyGuests, allergyLineTicks } from "@waitron/db/schema/venue-service.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedDevice } from "@waitron/db/testing/seed.js";
import { deviceProfileAdmissionRoles, hashSessionToken, tillSessions } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import {
  createCategory,
  createExtraList,
  createProduct,
  updateProduct,
  writeProductModifiers,
} from "@waitron/menu";
import type { AllergyMoveRead } from "@waitron/module";
import type { ExtraSelection, ProductAllergens } from "@waitron/shared";
import {
  listDepartments,
  readPartyAllergy,
  setAllergyLineTicks,
  setProfileServiceAccess,
  writePartyAllergy,
} from "@waitron/venue-service";
import { readBillEditState, readPartyBillIds } from "./bill-editing.js";
import { mountTillApi } from "./till-api.js";
import { type TillApiDeps } from "./till-api-deps.js";
import { noteSessionPerson } from "./testing/tab-person.js";
import {
  billRow,
  cashContribution,
  paymentsOf,
  order,
  split,
  revisionOf,
  OPERATOR,
  inTx,
  seat,
  setupPartyVenue,
  type PartyVenue,
} from "./testing/party-venue.js";
import { publishWorkingMenu } from "./testing/publish-menu.js";
import { readDrafts } from "./order-drafts.js";
import { parkOrder } from "./working-order-open.js";

let v: PartyVenue;
useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  setup: async (db) => {
    await seedPersons(db, { id: OPERATOR, displayName: "Test operator", role: "staff" });
    v = await setupPartyVenue(db);
  },
});
afterEach(() => vi.restoreAllMocks());

async function publishBurger(allergens: ProductAllergens) {
  await inTx(v, async (tx) => {
    await updateProduct(tx, v.productId("Burger"), { allergens });
    await publishWorkingMenu(tx, v.counter.menuId);
  });
}

async function fixture(
  existing: boolean | "unasked" = false,
  extras: ExtraSelection[] = [],
  unplaced = false,
) {
  const tableId = await v.table(`Allergy move ${randomUUID().slice(0, 8)}`);
  const destination = existing ? await seat(v, tableId) : null;
  if (destination !== null && existing !== "unasked")
    await inTx(v, (tx) =>
      writePartyAllergy(
        tx,
        destination.partyId,
        {
          answer: "allergies",
          guests: [{ who: "Seated guest", allergens: { eggs: {} }, note: "Separate utensils" }],
        },
        OPERATOR,
      ),
    );
  await publishBurger({});
  const billId = randomUUID();
  await parkOrder({ db: v.db }, v.cfg, {
    id: billId,
    unplaced,
    allergy: unplaced
      ? {
          party: {
            answer: "allergies",
            guests: [{ who: "Arriving", allergens: { milk: {} }, note: null }],
          },
          ticks: [{ line: { kind: "submitted", groupIndex: 0, lineIndex: 0 }, guestIndex: 0 }],
        }
      : undefined,
    zoneId: v.counter.zoneId,
    lines: [{ menuItemId: v.counterItem("Burger"), quantity: "1", extras }],
    operatorId: OPERATOR,
  });
  const [line] = await v.db
    .select()
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, billId))
    .orderBy(workingOrderLines.lineNo);
  const { deviceId, profileId } = await seedDevice(v.db, { capabilities: ["take-orders"] });
  await v.db
    .update(devices)
    .set({ lastSeenAt: new Date().toISOString() })
    .where(eq(devices.id, deviceId));
  const token = randomUUID();
  const [session] = await v.db
    .insert(tillSessions)
    .values({ deviceId, personId: OPERATOR, tokenHash: hashSessionToken(token) })
    .returning();
  const expectedEdits = await inTx(v, async (tx) => {
    const ids = [
      billId,
      ...(destination === null ? [] : await readPartyBillIds(tx, [destination.partyId])),
    ].sort();
    const result = [];
    for (const id of ids) result.push(await readBillEditState(tx, id));
    return result;
  });
  const body: Record<string, unknown> = {
    to: { tableId },
    partyId: null,
    otherPartyId: destination?.partyId ?? null,
    ...(destination === null ? {} : { expectedOtherPartyRevision: destination.revision }),
    expectedEdits,
  };
  const app = new Hono();
  mountTillApi(
    app,
    {
      admission: testTradingAdmission(),
      db: v.db,
      cfg: v.cfg,
      backend: v.backend,
      clock: v.clock,
      secureCookies: false,
      venueLocale: "en-GB",
    } as TillApiDeps,
    () => {},
  );
  const url = `/api/bills/${billId}/move`;
  const headers = {
    "content-type": "application/json",
    cookie: await sessionCookieForTest(v.db, token),
  };
  const request = (suffix = "/allergy-preview", packet: unknown = body, authenticated = true) =>
    app.request(url + suffix, {
      method: "POST",
      headers: authenticated ? headers : { "content-type": "application/json" },
      body: JSON.stringify(packet),
    });
  return {
    tableId,
    destination,
    billId,
    line: line!,
    deviceId,
    profileId,
    sessionId: session!.id,
    token,
    body,
    app,
    url,
    headers,
    request,
  };
}
type Fixture = Awaited<ReturnType<typeof fixture>>;
function frozen() {
  return Object.fromEntries(
    v.db
      .all<{ name: string }>(sql`select name from sqlite_master where type='table' order by name`)
      .map(({ name }) => [
        name,
        v.db.all(sql`select * from ${sql.identifier(name)} order by rowid`),
      ]),
  );
}
async function refused(response: Response, status: number, code: string) {
  expect(response.status).toBe(status);
  expect(await response.json()).toMatchObject({ error: { code } });
}
function adoption(f: Fixture) {
  return {
    ...f.body,
    submissionId: randomUUID(),
    allergy: {
      party: {
        answer: "allergies",
        guests: [{ who: "Arriving guest", allergens: { milk: {} }, note: "Keep separate" }],
      },
      ticks: [{ line: { kind: "working", id: f.line.id }, guestIndex: 0 }],
    },
  };
}

it.each([false, true])(
  "previews counter adoption into an existing party %s without changing any row",
  async (existing) => {
    const f = await fixture(existing);
    const before = frozen();
    const response = await f.request();
    expect(response.status).toBe(200);
    const view = (await response.json()) as AllergyMoveRead;
    expect(view).toEqual({
      billId: f.billId,
      tableId: f.tableId,
      partyId: f.destination?.partyId ?? null,
      snapshot:
        f.destination === null
          ? null
          : expect.objectContaining({
              answer: "allergies",
              revision: f.destination.revision,
              guests: [expect.objectContaining({ who: "Seated guest", allergens: { eggs: {} } })],
            }),
      dishes: [
        {
          line: { kind: "working", id: f.line.id },
          billId: f.billId,
          name: "Burger",
          quantity: "1.000",
          allergens: {},
          extras: [],
          sentAt: null,
          offeredBefore: false,
        },
      ],
    });
    expect(frozen()).toEqual(before);
  },
);

it("transports answer and ticks through the move route and replays the original result", async () => {
  const f = await fixture();
  const packet = adoption(f);
  const response = await f.request("", packet);
  expect(response.status).toBe(200);
  const result = (await response.json()) as { partyId: string; billId: string };
  expect(result).toEqual({ partyId: expect.any(String), billId: f.billId });
  const state = await inTx(v, (tx) => readPartyAllergy(tx, result.partyId));
  expect(state).toMatchObject({
    answer: "allergies",
    guests: [{ who: "Arriving guest", allergens: { milk: {} }, note: "Keep separate" }],
    ticks: [{ guestId: state.guests[0]!.id, workingLineId: f.line.id, draftLineId: null }],
  });
  const after = frozen();
  const replay = await f.request("", packet);
  expect(replay.status).toBe(200);
  expect(await replay.json()).toEqual(result);
  expect(frozen()).toEqual(after);
  await refused(
    await f.request("", {
      ...packet,
      allergy: { party: { answer: "none", guests: [] }, ticks: [] },
    }),
    409,
    "submission.id_reused",
  );
  const [other] = await seedPersons(v.db, { displayName: "Other operator", role: "staff" });
  await v.db
    .update(tillSessions)
    .set({ personId: other!.id })
    .where(eq(tillSessions.id, f.sessionId));
  noteSessionPerson(f.token, other!.id);
  const changedActor = frozen();
  await refused(await f.request("", packet), 409, "submission.id_reused");
  expect(frozen()).toEqual(changedActor);
});

it.each(["submissionId", "allergy"] as const)(
  "rejects a move with unpaired %s without writes",
  async (missing) => {
    const f = await fixture();
    const packet: Record<string, unknown> = adoption(f);
    delete packet[missing];
    const before = frozen();
    await refused(await f.request("", packet), 400, "management.request_invalid");
    expect(frozen()).toEqual(before);
  },
);

it.each([false, true])(
  "rejects a changed destination after preview (originally occupied %s)",
  async (existing) => {
    const f = await fixture(existing);
    expect((await f.request()).status).toBe(200);
    if (f.destination === null) await seat(v, f.tableId);
    else
      await inTx(v, async (tx) => {
        await tx.run(
          sql`update parties set revision = revision + 1 where id = ${f.destination!.partyId}`,
        );
      });
    const before = frozen();
    await refused(await f.request(), 409, "party.out_of_date");
    await refused(await f.request("", adoption(f)), 409, "party.out_of_date");
    expect(frozen()).toEqual(before);
  },
);

it.each(["preview", "move"])("requires an open session for %s", async (action) => {
  const f = await fixture();
  const suffix = action === "preview" ? "/allergy-preview" : "";
  const body = action === "preview" ? f.body : adoption(f);
  await refused(await f.request(suffix, body, false), 401, "session.required");
  await v.db
    .update(tillSessions)
    .set({ endedAt: new Date().toISOString() })
    .where(eq(tillSessions.id, f.sessionId));
  const before = frozen();
  await refused(await f.request(suffix, body), 401, "session.required");
  expect(frozen()).toEqual(before);
});

it("refuses an allergy move of an unknown bill as not open, writing nothing", async () => {
  const f = await fixture();
  const before = frozen();
  const response = await f.app.request(`/api/bills/${randomUUID()}/move`, {
    method: "POST",
    headers: f.headers,
    body: JSON.stringify(adoption(f)),
  });
  await refused(response, 409, "tab.not_open");
  expect(frozen()).toEqual(before);
});

const authority = {
  device: [401, "device.unauthorized"],
  action: [403, "device.forbidden_action"],
  admission: [403, "device_profile.not_admitted"],
  session: [401, "session.required"],
} as const;
async function revoke(f: Fixture, what: keyof typeof authority) {
  if (what === "device")
    await v.db.update(devices).set({ active: false }).where(eq(devices.id, f.deviceId));
  if (what === "action")
    await v.db
      .update(deviceProfiles)
      .set({ capabilities: [] })
      .where(eq(deviceProfiles.id, f.profileId));
  if (what === "admission")
    await v.db
      .delete(deviceProfileAdmissionRoles)
      .where(eq(deviceProfileAdmissionRoles.deviceProfileId, f.profileId));
  if (what === "session")
    await v.db
      .update(tillSessions)
      .set({ endedAt: new Date().toISOString() })
      .where(eq(tillSessions.id, f.sessionId));
}
for (const action of ["preview", "move"] as const) {
  it.each(["device", "action", "admission"] as const)(
    `${action} checks current %s authority`,
    async (what) => {
      const f = await fixture();
      await revoke(f, what);
      const before = frozen();
      const [status, code] = authority[what];
      await refused(
        await f.request(
          action === "preview" ? "/allergy-preview" : "",
          action === "preview" ? f.body : adoption(f),
        ),
        status,
        code,
      );
      expect(frozen()).toEqual(before);
    },
  );
  it.each(["device", "action", "admission", "session"] as const)(
    `${action} rechecks %s after reading the body`,
    async (what) => {
      const f = await fixture();
      const raw = new Request(
        `http://localhost${f.url}${action === "preview" ? "/allergy-preview" : ""}`,
        {
          method: "POST",
          headers: f.headers,
          body: JSON.stringify(action === "preview" ? f.body : adoption(f)),
        },
      );
      let release!: () => void;
      const gate = new Promise<void>((r) => {
        release = r;
      });
      const text = raw.text.bind(raw);
      vi.spyOn(raw, "text").mockImplementation(async () => {
        await gate;
        return text();
      });
      const pending = f.app.request(raw);
      let before;
      try {
        await vi.waitFor(() => expect(raw.text).toHaveBeenCalled());
        await revoke(f, what);
        before = frozen();
      } finally {
        release();
      }
      const [status, code] = authority[what];
      await refused(await pending, status, code);
      expect(frozen()).toEqual(before);
    },
  );
}

it("treats an explicit move preview as active session activity", async () => {
  const f = await fixture();
  const before = "2020-01-01T00:00:00.000Z";
  await v.db.update(devices).set({ lastSeenAt: before }).where(eq(devices.id, f.deviceId));
  expect((await f.request()).status).toBe(200);
  expect(
    (await v.db.select().from(devices).where(eq(devices.id, f.deviceId)))[0]!.lastSeenAt,
  ).not.toBe(before);
});

for (const action of ["preview", "move"] as const) {
  it.each(["source", "destination"] as const)(
    `${action} checks the %s zone and admits an allowed control`,
    async (which) => {
      const f = await fixture();
      const [department] = await listDepartments(v.db);
      const restrict = (allowedZoneIds: string[]) =>
        setProfileServiceAccess(v.db, f.profileId, {
          departmentId: department!.id,
          allowedZoneIds,
          startingZoneId: allowedZoneIds[0]!,
        });
      await restrict([which === "source" ? v.tables.zoneId : v.counter.zoneId]);
      const before = frozen();
      const suffix = action === "preview" ? "/allergy-preview" : "";
      const body = action === "preview" ? f.body : adoption(f);
      await refused(await f.request(suffix, body), 403, "service_zone.not_allowed");
      expect(frozen()).toEqual(before);
      await restrict([v.tables.zoneId, v.counter.zoneId]);
      expect((await f.request(suffix, body)).status).toBe(200);
    },
  );
}

it("previews parent nutrition and distinct extras, retaining unknown versus reviewed empty", async () => {
  const extras = await inTx(v, async (tx) => {
    const { id: categoryId } = await createCategory(tx, { name: "Extras" });
    const make = (name: string, allergens?: ProductAllergens) =>
      createProduct(tx, {
        categoryId,
        name,
        customerName: { es: `${name} customer` },
        kitchenName: `${name} kitchen`,
        pricingUnit: "weight",
        unitPrice: "1.00",
        ...(allergens === undefined ? {} : { allergens }),
      });
    const items = [
      { productId: (await make("Reviewed extra", {})).id, portion: "1.500" },
      { productId: (await make("Unknown extra")).id, portion: "0.500" },
    ];
    const { id: listId } = await createExtraList(
      tx,
      {
        name: "Allergy extras",
        customerName: null,
        kitchenName: null,
        minPicks: 0,
        maxPicks: null,
        active: true,
        items: items.map((item) => ({
          ...item,
          maxQuantity: 1,
          preselected: false,
          price: "0.00",
        })),
      },
      v.cfg.locale,
    );
    await writeProductModifiers(tx, v.productId("Burger"), [{ kind: "extras", id: listId }]);
    return [{ listId, picks: items.map(({ productId }) => ({ productId, quantity: 1 })) }];
  });
  const f = await fixture(false, extras);
  await publishBurger({ milk: {} });
  const before = frozen();
  const response = await f.request();
  expect(response.status).toBe(200);
  expect(((await response.json()) as AllergyMoveRead).dishes).toEqual([
    {
      line: { kind: "working", id: f.line.id },
      billId: f.billId,
      name: "Burger",
      quantity: "1.000",
      allergens: { milk: {} },
      extras: [
        {
          name: "Reviewed extra",
          quantity: "1.500",
          unitName: { en: "kg", es: "kg" },
          hardwareUnit: "kg",
          allergens: {},
        },
        {
          name: "Unknown extra",
          quantity: "0.500",
          unitName: { en: "kg", es: "kg" },
          hardwareUnit: "kg",
          allergens: null,
        },
      ],
      sentAt: null,
      offeredBefore: false,
    },
  ]);
  expect(frozen()).toEqual(before);
});

it("offers a previously sent counter dish and excludes completely cancelled parents", async () => {
  const f = await fixture();
  await v.db
    .update(workingOrderLines)
    .set({ sentAt: "2026-10-20T01:00:00.000Z" })
    .where(eq(workingOrderLines.id, f.line.id));
  const response = await f.request();
  expect(response.status).toBe(200);
  expect(((await response.json()) as AllergyMoveRead).dishes).toEqual([
    expect.objectContaining({ offeredBefore: false, sentAt: "2026-10-20T01:00:00.000Z" }),
  ]);
  await v.db.insert(lineServiceCancellations).values({
    lineId: f.line.id,
    quantity: 1000,
    cancelledAt: new Date().toISOString(),
    actorId: OPERATOR,
    wasStarted: false,
  });
  const before = frozen();
  const cancelled = await f.request();
  expect(cancelled.status).toBe(200);
  expect(((await cancelled.json()) as AllergyMoveRead).dishes).toEqual([]);
  expect(frozen()).toEqual(before);
});

it.each(["partyId", "otherPartyId", "expectedOtherPartyRevision", "expectedEdits"] as const)(
  "requires the preview's observed %s",
  async (missing) => {
    const f = await fixture(true);
    const packet = { ...f.body };
    delete packet[missing];
    const before = frozen();
    await refused(await f.request("/allergy-preview", packet), 400, "management.request_invalid");
    expect(frozen()).toEqual(before);
  },
);

it.each(["invoice", "dining", "current"])(
  "protects the selected second bill and its payment (%s)",
  async (choice) => {
    const f = await fixture("unasked", [], true);
    const { partyId, tabId } = f.destination!;
    await order(v, tabId, "Paella", TORTE);
    const target = await split(v, partyId, tabId, [2]);
    if (choice === "current") {
      await inTx(v, (tx) => tx.update(taxpayer).set({ taxpayerDomicile: "1 Main Street" }));
      await fullInvoice(v, target, ACME);
      await fullInvoice(v, f.billId, ACME, { medium: "receipt" });
      await setReceiptLanguage(v, f.billId, "en-GB");
    }
    await cashContribution(v, target, "1.00");
    const payments = await paymentsOf(v, target);
    expect(payments).toHaveLength(1);
    await inTx(v, async (tx) => {
      const colleague = await ensureOperator(tx, randomUUID());
      await tx
        .update(workingOrders)
        .set({ editorId: colleague })
        .where(eq(workingOrders.id, tabId));
      await tx
        .update(workingOrders)
        .set({ editorId: choice === "invoice" ? colleague : OPERATOR })
        .where(eq(workingOrders.id, target));
    });
    const first = await billRow(v, tabId);
    const expectedEdits = await inTx(v, async (tx) => {
      const edits = [];
      for (const id of [f.billId, tabId, target].sort())
        edits.push(await readBillEditState(tx, id));
      return edits;
    });
    const packet = {
      ...f.body,
      expectedOtherPartyRevision: await revisionOf(v, partyId),
      expectedEdits,
      placement: {
        targetBillId: target.toUpperCase(),
        revision: (await billRow(v, f.billId)).revision,
        guestCount: null,
        lines: [{ menuItemId: v.item("Burger"), quantity: "1" }],
      },
    };
    if (choice !== "current") {
      await v.db
        .update(workingOrders)
        .set(
          choice === "invoice"
            ? {
                invoiceType: "F1",
                recipientTaxId: "B12345674",
                recipientLegalName: "Lunch Ltd",
                recipientAddress: "2 Main Street",
                recipientCountryCode: "ES",
              }
            : { dining: "takeaway" },
        )
        .where(eq(workingOrders.id, f.billId));
    }
    if (choice === "invoice") {
      const unchanged = frozen();
      await refused(await f.request("", packet), 409, "bill.merge_invoice_choice_required");
      expect(frozen()).toEqual(unchanged);
      return;
    }
    const before = frozen();
    const stale = expectedEdits.map((e) =>
      e.billId === target ? { ...e, editorVersion: e.editorVersion + 1 } : e,
    );
    await refused(
      await f.request("", { ...packet, expectedEdits: stale }),
      409,
      "draft.out_of_date",
    );
    expect(frozen()).toEqual(before);
    const response = await f.request("", packet);
    expect(await response.json()).toMatchObject({ partyId, billId: target });
    const drafts = await inTx(v, (tx) => readDrafts(tx, partyId));
    const allergy = await inTx(v, (tx) => readPartyAllergy(tx, partyId));
    expect(allergy.guests).toMatchObject([{ who: "Arriving", allergens: { milk: {} } }]);
    expect(allergy.ticks).toMatchObject([
      { guestId: allergy.guests[0]!.id, draftLineId: drafts[0]!.lines[0]!.id },
    ]);
    expect(drafts).toMatchObject([{ billId: target, lines: [{ menuItemId: v.item("Burger") }] }]);
    if (choice === "current")
      expect(await invoiceOf(v, target)).toMatchObject({
        language: "en-GB",
        delivery: { medium: "receipt", deviceId: v.cfg.origin.deviceId },
      });
    expect(await paymentsOf(v, target)).toEqual(payments);
    expect(await billRow(v, tabId)).toEqual(first);
    expect((await billRow(v, f.billId)).status).toBe("abandoned");
  },
);

it("rejects a stale bill editor without changing either party or bill", async () => {
  const f = await fixture(true);
  const packet = {
    ...f.body,
    expectedEdits: (f.body.expectedEdits as { billId: string; editorVersion: number }[]).map(
      (edit) => ({ ...edit, editorVersion: edit.editorVersion + 1 }),
    ),
  };
  const before = frozen();
  await refused(await f.request("/allergy-preview", packet), 409, "draft.out_of_date");
  expect(frozen()).toEqual(before);
});

it.each([null, [], {}, { counter: { zoneId: null } }])(
  "rejects a preview target %j without writes",
  async (to) => {
    const f = await fixture();
    const before = frozen();
    await refused(
      await f.request("/allergy-preview", { ...f.body, to }),
      400,
      "management.request_invalid",
    );
    expect(frozen()).toEqual(before);
  },
);

it.each(["partyId", "otherPartyId"] as const)(
  "requires the adoption command's explicit %s",
  async (missing) => {
    const f = await fixture();
    const packet: Record<string, unknown> = adoption(f);
    delete packet[missing];
    const before = frozen();
    await refused(await f.request("", packet), 400, "management.request_invalid");
    expect(frozen()).toEqual(before);
  },
);

it.each(["merge", "separate"] as const)(
  "keeps the destination's guests and arriving line ids, and the arriving bill apart, when the move asks for bills: %s",
  async (bills) => {
    const f = await fixture(true);
    const before = await inTx(v, (tx) => readPartyAllergy(tx, f.destination!.partyId));
    const packet = {
      ...f.body,
      bills,
      submissionId: randomUUID(),
      allergy: { ticks: [{ line: { kind: "working", id: f.line.id }, guestIndex: 0 }] },
    };
    const response = await f.request("", packet);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      partyId: f.destination!.partyId,
      billId: f.billId,
    });
    const after = await inTx(v, (tx) => readPartyAllergy(tx, f.destination!.partyId));
    expect(after.guests).toEqual(before.guests);
    expect(after.ticks).toEqual([
      { guestId: before.guests[0]!.id, draftLineId: null, workingLineId: f.line.id },
    ]);
    expect(after.revision).toBe(before.revision + 1);
  },
);

it.each([
  [false, "open"],
  [true, "open"],
  [true, "placed"],
] as const)(
  "keeps Counter assignments on preview and arrival, occupied %s, %s",
  async (existing, orderStatus) => {
    const f = await fixture(existing);
    const guestId = randomUUID();
    await inTx(v, async (tx) => {
      await tx
        .update(workingOrders)
        .set({
          status: orderStatus,
          allergyAnswer: "allergies",
          allergyAnsweredBy: OPERATOR,
          allergyAnsweredAt: new Date().toISOString(),
        })
        .where(eq(workingOrders.id, f.billId));
      await tx.insert(partyAllergyGuests).values({
        id: guestId,
        workingOrderId: f.billId,
        position: 0,
        who: "Counter guest",
        allergens: { milk: {} },
      });
      await tx.insert(allergyLineTicks).values({ guestId, workingLineId: f.line.id });
    });
    const expected = {
      answer: "allergies",
      guests: [
        ...(existing ? [{ who: "Seated guest" }] : []),
        { id: guestId, who: "Counter guest" },
      ],
      ticks: [{ guestId, workingLineId: f.line.id }],
    };
    const view = (await (await f.request()).json()) as AllergyMoveRead;
    expect(view.snapshot).toMatchObject(expected);
    const response = await f.request("", {
      ...f.body,
      submissionId: randomUUID(),
      allergy: {
        ticks: [{ line: { kind: "working", id: f.line.id }, guestIndex: existing ? 1 : 0 }],
      },
    });
    expect(response.status).toBe(200);
    const { partyId } = (await response.json()) as { partyId: string };
    expect(await inTx(v, (tx) => readPartyAllergy(tx, partyId))).toMatchObject(expected);
    expect(
      await v.db.select().from(workingOrders).where(eq(workingOrders.id, f.billId)),
    ).toMatchObject([{ allergyAnswer: null, allergyAnsweredAt: null, allergyAnsweredBy: null }]);
  },
);

it.each([false, "unasked"] as const)(
  "moves a placed Counter answer of None without answering for other diners, seated %s",
  async (existing) => {
    const f = await fixture(existing);
    await v.db
      .update(workingOrders)
      .set({
        status: "placed",
        allergyAnswer: "none",
        allergyAnsweredBy: OPERATOR,
        allergyAnsweredAt: new Date().toISOString(),
      })
      .where(eq(workingOrders.id, f.billId));
    const view = (await (await f.request()).json()) as AllergyMoveRead;
    const answer = existing ? null : "none";
    expect(view.snapshot?.answer).toBe(answer);
    const response = await f.request("", {
      ...f.body,
      submissionId: randomUUID(),
      allergy: { ticks: [] },
    });
    if (existing) await refused(response, 409, "allergy.unanswered");
    const moved = existing ? await f.request("", adoption(f)) : response;
    expect(moved.status).toBe(200);
    const { partyId } = (await moved.json()) as { partyId: string };
    expect((await inTx(v, (tx) => readPartyAllergy(tx, partyId))).answer).toBe(
      existing ? "allergies" : "none",
    );
    expect(
      await v.db.select().from(workingOrders).where(eq(workingOrders.id, f.billId)),
    ).toMatchObject([{ partyId, allergyAnswer: null }]);
  },
);

it("takes the guest count and draft from the till when seating an unplaced order", async () => {
  const { app, headers, tableId } = await fixture();
  const { extras, options } = await inTx(v, async (tx) => {
    const burger = v.productId("Burger");
    const option = await addOptionList(tx, burger, "Bread", ["White", "Brown"]);
    const extra = await addExtraList(tx, burger, "Side salad");
    await publishWorkingMenu(tx, v.counter.menuId);
    return {
      options: [{ listId: option.listId, labelId: option.labelIds[1]! }],
      extras: [{ listId: extra.listId, picks: [{ productId: extra.productId, quantity: 1 }] }],
    };
  });
  const lines = [
    { menuItemId: v.counterItem("Burger"), quantity: "2", options, extras },
    { menuItemId: v.counterItem(TORTE), quantity: "1" },
  ];
  const id = randomUUID();
  const parked = await app.request("/api/working-orders", {
    method: "POST",
    headers,
    body: JSON.stringify({
      id,
      unplaced: true,
      dining: "eat_in",
      zoneId: v.counter.zoneId,
      lines,
    }),
  });
  expect(parked.status).toBe(200);
  const guestIds = await inTx(v, async (tx) => {
    const owner = { orderId: id };
    await writePartyAllergy(
      tx,
      owner,
      {
        answer: "allergies",
        guests: [
          { who: "Guest", allergens: { milk: {} } },
          { who: "Second guest", allergens: { eggs: {} } },
        ],
      },
      OPERATOR,
    );
    const { guests } = await readPartyAllergy(tx, owner);
    const dishes = await tx
      .select()
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, id))
      .orderBy(workingOrderLines.lineNo);
    const burgers = dishes.filter((dish) => dish.parentLineId === null);
    await setAllergyLineTicks(
      tx,
      owner,
      guests.map((guest, index) => ({ guestId: guest.id, workingLineId: burgers[index]!.id })),
    );
    return guests.map((guest) => guest.id);
  });
  const reopened = await app.request(`/api/working-orders/${id}`, { headers });
  const held = (await reopened.json()) as { revision: number; unplaced?: boolean };
  expect(held.unplaced).toBe(true);
  const offersRead = vi.spyOn(VENUE_SERVICE, "listZoneOffers");
  const response = await app.request(`/api/bills/${id}/move`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      to: { tableId },
      partyId: null,
      otherPartyId: null,
      expectedEdits: [{ billId: id, editorVersion: 0, draftId: null, draftRevision: null }],
      placement: {
        revision: held.revision,
        guestCount: 2,
        lines,
      },
    }),
  });
  const result = (await response.json()) as { partyId: string };
  expect(result).toMatchObject({ billId: id, partyId: expect.any(String) });
  const [draft] = await inTx(v, (tx) => readDrafts(tx, result.partyId));
  const allergy = await inTx(v, (tx) => readPartyAllergy(tx, result.partyId));
  expect(offersRead.mock.calls.filter((call) => call[2]?.menuItemIds?.length === 1)).toHaveLength(
    0,
  );
  expect(draft!.lines).toMatchObject([
    { menuItemId: v.item("Burger"), options, extras },
    { menuItemId: v.item("Burger"), options, extras },
    { menuItemId: v.item(TORTE) },
  ]);
  expect(allergy.ticks).toHaveLength(2);
  for (const [index, guestId] of guestIds.entries())
    expect(allergy.ticks).toContainEqual({
      guestId,
      draftLineId: draft!.lines[index]!.id,
      workingLineId: null,
    });
});
