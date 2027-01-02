import {
  CORE_MIGRATIONS,
  captureError,
  deviceProfiles,
  devices,
  printers,
  withTransaction,
} from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { insertA4Printer } from "@waitron/db/testing/printers.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  readPrinterHoldsForTest,
  seedDevice,
  seedDeviceProfiles,
  seedVenue,
} from "@waitron/db/testing/seed.js";
import { AppError } from "@waitron/shared";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { selectDevicePrinter, settleProfilePrinterDevices } from "./device-equipment.js";
import {
  readProfilePrinterLists,
  setProfilePrinterLists,
  type ProfilePrinterLists,
} from "./device-printers.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });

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

function inTx<T>(fn: (tx: Transaction) => Promise<T>): Promise<T> {
  return withTransaction(suite.db, fn);
}

async function seedFixtureVenue(name: string): Promise<void> {
  await seedVenue(suite.db, { name, invoiceLocales: ["es"] });
}

async function seedPrinter(name: string): Promise<string> {
  const [row] = await suite.db
    .insert(printers)
    .values({ name, transport: "network_tcp", host: "10.0.0.1" })
    .returning({ id: printers.id });
  return row!.id;
}

async function seedPagePrinter(name: string): Promise<string> {
  const printerId = await insertA4Printer(suite.db, { name, host: "10.0.0.9" });
  return printerId;
}

async function devicePrinters(deviceId: string) {
  const [row] = await suite.db
    .select({
      receiptPrinterId: devices.receiptPrinterId,
      paymentSlipPrinterId: devices.paymentSlipPrinterId,
    })
    .from(devices)
    .where(eq(devices.id, deviceId));
  return row;
}

async function setActive(printerId: string, active: boolean): Promise<void> {
  await suite.db.update(printers).set({ active }).where(eq(printers.id, printerId));
}

