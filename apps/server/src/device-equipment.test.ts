import { fixturePinHash } from "./testing/known-secret-hashes.js";
import { readPrinterHoldsForTest, seedDeviceProfiles } from "@waitron/db/testing/seed.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { ensureOperator } from "./testing/cancel-line.js";
import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { eq, inArray } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { devices, printJobs, printers, withTransaction } from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { VerifactuBackend } from "@waitron/fiscal-verifactu";
import type { FiscalBackend, TrustedClock } from "@waitron/fiscal";
import { endDeviceSessions, endSession, loginWithPin } from "@waitron/identity";
import {
  CAPABILITY_FLAGS,
  emptyPrinterLists,
  releaseDevicePrinters,
  resolveDevicePrinterId,
  selectDevicePrinter,
  setProfilePrinterLists,
} from "@waitron/layouts";
import type { ProfilePrinterLists } from "@waitron/layouts";
import {
  cardReaders,
  releaseDeviceReader,
  resolveDeviceReaderId,
  selectDeviceReader,
  setProfileReaderList,
} from "@waitron/payments";
import { deviceOrigin } from "@waitron/shared";
import { deploymentEnvironment } from "./config.js";
import { approveDeviceProfiles, switchActiveProfile } from "./device.js";
import { mountDeviceApi } from "./device-api.js";
import {
  readDeviceEquipment,
  readDevicesEquipment,
  selectDeviceEquipment,
} from "./device-equipment.js";
import { acceptDeviceJoinRequest, createJoinRequest } from "./join-requests.js";
import type { Logger } from "./logger.js";
import { createPairingMode } from "./pairing-mode.js";
import { resolvePaymentSlipPrinter } from "./receipt-print.js";
import { printSaleReceipt } from "./till-sale.js";
import { payFreshCounterInCash } from "./testing/bill-payment-fixture.js";
import { openTillSession } from "./testing/session-device.js";
import { enrolDeviceForTest } from "./testing/enrol.js";
import { setupVenue, type Venue } from "./testing/venue-fixtures.js";
import { offerProducts } from "./testing/zone-offers.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});
const noopLog: Logger = () => {};
const OPERATOR = "0000ffff-3333-4000-8000-0000000000bb";

let backend: FiscalBackend;
let clock: TrustedClock;

beforeAll(() => {
  clock = {
    now: () => {
      const instant = new Date();
      return {
        instant,
        offsetMinutes: -instant.getTimezoneOffset(),
        confident: true,
        confidence: "anchored",
        anchorAgeSeconds: 0,
      };
    },
    anchor: () => {
      throw new Error("device-equipment.test: anchor() is not used here");
    },
    currentAnchor: () => null,
  };
  backend = new VerifactuBackend({
    clock,
    db: suite.db,
    environment: deploymentEnvironment(process.env),
    deploymentEnvironment: deploymentEnvironment(process.env),
  });
});

const inTx = <T>(fn: (tx: Transaction) => Promise<T>) => withTransaction(suite.db, fn);

let profileCounter = 0;
async function seedProfile(): Promise<string> {
  profileCounter += 1;
  const [row] = await seedDeviceProfiles(suite.db, {
    name: `Equipment ${profileCounter}`,
    formFactor: "pos",
    capabilities: [...CAPABILITY_FLAGS],
  });
  return row!.id;
}

async function seedPrinter(
  name: string,
  opts: { portable?: boolean; hasCashDrawer?: boolean } = {},
): Promise<string> {
  const [row] = await suite.db
    .insert(printers)
    .values({
      name,
      transport: "network_tcp",
      host: "10.0.0.9",
      portable: opts.portable ?? false,
      hasCashDrawer: opts.hasCashDrawer ?? false,
    })
    .returning({ id: printers.id });
  return row!.id;
}

async function seedReader(name: string): Promise<string> {
  const [row] = await suite.db
    .insert(cardReaders)
    .values({ provider: "sumup", providerRef: `${name}-${randomUUID()}`, name })
    .returning({ id: cardReaders.id });
  return row!.id;
}

function printerLists(profileId: string, partial: Partial<ProfilePrinterLists>) {
  return inTx((tx) =>
    setProfilePrinterLists(tx, profileId, { ...emptyPrinterLists(), ...partial }),
  );
}

function readerList(profileId: string, readerIds: string[], defaultReaderId: string | null) {
  return inTx((tx) => setProfileReaderList(tx, profileId, { readerIds, defaultReaderId }));
}

async function enrol(venue: Venue, name: string, profileId: string): Promise<string> {
  return (await enrolDeviceForTest(suite.db, venue.cfg, { name, profileId })).deviceId;
}

async function columns(deviceId: string) {
  const [row] = await suite.db
    .select({
      receipt: devices.receiptPrinterId,
      slip: devices.paymentSlipPrinterId,
      drawer: devices.cashDrawerPrinterId,
    })
    .from(devices)
    .where(eq(devices.id, deviceId));
  return row!;
}

async function readerChoice(deviceId: string): Promise<string | null> {
  const [row] = await suite.db
    .select({ readerId: devices.cardReaderId })
    .from(devices)
    .where(eq(devices.id, deviceId));
  return row?.readerId ?? null;
}

async function printerHoldersOf(ids: string[]): Promise<Record<string, string>> {
  const rows = await readPrinterHoldsForTest(suite.db);
  return Object.fromEntries(
    rows.filter((r) => ids.includes(r.printerId)).map((r) => [r.printerId, r.deviceId!]),
  );
}

async function readerHoldersOf(ids: string[]): Promise<Record<string, string>> {
  const rows = await suite.db
    .select({ readerId: cardReaders.id, deviceId: cardReaders.heldByDeviceId })
    .from(cardReaders)
    .where(inArray(cardReaders.id, ids));
  return Object.fromEntries(
    rows.filter((r) => r.deviceId !== null).map((r) => [r.readerId, r.deviceId!]),
  );
}

