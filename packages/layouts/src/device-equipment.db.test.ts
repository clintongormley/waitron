import {
  CORE_MIGRATIONS,
  captureError,
  removeIdFromJson,
  deviceProfiles,
  devices,
  printers,
  withTransaction,
} from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { insertA4Printer, setPrinterListsForTest } from "@waitron/db/testing/printers.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  readPrinterHoldsForTest,
  holdPrinterForTest,
  seedDevice,
  seedDeviceProfiles,
  seedVenue,
} from "@waitron/db/testing/seed.js";
import { AppError } from "@waitron/shared";
import { eq, inArray } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDeviceProfileWithPrinters, listDeviceProfiles } from "./device-profile-store.js";
import {
  checkDevicePrinterChoice,
  choicesClearedOnProfile,
  clearDeletedPagePrinter,
  clearDeletedPrinter,
  clearUnlistedPrinterChoices,
  readPrinterEquipment,
  readPrinterRoles,
  releaseDevicePrinters,
  resolveDevicePrinterId,
  resolveDevicePrinterIds,
  selectDevicePrinter,
  setPrinterPortable,
  settleDevicePrinters,
  settleProfilePrinterDevices,
} from "./device-equipment.js";
import {
  readProfilePrinterLists,
  setProfilePrinterLists,
  type ProfilePrinterLists,
  type ProfilePrinterRole,
} from "./device-printers.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });

function inTx<T>(fn: (tx: Transaction) => Promise<T>): Promise<T> {
  return withTransaction(suite.db, fn);
}

function lists(partial: Partial<ProfilePrinterLists>): ProfilePrinterLists {
  return {
    receiptPrinterIds: [],
    paymentSlipPrinterIds: [],
    cashDrawerPrinterIds: [],
    invoicePrinterIds: [],
    receiptPrinterDefaultId: null,
    paymentSlipPrinterDefaultId: null,
    cashDrawerPrinterDefaultId: null,
    invoicePrinterDefaultId: null,
    ...partial,
  };
}

async function seedFixtureVenue(name: string): Promise<void> {
  await seedVenue(suite.db, { name, invoiceLocales: ["es"] });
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
      host: "10.0.0.1",
      portable: opts.portable ?? false,
      hasCashDrawer: opts.hasCashDrawer ?? false,
    })
    .returning({ id: printers.id });
  return row!.id;
}

async function seedPagePrinter(name: string, host = "10.0.0.9"): Promise<string> {
  const printerId = await insertA4Printer(suite.db, { name, host });
  return printerId;
}