describe("a profile's printer lists and each device's current printers", () => {
  let p1: string;
  let p2: string;
  let p3: string;

  // `useVenueDb` empties the data tables after each test.
  beforeEach(async () => {
    await seedFixtureVenue("Here");
    p1 = await seedPrinter("Bar");
    p2 = await seedPrinter("Counter");
    p3 = await seedPrinter("Portable");
  });

  it("stores both lists in the order given and reads them back", async () => {
    const { profileId } = await seedDevice(suite.db);
    await inTx((tx) =>
      setProfilePrinterLists(
        tx,
        profileId,
        lists({
          receiptPrinterIds: [p2, p1],
          paymentSlipPrinterIds: [p3],
        }),
      ),
    );
    expect(await inTx((tx) => readProfilePrinterLists(tx, profileId))).toEqual(
      lists({
        receiptPrinterIds: [p2, p1],
        paymentSlipPrinterIds: [p3],
      }),
    );
  });

  it("refuses an office printer on the receipt list", async () => {
    const { profileId } = await seedDevice(suite.db);
    const office = await inTx(insertA4Printer);
    await expect(
      inTx((tx) => setProfilePrinterLists(tx, profileId, lists({ receiptPrinterIds: [office] }))),
    ).rejects.toMatchObject({ code: "printer.not_found", params: { id: office } });
    expect(await inTx((tx) => readProfilePrinterLists(tx, profileId))).toEqual(lists({}));
  });

  it("kitchen profiles clear all lists, defaults, device choices and portable holds", async () => {
    const { profileId, deviceId } = await seedDevice(suite.db);
    await suite.db.update(printers).set({ hasCashDrawer: true }).where(eq(printers.id, p1));
    const populated = lists({
      receiptPrinterIds: [p1],
      paymentSlipPrinterIds: [p1],
      cashDrawerPrinterIds: [p1],
      invoicePrinterIds: [p1],
      receiptPrinterDefaultId: p1,
      paymentSlipPrinterDefaultId: p1,
      cashDrawerPrinterDefaultId: p1,
      invoicePrinterDefaultId: p1,
    });
    await inTx((tx) => setProfilePrinterLists(tx, profileId, populated));
    await inTx((tx) =>
      selectDevicePrinter(tx, {
        deviceId,
        role: "cash_drawer",
        selection: { id: p1 },
        via: "manage",
      }),
    );
    await suite.db
      .update(printers)
      .set({ portable: true, hasCashDrawer: false })
      .where(eq(printers.id, p1));
    for (const role of ["receipt", "payment_slip", "invoice"] as const)
      await inTx((tx) =>
        selectDevicePrinter(tx, { deviceId, role, selection: { id: p1 }, via: "manage" }),
      );
    expect((await readPrinterHoldsForTest(suite.db)).map(({ deviceId }) => ({ deviceId }))).toEqual(
      [{ deviceId }],
    );
    await suite.db
      .update(devices)
      .set({ active: false })
      .where(eq(devices.deviceProfileId, profileId));
    await suite.db
      .update(deviceProfiles)
      .set({ formFactor: "kds" })
      .where(eq(deviceProfiles.id, profileId));
    await inTx((tx) => setProfilePrinterLists(tx, profileId, populated));
    expect(await inTx((tx) => readProfilePrinterLists(tx, profileId))).toEqual(lists({}));
    const [stored] = await suite.db
      .select({ lists: deviceProfiles.printerLists })
      .from(deviceProfiles)
      .where(eq(deviceProfiles.id, profileId));
    expect(stored!.lists).toEqual({});
    const [device] = await suite.db.select().from(devices).where(eq(devices.id, deviceId));
    expect(device).toMatchObject({
      receiptPrinterId: null,
      paymentSlipPrinterId: null,
      cashDrawerPrinterId: null,
      invoicePrinterId: null,
    });
    expect(await readPrinterHoldsForTest(suite.db)).toEqual([]);
  });

  it("replaces the lists rather than adding to them", async () => {
    const { profileId } = await seedDevice(suite.db);
    await inTx((tx) =>
      setProfilePrinterLists(
        tx,
        profileId,
        lists({
          receiptPrinterIds: [p1, p2],
          paymentSlipPrinterIds: [p3],
        }),
      ),
    );
    await inTx((tx) =>
      setProfilePrinterLists(
        tx,
        profileId,
        lists({
          receiptPrinterIds: [p2, p1],
          paymentSlipPrinterIds: [],
        }),
      ),
    );
    expect(await inTx((tx) => readProfilePrinterLists(tx, profileId))).toEqual(
      lists({
        receiptPrinterIds: [p2, p1],
        paymentSlipPrinterIds: [],
      }),
    );
  });

  it("accepts the same printer on both lists", async () => {
    const { profileId } = await seedDevice(suite.db);
    await inTx((tx) =>
      setProfilePrinterLists(
        tx,
        profileId,
        lists({
          receiptPrinterIds: [p1],
          paymentSlipPrinterIds: [p1],
        }),
      ),
    );
    expect(await inTx((tx) => readProfilePrinterLists(tx, profileId))).toEqual(
      lists({
        receiptPrinterIds: [p1],
        paymentSlipPrinterIds: [p1],
      }),
    );
  });

  it("reads empty lists for a profile that has none", async () => {
    const { profileId } = await seedDevice(suite.db);
    expect(await inTx((tx) => readProfilePrinterLists(tx, profileId))).toEqual(
      lists({
        receiptPrinterIds: [],
        paymentSlipPrinterIds: [],
      }),
    );
  });

  it("returns a device whose printer leaves the list to Use default, in the same transaction", async () => {
    const { deviceId, profileId } = await seedDevice(suite.db);
    await inTx(async (tx) => {
      await setProfilePrinterLists(
        tx,
        profileId,
        lists({
          receiptPrinterIds: [p2, p1],
          paymentSlipPrinterIds: [p3],
        }),
      );
      expect(
        await selectDevicePrinter(tx, {
          deviceId,
          role: "receipt",
          selection: { id: p2 },
          via: "list",
        }),
      ).toEqual({ ok: true, previousHolderDeviceId: null });
      expect(
        await selectDevicePrinter(tx, {
          deviceId,
          role: "payment_slip",
          selection: { id: p3 },
          via: "list",
        }),
      ).toEqual({ ok: true, previousHolderDeviceId: null });
    });
    expect(await devicePrinters(deviceId)).toEqual({
      receiptPrinterId: p2,
      paymentSlipPrinterId: p3,
    });

    await inTx(async (tx) => {
      await setProfilePrinterLists(
        tx,
        profileId,
        lists({
          receiptPrinterIds: [p1],
          paymentSlipPrinterIds: [p3],
        }),
      );
      const [inside] = await tx
        .select({ receiptPrinterId: devices.receiptPrinterId })
        .from(devices)
        .where(eq(devices.id, deviceId));
      expect(inside).toEqual({ receiptPrinterId: null });
    });
    expect(await devicePrinters(deviceId)).toEqual({
      receiptPrinterId: null,
      paymentSlipPrinterId: p3,
    });

    await inTx((tx) =>
      setProfilePrinterLists(
        tx,
        profileId,
        lists({
          receiptPrinterIds: [],
          paymentSlipPrinterIds: [p3],
        }),
      ),
    );
    expect(await devicePrinters(deviceId)).toEqual({
      receiptPrinterId: null,
      paymentSlipPrinterId: p3,
    });
  });

  it("leaves a device holding no printer on none when the lists change", async () => {
    const { deviceId, profileId } = await seedDevice(suite.db);
    await inTx((tx) =>
      setProfilePrinterLists(
        tx,
        profileId,
        lists({
          receiptPrinterIds: [p1],
          paymentSlipPrinterIds: [p3],
        }),
      ),
    );
    expect(await devicePrinters(deviceId)).toEqual({
      receiptPrinterId: null,
      paymentSlipPrinterId: null,
    });
  });

  it("keeps a device on a switched-off printer that is still listed when another list changes", async () => {
    const { deviceId, profileId } = await seedDevice(suite.db);
    await inTx(async (tx) => {
      await setProfilePrinterLists(
        tx,
        profileId,
        lists({
          receiptPrinterIds: [p2, p1],
          paymentSlipPrinterIds: [p3],
        }),
      );
      await selectDevicePrinter(tx, {
        deviceId,
        role: "receipt",
        selection: { id: p2 },
        via: "list",
      });
    });
    await setActive(p2, false);
    try {
      await inTx((tx) =>
        setProfilePrinterLists(
          tx,
          profileId,
          lists({
            receiptPrinterIds: [p2, p1],
            paymentSlipPrinterIds: [p1],
          }),
        ),
      );
      expect((await devicePrinters(deviceId))?.receiptPrinterId).toBe(p2);
    } finally {
      await setActive(p2, true);
    }
  });

  it("returns a device off a delisted printer to Use default rather than another listed one", async () => {
    const { deviceId, profileId } = await seedDevice(suite.db);
    await inTx(async (tx) => {
      await setProfilePrinterLists(
        tx,
        profileId,
        lists({
          receiptPrinterIds: [p3, p2, p1],
          paymentSlipPrinterIds: [],
        }),
      );
      await selectDevicePrinter(tx, {
        deviceId,
        role: "receipt",
        selection: { id: p3 },
        via: "list",
      });
    });
    await setActive(p2, false);
    try {
      await inTx((tx) =>
        setProfilePrinterLists(
          tx,
          profileId,
          lists({
            receiptPrinterIds: [p2, p1],
            paymentSlipPrinterIds: [],
          }),
        ),
      );
      expect((await devicePrinters(deviceId))?.receiptPrinterId).toBeNull();
    } finally {
      await setActive(p2, true);
    }
  });

  it("leaves devices on other profiles untouched", async () => {
    const mine = await seedDevice(suite.db);
    const other = await seedDevice(suite.db);
    await inTx(async (tx) => {
      await setProfilePrinterLists(
        tx,
        mine.profileId,
        lists({
          receiptPrinterIds: [p1],
          paymentSlipPrinterIds: [],
        }),
      );
      await setProfilePrinterLists(
        tx,
        other.profileId,
        lists({
          receiptPrinterIds: [p1],
          paymentSlipPrinterIds: [],
        }),
      );
      await selectDevicePrinter(tx, {
        deviceId: mine.deviceId,
        role: "receipt",
        selection: { id: p1 },
        via: "list",
      });
      await selectDevicePrinter(tx, {
        deviceId: other.deviceId,
        role: "receipt",
        selection: { id: p1 },
        via: "list",
      });
      await setProfilePrinterLists(
        tx,
        mine.profileId,
        lists({
          receiptPrinterIds: [],
          paymentSlipPrinterIds: [],
        }),
      );
    });
    expect((await devicePrinters(other.deviceId))?.receiptPrinterId).toBe(p1);
    expect((await devicePrinters(mine.deviceId))?.receiptPrinterId).toBeNull();
  });

  it("resettles a device moved onto another profile off the printers that profile does not list", async () => {
    const from = await seedDevice(suite.db);
    const to = await seedDevice(suite.db);
    await inTx(async (tx) => {
      await setProfilePrinterLists(
        tx,
        from.profileId,
        lists({
          receiptPrinterIds: [p1],
          paymentSlipPrinterIds: [p1],
        }),
      );
      await setProfilePrinterLists(
        tx,
        to.profileId,
        lists({
          receiptPrinterIds: [p2, p3],
          paymentSlipPrinterIds: [p3, p1],
        }),
      );
      await selectDevicePrinter(tx, {
        deviceId: from.deviceId,
        role: "receipt",
        selection: { id: p1 },
        via: "list",
      });
      await selectDevicePrinter(tx, {
        deviceId: from.deviceId,
        role: "payment_slip",
        selection: { id: p1 },
        via: "list",
      });
      await tx
        .update(devices)
        .set({ deviceProfileId: to.profileId })
        .where(eq(devices.id, from.deviceId));
      await settleProfilePrinterDevices(tx, to.profileId);
    });
    // The receipt printer is not on the new receipt list; the slip printer is, so it stays.
    expect(await devicePrinters(from.deviceId)).toEqual({
      receiptPrinterId: null,
      paymentSlipPrinterId: p1,
    });
  });

  it("refuses a printer not on the device's list for that role, naming the field, and leaves the device unchanged", async () => {
    const { deviceId, profileId } = await seedDevice(suite.db);
    await inTx(async (tx) => {
      await setProfilePrinterLists(
        tx,
        profileId,
        lists({
          receiptPrinterIds: [p1],
          paymentSlipPrinterIds: [p3],
        }),
      );
      await selectDevicePrinter(tx, {
        deviceId,
        role: "payment_slip",
        selection: { id: p3 },
        via: "list",
      });
    });
    expect(
      await inTx((tx) =>
        selectDevicePrinter(tx, {
          deviceId,
          role: "payment_slip",
          selection: { id: p1 },
          via: "list",
        }),
      ),
    ).toEqual({ ok: false, refusal: "not_permitted" });
    expect(
      await inTx((tx) =>
        selectDevicePrinter(tx, { deviceId, role: "receipt", selection: { id: p3 }, via: "list" }),
      ),
    ).toEqual({ ok: false, refusal: "not_permitted" });
    expect(await devicePrinters(deviceId)).toEqual({
      receiptPrinterId: null,
      paymentSlipPrinterId: p3,
    });

    expect(
      await inTx((tx) =>
        selectDevicePrinter(tx, { deviceId, role: "receipt", selection: { id: p1 }, via: "list" }),
      ),
    ).toEqual({ ok: true, previousHolderDeviceId: null });
    expect((await devicePrinters(deviceId))?.receiptPrinterId).toBe(p1);
    expect(
      await inTx((tx) =>
        selectDevicePrinter(tx, { deviceId, role: "receipt", selection: "default", via: "list" }),
      ),
    ).toEqual({ ok: true, previousHolderDeviceId: null });
    expect((await devicePrinters(deviceId))?.receiptPrinterId).toBeNull();
  });

  it("refuses an unknown device as it refuses an unlisted printer", async () => {
    expect(
      await inTx((tx) =>
        selectDevicePrinter(tx, {
          deviceId: "00000000-0000-4000-8000-000000000000",
          role: "receipt",
          selection: { id: p1 },
          via: "list",
        }),
      ),
    ).toEqual({ ok: false, refusal: "not_permitted" });
  });

  it("keeps a deactivated current printer stored, and refuses choosing an inactive one", async () => {
    const { deviceId, profileId } = await seedDevice(suite.db);
    await inTx(async (tx) => {
      await setProfilePrinterLists(
        tx,
        profileId,
        lists({
          receiptPrinterIds: [p2, p1],
          paymentSlipPrinterIds: [],
        }),
      );
      await selectDevicePrinter(tx, {
        deviceId,
        role: "receipt",
        selection: { id: p2 },
        via: "list",
      });
    });
    await setActive(p2, false);
    try {
      expect((await devicePrinters(deviceId))?.receiptPrinterId).toBe(p2);
      await inTx((tx) =>
        selectDevicePrinter(tx, { deviceId, role: "receipt", selection: { id: p1 }, via: "list" }),
      );
      expect(
        await inTx((tx) =>
          selectDevicePrinter(tx, {
            deviceId,
            role: "receipt",
            selection: { id: p2 },
            via: "list",
          }),
        ),
      ).toEqual({ ok: false, refusal: "not_permitted" });
      expect((await devicePrinters(deviceId))?.receiptPrinterId).toBe(p1);
    } finally {
      await setActive(p2, true);
    }
  });

  it("deletes a profile together with its printer lists", async () => {
    const [profile] = await seedDeviceProfiles(suite.db, {
      name: "Deletable",
      formFactor: "pos",
      capabilities: [],
    });
    const lonely = await seedPrinter("Listed only");
    await inTx((tx) =>
      setProfilePrinterLists(
        tx,
        profile!.id,
        lists({
          receiptPrinterIds: [lonely],
          paymentSlipPrinterIds: [lonely],
        }),
      ),
    );

    await suite.db.delete(deviceProfiles).where(eq(deviceProfiles.id, profile!.id));
    const left = await suite.db
      .select({ lists: deviceProfiles.printerLists })
      .from(deviceProfiles)
      .where(eq(deviceProfiles.id, profile!.id));
    expect(left).toEqual([]);
    await suite.db.delete(printers).where(eq(printers.id, lonely));
  });
});