async function signIn(deviceId: string, displayName = "Lucy") {
  const [person] = await seedPersons(suite.db, {
    displayName,
    pinHash: fixturePinHash("4321"),
    role: "staff",
  });
  const session = await inTx((tx) =>
    loginWithPin(tx, { deviceId, personId: person!.id, pin: "4321" }),
  );
  return { personId: person!.id, sessionId: session.id, token: session.token };
}

async function cashSale(venue: Venue, deviceId: string): Promise<string> {
  const id = randomUUID();
  const cfg = { ...venue.cfg, origin: deviceOrigin(deviceId) };
  const offers = await inTx(async (tx) => {
    await ensureOperator(tx, OPERATOR);
    return offerProducts(tx);
  });
  await payFreshCounterInCash(
    { admission: testTradingAdmission(), db: suite.db, backend, clock },
    cfg,
    {
      personId: OPERATOR,
      sessionId: await openTillSession(suite.db, { deviceId, personId: OPERATOR }),
    },
    id,
    {
      zoneId: offers.zoneId,
      lines: offers.toOfferLines([{ productId: venue.waterId, quantity: "1" }]),
    },
    "2.00",
  );
  return id;
}

async function documentJobPrinters(): Promise<string[]> {
  const rows = await suite.db
    .select({ printerId: printJobs.printerId })
    .from(printJobs)
    .where(eq(printJobs.kind, "document"));
  return rows.map((row) => row.printerId);
}

/** A device coming back with the cookie it was disabled with, accepted under `profileId`. */
async function reEnable(venue: Venue, deviceId: string, profileId: string): Promise<void> {
  const [row] = await suite.db
    .select({ tokenHash: devices.tokenHash })
    .from(devices)
    .where(eq(devices.id, deviceId));
  await inTx(async (tx) => {
    const made = await createJoinRequest(tx, venue.cfg, {
      kind: "device",
      label: "Till",
      returning: { deviceId, tokenHash: row!.tokenHash, pendingTokenHash: null },
    });
    await acceptDeviceJoinRequest(tx, venue.cfg, made.joinId, { label: "Till", profileId });
  });
}

function mountApp(venue: Venue): Hono {
  const app = new Hono();
  mountDeviceApi(
    app,
    { db: suite.db, cfg: venue.cfg, secureCookies: false, pairingMode: createPairingMode() },
    noopLog,
  );
  return app;
}