async function invoiceChoice(deviceId: string) {
  const [row] = await suite.db
    .select({ printer: devices.invoicePrinterId })
    .from(devices)
    .where(eq(devices.id, deviceId));
  return row!.printer;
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

async function holders(): Promise<[string, string][]> {
  const rows = await readPrinterHoldsForTest(suite.db);
  return rows.map((r) => [r.printerId, r.deviceId!]);
}

async function setActive(printerId: string, active: boolean): Promise<void> {
  await suite.db.update(printers).set({ active }).where(eq(printers.id, printerId));
}

function resolve(deviceId: string, role: ProfilePrinterRole): Promise<string | null> {
  return inTx((tx) => resolveDevicePrinterId(tx, deviceId, role));
}

function choose(
  deviceId: string,
  role: ProfilePrinterRole,
  selection: "default" | { id: string },
  via: "scan" | "list" | "manage" = "list",
  takeOver = false,
) {
  return inTx((tx) => selectDevicePrinter(tx, { deviceId, role, selection, via, takeOver }));
}

describe("which printer each of a device's roles resolves to", () => {
  let profile: string;
  let a: string;
  let b: string;
  let f1: string;
  let f2: string;
  let p1: string;
  let drawer: string;
  let away: string;

  // `useVenueDb` empties the data tables after each test.
  beforeEach(async () => {
    await seedFixtureVenue("Here");
    const first = await seedDevice(suite.db, { label: "Till A" });
    profile = first.profileId;
    a = first.deviceId;
    b = (await seedDevice(suite.db, { label: "Till B", profileId: profile })).deviceId;
    f1 = await seedPrinter("Bar");
    f2 = await seedPrinter("Counter");
    p1 = await seedPrinter("Handheld", { portable: true });
    await seedPrinter("Handheld 2", { portable: true });
    drawer = await seedPrinter("Drawer", { hasCashDrawer: true });
    away = await seedPrinter("Other venue");
  });

  it("saving kitchen lists releases both portable printers before another till takes one", async () => {
    const second = await seedPrinter("Second carried printer", { portable: true });
    await suite.db
      .update(devices)
      .set({ active: false })
      .where(eq(devices.deviceProfileId, profile));
    await suite.db
      .update(deviceProfiles)
      .set({ formFactor: "kds" })
      .where(eq(deviceProfiles.id, profile));
    await suite.db
      .update(devices)
      .set({ receiptPrinterId: p1, paymentSlipPrinterId: second })
      .where(eq(devices.id, a));
    await holdPrinterForTest(suite.db, p1, a);
    await holdPrinterForTest(suite.db, second, a);
    await inTx((tx) =>
      setProfilePrinterLists(
        tx,
        profile,
        lists({
          receiptPrinterIds: [p1],
          paymentSlipPrinterIds: [second],
        }),
      ),
    );
    expect(await holders()).toEqual([]);
    const [ordering] = await seedDeviceProfiles(suite.db, {
      name: "Replacement till",
      formFactor: "pos",
      capabilities: [],
    });
    const next = await seedDevice(suite.db, { label: "Replacement till", profileId: ordering!.id });
    await inTx((tx) =>
      setProfilePrinterLists(tx, next.profileId, lists({ receiptPrinterIds: [p1] })),
    );
    expect(await choose(next.deviceId, "receipt", { id: p1 }, "scan", true)).toEqual({
      ok: true,
      previousHolderDeviceId: null,
    });
    expect(await holders()).toEqual([[p1, next.deviceId]]);
    expect(await columns(a)).toEqual({ receipt: null, slip: null, drawer: null });
  });

  it("a kitchen device resolves no printer roles and cannot choose one, even with saved equipment", async () => {
    await suite.db
      .update(devices)
      .set({ active: false })
      .where(eq(devices.deviceProfileId, profile));
    await suite.db
      .update(deviceProfiles)
      .set({ formFactor: "kds" })
      .where(eq(deviceProfiles.id, profile));
    await suite.db
      .update(devices)
      .set({
        receiptPrinterId: p1,
        paymentSlipPrinterId: f1,
        cashDrawerPrinterId: drawer,
        invoicePrinterId: f2,
      })
      .where(eq(devices.id, a));
    await inTx((tx) =>
      setProfilePrinterLists(
        tx,
        profile,
        lists({
          receiptPrinterIds: [p1],
          receiptPrinterDefaultId: p1,
          paymentSlipPrinterIds: [f1],
          paymentSlipPrinterDefaultId: f1,
          cashDrawerPrinterIds: [drawer],
          cashDrawerPrinterDefaultId: drawer,
          invoicePrinterIds: [f2],
          invoicePrinterDefaultId: f2,
        }),
      ),
    );
    const emptyRoles = (["receipt", "payment_slip", "cash_drawer", "invoice"] as const).map(
      (role) => ({
        role,
        chosenId: null,
        chosenHolderDeviceId: null,
        defaultId: null,
        defaultHolderDeviceId: null,
        resolvedId: null,
      }),
    );
    expect(await inTx((tx) => readProfilePrinterLists(tx, profile))).toEqual(lists({}));
    expect(await inTx((tx) => getDeviceProfileWithPrinters(tx, profile))).toMatchObject(lists({}));
    expect(
      (await inTx((tx) => listDeviceProfiles(tx))).find((row) => row.id === profile),
    ).toMatchObject(lists({}));
    expect(await inTx((tx) => readPrinterRoles(tx, a))).toEqual(emptyRoles);
    const equipment = await inTx((tx) => readPrinterEquipment(tx, [a], { lists: true }));
    expect(equipment.devices).toEqual([
      { id: a, profileId: profile, cardReaderId: null, cardReaders: {}, opensDrawer: false },
    ]);
    expect(equipment.roles.get(a)).toEqual(emptyRoles);
    expect(equipment.listed).toEqual([]);
    expect([...equipment.printers]).toEqual([]);
    for (const role of ["receipt", "payment_slip", "cash_drawer", "invoice"] as const) {
      expect(await resolve(a, role)).toBeNull();
      expect((await inTx((tx) => resolveDevicePrinterIds(tx, [a], role))).get(a)).toBeNull();
      expect(await choose(a, role, "default")).toEqual({ ok: false, refusal: "not_permitted" });
      expect(await choose(a, role, { id: p1 })).toEqual({ ok: false, refusal: "not_permitted" });
    }
    await holdPrinterForTest(suite.db, p1, a);
    await inTx((tx) => clearUnlistedPrinterChoices(tx, a));
    expect(await columns(a)).toEqual({ receipt: null, slip: null, drawer: null });
    await inTx((tx) => settleDevicePrinters(tx, a, { acquire: true }));
    expect(await holders()).toEqual([]);
  });

  it.each<[ProfilePrinterRole, "receipt" | "slip" | "drawer"]>([
    ["receipt", "receipt"],
    ["payment_slip", "slip"],
    ["cash_drawer", "drawer"],
  ])("resolves the %s role's explicit choice", async (role, column) => {
    await inTx((tx) =>
      setProfilePrinterLists(
        tx,
        profile,
        lists({
          receiptPrinterIds: [f1, f2],
          paymentSlipPrinterIds: [f1, f2],
          cashDrawerPrinterIds: [drawer],
        }),
      ),
    );
    const chosen = role === "cash_drawer" ? drawer : f2;
    expect(await choose(a, role, { id: chosen })).toEqual({
      ok: true,
      previousHolderDeviceId: null,
    });
    expect((await columns(a))[column]).toBe(chosen);
    expect(await resolve(a, role)).toBe(chosen);
  });

  it("Use default resolves the profile default, and None when the profile has no default", async () => {
    await inTx((tx) =>
      setProfilePrinterLists(
        tx,
        profile,
        lists({
          receiptPrinterIds: [f1, f2],
          receiptPrinterDefaultId: f2,
          paymentSlipPrinterIds: [f1],
        }),
      ),
    );
    expect(await resolve(a, "receipt")).toBe(f2);
    expect(await resolve(a, "payment_slip")).toBeNull();
    expect(await resolve(a, "cash_drawer")).toBeNull();
    expect(await inTx((tx) => readProfilePrinterLists(tx, profile))).toEqual(
      lists({
        receiptPrinterIds: [f1, f2],
        receiptPrinterDefaultId: f2,
        paymentSlipPrinterIds: [f1],
      }),
    );
  });

  it.each([
    ["receiptPrinterDefaultId", { receiptPrinterIds: [], receiptPrinterDefaultId: "F2" }],
    ["paymentSlipPrinterDefaultId", { paymentSlipPrinterDefaultId: "F2" }],
    ["cashDrawerPrinterDefaultId", { cashDrawerPrinterDefaultId: "F2" }],
  ] as const)(
    "refuses a default not in its list as device_profile.invalid naming %s, storing nothing",
    async (field, partial) => {
      const stored = lists({ receiptPrinterIds: [f1] });
      await inTx((tx) => setProfilePrinterLists(tx, profile, stored));
      const resolved = Object.fromEntries(
        Object.entries(partial).map(([k, v]) => [k, v === "F2" ? f2 : v]),
      );
      const e = await captureError(() =>
        inTx((tx) =>
          setProfilePrinterLists(tx, profile, lists({ receiptPrinterIds: [f1], ...resolved })),
        ),
      );
      expect(e).toBeInstanceOf(AppError);
      expect([(e as AppError).code, (e as AppError).params]).toEqual([
        "device_profile.invalid",
        { reason: "default_not_listed", field },
      ]);
      expect(await inTx((tx) => readProfilePrinterLists(tx, profile))).toEqual(stored);
    },
  );

  it("refuses a newly listed drawer printer without a cash drawer, storing nothing", async () => {
    const e = await captureError(() =>
      inTx((tx) =>
        setProfilePrinterLists(tx, profile, lists({ cashDrawerPrinterIds: [drawer, f1] })),
      ),
    );
    expect(e).toBeInstanceOf(AppError);
    expect([(e as AppError).code, (e as AppError).params]).toEqual([
      "device_profile.invalid",
      { reason: "no_cash_drawer", field: "cashDrawerPrinterIds" },
    ]);
    expect(await inTx((tx) => readProfilePrinterLists(tx, profile))).toEqual(lists({}));
  });

  it("accepts a newly listed drawer printer with a cash drawer", async () => {
    await inTx((tx) =>
      setProfilePrinterLists(
        tx,
        profile,
        lists({ cashDrawerPrinterIds: [drawer], cashDrawerPrinterDefaultId: drawer }),
      ),
    );
    expect(await inTx((tx) => readProfilePrinterLists(tx, profile))).toEqual(
      lists({ cashDrawerPrinterIds: [drawer], cashDrawerPrinterDefaultId: drawer }),
    );
    expect(await resolve(a, "cash_drawer")).toBe(drawer);
  });

  it("a listed drawer printer whose drawer flag was switched off later does not block an unrelated save", async () => {
    await inTx((tx) =>
      setProfilePrinterLists(tx, profile, lists({ cashDrawerPrinterIds: [drawer] })),
    );
    await suite.db.update(printers).set({ hasCashDrawer: false }).where(eq(printers.id, drawer));
    const next = lists({ receiptPrinterIds: [f1], cashDrawerPrinterIds: [drawer] });
    await inTx((tx) => setProfilePrinterLists(tx, profile, next));
    expect(await inTx((tx) => readProfilePrinterLists(tx, profile))).toEqual(next);
  });

  it.each(["unlisted", "switched off"] as const)(
    "refuses a printer %s as not_permitted, leaving the device unchanged",
    async (shape) => {
      await inTx((tx) =>
        setProfilePrinterLists(tx, profile, lists({ receiptPrinterIds: [away, f1] })),
      );
      if (shape === "switched off") await setActive(f1, false);
      const target = shape === "unlisted" ? f2 : f1;
      expect(await choose(a, "receipt", { id: target })).toEqual({
        ok: false,
        refusal: "not_permitted",
      });
      expect(await columns(a)).toEqual({ receipt: null, slip: null, drawer: null });
    },
  );

  it("accepts a listed, switched-on printer", async () => {
    await inTx((tx) =>
      setProfilePrinterLists(tx, profile, lists({ receiptPrinterIds: [away, f1] })),
    );
    expect(await choose(a, "receipt", { id: f1 })).toEqual({
      ok: true,
      previousHolderDeviceId: null,
    });
    expect(await columns(a)).toEqual({ receipt: f1, slip: null, drawer: null });
  });

  it("a portable default held by another device resolves None and reports its holder, taking nothing", async () => {
    await inTx((tx) =>
      setProfilePrinterLists(
        tx,
        profile,
        lists({ receiptPrinterIds: [p1], receiptPrinterDefaultId: p1 }),
      ),
    );
    await choose(b, "receipt", "default");
    expect(await holders()).toEqual([[p1, b]]);

    expect(await choose(a, "receipt", "default")).toEqual({
      ok: true,
      previousHolderDeviceId: null,
    });
    await inTx((tx) => settleDevicePrinters(tx, a, { acquire: true }));

    expect(await resolve(a, "receipt")).toBeNull();
    const roles = await inTx((tx) => readPrinterRoles(tx, a));
    expect(roles.find((r) => r.role === "receipt")).toEqual({
      role: "receipt",
      chosenId: null,
      chosenHolderDeviceId: null,
      defaultId: p1,
      defaultHolderDeviceId: b,
      resolvedId: null,
    });
    expect(await holders()).toEqual([[p1, b]]);
  });

  it("an explicit portable choice this device does not hold resolves None", async () => {
    await suite.db.update(devices).set({ receiptPrinterId: p1 }).where(eq(devices.id, a));
    await holdPrinterForTest(suite.db, p1, b);
    expect(await resolve(a, "receipt")).toBeNull();
    const roles = await inTx((tx) => readPrinterRoles(tx, a));
    expect(roles.find((r) => r.role === "receipt")).toMatchObject({
      chosenId: p1,
      chosenHolderDeviceId: b,
      resolvedId: null,
    });
  });

  it("resolving several devices at once answers what each resolves alone, leaving unknown devices out", async () => {
    await inTx((tx) =>
      setProfilePrinterLists(
        tx,
        profile,
        lists({ receiptPrinterIds: [p1, f1], receiptPrinterDefaultId: p1 }),
      ),
    );
    await choose(a, "receipt", "default");
    const other = await seedDevice(suite.db, { label: "Till C" });
    await inTx((tx) =>
      setProfilePrinterLists(
        tx,
        other.profileId,
        lists({ receiptPrinterIds: [f2], receiptPrinterDefaultId: f2 }),
      ),
    );
    const unknown = "00000000-0000-4000-8000-000000000000";
    const ids = [a, b, other.deviceId];

    const batch = await inTx((tx) => resolveDevicePrinterIds(tx, [...ids, unknown], "receipt"));

    const alone = new Map<string, string | null>();
    for (const id of ids) alone.set(id, await resolve(id, "receipt"));
    expect(batch).toEqual(alone);
    expect(batch).toEqual(
      new Map([
        [a, p1],
        [b, null],
        [other.deviceId, f2],
      ]),
    );
    expect(await inTx((tx) => resolveDevicePrinterIds(tx, [], "receipt"))).toEqual(new Map());
    expect(await inTx((tx) => resolveDevicePrinterIds(tx, [unknown], "receipt"))).toEqual(
      new Map(),
    );
  });

  it("does not offer an office printer from a receipt profile link", async () => {
    await inTx(async (tx) => {
      const office = await insertA4Printer(tx);
      await setPrinterListsForTest(tx, profile, {
        receipt: { ids: [office], defaultId: office },
      });
    });
    expect(await resolve(a, "receipt")).toBeNull();
    expect((await inTx((tx) => readPrinterEquipment(tx, [a], { lists: true }))).printers.size).toBe(
      0,
    );
  });

  it("reads each device's roles with every printer its profile lists, in list order, and who holds each", async () => {
    await inTx((tx) =>
      setProfilePrinterLists(
        tx,
        profile,
        lists({
          receiptPrinterIds: [away, p1, f1],
          receiptPrinterDefaultId: p1,
          cashDrawerPrinterIds: [drawer],
        }),
      ),
    );
    await choose(b, "receipt", "default");
    await setActive(f1, false);
    const unknown = "00000000-0000-4000-8000-000000000000";

    const read = await inTx((tx) => readPrinterEquipment(tx, [a, b, unknown], { lists: true }));

    expect(read.devices.map((device) => device.id).sort()).toEqual([a, b].sort());
    expect(read.devices.find((device) => device.id === a)).toEqual({
      id: a,
      profileId: profile,
      cardReaderId: null,
      cardReaders: {},
      opensDrawer: false,
    });
    expect(read.roles.get(a)).toEqual(await inTx((tx) => readPrinterRoles(tx, a)));
    expect(read.roles.get(b)).toEqual(await inTx((tx) => readPrinterRoles(tx, b)));
    expect(read.listed.filter((row) => row.role === "receipt")).toEqual([
      {
        profileId: profile,
        role: "receipt",
        id: away,
        active: true,
        isDefault: false,
      },
      {
        profileId: profile,
        role: "receipt",
        id: p1,
        active: true,
        isDefault: true,
      },
      {
        profileId: profile,
        role: "receipt",
        id: f1,
        active: false,
        isDefault: false,
      },
    ]);
    expect(read.listed.filter((row) => row.role !== "receipt")).toEqual([
      {
        profileId: profile,
        role: "cash_drawer",
        id: drawer,
        active: true,
        isDefault: false,
      },
    ]);
    expect(read.printers.get(p1)).toEqual({
      id: p1,
      name: "Handheld",
      kind: "receipt",
      portable: true,
      active: true,
      hasCashDrawer: false,
      deletedAt: null,
      paperWidth: "80mm",
      resolution: "180dpi",
      holderDeviceId: b,
    });
    expect(read.printers.get(f1)).toMatchObject({ active: false, holderDeviceId: null });
    expect([...read.printers.keys()].sort()).toEqual([away, p1, f1, drawer].sort());
    const unlisted = await inTx((tx) => readPrinterEquipment(tx, [a, b], { lists: false }));
    expect(unlisted.roles).toEqual(read.roles);
    expect(unlisted.listed).toEqual([]);
    expect([...unlisted.printers.keys()]).toEqual([p1]);
    expect(await inTx((tx) => readPrinterEquipment(tx, [], { lists: true }))).toEqual({
      devices: [],
      roles: new Map(),
      printers: new Map(),
      listed: [],
    });
    expect(
      (await inTx((tx) => readPrinterEquipment(tx, [unknown], { lists: true }))).devices,
    ).toEqual([]);
  });

  it("a fixed explicit choice resolves with no holder row", async () => {
    await suite.db.update(devices).set({ receiptPrinterId: f1 }).where(eq(devices.id, a));
    expect(await resolve(a, "receipt")).toBe(f1);
    expect(await holders()).toEqual([]);
  });

  it("choosing Use default takes a free portable default", async () => {
    await inTx((tx) =>
      setProfilePrinterLists(
        tx,
        profile,
        lists({ receiptPrinterIds: [p1], receiptPrinterDefaultId: p1 }),
      ),
    );
    expect(await choose(a, "receipt", "default")).toEqual({
      ok: true,
      previousHolderDeviceId: null,
    });
    expect(await holders()).toEqual([[p1, a]]);
    expect(await resolve(a, "receipt")).toBe(p1);
  });

  it("a profile edit leaves a free printer unassigned when two devices follow it", async () => {
    await inTx((tx) =>
      setProfilePrinterLists(
        tx,
        profile,
        lists({ receiptPrinterIds: [p1], receiptPrinterDefaultId: p1 }),
      ),
    );
    expect(await holders()).toEqual([]);
    expect(await resolve(a, "receipt")).toBeNull();
  });

  it("keeps both portable printers until a scan takes one, without giving the loser a replacement", async () => {
    const slip = await seedPrinter("Slip", { portable: true });
    const spare = await seedPrinter("Spare", { portable: true });
    await inTx((tx) =>
      setProfilePrinterLists(
        tx,
        profile,
        lists({
          receiptPrinterIds: [p1, spare],
          receiptPrinterDefaultId: spare,
          paymentSlipPrinterIds: [slip],
        }),
      ),
    );
    await choose(b, "receipt", { id: p1 });
    await choose(b, "payment_slip", { id: slip });
    expect(await resolve(b, "receipt")).toBe(p1);
    expect(await resolve(b, "payment_slip")).toBe(slip);
    expect(await choose(a, "receipt", { id: p1 }, "scan")).toEqual({
      ok: true,
      previousHolderDeviceId: b,
    });
    expect(await resolve(b, "receipt")).toBeNull();
    expect(await resolve(b, "payment_slip")).toBe(slip);
    expect(await holders()).toHaveLength(2);
  });

  it("a list selection of a portable printer another device holds is refused, and a scan takes it over", async () => {
    await inTx((tx) =>
      setProfilePrinterLists(
        tx,
        profile,
        lists({ receiptPrinterIds: [p1, f1], paymentSlipPrinterIds: [p1] }),
      ),
    );
    await choose(b, "receipt", { id: p1 });
    await choose(b, "payment_slip", { id: p1 });
    expect(await choose(a, "receipt", { id: p1 })).toEqual({
      ok: false,
      refusal: "held",
      holderDeviceId: b,
    });
    expect(await choose(a, "receipt", { id: p1 }, "manage", true)).toEqual({
      ok: false,
      refusal: "held",
      holderDeviceId: b,
    });
    expect(await columns(a)).toEqual({ receipt: null, slip: null, drawer: null });
    expect(await holders()).toEqual([[p1, b]]);

    expect(await choose(a, "receipt", { id: p1 }, "scan")).toEqual({
      ok: true,
      previousHolderDeviceId: b,
    });
    expect(await holders()).toEqual([[p1, a]]);
    expect(await columns(a)).toEqual({ receipt: p1, slip: null, drawer: null });
    expect(await columns(b)).toEqual({ receipt: null, slip: null, drawer: null });
    expect(await resolve(b, "receipt")).toBeNull();
  });

  it("a switched-off explicit choice stays chosen and held", async () => {
    await inTx((tx) => setProfilePrinterLists(tx, profile, lists({ receiptPrinterIds: [p1, f1] })));
    await choose(a, "receipt", { id: p1 });
    await setActive(p1, false);
    await inTx((tx) =>
      setProfilePrinterLists(
        tx,
        profile,
        lists({ receiptPrinterIds: [p1, f1], paymentSlipPrinterIds: [f1] }),
      ),
    );
    await inTx((tx) => settleDevicePrinters(tx, a, { acquire: true }));
    expect((await columns(a)).receipt).toBe(p1);
    expect(await holders()).toEqual([[p1, a]]);
    expect(await resolve(a, "receipt")).toBe(p1);
  });

  it("a list edit clears an explicit choice no longer listed, back to Use default, and releases its hold", async () => {
    await inTx((tx) =>
      setProfilePrinterLists(
        tx,
        profile,
        lists({ receiptPrinterIds: [p1, f1], cashDrawerPrinterIds: [drawer] }),
      ),
    );
    await choose(a, "receipt", { id: p1 });
    await choose(a, "cash_drawer", { id: drawer });
    expect(await holders()).toEqual([[p1, a]]);
    await inTx((tx) =>
      setProfilePrinterLists(
        tx,
        profile,
        lists({ receiptPrinterIds: [f1], receiptPrinterDefaultId: f1 }),
      ),
    );
    expect(await columns(a)).toEqual({ receipt: null, slip: null, drawer: null });
    expect(await holders()).toEqual([]);
    expect(await resolve(a, "receipt")).toBe(f1);
  });

  it("a list edit settles every device on the profile in three reads, releasing only what each no longer uses", async () => {
    const p2 = await seedPrinter("Handheld 3", { portable: true });
    await inTx((tx) =>
      setProfilePrinterLists(
        tx,
        profile,
        lists({ receiptPrinterIds: [p1, p2], receiptPrinterDefaultId: p2 }),
      ),
    );
    await choose(a, "receipt", { id: p1 });
    await inTx((tx) => settleDevicePrinters(tx, b, { acquire: true }));
    expect(Object.fromEntries(await holders())).toEqual({ [p1]: a, [p2]: b });
    await inTx((tx) => removeIdFromJson(tx, deviceProfiles.printerLists, p1));

    const reads = await inTx(async (tx) => {
      const selects = vi.spyOn(tx, "select");
      try {
        await settleProfilePrinterDevices(tx, profile);
        return selects.mock.calls.length;
      } finally {
        selects.mockRestore();
      }
    });

    expect(reads).toBe(3);
    expect((await columns(a)).receipt).toBeNull();
    expect(await holders()).toEqual([[p2, b]]);
  });

  it("after a move to another profile, clears each choice that profile does not list, keeping a listed one switched off or not", async () => {
    await inTx((tx) =>
      setProfilePrinterLists(
        tx,
        profile,
        lists({
          receiptPrinterIds: [f1],
          paymentSlipPrinterIds: [f2],
          cashDrawerPrinterIds: [drawer],
        }),
      ),
    );
    await choose(a, "receipt", { id: f1 });
    await choose(a, "payment_slip", { id: f2 });
    await choose(a, "cash_drawer", { id: drawer });
    const other = (await seedDevice(suite.db)).profileId;
    await inTx((tx) =>
      setProfilePrinterLists(
        tx,
        other,
        lists({ receiptPrinterIds: [f1], paymentSlipPrinterIds: [f1] }),
      ),
    );
    await setActive(f1, false);
    await suite.db.update(devices).set({ deviceProfileId: other }).where(eq(devices.id, a));
    await inTx((tx) => clearUnlistedPrinterChoices(tx, a));
    expect(await columns(a)).toEqual({ receipt: f1, slip: null, drawer: null });
  });

  it("clearing an unknown device's unlisted choices changes nothing", async () => {
    await inTx((tx) => clearUnlistedPrinterChoices(tx, crypto.randomUUID()));
    expect(await holders()).toEqual([]);
  });

  it("a list edit keeps a choice still listed, switched off or not", async () => {
    await inTx((tx) =>
      setProfilePrinterLists(
        tx,
        profile,
        lists({ receiptPrinterIds: [f1, f2], paymentSlipPrinterIds: [f1] }),
      ),
    );
    await choose(a, "receipt", { id: f1 });
    await choose(b, "receipt", { id: f2 });
    await setActive(f2, false);
    await inTx((tx) => setProfilePrinterLists(tx, profile, lists({ receiptPrinterIds: [f1, f2] })));
    expect((await columns(a)).receipt).toBe(f1);
    expect((await columns(b)).receipt).toBe(f2);
  });

  it("the drawer choice is unchanged when the receipt choice changes", async () => {
    await inTx((tx) =>
      setProfilePrinterLists(
        tx,
        profile,
        lists({
          receiptPrinterIds: [f1, f2, drawer],
          receiptPrinterDefaultId: f1,
          cashDrawerPrinterIds: [drawer],
        }),
      ),
    );
    await choose(a, "cash_drawer", { id: drawer });
    await choose(a, "receipt", { id: drawer });
    expect((await columns(a)).drawer).toBe(drawer);
    await choose(a, "receipt", { id: f2 });
    expect((await columns(a)).drawer).toBe(drawer);
    await choose(a, "receipt", "default");
    expect(await columns(a)).toEqual({ receipt: null, slip: null, drawer });
    expect(await resolve(a, "cash_drawer")).toBe(drawer);
  });

  it("release lets go of every hold, keeping every choice", async () => {
    await inTx((tx) =>
      setProfilePrinterLists(
        tx,
        profile,
        lists({
          receiptPrinterIds: [p1],
          paymentSlipPrinterIds: [f1],
          cashDrawerPrinterIds: [drawer],
        }),
      ),
    );
    await choose(a, "receipt", { id: p1 });
    await choose(a, "payment_slip", { id: f1 });
    await choose(a, "cash_drawer", { id: drawer });
    await inTx((tx) => releaseDevicePrinters(tx, a));
    expect(await columns(a)).toEqual({ receipt: p1, slip: f1, drawer });
    expect(await holders()).toEqual([]);
  });

  describe("a kept portable choice after release", () => {
    beforeEach(async () => {
      await inTx((tx) =>
        setProfilePrinterLists(
          tx,
          profile,
          lists({ receiptPrinterIds: [p1, f1], receiptPrinterDefaultId: f1 }),
        ),
      );
      await choose(a, "receipt", { id: p1 });
      await inTx((tx) => releaseDevicePrinters(tx, a));
    });

    it("is taken again by a settle that acquires, when nobody holds it", async () => {
      await inTx((tx) => settleDevicePrinters(tx, a, { acquire: true }));
      expect(await columns(a)).toMatchObject({ receipt: p1 });
      expect(await holders()).toEqual([[p1, a]]);
      expect(await resolve(a, "receipt")).toBe(p1);
    });

    it("is cleared back to Use default by a settle that acquires, when another device holds it", async () => {
      await choose(b, "receipt", { id: p1 }, "scan");
      await inTx((tx) => settleDevicePrinters(tx, a, { acquire: true }));
      expect(await columns(a)).toMatchObject({ receipt: null });
      expect(await holders()).toEqual([[p1, b]]);
      expect(await resolve(a, "receipt")).toBe(f1);
    });

    it("is neither taken nor cleared by a settle that acquires nothing", async () => {
      await choose(b, "receipt", { id: p1 }, "scan");
      await inTx((tx) => settleDevicePrinters(tx, a, { acquire: false }));
      expect(await columns(a)).toMatchObject({ receipt: p1 });
      expect(await holders()).toEqual([[p1, b]]);
    });
  });

  describe("a free belt printer on Inherit", () => {
    function save(id: string, receipt: string, slip: string = receipt) {
      return inTx((tx) =>
        setProfilePrinterLists(
          tx,
          id,
          lists({
            receiptPrinterIds: [receipt, f2],
            receiptPrinterDefaultId: receipt,
            paymentSlipPrinterIds: [slip],
            paymentSlipPrinterDefaultId: slip,
          }),
        ),
      );
    }

    async function otherPhone() {
      const [other] = await seedDeviceProfiles(suite.db, {
        name: "Patio",
        formFactor: "pos",
        capabilities: [],
      });
      return seedDevice(suite.db, { label: "Patio phone", profileId: other!.id });
    }

    it.each(["default", "portable"])(
      "counts a phone once across roles and ignores inactive phones on a %s change",
      async (change) => {
        await suite.db.update(devices).set({ active: false }).where(eq(devices.id, b));
        const printer = change === "portable" ? f1 : p1;
        await save(profile, printer);
        if (change === "portable") {
          await choose(a, "receipt", { id: f1 });
          await choose(a, "payment_slip", { id: f1 });
          await inTx((tx) => setPrinterPortable(tx, f1, true));
        }
        expect(await columns(a)).toMatchObject({ receipt: null, slip: null });
        expect(await holders()).toEqual([[printer, a]]);
        expect(await resolve(a, "receipt")).toBe(printer);
        expect(await resolve(a, "payment_slip")).toBe(printer);
      },
    );

    it.each(["default", "portable"])(
      "leaves the printer free across two profiles on a %s change",
      async (change) => {
        const other = await otherPhone();
        const printer = change === "portable" ? f1 : p1;
        await save(profile, printer);
        await save(other.profileId, printer);
        if (change === "portable") await inTx((tx) => setPrinterPortable(tx, f1, true));
        expect(await holders()).toEqual([]);
        expect(await resolve(other.deviceId, "receipt")).toBeNull();
      },
    );

    it("prefers the previous holder following the changed role, keeping the other role", async () => {
      const next = await seedPrinter("Next", { portable: true });
      await save(profile, p1);
      await choose(b, "receipt", "default");
      await save(profile, next, p1);
      expect(await resolve(b, "receipt")).toBe(next);
      expect(await resolve(b, "payment_slip")).toBe(p1);
      expect(await resolve(a, "receipt")).toBeNull();
    });

    it("leaves a named pick with its holder even when only one other phone follows the default", async () => {
      await inTx((tx) => setProfilePrinterLists(tx, profile, lists({ receiptPrinterIds: [p1] })));
      await choose(b, "receipt", { id: p1 });
      await save(profile, p1, f1);
      expect(await holders()).toEqual([[p1, b]]);
      expect(await resolve(a, "receipt")).toBeNull();
    });

    it("counts a slip-only follower and leaves an unchanged free default alone", async () => {
      await save(profile, f1, p1);
      await suite.db.update(devices).set({ active: false }).where(eq(devices.id, b));
      await save(profile, f1, p1);
      expect(await holders()).toEqual([]);
      const next = await seedPrinter("New slip printer", { portable: true });
      await save(profile, f1, next);
      expect(await resolve(a, "payment_slip")).toBe(next);
    });

    it("gives a changed default to the only follower when the other phone has its own choice", async () => {
      await save(profile, f1);
      await choose(b, "receipt", { id: f2 });
      await save(profile, p1, f1);
      expect(await resolve(a, "receipt")).toBe(p1);
      expect(await resolve(b, "receipt")).toBe(f2);
    });

    it("never takes a new default from a phone on another profile", async () => {
      const other = await otherPhone();
      await save(other.profileId, p1);
      await choose(other.deviceId, "receipt", "default");
      await suite.db.update(devices).set({ active: false }).where(eq(devices.id, b));
      await save(profile, p1);
      expect(await holders()).toEqual([[p1, other.deviceId]]);
    });
  });

  it("marking a printer portable clears every device's receipt/slip choice of it", async () => {
    await inTx((tx) =>
      setProfilePrinterLists(
        tx,
        profile,
        lists({ receiptPrinterIds: [f1], paymentSlipPrinterIds: [f1] }),
      ),
    );
    await choose(a, "receipt", { id: f1 });
    await choose(b, "receipt", { id: f1 });
    await choose(b, "payment_slip", { id: f1 });
    await inTx((tx) => setPrinterPortable(tx, f1, true));
    expect(await columns(a)).toEqual({ receipt: null, slip: null, drawer: null });
    expect(await columns(b)).toEqual({ receipt: null, slip: null, drawer: null });
    expect(await holders()).toEqual([]);
    const [row] = await suite.db
      .select({ portable: printers.portable })
      .from(printers)
      .where(eq(printers.id, f1));
    expect(row!.portable).toBe(true);
  });

  it("removing a drawer and marking its printer portable keeps every saved drawer choice", async () => {
    await inTx((tx) =>
      setProfilePrinterLists(
        tx,
        profile,
        lists({ receiptPrinterIds: [drawer], cashDrawerPrinterIds: [drawer] }),
      ),
    );
    await choose(a, "cash_drawer", { id: drawer });
    await choose(b, "cash_drawer", { id: drawer });
    await choose(a, "receipt", { id: drawer });
    await inTx(async (tx) => {
      await tx.update(printers).set({ hasCashDrawer: false }).where(eq(printers.id, drawer));
      await setPrinterPortable(tx, drawer, true);
    });
    expect(await columns(a)).toEqual({ receipt: null, slip: null, drawer });
    expect(await columns(b)).toEqual({ receipt: null, slip: null, drawer });
    expect(await resolve(b, "cash_drawer")).toBe(drawer);
  });

  it("marking a portable printer fixed drops its holder and keeps the holder's choice", async () => {
    await inTx((tx) => setProfilePrinterLists(tx, profile, lists({ receiptPrinterIds: [p1] })));
    await choose(a, "receipt", { id: p1 });
    expect(await holders()).toEqual([[p1, a]]);
    await inTx((tx) => setPrinterPortable(tx, p1, false));
    expect(await holders()).toEqual([]);
    expect((await columns(a)).receipt).toBe(p1);
    expect(await resolve(a, "receipt")).toBe(p1);
  });

  it("keeps the profile's list order and default in storage", async () => {
    await inTx((tx) =>
      setProfilePrinterLists(
        tx,
        profile,
        lists({ receiptPrinterIds: [f2, f1], receiptPrinterDefaultId: f1 }),
      ),
    );
    const [row] = await suite.db
      .select({ lists: deviceProfiles.printerLists })
      .from(deviceProfiles)
      .where(eq(deviceProfiles.id, profile));
    expect(row!.lists).toEqual({ receipt: { ids: [f2, f1], defaultId: f1 } });
  });
});

describe("a deleted printer as a device's choice or a portable setting", () => {
  let profile: string;
  let a: string;
  let b: string;
  let fixed: string;
  let carried: string;
  let other: string;

  beforeEach(async () => {
    await seedFixtureVenue("Here");
    const first = await seedDevice(suite.db, { label: "Till A" });
    profile = first.profileId;
    a = first.deviceId;
    b = (await seedDevice(suite.db, { label: "Till B", profileId: profile })).deviceId;
    fixed = await seedPrinter("Bar", { hasCashDrawer: true });
    carried = await seedPrinter("Handheld", { portable: true });
    other = await seedPrinter("Counter", { hasCashDrawer: true });
    await inTx((tx) =>
      setProfilePrinterLists(
        tx,
        profile,
        lists({
          receiptPrinterIds: [fixed, carried, other],
          paymentSlipPrinterIds: [fixed, carried, other],
          cashDrawerPrinterIds: [fixed, other],
        }),
      ),
    );
  });

  // Only the tombstone is written: a real delete also clears the device's choice
  // (apps/server/src/printer-delete.ts), so these pin a backstop for a state it never leaves.
  async function tombstone(printerId: string): Promise<void> {
    await suite.db
      .update(printers)
      .set({ active: false, deletedAt: "2026-10-10T12:00:00.000Z" })
      .where(eq(printers.id, printerId));
  }

  async function portableOf(printerId: string): Promise<boolean> {
    const [row] = await suite.db
      .select({ portable: printers.portable })
      .from(printers)
      .where(eq(printers.id, printerId));
    return row!.portable;
  }

  async function refusal(run: () => Promise<unknown>): Promise<[string, unknown]> {
    const e = await captureError(run);
    expect(e).toBeInstanceOf(AppError);
    return [(e as AppError).code, (e as AppError).params];
  }

  it.each(
    (["receipt", "payment_slip", "cash_drawer"] as const).flatMap((role) =>
      (["scan", "list", "manage"] as const).map((via) => [role, via] as const),
    ),
  )(
    "refuses choosing a deleted printer for %s by %s with printer.not_found, changing nothing",
    async (role, via) => {
      await choose(a, role, { id: other });
      await tombstone(fixed);
      const before = [await columns(a), await holders()];
      expect(await refusal(() => choose(a, role, { id: fixed }, via, true))).toEqual([
        "printer.not_found",
        { id: fixed },
      ]);
      expect([await columns(a), await holders()]).toEqual(before);
    },
  );

  it.each(["receipt", "payment_slip", "cash_drawer"] as const)(
    "refuses the %s choice the device already stores once that printer is deleted",
    async (role) => {
      await choose(a, role, { id: fixed });
      await tombstone(fixed);
      const before = await columns(a);
      expect(await refusal(() => choose(a, role, { id: fixed }, "manage"))).toEqual([
        "printer.not_found",
        { id: fixed },
      ]);
      expect(await columns(a)).toEqual(before);
    },
  );

  it("refuses taking over a deleted portable printer another device holds, keeping the holder", async () => {
    await choose(b, "receipt", { id: carried });
    expect(await holders()).toEqual([[carried, b]]);
    await tombstone(carried);
    expect(await refusal(() => choose(a, "receipt", { id: carried }, "scan", true))).toEqual([
      "printer.not_found",
      { id: carried },
    ]);
    expect(await holders()).toEqual([[carried, b]]);
    expect(await columns(a)).toEqual({ receipt: null, slip: null, drawer: null });
    expect(await columns(b)).toMatchObject({ receipt: carried });
  });

  it("still puts a role on Use default after its chosen printer is deleted", async () => {
    await choose(a, "receipt", { id: fixed });
    await tombstone(fixed);
    expect(await choose(a, "receipt", "default", "manage")).toEqual({
      ok: true,
      previousHolderDeviceId: null,
    });
    expect(await columns(a)).toEqual({ receipt: null, slip: null, drawer: null });
  });

  it("lets two devices choose the same fixed drawer printer without holding it", async () => {
    const sharedDrawer = await seedPrinter("Shared drawer", {
      hasCashDrawer: true,
    });
    await inTx((tx) =>
      setProfilePrinterLists(tx, profile, lists({ cashDrawerPrinterIds: [sharedDrawer] })),
    );
    for (const device of [a, b]) {
      expect(await choose(device, "cash_drawer", { id: sharedDrawer }, "list")).toEqual({
        ok: true,
        previousHolderDeviceId: null,
      });
    }
    expect(await holders()).toEqual([]);
    expect([await resolve(a, "cash_drawer"), await resolve(b, "cash_drawer")]).toEqual([
      sharedDrawer,
      sharedDrawer,
    ]);
  });

  it("still refuses a switched-off printer that is not deleted as not_permitted", async () => {
    await setActive(fixed, false);
    expect(await choose(a, "receipt", { id: fixed }, "manage")).toEqual({
      ok: false,
      refusal: "not_permitted",
    });
  });

  it.each([true, false])(
    "refuses marking a deleted printer portable=%s with printer.not_found, changing nothing",
    async (portable) => {
      await choose(a, "receipt", { id: fixed });
      await choose(b, "receipt", { id: carried });
      await tombstone(fixed);
      await tombstone(carried);
      const before = [await columns(a), await columns(b), await holders()];
      for (const id of [fixed, carried]) {
        const stored = await portableOf(id);
        expect(await refusal(() => inTx((tx) => setPrinterPortable(tx, id, portable)))).toEqual([
          "printer.not_found",
          { id },
        ]);
        expect(await portableOf(id)).toBe(stored);
      }
      expect([await columns(a), await columns(b), await holders()]).toEqual(before);
    },
  );

  it("refuses marking an unknown printer portable with printer.not_found", async () => {
    const unknown = "00000000-0000-4000-8000-000000000000";
    expect(await refusal(() => inTx((tx) => setPrinterPortable(tx, unknown, true)))).toEqual([
      "printer.not_found",
      { id: unknown },
    ]);
  });

  it("still marks a switched-off printer that is not deleted portable", async () => {
    await suite.db.update(printers).set({ hasCashDrawer: false }).where(eq(printers.id, fixed));
    await choose(a, "receipt", { id: fixed });
    await setActive(fixed, false);
    await inTx((tx) => setPrinterPortable(tx, fixed, true));
    expect(await portableOf(fixed)).toBe(true);
    expect(await columns(a)).toEqual({ receipt: null, slip: null, drawer: null });
  });
});

describe("the invoice role, which names a receipt printer or a page printer", () => {
  let profile: string;
  let a: string;
  let b: string;
  let receiptPrinter: string;
  let page: string;
  let carried: string;
  let awayPage: string;
  let awayPrinter: string;

  beforeEach(async () => {
    await seedFixtureVenue("Here");
    const first = await seedDevice(suite.db, { label: "Till A" });
    profile = first.profileId;
    a = first.deviceId;
    b = (await seedDevice(suite.db, { label: "Till B", profileId: profile })).deviceId;
    receiptPrinter = await seedPrinter("Bar");
    page = await seedPagePrinter("Office");
    carried = await seedPrinter("Handheld", { portable: true });
    awayPage = await seedPagePrinter("Other office", "10.0.0.10");
    awayPrinter = await seedPrinter("Other bar");
  });

  function listInvoices(ids: string[], defaultId: string | null = null) {
    return inTx((tx) =>
      setProfilePrinterLists(
        tx,
        profile,
        lists({ invoicePrinterIds: ids, invoicePrinterDefaultId: defaultId }),
      ),
    );
  }

  async function setPageActive(id: string, active: boolean): Promise<void> {
    await suite.db.update(printers).set({ active }).where(eq(printers.id, id));
  }

  it.each(["page", "receipt"] as const)(
    "resolves the profile's default %s printer on Use default, and the device's choice of the other kind over it",
    async (defaultKind) => {
      const [byDefault, chosen] =
        defaultKind === "page" ? [page, receiptPrinter] : [receiptPrinter, page];
      await listInvoices([receiptPrinter, page], byDefault);
      expect(await resolve(a, "invoice")).toBe(byDefault);

      expect(await choose(a, "invoice", { id: chosen })).toEqual({
        ok: true,
        previousHolderDeviceId: null,
      });
      expect(await resolve(a, "invoice")).toBe(chosen);
      expect(await resolve(b, "invoice")).toBe(byDefault);
    },
  );

  it.each(["page", "receipt"] as const)(
    "a switched-off %s printer choice stays chosen and resolves to it, with no fallback to the default",
    async (kind) => {
      const chosen = kind === "page" ? page : receiptPrinter;
      const other = kind === "page" ? receiptPrinter : page;
      await listInvoices([receiptPrinter, page], other);
      await choose(a, "invoice", { id: chosen });
      if (kind === "page") await setPageActive(page, false);
      else await setActive(receiptPrinter, false);

      const read = await inTx((tx) => readPrinterEquipment(tx, [a], { lists: true }));
      expect(read.roles.get(a)!.find((r) => r.role === "invoice")).toMatchObject({
        chosenId: chosen,
        resolvedId: chosen,
      });
      expect(read.printers.get(chosen)).toMatchObject({ active: false });
    },
  );

  it.each([
    ["an unlisted page printer", () => page, () => listInvoices([receiptPrinter])],
    [
      "a switched-off page printer",
      () => page,
      async () => {
        await listInvoices([page]);
        await setPageActive(page, false);
      },
    ],
    [
      "a receipt printer listed only for receipts",
      () => receiptPrinter,
      () =>
        inTx((tx) =>
          setProfilePrinterLists(tx, profile, lists({ receiptPrinterIds: [receiptPrinter] })),
        ),
    ],
  ] as const)("refuses %s as not_permitted, changing nothing", async (_, id, arrange) => {
    await arrange();
    expect(await choose(a, "invoice", { id: id() })).toEqual({
      ok: false,
      refusal: "not_permitted",
    });
    expect(await invoiceChoice(a)).toBe(null);
  });

  it("choosing either kind replaces the invoice choice, and Use default clears it", async () => {
    await listInvoices([receiptPrinter, page]);
    await choose(a, "invoice", { id: receiptPrinter });
    expect(await invoiceChoice(a)).toBe(receiptPrinter);
    expect(await resolve(a, "invoice")).toBe(receiptPrinter);

    await choose(a, "invoice", { id: page });
    expect(await invoiceChoice(a)).toBe(page);

    await choose(a, "invoice", { id: receiptPrinter });
    expect(await invoiceChoice(a)).toBe(receiptPrinter);
    expect(await resolve(a, "invoice")).toBe(receiptPrinter);

    await suite.db.update(devices).set({ invoicePrinterId: page }).where(eq(devices.id, a));
    await choose(a, "invoice", "default");
    expect(await invoiceChoice(a)).toBe(null);
  });

  it.each(["page", "receipt"] as const)(
    "a list edit that drops the chosen %s printer puts the device back on Use default",
    async (kind) => {
      const [chosen, kept] = kind === "page" ? [page, receiptPrinter] : [receiptPrinter, page];
      await listInvoices([receiptPrinter, page]);
      await choose(a, "invoice", { id: chosen });

      await listInvoices([kept], kept);

      expect(await invoiceChoice(a)).toBe(null);
      expect(await resolve(a, "invoice")).toBe(kept);
    },
  );

  it.each(["page", "receipt"] as const)(
    "clearing a device's unlisted choices clears an unlisted %s invoice choice",
    async (kind) => {
      await listInvoices([receiptPrinter, page]);
      const unlisted = kind === "page" ? awayPage : awayPrinter;
      await suite.db.update(devices).set({ invoicePrinterId: unlisted }).where(eq(devices.id, a));
      await suite.db.update(devices).set({ invoicePrinterId: page }).where(eq(devices.id, b));

      await inTx((tx) => clearUnlistedPrinterChoices(tx, a));
      await inTx((tx) => clearUnlistedPrinterChoices(tx, b));

      expect(await invoiceChoice(a)).toBeNull();
      expect(await invoiceChoice(b)).toBe(page);
    },
  );

  it("a portable printer another device holds still resolves for invoices, and choosing it takes no hold", async () => {
    await inTx((tx) =>
      setProfilePrinterLists(
        tx,
        profile,
        lists({
          receiptPrinterIds: [carried],
          receiptPrinterDefaultId: carried,
          invoicePrinterIds: [carried, page],
          invoicePrinterDefaultId: carried,
        }),
      ),
    );
    await choose(b, "receipt", "default");
    expect(await holders()).toEqual([[carried, b]]);

    expect(await resolve(a, "invoice")).toBe(carried);
    expect(await choose(a, "invoice", { id: carried }, "list")).toEqual({
      ok: true,
      previousHolderDeviceId: null,
    });
    expect(await holders()).toEqual([[carried, b]]);
    expect(await resolve(a, "invoice")).toBe(carried);
    const roles = await inTx((tx) => readPrinterRoles(tx, a));
    expect(roles.find((r) => r.role === "invoice")).toEqual({
      role: "invoice",
      chosenId: carried,
      chosenHolderDeviceId: null,
      defaultId: carried,
      defaultHolderDeviceId: null,
      resolvedId: carried,
    });
  });

  it("reads the invoice role with each listed printer and its kind", async () => {
    await listInvoices([page, receiptPrinter], page);

    const read = await inTx((tx) => readPrinterEquipment(tx, [a], { lists: true }));

    expect(read.roles.get(a)!.map((r) => r.role)).toEqual([
      "receipt",
      "payment_slip",
      "cash_drawer",
      "invoice",
    ]);
    expect(read.listed).toEqual([
      {
        profileId: profile,
        role: "invoice",
        id: page,
        active: true,
        isDefault: true,
      },
      {
        profileId: profile,
        role: "invoice",
        id: receiptPrinter,
        active: true,
        isDefault: false,
      },
    ]);
    expect(read.printers.get(page)).toEqual({
      id: page,
      name: "Office",
      kind: "a4",
      portable: false,
      active: true,
      hasCashDrawer: false,
      deletedAt: null,
      paperWidth: null,
      resolution: null,
      holderDeviceId: null,
    });
    expect(read.printers.get(receiptPrinter)).toMatchObject({ kind: "receipt" });
    const unlisted = await inTx((tx) => readPrinterEquipment(tx, [a], { lists: false }));
    expect([...unlisted.printers.keys()]).toEqual([page]);
  });
});

describe("clearDeletedPrinter", () => {
  it("clears every device choice, profile list row and holder naming the printer, and no other", async () => {
    await seedFixtureVenue("Here");
    const first = await seedDevice(suite.db, { label: "Till A" });
    const a = first.deviceId;
    const b = (await seedDevice(suite.db, { label: "Till B", profileId: first.profileId }))
      .deviceId;
    const c = (await seedDevice(suite.db, { label: "Till C", profileId: first.profileId }))
      .deviceId;
    const gone = await seedPrinter("Bar", { hasCashDrawer: true });
    const kept = await seedPrinter("Counter", { hasCashDrawer: true });
    await inTx((tx) =>
      setProfilePrinterLists(
        tx,
        first.profileId,
        lists({
          receiptPrinterIds: [gone, kept],
          receiptPrinterDefaultId: gone,
          paymentSlipPrinterIds: [gone, kept],
          cashDrawerPrinterIds: [gone, kept],
          invoicePrinterIds: [gone, kept],
        }),
      ),
    );
    const every = (id: string) => ({
      receiptPrinterId: id,
      paymentSlipPrinterId: id,
      cashDrawerPrinterId: id,
      invoicePrinterId: id,
    });
    await suite.db.update(devices).set(every(gone)).where(eq(devices.id, a));
    await suite.db
      .update(devices)
      .set({ receiptPrinterId: gone, cashDrawerPrinterId: kept })
      .where(eq(devices.id, b));
    await suite.db.update(devices).set(every(kept)).where(eq(devices.id, c));
    await suite.db
      .update(printers)
      .set({ portable: true, hasCashDrawer: false })
      .where(inArray(printers.id, [gone, kept]));
    await holdPrinterForTest(suite.db, gone, a);
    await holdPrinterForTest(suite.db, kept, c);

    await inTx((tx) => clearDeletedPrinter(tx, gone));

    const choices = await suite.db
      .select({
        id: devices.id,
        receipt: devices.receiptPrinterId,
        slip: devices.paymentSlipPrinterId,
        drawer: devices.cashDrawerPrinterId,
        invoice: devices.invoicePrinterId,
      })
      .from(devices)
      .where(eq(devices.deviceProfileId, first.profileId));
    expect(new Map(choices.map(({ id, ...rest }) => [id, rest]))).toEqual(
      new Map([
        [a, { receipt: null, slip: null, drawer: null, invoice: null }],
        [b, { receipt: null, slip: null, drawer: kept, invoice: null }],
        [c, { receipt: kept, slip: kept, drawer: kept, invoice: kept }],
      ]),
    );
    const [row] = await suite.db
      .select({ lists: deviceProfiles.printerLists })
      .from(deviceProfiles)
      .where(eq(deviceProfiles.id, first.profileId));
    expect(row!.lists).toEqual({
      receipt: { ids: [kept], defaultId: null },
      payment_slip: { ids: [kept], defaultId: null },
      cash_drawer: { ids: [kept], defaultId: null },
      invoice: { ids: [kept], defaultId: null },
    });
    expect(await holders()).toEqual([[kept, c]]);
  });
});

describe("clearDeletedPagePrinter", () => {
  it("clears every device's invoice choice and profile list row naming the page printer, and no other", async () => {
    await seedFixtureVenue("Here");
    const first = await seedDevice(suite.db, { label: "Till A" });
    const a = first.deviceId;
    const b = (await seedDevice(suite.db, { label: "Till B", profileId: first.profileId }))
      .deviceId;
    const c = (await seedDevice(suite.db, { label: "Till C", profileId: first.profileId }))
      .deviceId;
    const gone = await seedPagePrinter("Office");
    const kept = await seedPagePrinter("Back office", "10.0.0.10");
    const receipt = await seedPrinter("Bar");
    await inTx((tx) =>
      setProfilePrinterLists(
        tx,
        first.profileId,
        lists({ invoicePrinterIds: [gone, kept, receipt], invoicePrinterDefaultId: gone }),
      ),
    );
    await suite.db.update(devices).set({ invoicePrinterId: gone }).where(eq(devices.id, a));
    await suite.db.update(devices).set({ invoicePrinterId: kept }).where(eq(devices.id, b));
    await suite.db.update(devices).set({ invoicePrinterId: receipt }).where(eq(devices.id, c));

    await inTx((tx) => clearDeletedPagePrinter(tx, gone));

    expect(await invoiceChoice(a)).toBe(null);
    expect(await invoiceChoice(b)).toBe(kept);
    expect(await invoiceChoice(c)).toBe(receipt);
    const [row] = await suite.db
      .select({ lists: deviceProfiles.printerLists })
      .from(deviceProfiles)
      .where(eq(deviceProfiles.id, first.profileId));
    expect(row!.lists.invoice).toEqual({ ids: [kept, receipt], defaultId: null });
  });
});

describe("checkDevicePrinterChoice", () => {
  async function deviceOnProfileListing(receiptPrinterIds: string[]) {
    await seedFixtureVenue("Here");
    const seeded = await seedDevice(suite.db, { label: "Till A" });
    await inTx((tx) => setProfilePrinterLists(tx, seeded.profileId, lists({ receiptPrinterIds })));
    const other = (await seedDevice(suite.db, { label: "Till B" })).profileId;
    return { deviceId: seeded.deviceId, other };
  }

  it("accepts a printer the given profile lists though the device's own does not, writing nothing", async () => {
    const listedThere = await seedPrinter("Terrace");
    const page = await seedPagePrinter("Office");
    const { deviceId, other } = await deviceOnProfileListing([]);
    await inTx((tx) =>
      setProfilePrinterLists(
        tx,
        other,
        lists({ receiptPrinterIds: [listedThere], invoicePrinterIds: [page] }),
      ),
    );

    const receipt = await inTx((tx) =>
      checkDevicePrinterChoice(tx, {
        deviceId,
        profileId: other,
        role: "receipt",
        selection: { id: listedThere },
        via: "manage",
      }),
    );
    expect(receipt).toEqual({
      ok: true,
      columns: { receiptPrinterId: listedThere },
      heldPrinterId: null,
      previousHolderDeviceId: null,
    });
    const invoice = await inTx((tx) =>
      checkDevicePrinterChoice(tx, {
        deviceId,
        profileId: other,
        role: "invoice",
        selection: { id: page },
        via: "manage",
      }),
    );
    expect(invoice).toEqual({
      ok: true,
      columns: { invoicePrinterId: page },
      heldPrinterId: null,
      previousHolderDeviceId: null,
    });
    expect(await columns(deviceId)).toEqual({ receipt: null, slip: null, drawer: null });
    expect(await invoiceChoice(deviceId)).toBe(null);
  });

  it("refuses a printer the device's own profile lists but the given profile does not", async () => {
    const listedHere = await seedPrinter("Bar");
    const { deviceId, other } = await deviceOnProfileListing([listedHere]);

    const check = await inTx((tx) =>
      checkDevicePrinterChoice(tx, {
        deviceId,
        profileId: other,
        role: "receipt",
        selection: { id: listedHere },
        via: "manage",
      }),
    );
    expect(check).toEqual({ ok: false, refusal: "not_permitted" });
    expect(await columns(deviceId)).toEqual({ receipt: null, slip: null, drawer: null });
  });
});

describe("choicesClearedOnProfile", () => {
  it("returns the columns of each choice the profile does not list, cleared, and writes nothing", async () => {
    await seedFixtureVenue("Here");
    const { deviceId } = await seedDevice(suite.db, { label: "Till A" });
    const bar = await seedPrinter("Bar");
    const counter = await seedPrinter("Counter");
    const drawer = await seedPrinter("Drawer", { hasCashDrawer: true });
    const page = await seedPagePrinter("Office");
    const stored = {
      receiptPrinterId: bar,
      paymentSlipPrinterId: counter,
      cashDrawerPrinterId: drawer,
      invoicePrinterId: page,
    };
    await suite.db.update(devices).set(stored).where(eq(devices.id, deviceId));
    const other = (await seedDevice(suite.db, { label: "Till B" })).profileId;
    await inTx((tx) =>
      setProfilePrinterLists(
        tx,
        other,
        lists({
          receiptPrinterIds: [bar],
          paymentSlipPrinterIds: [bar],
          invoicePrinterIds: [page],
        }),
      ),
    );

    const cleared = await inTx((tx) => choicesClearedOnProfile(tx, stored, other));
    expect(cleared).toEqual({ paymentSlipPrinterId: null, cashDrawerPrinterId: null });
    expect(await columns(deviceId)).toEqual({ receipt: bar, slip: counter, drawer });
    expect(await invoiceChoice(deviceId)).toBe(page);
  });
});