describe("a deleted printer on a profile's lists", () => {
  let live: string;
  let gone: string;

  beforeEach(async () => {
    await seedFixtureVenue("Here");
    live = await seedPrinter("Bar");
    const [row] = await suite.db
      .insert(printers)
      .values({
        name: "Gone",
        transport: "network_tcp",
        host: "10.0.0.2",
        hasCashDrawer: true,
      })
      .returning({ id: printers.id });
    gone = row!.id;
  });

  // Only the tombstone is written: a real delete also removes the profile's rows
  // (apps/server/src/printer-delete.ts), so the resave cases pin a backstop for a state it never
  // leaves.
  async function tombstone(printerId: string): Promise<void> {
    await suite.db
      .update(printers)
      .set({ active: false, deletedAt: "2026-10-10T12:00:00.000Z" })
      .where(eq(printers.id, printerId));
  }

  it("refuses a deleted office printer even if named only as the invoice default", async () => {
    const { profileId } = await seedDevice(suite.db);
    const office = await seedPagePrinter("Office");
    const stored = lists({ invoicePrinterIds: [live] });
    await inTx((tx) => setProfilePrinterLists(tx, profileId, stored));
    await setActive(office, false);
    for (const change of [{ invoicePrinterIds: [office] }, { invoicePrinterDefaultId: office }]) {
      await expect(
        inTx((tx) => setProfilePrinterLists(tx, profileId, lists(change))),
      ).rejects.toMatchObject({ code: "printer.not_found", params: { id: office } });
      expect(await inTx((tx) => readProfilePrinterLists(tx, profileId))).toEqual(stored);
    }
  });

  it("checks printer ids and kinds before discarding kitchen lists", async () => {
    const [profile] = await seedDeviceProfiles(suite.db, {
      name: "Kitchen",
      formFactor: "kds",
      capabilities: [],
    });
    const office = await seedPagePrinter("Office");
    await tombstone(gone);
    const missing = "00000000-0000-4000-8000-000000000001";
    for (const [id, change] of [
      [office, { receiptPrinterDefaultId: office }],
      [gone, { invoicePrinterIds: [gone] }],
      [missing, { paymentSlipPrinterIds: [missing] }],
    ] satisfies [string, Partial<ProfilePrinterLists>][]) {
      await expect(
        inTx((tx) => setProfilePrinterLists(tx, profile!.id, lists(change))),
      ).rejects.toMatchObject({ code: "printer.not_found", params: { id } });
    }
  });

  const ROLES = [
    ["receipt", { receiptPrinterIds: ["GONE"] }],
    ["payment slip", { paymentSlipPrinterIds: ["GONE"] }],
    ["cash drawer", { cashDrawerPrinterIds: ["GONE"] }],
    ["receipt default", { receiptPrinterIds: ["GONE"], receiptPrinterDefaultId: "GONE" }],
    [
      "payment slip default",
      { paymentSlipPrinterIds: ["GONE"], paymentSlipPrinterDefaultId: "GONE" },
    ],
    ["cash drawer default", { cashDrawerPrinterIds: ["GONE"], cashDrawerPrinterDefaultId: "GONE" }],
  ] as const;

  function withGone(partial: Partial<Record<keyof ProfilePrinterLists, unknown>>) {
    return lists(
      Object.fromEntries(
        Object.entries(partial).map(([key, value]) => [
          key,
          !Array.isArray(value) ? gone : key === "cashDrawerPrinterIds" ? [gone] : [live, gone],
        ]),
      ) as Partial<ProfilePrinterLists>,
    );
  }

  it.each(ROLES)(
    "refuses newly listing it on the %s list with printer.not_found, storing nothing",
    async (_role, partial) => {
      const { profileId } = await seedDevice(suite.db);
      const stored = lists({ receiptPrinterIds: [live], receiptPrinterDefaultId: live });
      await inTx((tx) => setProfilePrinterLists(tx, profileId, stored));
      await tombstone(gone);
      const e = await captureError(() =>
        inTx((tx) => setProfilePrinterLists(tx, profileId, withGone(partial))),
      );
      expect(e).toBeInstanceOf(AppError);
      expect([(e as AppError).code, (e as AppError).params]).toEqual([
        "printer.not_found",
        { id: gone },
      ]);
      expect(await inTx((tx) => readProfilePrinterLists(tx, profileId))).toEqual(stored);
    },
  );

  it.each(ROLES)(
    "refuses a %s list still naming it when the same lists are saved again, storing nothing",
    async (_role, partial) => {
      const { deviceId, profileId } = await seedDevice(suite.db);
      const stale = withGone(partial);
      await inTx((tx) => setProfilePrinterLists(tx, profileId, stale));
      await tombstone(gone);
      const e = await captureError(() =>
        inTx((tx) => setProfilePrinterLists(tx, profileId, stale)),
      );
      expect(e).toBeInstanceOf(AppError);
      expect([(e as AppError).code, (e as AppError).params]).toEqual([
        "printer.not_found",
        { id: gone },
      ]);
      expect(await inTx((tx) => readProfilePrinterLists(tx, profileId))).toEqual(stale);
      expect(await devicePrinters(deviceId)).toEqual({
        receiptPrinterId: null,
        paymentSlipPrinterId: null,
      });
    },
  );

  it("names the deleted printer before an id no printer has, whichever list comes first", async () => {
    const { profileId } = await seedDevice(suite.db);
    await tombstone(gone);
    const e = await captureError(() =>
      inTx((tx) =>
        setProfilePrinterLists(
          tx,
          profileId,
          lists({ receiptPrinterIds: ["nowhere"], invoicePrinterIds: [gone] }),
        ),
      ),
    );
    expect([(e as AppError).code, (e as AppError).params]).toEqual([
      "printer.not_found",
      { id: gone },
    ]);
  });

  it("still saves lists naming a switched-off printer that is not deleted", async () => {
    const { profileId } = await seedDevice(suite.db);
    const saved = withGone(ROLES[5][1]);
    await inTx((tx) => setProfilePrinterLists(tx, profileId, saved));
    await setActive(gone, false);
    await inTx((tx) => setProfilePrinterLists(tx, profileId, saved));
    expect(await inTx((tx) => readProfilePrinterLists(tx, profileId))).toEqual(saved);
  });

  it("saves lists that no longer name it", async () => {
    const { profileId } = await seedDevice(suite.db);
    await inTx((tx) =>
      setProfilePrinterLists(tx, profileId, lists({ receiptPrinterIds: [live, gone] })),
    );
    await tombstone(gone);
    const next = lists({ receiptPrinterIds: [live], receiptPrinterDefaultId: live });
    await inTx((tx) => setProfilePrinterLists(tx, profileId, next));
    expect(await inTx((tx) => readProfilePrinterLists(tx, profileId))).toEqual(next);
  });
});