function managerRequest(
  app: Hono,
  venue: Venue,
  method: "POST" | "PATCH" | "DELETE",
  path: string,
  body?: unknown,
) {
  return app.request(path, {
    method,
    headers: { cookie: venue.managerCookie, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

describe("a device's equipment as it joins, switches profile and is revoked", () => {
  it("a newly accepted device starts on Use default and takes its profile's free portable defaults", async () => {
    const venue = await setupVenue(suite.db);
    const profile = await seedProfile();
    const handheld = await seedPrinter("Handheld", { portable: true });
    const bar = await seedPrinter("Bar");
    const reader = await seedReader("Reader");
    await printerLists(profile, {
      receiptPrinterIds: [handheld, bar],
      receiptPrinterDefaultId: handheld,
      paymentSlipPrinterIds: [bar],
      paymentSlipPrinterDefaultId: bar,
    });
    await readerList(profile, [reader], reader);

    const a = await enrol(venue, "Till A", profile);
    const b = await enrol(venue, "Till B", profile);

    expect(await columns(a)).toEqual({ receipt: null, slip: null, drawer: null });
    expect(await readerChoice(a)).toBeNull();
    expect(await printerHoldersOf([handheld, bar])).toEqual({ [handheld]: a });
    expect(await readerHoldersOf([reader])).toEqual({ [reader]: a });
    expect(await inTx((tx) => resolveDevicePrinterId(tx, a, "receipt"))).toBe(handheld);
    expect(await inTx((tx) => resolveDeviceReaderId(tx, a))).toBe(reader);
    expect(await inTx((tx) => resolveDevicePrinterId(tx, b, "receipt"))).toBeNull();
    expect(await inTx((tx) => resolveDevicePrinterId(tx, b, "payment_slip"))).toBe(bar);
    expect(await inTx((tx) => resolveDeviceReaderId(tx, b))).toBeNull();
  });

  it("a device on Use default prints its receipt and slip on the profile's defaults", async () => {
    const venue = await setupVenue(suite.db);
    const profile = await seedProfile();
    const bar = await seedPrinter("Bar");
    const counter = await seedPrinter("Counter");
    await printerLists(profile, {
      receiptPrinterIds: [counter, bar],
      receiptPrinterDefaultId: bar,
      paymentSlipPrinterIds: [bar, counter],
      paymentSlipPrinterDefaultId: counter,
    });
    const a = await enrol(venue, "Till", profile);

    const orderId = await cashSale(venue, a);
    expect(await documentJobPrinters()).toEqual([]);
    await printSaleReceipt(
      { db: suite.db, backend },
      { ...venue.cfg, origin: deviceOrigin(a) },
      orderId,
      "original",
    );
    expect(await documentJobPrinters()).toEqual([bar]);
    expect((await inTx((tx) => resolvePaymentSlipPrinter(tx, deviceOrigin(a))))?.id).toBe(counter);
  });

  /** A till on `from` with an explicit receipt printer both profiles list, an explicit portable slip
   * printer and reader only `from` lists, and `to` approved for it. */
  async function switchable(venue: Venue) {
    const from = await seedProfile();
    const to = await seedProfile();
    const bar = await seedPrinter("Bar");
    const handheld = await seedPrinter("Handheld", { portable: true });
    const spare = await seedPrinter("Spare", { portable: true });
    const held = await seedPrinter("Held", { portable: true });
    const r1 = await seedReader("R1");
    const r2 = await seedReader("R2");
    await printerLists(from, { receiptPrinterIds: [bar], paymentSlipPrinterIds: [handheld] });
    await printerLists(to, {
      receiptPrinterIds: [bar, spare],
      receiptPrinterDefaultId: spare,
      paymentSlipPrinterIds: [held],
      paymentSlipPrinterDefaultId: held,
    });
    await readerList(from, [r1], null);
    await readerList(to, [r2], r2);
    const a = await enrol(venue, "Till", from);
    const b = await enrol(venue, "Other", to);
    await inTx(async (tx) => {
      await selectDevicePrinter(tx, {
        deviceId: a,
        role: "receipt",
        selection: { id: bar },
        via: "list",
      });
      await selectDevicePrinter(tx, {
        deviceId: a,
        role: "payment_slip",
        selection: { id: handheld },
        via: "list",
      });
      await selectDeviceReader(tx, { deviceId: a, selection: { id: r1 }, via: "list" });
      await approveDeviceProfiles(tx, a, [to]);
    });
    return { from, to, a, b, bar, handheld, spare, held, r1, r2 };
  }

  it("a profile switch keeps an explicit choice the new profile lists and releases the rest", async () => {
    const venue = await setupVenue(suite.db);
    const s = await switchable(venue);
    expect(await printerHoldersOf([s.handheld])).toEqual({ [s.handheld]: s.a });
    const me = await signIn(s.a);

    const switched = await inTx((tx) =>
      switchActiveProfile(tx, {
        deviceId: s.a,
        sessionId: me.sessionId,
        personId: me.personId,
        profileId: s.to,
      }),
    );

    expect(switched).toEqual({ activeProfileId: s.to });
    expect(await columns(s.a)).toEqual({ receipt: s.bar, slip: null, drawer: null });
    expect(await readerChoice(s.a)).toBeNull();
    expect(await printerHoldersOf([s.handheld])).toEqual({});
    expect(await readerHoldersOf([s.r1])).toEqual({});
  });

  it("a profile switch takes the new profile's free portable defaults, never one another device holds", async () => {
    const venue = await setupVenue(suite.db);
    const s = await switchable(venue);
    // `b` joined on `to`, so it took that profile's free defaults; free one of them again.
    await inTx((tx) =>
      tx.update(cardReaders).set({ heldByDeviceId: null }).where(eq(cardReaders.id, s.r2)),
    );
    const me = await signIn(s.a);

    await inTx((tx) =>
      switchActiveProfile(tx, {
        deviceId: s.a,
        sessionId: me.sessionId,
        personId: me.personId,
        profileId: s.to,
      }),
    );

    expect(await printerHoldersOf([s.spare, s.held])).toEqual({ [s.spare]: s.b, [s.held]: s.b });
    expect(await readerHoldersOf([s.r2])).toEqual({ [s.r2]: s.a });
    expect(await inTx((tx) => resolveDevicePrinterId(tx, s.a, "payment_slip"))).toBeNull();
    expect(await inTx((tx) => resolveDeviceReaderId(tx, s.a))).toBe(s.r2);
  });

  it("a manager moving a device to another profile settles the same way", async () => {
    const venue = await setupVenue(suite.db);
    const s = await switchable(venue);
    await inTx((tx) =>
      tx.update(cardReaders).set({ heldByDeviceId: null }).where(eq(cardReaders.id, s.r2)),
    );
    const app = mountApp(venue);

    const res = await managerRequest(app, venue, "PATCH", `/management-api/devices/${s.a}`, {
      name: "Till",
      profileId: s.to,
      receiptPrinterId: s.bar,
      paymentSlipPrinterId: null,
    });

    expect(res.status).toBe(204);
    expect(await columns(s.a)).toEqual({ receipt: s.bar, slip: null, drawer: null });
    expect(await readerChoice(s.a)).toBeNull();
    expect(await printerHoldersOf([s.handheld])).toEqual({});
    expect(await readerHoldersOf([s.r1, s.r2])).toEqual({ [s.r2]: s.a });
  });

  it("renaming a device keeps its reader, its printer choices and its holds, and takes nothing", async () => {
    const venue = await setupVenue(suite.db);
    const profile = await seedProfile();
    const handheld = await seedPrinter("Handheld", { portable: true });
    const bar = await seedPrinter("Bar");
    const listed = await seedReader("Listed");
    const unlisted = await seedReader("Unlisted");
    const a = await enrol(venue, "Till", profile);
    await printerLists(profile, {
      receiptPrinterIds: [handheld],
      receiptPrinterDefaultId: handheld,
    });
    await readerList(profile, [listed], listed);
    await inTx(async (tx) => {
      await releaseDeviceReader(tx, a);
      await releaseDevicePrinters(tx, a);
    });
    expect(await printerHoldersOf([handheld])).toEqual({});
    // Choices the profile does not list, as a device chosen before its lists named them keeps.
    await suite.db.update(devices).set({ paymentSlipPrinterId: bar }).where(eq(devices.id, a));
    await suite.db.update(devices).set({ cardReaderId: unlisted }).where(eq(devices.id, a));
    await suite.db
      .update(cardReaders)
      .set({ heldByDeviceId: a })
      .where(eq(cardReaders.id, unlisted));
    const app = mountApp(venue);

    const res = await managerRequest(app, venue, "PATCH", `/management-api/devices/${a}`, {
      name: "Renamed till",
      profileId: profile,
      receiptPrinterId: null,
      paymentSlipPrinterId: bar,
    });

    expect(res.status).toBe(204);
    expect(await columns(a)).toEqual({ receipt: null, slip: bar, drawer: null });
    expect(await readerChoice(a)).toBe(unlisted);
    expect(await readerHoldersOf([listed, unlisted])).toEqual({ [unlisted]: a });
    expect(await printerHoldersOf([handheld, bar])).toEqual({});
  });

  it("revoke, another device takes it, re-enable: the device comes back holding nothing taken meanwhile", async () => {
    const venue = await setupVenue(suite.db);
    const profile = await seedProfile();
    const handheld = await seedPrinter("Handheld", { portable: true });
    const reader = await seedReader("Reader");
    await printerLists(profile, {
      receiptPrinterIds: [handheld],
      receiptPrinterDefaultId: handheld,
    });
    await readerList(profile, [reader], reader);
    const a = await enrol(venue, "Till A", profile);
    const b = await enrol(venue, "Till B", profile);
    await inTx(async (tx) => {
      await selectDevicePrinter(tx, {
        deviceId: a,
        role: "receipt",
        selection: { id: handheld },
        via: "list",
      });
      await selectDeviceReader(tx, { deviceId: a, selection: { id: reader }, via: "list" });
    });
    expect(await columns(a)).toMatchObject({ receipt: handheld });
    expect(await readerChoice(a)).toBe(reader);
    const app = mountApp(venue);

    const revoked = await managerRequest(app, venue, "DELETE", `/management-api/devices/${a}`);

    expect(revoked.status).toBe(200);
    expect(await columns(a)).toEqual({ receipt: handheld, slip: null, drawer: null });
    expect(await readerChoice(a)).toBe(reader);
    expect(await printerHoldersOf([handheld])).toEqual({});
    expect(await readerHoldersOf([reader])).toEqual({});

    await inTx(async (tx) => {
      await selectDevicePrinter(tx, {
        deviceId: b,
        role: "receipt",
        selection: { id: handheld },
        via: "scan",
      });
      await selectDeviceReader(tx, { deviceId: b, selection: { id: reader }, via: "scan" });
    });
    await reEnable(venue, a, profile);

    expect(await inTx((tx) => resolveDevicePrinterId(tx, a, "receipt"))).toBeNull();
    expect(await inTx((tx) => resolveDeviceReaderId(tx, a))).toBeNull();
    expect(await columns(a)).toEqual({ receipt: null, slip: null, drawer: null });
    expect(await readerChoice(a)).toBeNull();
    expect(await printerHoldersOf([handheld])).toEqual({ [handheld]: b });
    expect(await readerHoldersOf([reader])).toEqual({ [reader]: b });
    await cashSale(venue, a);
    expect(await documentJobPrinters()).toEqual([]);
  });

  it("revoke then re-enable with nothing taken meanwhile: the device holds its kept choices again", async () => {
    const venue = await setupVenue(suite.db);
    const profile = await seedProfile();
    const handheld = await seedPrinter("Handheld", { portable: true });
    const reader = await seedReader("Reader");
    await printerLists(profile, { receiptPrinterIds: [handheld] });
    await readerList(profile, [reader], null);
    const a = await enrol(venue, "Till A", profile);
    await inTx(async (tx) => {
      await selectDevicePrinter(tx, {
        deviceId: a,
        role: "receipt",
        selection: { id: handheld },
        via: "list",
      });
      await selectDeviceReader(tx, { deviceId: a, selection: { id: reader }, via: "list" });
    });
    const app = mountApp(venue);
    expect(
      (await managerRequest(app, venue, "DELETE", `/management-api/devices/${a}`)).status,
    ).toBe(200);

    await reEnable(venue, a, profile);

    expect(await columns(a)).toMatchObject({ receipt: handheld });
    expect(await readerChoice(a)).toBe(reader);
    expect(await printerHoldersOf([handheld])).toEqual({ [handheld]: a });
    expect(await readerHoldersOf([reader])).toEqual({ [reader]: a });
    expect(await inTx((tx) => resolveDevicePrinterId(tx, a, "receipt"))).toBe(handheld);
    expect(await inTx((tx) => resolveDeviceReaderId(tx, a))).toBe(reader);
  });

  it("a sign-in, a sign-out and an ended session leave holder rows and explicit choices unchanged", async () => {
    const venue = await setupVenue(suite.db);
    const profile = await seedProfile();
    const handheld = await seedPrinter("Handheld", { portable: true });
    const reader = await seedReader("Reader");
    await printerLists(profile, { receiptPrinterIds: [handheld] });
    await readerList(profile, [reader], null);
    const a = await enrol(venue, "Till", profile);
    await inTx(async (tx) => {
      await selectDevicePrinter(tx, {
        deviceId: a,
        role: "receipt",
        selection: { id: handheld },
        via: "list",
      });
      await selectDeviceReader(tx, { deviceId: a, selection: { id: reader }, via: "list" });
    });
    const before = {
      columns: await columns(a),
      reader: await readerChoice(a),
      printers: await printerHoldersOf([handheld]),
      readers: await readerHoldersOf([reader]),
    };

    const first = await signIn(a, "Anna");
    await inTx((tx) => endSession(tx, first.token));
    await signIn(a, "Bea");
    await inTx((tx) => endDeviceSessions(tx, a));

    expect({
      columns: await columns(a),
      reader: await readerChoice(a),
      printers: await printerHoldersOf([handheld]),
      readers: await readerHoldersOf([reader]),
    }).toEqual(before);
    expect(before.printers).toEqual({ [handheld]: a });
    expect(before.readers).toEqual({ [reader]: a });
  });
});

describe("readDeviceEquipment", () => {
  it("offers the listed printers in list order, leaving out those switched off", async () => {
    const venue = await setupVenue(suite.db);
    const profile = await seedProfile();
    const here = await seedPrinter("Here", { hasCashDrawer: true });
    const counter = await seedPrinter("Main counter");
    const off = await seedPrinter("Switched off");
    await printerLists(profile, {
      receiptPrinterIds: [counter, off, here],
      cashDrawerPrinterIds: [here],
    });
    const a = await enrol(venue, "Till A", profile);
    await suite.db.update(printers).set({ active: false }).where(eq(printers.id, off));

    const seen = await inTx((tx) => readDeviceEquipment(tx, a));

    expect(
      seen.roles.map((role) => ({ role: role.role, choices: role.choices.map((c) => c.id) })),
    ).toEqual([
      { role: "receipt", choices: [counter, here] },
      { role: "payment_slip", choices: [] },
      { role: "cash_drawer", choices: [here] },
      { role: "invoice", choices: [] },
      { role: "card_terminal", choices: [] },
    ]);
  });

  it("names each card reader's provider, on what the role pays on and on what it may choose", async () => {
    const venue = await setupVenue(suite.db);
    const profile = await seedProfile();
    const sumup = await seedReader("Reader");
    const [stripe] = await suite.db
      .insert(cardReaders)
      .values({ provider: "stripe", providerRef: `tmr_${randomUUID()}`, name: "Terminal" })
      .returning({ id: cardReaders.id });
    await readerList(profile, [sumup, stripe!.id], sumup);
    const bar = await seedPrinter("Bar");
    await printerLists(profile, { receiptPrinterIds: [bar] });
    const a = await enrol(venue, "Till A", profile);

    const { roles } = await inTx((tx) => readDeviceEquipment(tx, a));
    const terminal = roles[4]!;

    expect(terminal.resolved).toEqual({
      id: sumup,
      name: "Reader",
      available: true,
      provider: "sumup",
      printsOwnSlipAutomatically: false,
    });
    expect(terminal.default).toMatchObject({ id: sumup, provider: "sumup" });
    expect(terminal.choices.map((choice) => [choice.id, choice.provider])).toEqual([
      [sumup, "sumup"],
      [stripe!.id, "stripe"],
    ]);
    expect(roles[0]!.choices.map((choice) => choice.id)).toEqual([bar]);
    expect(roles[0]!.choices[0]).not.toHaveProperty("provider");
  });

  it("reads a profile-default printer that was switched off as the default, unavailable printer", async () => {
    const venue = await setupVenue(suite.db);
    const profile = await seedProfile();
    const bar = await seedPrinter("Bar");
    await printerLists(profile, { receiptPrinterIds: [bar], receiptPrinterDefaultId: bar });
    const a = await enrol(venue, "Till A", profile);
    await suite.db.update(printers).set({ active: false }).where(eq(printers.id, bar));

    const receipt = (await inTx((tx) => readDeviceEquipment(tx, a))).roles[0]!;

    expect(receipt).toMatchObject({
      role: "receipt",
      selection: "default",
      chosenId: null,
      resolved: { id: bar, name: "Bar", available: false },
      chosen: null,
      default: { id: bar, available: false },
      choices: [],
    });
  });

  it("reads a portable default printer another device holds as resolving to nothing", async () => {
    const venue = await setupVenue(suite.db);
    const profile = await seedProfile();
    const handheld = await seedPrinter("Handheld", { portable: true });
    await printerLists(profile, {
      receiptPrinterIds: [handheld],
      receiptPrinterDefaultId: handheld,
    });
    const b = await enrol(venue, "Till B", profile);
    const a = await enrol(venue, "Till A", profile);

    const receipt = (await inTx((tx) => readDeviceEquipment(tx, a))).roles[0]!;

    expect(await printerHoldersOf([handheld])).toEqual({ [handheld]: b });
    expect(receipt).toMatchObject({
      selection: "default",
      chosenId: null,
      resolved: null,
      chosen: null,
      default: { id: handheld, available: true, heldBy: { deviceId: b } },
    });
  });

  it("reads a portable default printer another device holds, then switched off, as resolving to nothing with no choices", async () => {
    const venue = await setupVenue(suite.db);
    const profile = await seedProfile();
    const handheld = await seedPrinter("Handheld", { portable: true });
    await printerLists(profile, {
      receiptPrinterIds: [handheld],
      receiptPrinterDefaultId: handheld,
    });
    const b = await enrol(venue, "Till B", profile);
    const a = await enrol(venue, "Till A", profile);
    await suite.db.update(printers).set({ active: false }).where(eq(printers.id, handheld));

    const receipt = (await inTx((tx) => readDeviceEquipment(tx, a))).roles[0]!;

    expect(receipt).toMatchObject({
      selection: "default",
      chosenId: null,
      resolved: null,
      chosen: null,
      default: { id: handheld, available: false, heldBy: { deviceId: b } },
      choices: [],
    });
  });

  it.each(["switched off", "unpaired"] as const)(
    "reads a chosen reader that was %s as the chosen, unavailable reader",
    async (shape) => {
      const venue = await setupVenue(suite.db);
      const profile = await seedProfile();
      const reader = await seedReader("Reader");
      await readerList(profile, [reader], null);
      const a = await enrol(venue, "Till A", profile);
      await inTx((tx) =>
        selectDeviceReader(tx, { deviceId: a, selection: { id: reader }, via: "list" }),
      );
      const at = new Date().toISOString();
      await suite.db
        .update(cardReaders)
        .set(shape === "switched off" ? { disabledAt: at } : { disabledAt: at, unpairedAt: at })
        .where(eq(cardReaders.id, reader));

      const terminal = (await inTx((tx) => readDeviceEquipment(tx, a))).roles[4]!;

      expect(terminal).toMatchObject({
        role: "card_terminal",
        selection: "item",
        chosenId: reader,
        resolved: { id: reader, name: "Reader", available: false, provider: "sumup" },
        chosen: { id: reader, available: false },
        choices: [],
      });
    },
  );

  it("takes eight reads for one device's equipment and five for the devices list of two", async () => {
    const venue = await setupVenue(suite.db);
    const profile = await seedProfile();
    const handheld = await seedPrinter("Handheld", { portable: true });
    const drawer = await seedPrinter("Drawer", { hasCashDrawer: true });
    const reader = await seedReader("Reader");
    await printerLists(profile, {
      receiptPrinterIds: [handheld],
      receiptPrinterDefaultId: handheld,
      cashDrawerPrinterIds: [drawer],
    });
    await readerList(profile, [reader], reader);
    const b = await enrol(venue, "Till B", profile);
    const a = await enrol(venue, "Till A", profile);
    await signIn(b);

    /** The reads `read` takes, and what it returns. */
    const readsOf = <T>(read: (tx: Transaction) => Promise<T>) =>
      inTx(async (tx) => {
        const selects = vi.spyOn(tx, "select");
        try {
          const value = await read(tx);
          return { value, reads: selects.mock.calls.length };
        } finally {
          selects.mockRestore();
        }
      });
    const one = await readsOf((tx) => readDeviceEquipment(tx, a));
    const both = await readsOf((tx) => readDevicesEquipment(tx, [a, b]));

    expect(one.value.roles[0]!.default!.heldBy).toMatchObject({ deviceId: b, personName: "Lucy" });
    expect(both.value.get(b)![4]!.resolved).toMatchObject({ id: reader });
    // The device and its profile share a read. The other reads resolve printers, readers,
    // and, for the device's own read, busy payments and the printer holder's name.
    expect(one.reads).toBe(8);
    expect(both.reads).toBe(5);
  });

  it("names the holder device and its signed-in person; null person when nobody is signed in", async () => {
    const venue = await setupVenue(suite.db);
    const profile = await seedProfile();
    const handheld = await seedPrinter("Handheld", { portable: true });
    const bar = await seedPrinter("Bar");
    const drawer = await seedPrinter("Drawer", { hasCashDrawer: true });
    const reader = await seedReader("Reader");
    await printerLists(profile, {
      receiptPrinterIds: [handheld, bar],
      receiptPrinterDefaultId: handheld,
      cashDrawerPrinterIds: [drawer],
    });
    await readerList(profile, [reader], reader);
    const b = await enrol(venue, "Till B", profile);
    const a = await enrol(venue, "Till A", profile);
    await suite.db.update(printers).set({ active: false }).where(eq(printers.id, bar));

    const holderB = { deviceId: b, deviceName: "Till B", personName: null };
    const seen = await inTx((tx) => readDeviceEquipment(tx, a));

    expect(seen.roles.map((role) => role.role)).toEqual([
      "receipt",
      "payment_slip",
      "cash_drawer",
      "invoice",
      "card_terminal",
    ]);
    expect(seen.roles[0]).toEqual({
      role: "receipt",
      selection: "default",
      chosenId: null,
      resolved: null,
      chosen: null,
      default: {
        id: handheld,
        name: "Handheld",
        kind: "receipt",
        portable: true,
        available: true,
        busy: false,
        heldBy: holderB,
      },
      choices: [
        {
          id: handheld,
          name: "Handheld",
          kind: "receipt",
          portable: true,
          available: true,
          busy: false,
          heldBy: holderB,
        },
      ],
    });
    expect(seen.roles[1]).toEqual({
      role: "payment_slip",
      selection: "default",
      chosenId: null,
      resolved: null,
      chosen: null,
      default: null,
      choices: [],
    });
    expect(seen.roles[2]).toMatchObject({
      role: "cash_drawer",
      default: null,
      choices: [
        { id: drawer, name: "Drawer", portable: false, available: true, busy: false, heldBy: null },
      ],
    });
    expect(seen.roles[4]).toMatchObject({
      role: "card_terminal",
      selection: "default",
      resolved: null,
      default: { id: reader, name: "Reader", portable: true, heldBy: holderB },
    });

    await signIn(b, "Lucy");
    const signedIn = await inTx((tx) => readDeviceEquipment(tx, a));
    expect(signedIn.roles[0]!.default!.heldBy).toEqual({ ...holderB, personName: "Lucy" });

    const [visitor] = await seedPersons(suite.db, {
      displayName: "Visitor",
      pinHash: fixturePinHash("4321"),
      role: "staff",
    });
    await inTx((tx) =>
      loginWithPin(tx, {
        deviceId: b,
        personId: visitor!.id,
        pin: "4321",
        visitExpiresAt: new Date(Date.now() + 30_000).toISOString(),
      }),
    );
    const duringVisit = await inTx((tx) => readDeviceEquipment(tx, a));
    expect(duringVisit.roles[0]!.default!.heldBy).toEqual({ ...holderB, personName: "Lucy" });

    const own = await inTx((tx) => readDeviceEquipment(tx, b));
    expect(own.roles[0]).toMatchObject({
      resolved: { id: handheld, name: "Handheld", available: true },
      default: { id: handheld, heldBy: null },
    });
    expect(own.roles[4]).toMatchObject({
      resolved: { id: reader, name: "Reader", available: true },
      default: { id: reader, heldBy: null, busy: false },
    });
  });
});

describe("printer pick-up sets", () => {
  const pickUpPrinter = (deviceId: string, id: string) =>
    inTx((tx) =>
      selectDeviceEquipment(tx, { deviceId, kind: "printer", selection: { id }, via: "scan" }),
    );

  it("an empty set still requires the profile to offer the printer for a pick-up role", async () => {
    const venue = await setupVenue(suite.db);
    const profile = await seedProfile();
    const printer = await seedPrinter("Unlisted");
    const a = await enrol(venue, "A", profile);
    await suite.db
      .update(printers)
      .set({ picksUpReceipts: false, picksUpPaymentSlips: false })
      .where(eq(printers.id, printer));
    await expect(pickUpPrinter(a, printer)).rejects.toMatchObject({
      code: "device.binding_invalid",
      params: { field: "receiptPrinterId" },
    });
    await suite.db.update(printers).set({ hasCashDrawer: true }).where(eq(printers.id, printer));
    await printerLists(profile, { cashDrawerPrinterIds: [printer] });
    await expect(pickUpPrinter(a, printer)).rejects.toMatchObject({
      code: "device.binding_invalid",
    });
    await printerLists(profile, { paymentSlipPrinterIds: [printer] });
    await pickUpPrinter(a, printer);
    expect(await columns(a)).toEqual({ receipt: null, slip: null, drawer: null });
    expect(await printerHoldersOf([printer])).toEqual({});
  });

  it("a disabled slip-only printer names the slip field", async () => {
    const venue = await setupVenue(suite.db);
    const profile = await seedProfile();
    const printer = await seedPrinter("Slip");
    await printerLists(profile, { paymentSlipPrinterIds: [printer] });
    const a = await enrol(venue, "A", profile);
    await suite.db
      .update(printers)
      .set({ picksUpReceipts: false, picksUpPaymentSlips: true, active: false })
      .where(eq(printers.id, printer));
    await expect(pickUpPrinter(a, printer)).rejects.toMatchObject({
      code: "device.binding_invalid",
      params: { field: "paymentSlipPrinterId" },
    });
    expect(await columns(a)).toEqual({ receipt: null, slip: null, drawer: null });
  });

  it("an empty pick-up set refuses a deleted printer", async () => {
    const venue = await setupVenue(suite.db);
    const profile = await seedProfile();
    const printer = await seedPrinter("Handheld", { portable: true });
    await printerLists(profile, { receiptPrinterIds: [printer] });
    const a = await enrol(venue, "A", profile);
    await suite.db
      .update(printers)
      .set({
        picksUpReceipts: false,
        picksUpPaymentSlips: false,
        active: false,
        deletedAt: "2026-10-13T10:00:00.000Z",
      })
      .where(eq(printers.id, printer));
    await expect(pickUpPrinter(a, printer)).rejects.toMatchObject({
      code: "printer.not_found",
      params: { id: printer },
    });
    expect(await columns(a)).toEqual({ receipt: null, slip: null, drawer: null });
    expect(await printerHoldersOf([printer])).toEqual({});
  });

  it("takes both roles from the prior holder", async () => {
    const venue = await setupVenue(suite.db);
    const profile = await seedProfile();
    const handheld = await seedPrinter("Handheld", { portable: true });
    const bar = await seedPrinter("Bar");
    await printerLists(profile, {
      receiptPrinterIds: [handheld, bar],
      paymentSlipPrinterIds: [handheld, bar],
    });
    const a = await enrol(venue, "A", profile);
    const b = await enrol(venue, "B", profile);
    await pickUpPrinter(a, handheld);
    expect(await columns(a)).toEqual({ receipt: handheld, slip: handheld, drawer: null });
    await pickUpPrinter(b, handheld);
    expect(await columns(a)).toEqual({ receipt: null, slip: null, drawer: null });
    expect(await columns(b)).toEqual({ receipt: handheld, slip: handheld, drawer: null });
    expect(await printerHoldersOf([handheld])).toEqual({ [handheld]: b });
  });

  it.each([
    [
      "receipts",
      { receiptList: ["handheld", "bar"], slipList: ["bar"], receipt: "handheld", slip: "bar" },
    ],
    [
      "payment slips",
      { receiptList: ["bar"], slipList: ["handheld", "bar"], receipt: "bar", slip: "handheld" },
    ],
  ] as const)(
    "a tap sets only %s when the profile allows no other of its roles, taking it from its holder",
    async (_allowed, { receiptList, slipList, receipt, slip }) => {
      const venue = await setupVenue(suite.db);
      const wide = await seedProfile();
      const handheld = await seedPrinter("Handheld", { portable: true });
      const bar = await seedPrinter("Bar");
      const ids = { handheld, bar };
      await printerLists(wide, {
        receiptPrinterIds: [handheld, bar],
        paymentSlipPrinterIds: [handheld, bar],
      });
      const narrowed = await seedProfile();
      await printerLists(narrowed, {
        receiptPrinterIds: receiptList.map((key) => ids[key]),
        paymentSlipPrinterIds: slipList.map((key) => ids[key]),
      });
      const b = await enrol(venue, "B", wide);
      const c = await enrol(venue, "C", narrowed);
      await pickUpPrinter(b, handheld);
      for (const role of ["receipt", "payment_slip"] as const) {
        await inTx((tx) =>
          selectDeviceEquipment(tx, { deviceId: c, role, selection: { id: bar }, via: "list" }),
        );
      }

      await pickUpPrinter(c, handheld);

      expect(await columns(c)).toEqual({ receipt: ids[receipt], slip: ids[slip], drawer: null });
      expect(await columns(b)).toEqual({ receipt: null, slip: null, drawer: null });
      expect(await printerHoldersOf([handheld])).toEqual({ [handheld]: c });
    },
  );

  it("a tap of a receipts-only printer is refused, changing nothing, when the profile allows it only for payment slips", async () => {
    const venue = await setupVenue(suite.db);
    const wide = await seedProfile();
    const handheld = await seedPrinter("Handheld", { portable: true });
    const bar = await seedPrinter("Bar");
    await printerLists(wide, {
      receiptPrinterIds: [handheld],
      paymentSlipPrinterIds: [handheld],
    });
    const narrowed = await seedProfile();
    await printerLists(narrowed, {
      receiptPrinterIds: [bar],
      paymentSlipPrinterIds: [handheld],
    });
    const b = await enrol(venue, "B", wide);
    const c = await enrol(venue, "C", narrowed);
    await pickUpPrinter(b, handheld);
    await suite.db
      .update(printers)
      .set({ picksUpPaymentSlips: false })
      .where(eq(printers.id, handheld));

    await expect(pickUpPrinter(c, handheld)).rejects.toMatchObject({
      code: "device.binding_invalid",
      params: { field: "receiptPrinterId" },
    });
    expect(await columns(c)).toEqual({ receipt: null, slip: null, drawer: null });
    expect(await columns(b)).toEqual({ receipt: handheld, slip: handheld, drawer: null });
    expect(await printerHoldersOf([handheld])).toEqual({ [handheld]: b });
  });

  it("a tap is refused, changing nothing, when the profile allows neither of the printer's two roles", async () => {
    const venue = await setupVenue(suite.db);
    const wide = await seedProfile();
    const handheld = await seedPrinter("Handheld", { portable: true });
    const bar = await seedPrinter("Bar");
    await printerLists(wide, {
      receiptPrinterIds: [handheld],
      paymentSlipPrinterIds: [handheld],
    });
    const narrowed = await seedProfile();
    await printerLists(narrowed, {
      receiptPrinterIds: [bar],
      paymentSlipPrinterIds: [bar],
    });
    const b = await enrol(venue, "B", wide);
    const c = await enrol(venue, "C", narrowed);
    await pickUpPrinter(b, handheld);

    await expect(pickUpPrinter(c, handheld)).rejects.toMatchObject({
      code: "device.binding_invalid",
      params: { field: "receiptPrinterId" },
    });
    expect(await columns(c)).toEqual({ receipt: null, slip: null, drawer: null });
    expect(await columns(b)).toEqual({ receipt: handheld, slip: handheld, drawer: null });
    expect(await printerHoldersOf([handheld])).toEqual({ [handheld]: b });
  });

  it("a tap of a switched-off printer is refused whole where the profile allows one of its roles", async () => {
    const venue = await setupVenue(suite.db);
    const profile = await seedProfile();
    const printer = await seedPrinter("Bar");
    await printerLists(profile, { paymentSlipPrinterIds: [printer] });
    const a = await enrol(venue, "A", profile);
    await suite.db.update(printers).set({ active: false }).where(eq(printers.id, printer));
    await expect(pickUpPrinter(a, printer)).rejects.toMatchObject({
      code: "device.binding_invalid",
      params: { field: "receiptPrinterId" },
    });
    expect(await columns(a)).toEqual({ receipt: null, slip: null, drawer: null });
  });

  it("a scan for one row is refused when that role is not allowed, though a tap is accepted", async () => {
    const venue = await setupVenue(suite.db);
    const profile = await seedProfile();
    const printer = await seedPrinter("Bar");
    await printerLists(profile, { paymentSlipPrinterIds: [printer] });
    const a = await enrol(venue, "A", profile);
    await expect(
      inTx((tx) =>
        selectDeviceEquipment(tx, {
          deviceId: a,
          role: "receipt",
          selection: { id: printer },
          via: "scan",
        }),
      ),
    ).rejects.toMatchObject({
      code: "device.binding_invalid",
      params: { field: "receiptPrinterId" },
    });
    expect(await columns(a)).toEqual({ receipt: null, slip: null, drawer: null });
    await pickUpPrinter(a, printer);
    expect(await columns(a)).toEqual({ receipt: null, slip: printer, drawer: null });
  });

  it("an empty pick-up set leaves choices alone but still refuses a disabled printer", async () => {
    const venue = await setupVenue(suite.db);
    const profile = await seedProfile();
    const handheld = await seedPrinter("Handheld", { portable: true });
    await printerLists(profile, {
      receiptPrinterIds: [handheld],
      paymentSlipPrinterIds: [handheld],
    });
    const a = await enrol(venue, "A", profile);
    await suite.db
      .update(printers)
      .set({ picksUpReceipts: false, picksUpPaymentSlips: false })
      .where(eq(printers.id, handheld));
    await pickUpPrinter(a, handheld);
    expect(await columns(a)).toEqual({ receipt: null, slip: null, drawer: null });
    expect(await printerHoldersOf([handheld])).toEqual({});
    await suite.db.update(printers).set({ active: false }).where(eq(printers.id, handheld));
    await expect(pickUpPrinter(a, handheld)).rejects.toMatchObject({
      code: "device.binding_invalid",
      params: { field: "receiptPrinterId" },
    });
    expect(await columns(a)).toEqual({ receipt: null, slip: null, drawer: null });
  });

  it("an unnamed reader scan uses the same reader selection and cannot take a printer id", async () => {
    const venue = await setupVenue(suite.db);
    const profile = await seedProfile();
    const reader = await seedReader("Reader");
    await readerList(profile, [reader], null);
    const a = await enrol(venue, "A", profile);
    await inTx((tx) =>
      selectDeviceEquipment(tx, {
        deviceId: a,
        kind: "reader",
        selection: { id: reader },
        via: "scan",
      }),
    );
    expect(await readerChoice(a)).toBe(reader);
    expect(await readerHoldersOf([reader])).toEqual({ [reader]: a });
    await expect(pickUpPrinter(a, reader)).rejects.toMatchObject({ code: "printer.not_found" });
    expect(await readerChoice(a)).toBe(reader);
  });
});