describe("a profile's invoice printer list", () => {
  let receipt: string;
  let office: string;

  beforeEach(async () => {
    await seedFixtureVenue("Here");
    receipt = await seedPrinter("Bar");
    office = await seedPagePrinter("Office");
  });

  it("stores a page printer and a receipt printer in the order given, with the default", async () => {
    const { profileId } = await seedDevice(suite.db);
    const saved = lists({ invoicePrinterIds: [office, receipt], invoicePrinterDefaultId: office });
    await inTx((tx) => setProfilePrinterLists(tx, profileId, saved));
    expect(await inTx((tx) => readProfilePrinterLists(tx, profileId))).toEqual(saved);
    const [stored] = await suite.db
      .select({ lists: deviceProfiles.printerLists })
      .from(deviceProfiles)
      .where(eq(deviceProfiles.id, profileId));
    expect(stored!.lists).toEqual({ invoice: { ids: [office, receipt], defaultId: office } });
  });

  it("refuses an unknown printer with printer.not_found, storing nothing", async () => {
    const { profileId } = await seedDevice(suite.db);
    const stored = lists({ receiptPrinterIds: [receipt] });
    await inTx((tx) => setProfilePrinterLists(tx, profileId, stored));
    const e = await captureError(() =>
      inTx((tx) =>
        setProfilePrinterLists(tx, profileId, lists({ invoicePrinterIds: [office, "nowhere"] })),
      ),
    );
    expect(e).toBeInstanceOf(AppError);
    expect([(e as AppError).code, (e as AppError).params]).toEqual([
      "printer.not_found",
      { id: "nowhere" },
    ]);
    expect(await inTx((tx) => readProfilePrinterLists(tx, profileId))).toEqual(stored);
  });

  it.each([
    ["receipt", { receiptPrinterIds: ["OFFICE"] }],
    ["payment slip", { paymentSlipPrinterIds: ["OFFICE"] }],
    ["cash drawer", { cashDrawerPrinterIds: ["OFFICE"] }],
  ] as const)(
    "refuses a page printer on the %s list with printer.not_found, not a constraint error",
    async (_role, partial) => {
      const { profileId } = await seedDevice(suite.db);
      const [key] = Object.keys(partial) as (keyof ProfilePrinterLists)[];
      const e = await captureError(() =>
        inTx((tx) => setProfilePrinterLists(tx, profileId, lists({ [key!]: [office] }))),
      );
      expect(e).toBeInstanceOf(AppError);
      expect([(e as AppError).code, (e as AppError).params]).toEqual([
        "printer.not_found",
        { id: office },
      ]);
      expect(await inTx((tx) => readProfilePrinterLists(tx, profileId))).toEqual(lists({}));
    },
  );
});
