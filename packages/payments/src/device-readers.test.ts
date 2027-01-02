import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { eq, inArray, sql } from "drizzle-orm";
import {
  CORE_MIGRATIONS,
  captureError,
  deviceProfiles,
  devices,
  withTransaction,
} from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { seedDevice } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { AppError, decimal, deviceOrigin } from "@waitron/shared";
import { PAYMENTS_MIGRATIONS } from "./migrations.js";
import { cardReaders } from "./schema/card-readers.js";
import { payments } from "./schema/payments.js";
import type { PaymentState } from "./provider.js";
import { insertAttempting } from "./store.js";
import {
  appendReaderToProfiles,
  clearUnlistedReaderChoice,
  readProfileReaderList,
  readReaderEquipment,
  readReaderRole,
  readerChoiceClearedOnProfile,
  readerHeldBy,
  readerPaymentInProgress,
  releaseDeviceReader,
  resolveDeviceReaderId,
  selectDeviceReader,
  setProfileReaderList,
  settleDeviceReader,
  settleProfileReaderDevices,
} from "./device-readers.js";
import { freshNif, seedWorkingOrder } from "../test/seed.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS, PAYMENTS_MIGRATIONS] });

const inTx = <T>(fn: (tx: Transaction) => Promise<T>) => withTransaction(suite.db, fn);

async function seed() {
  const s = await seedWorkingOrder(suite.db, freshNif());
  const [a] = await suite.db
    .select({ profileId: devices.deviceProfileId })
    .from(devices)
    .where(eq(devices.id, s.deviceId));
  const profileId = a!.profileId;
  const { deviceId: deviceB } = await seedDevice(suite.db, { profileId });
  const { deviceId: deviceC, profileId: otherProfileId } = await seedDevice(suite.db, {});
  const tag = randomUUID();
  const readers = await suite.db
    .insert(cardReaders)
    .values(
      ["r1", "r2", "r3", "off", "unpaired"].map((name) => ({
        provider: "sumup",
        providerRef: `${name}-${tag}`,
        name,
        disabledAt: name === "off" ? "2026-11-01T00:00:00.000Z" : null,
        unpairedAt: name === "unpaired" ? new Date().toISOString() : null,
      })),
    )
    .returning({ id: cardReaders.id });
  return {
    workingOrderId: s.workingOrderId,
    nodeId: s.nodeId,
    profileId,
    otherProfileId,
    deviceA: s.deviceId as string,
    deviceB: deviceB as string,
    deviceC: deviceC as string,
    r1: readers[0]!.id,
    r2: readers[1]!.id,
    r3: readers[2]!.id,
    off: readers[3]!.id,
    unpaired: readers[4]!.id,
  };
}

type Seeded = Awaited<ReturnType<typeof seed>>;

async function hold(readerId: string, deviceId: string) {
  await inTx((tx) =>
    tx.update(cardReaders).set({ heldByDeviceId: deviceId }).where(eq(cardReaders.id, readerId)),
  );
}

async function holders(...readerIds: string[]) {
  const rows = await suite.db
    .select({ readerId: cardReaders.id, deviceId: cardReaders.heldByDeviceId })
    .from(cardReaders);
  return Object.fromEntries(
    rows
      .filter((r) => readerIds.includes(r.readerId) && r.deviceId !== null)
      .map((r) => [r.readerId, r.deviceId]),
  );
}

async function chosen(deviceId: string) {
  const [row] = await suite.db
    .select({ readerId: devices.cardReaderId })
    .from(devices)
    .where(eq(devices.id, deviceId));
  return row?.readerId ?? null;
}

async function paymentOn(s: Seeded, readerId: string, deviceId: string, state: PaymentState) {
  await inTx((tx) =>
    tx.insert(payments).values({
      source: "device",
      deviceId,
      workingOrderId: s.workingOrderId,
      provider: "fake",
      paymentRef: randomUUID(),
      amount: 1000,
      state,
      readerId,
    }),
  );
}

function attempting(s: Seeded, readerId: string, paymentRef: string) {
  return inTx((tx) =>
    insertAttempting(tx, {
      origin: deviceOrigin(s.deviceA),
      workingOrderId: s.workingOrderId,
      nodeId: s.nodeId,
      provider: "fake",
      paymentRef,
      amount: decimal("10.00"),
      readerId,
    }),
  );
}

async function paymentReader(paymentRef: string) {
  const rows = await suite.db
    .select({ readerId: payments.readerId })
    .from(payments)
    .where(eq(payments.paymentRef, paymentRef));
  return rows;
}

describe("insertAttempting and the card reader", () => {
  it("records the reader it was given", async () => {
    const s = await seed();
    await hold(s.r1, s.deviceA);
    const ref = randomUUID();
    await attempting(s, s.r1, ref);
    expect(await paymentReader(ref)).toEqual([{ readerId: s.r1 }]);
  });

  it("refuses a reader another device holds, and one with another device's attempting payment, writing no row", async () => {
    const s = await seed();
    await hold(s.r1, s.deviceB);
    const heldRef = randomUUID();
    const notHeld = await captureError(() => attempting(s, s.r1, heldRef));
    expect(notHeld).toBeInstanceOf(AppError);
    expect((notHeld as AppError).code).toBe("reader.not_held");
    expect((notHeld as AppError).params).toEqual({ readerId: s.r1 });
    expect(await paymentReader(heldRef)).toEqual([]);

    await hold(s.r2, s.deviceA);
    await paymentOn(s, s.r2, s.deviceB, "attempting");
    const busyRef = randomUUID();
    const busy = await captureError(() => attempting(s, s.r2, busyRef));
    expect(busy).toBeInstanceOf(AppError);
    expect((busy as AppError).code).toBe("reader.payment_in_progress");
    expect((busy as AppError).params).toEqual({ readerId: s.r2 });
    expect(await paymentReader(busyRef)).toEqual([]);
  });

  it("the holder's own start is written, and a second start by the holder is not refused", async () => {
    const s = await seed();
    await hold(s.r1, s.deviceA);
    const first = randomUUID();
    const second = randomUUID();
    await attempting(s, s.r1, first);
    await attempting(s, s.r1, second);
    expect(await paymentReader(first)).toEqual([{ readerId: s.r1 }]);
    expect(await paymentReader(second)).toEqual([{ readerId: s.r1 }]);
  });
});

describe("readerPaymentInProgress", () => {
  it.each<[PaymentState, boolean]>([
    ["attempting", true],
    ["initiated", true],
    ["captured", false],
    ["failed", false],
    ["voided", false],
  ])("another device's %s payment makes the reader busy: %s", async (state, busy) => {
    const s = await seed();
    await paymentOn(s, s.r1, s.deviceB, state);
    expect(await inTx((tx) => readerPaymentInProgress(tx, s.r1, s.deviceA))).toBe(busy);
  });

  it("the starting device's own payment in progress does not make the reader busy for it", async () => {
    const s = await seed();
    await paymentOn(s, s.r1, s.deviceA, "attempting");
    expect(await inTx((tx) => readerPaymentInProgress(tx, s.r1, s.deviceA))).toBe(false);
    expect(await inTx((tx) => readerPaymentInProgress(tx, s.r1, s.deviceB))).toBe(true);
  });
});

describe("readerHeldBy", () => {
  it("names the holding device, and null for a reader nobody holds", async () => {
    const s = await seed();
    await hold(s.r1, s.deviceB);
    expect(await inTx((tx) => readerHeldBy(tx, s.r1))).toBe(s.deviceB);
    expect(await inTx((tx) => readerHeldBy(tx, s.r2))).toBeNull();
  });
});

describe("a profile's reader list", () => {
  it.each(["duplicate", "unknown", "deleted"] as const)(
    "refuses a %s reader without changing the profile list",
    async (kind) => {
      const s = await seed();
      if (kind === "deleted")
        await suite.db
          .update(cardReaders)
          .set({ deletedAt: "2026-11-01T00:00:00.000Z" })
          .where(eq(cardReaders.id, s.r2));
      const before = await suite.db
        .select()
        .from(deviceProfiles)
        .where(eq(deviceProfiles.id, s.profileId));
      const readerIds =
        kind === "duplicate" ? [s.r1, s.r1] : [s.r1, kind === "unknown" ? "missing" : s.r2];
      expect(
        await inTx((tx) =>
          setProfileReaderList(tx, s.profileId, { readerIds, defaultReaderId: null }),
        ),
      ).toEqual(
        kind === "duplicate"
          ? { ok: false, refusal: "duplicate" }
          : { ok: false, refusal: "unknown_reader", readerId: readerIds[1] },
      );
      expect(
        await suite.db.select().from(deviceProfiles).where(eq(deviceProfiles.id, s.profileId)),
      ).toEqual(before);
    },
  );

  it("checks the list in one read and reports the first unknown id in request order", async () => {
    const s = await seed();
    await inTx(async (tx) => {
      const reads = vi.spyOn(tx, "select");
      try {
        expect(
          await setProfileReaderList(tx, s.profileId, {
            readerIds: [s.r2, s.r1, "second", "first"],
            defaultReaderId: null,
          }),
        ).toEqual({ ok: false, refusal: "unknown_reader", readerId: "second" });
        expect(reads).toHaveBeenCalledTimes(1);
      } finally {
        reads.mockRestore();
      }
    });
  });

  it("stores the list in order with its default", async () => {
    const s = await seed();
    const result = await inTx((tx) =>
      setProfileReaderList(tx, s.profileId, { readerIds: [s.r2, s.r1], defaultReaderId: s.r1 }),
    );
    expect(result).toEqual({ ok: true });
    expect(
      (
        await suite.db.execute(
          sql`select card_readers from device_profiles where id = ${s.profileId}`,
        )
      ).rows,
    ).toEqual([{ card_readers: JSON.stringify({ ids: [s.r2, s.r1], defaultId: s.r1 }) }]);
    expect(await inTx((tx) => readProfileReaderList(tx, s.profileId))).toEqual({
      readerIds: [s.r2, s.r1],
      defaultReaderId: s.r1,
    });
  });

  it("refuses a default not in its list, storing nothing", async () => {
    const s = await seed();
    await inTx((tx) =>
      setProfileReaderList(tx, s.profileId, { readerIds: [s.r1], defaultReaderId: null }),
    );
    const result = await inTx((tx) =>
      setProfileReaderList(tx, s.profileId, { readerIds: [s.r2], defaultReaderId: s.r1 }),
    );
    expect(result).toEqual({ ok: false, refusal: "default_not_listed" });
    expect(await inTx((tx) => readProfileReaderList(tx, s.profileId))).toEqual({
      readerIds: [s.r1],
      defaultReaderId: null,
    });
  });
});

describe("appending a new reader to profiles", () => {
  async function rows(profileId: string) {
    const [row] = await suite.db
      .select({ list: deviceProfiles.cardReaders })
      .from(deviceProfiles)
      .where(eq(deviceProfiles.id, profileId));
    return (row!.list.ids ?? []).map((readerId, position) => ({
      readerId,
      position,
      isDefault: row!.list.defaultId === readerId,
    }));
  }

  it("appends at the end of an existing list, not as its default", async () => {
    const s = await seed();
    await inTx((tx) =>
      setProfileReaderList(tx, s.profileId, { readerIds: [s.r1, s.r2], defaultReaderId: s.r1 }),
    );
    await inTx((tx) => appendReaderToProfiles(tx, s.r3, [s.profileId]));
    expect(await rows(s.profileId)).toEqual([
      { readerId: s.r1, position: 0, isDefault: true },
      { readerId: s.r2, position: 1, isDefault: false },
      { readerId: s.r3, position: 2, isDefault: false },
    ]);
  });

  it("gives a profile with no list the reader at position 0, and appends to every profile named", async () => {
    const s = await seed();
    await inTx((tx) =>
      setProfileReaderList(tx, s.profileId, { readerIds: [s.r1], defaultReaderId: null }),
    );
    await inTx((tx) => appendReaderToProfiles(tx, s.r3, [s.profileId, s.otherProfileId]));
    expect(await rows(s.otherProfileId)).toEqual([
      { readerId: s.r3, position: 0, isDefault: false },
    ]);
    expect(await rows(s.profileId)).toEqual([
      { readerId: s.r1, position: 0, isDefault: false },
      { readerId: s.r3, position: 1, isDefault: false },
    ]);
  });

  it("leaves a profile already listing the reader unchanged", async () => {
    const s = await seed();
    await inTx((tx) =>
      setProfileReaderList(tx, s.profileId, { readerIds: [s.r3, s.r1], defaultReaderId: s.r3 }),
    );
    await inTx((tx) => appendReaderToProfiles(tx, s.r3, [s.profileId]));
    expect(await rows(s.profileId)).toEqual([
      { readerId: s.r3, position: 0, isDefault: true },
      { readerId: s.r1, position: 1, isDefault: false },
    ]);
  });

  it("names no profile and writes nothing", async () => {
    const s = await seed();
    await inTx((tx) => appendReaderToProfiles(tx, s.r3, []));
    expect(await rows(s.profileId)).toEqual([]);
  });

  it("leaves a device on Use default paying on the default it holds, acquiring nothing new", async () => {
    const s = await seed();
    await inTx((tx) =>
      setProfileReaderList(tx, s.profileId, { readerIds: [s.r1], defaultReaderId: s.r1 }),
    );
    await inTx((tx) => settleDeviceReader(tx, s.deviceA, { acquire: true }));
    expect(await holders(s.r1)).toEqual({ [s.r1]: s.deviceA });
    await inTx((tx) => appendReaderToProfiles(tx, s.r2, [s.profileId]));
    expect(await chosen(s.deviceA)).toBeNull();
    expect(await holders(s.r1, s.r2)).toEqual({ [s.r1]: s.deviceA });
    expect(await inTx((tx) => resolveDeviceReaderId(tx, s.deviceA))).toBe(s.r1);
  });
});

async function list(s: Seeded, readerIds: string[], defaultReaderId: string | null = null) {
  await inTx((tx) => setProfileReaderList(tx, s.profileId, { readerIds, defaultReaderId }));
}

describe("a device's card reader", () => {
  it("resolves an explicit choice it holds", async () => {
    const s = await seed();
    await list(s, [s.r1, s.r2], s.r1);
    const result = await inTx((tx) =>
      selectDeviceReader(tx, { deviceId: s.deviceA, selection: { id: s.r2 }, via: "list" }),
    );
    expect(result).toEqual({ ok: true, previousHolderDeviceId: null });
    expect(await inTx((tx) => resolveDeviceReaderId(tx, s.deviceA))).toBe(s.r2);
    expect(await holders(s.r1, s.r2)).toEqual({ [s.r2]: s.deviceA });
  });

  it("Use default resolves the profile default, and None when the profile has no default", async () => {
    const s = await seed();
    await list(s, [s.r1], s.r1);
    await inTx((tx) =>
      selectDeviceReader(tx, { deviceId: s.deviceA, selection: "default", via: "list" }),
    );
    expect(await inTx((tx) => resolveDeviceReaderId(tx, s.deviceA))).toBe(s.r1);
    await inTx((tx) =>
      selectDeviceReader(tx, { deviceId: s.deviceC, selection: "default", via: "list" }),
    );
    expect(await inTx((tx) => resolveDeviceReaderId(tx, s.deviceC))).toBeNull();
  });

  it("an unknown device resolves None and is refused as not permitted", async () => {
    const s = await seed();
    expect(await inTx((tx) => resolveDeviceReaderId(tx, randomUUID()))).toBeNull();
    expect(await inTx((tx) => readReaderRole(tx, randomUUID()))).toBeNull();
    expect(
      await inTx((tx) =>
        selectDeviceReader(tx, { deviceId: randomUUID(), selection: { id: s.r1 }, via: "list" }),
      ),
    ).toEqual({ ok: false, refusal: "not_permitted" });
  });

  it.each(["unlisted", "off", "unpaired"] as const)(
    "refuses a %s reader as not permitted, storing nothing",
    async (kind) => {
      const s = await seed();
      await list(s, [s.r1, s.off, s.unpaired]);
      const id = { unlisted: s.r2, off: s.off, unpaired: s.unpaired }[kind];
      const result = await inTx((tx) =>
        selectDeviceReader(tx, { deviceId: s.deviceA, selection: { id }, via: "scan" }),
      );
      expect(result).toEqual({ ok: false, refusal: "not_permitted" });
      expect(await chosen(s.deviceA)).toBeNull();
      expect(await holders(id)).toEqual({});
    },
  );

  it.each(["scan", "list", "manage"] as const)(
    "refuses a deleted reader as deleted by %s, storing nothing, though the device holds nothing and its profile lists nothing",
    async (via) => {
      const s = await seed();
      const [deleted] = await suite.db
        .insert(cardReaders)
        .values({
          provider: "sumup",
          providerRef: `deleted-${randomUUID()}`,
          name: "deleted",
          disabledAt: "2026-11-01T00:00:00.000Z",
          deletedAt: new Date().toISOString(),
        })
        .returning({ id: cardReaders.id });
      const id = deleted!.id;
      const result = await inTx((tx) =>
        selectDeviceReader(tx, { deviceId: s.deviceA, selection: { id }, via, takeOver: true }),
      );
      expect(result).toEqual({ ok: false, refusal: "deleted" });
      expect(await chosen(s.deviceA)).toBeNull();
      expect(await holders(id)).toEqual({});
    },
  );

  it.each(["scan", "list"] as const)(
    "refuses an unknown reader by %s as not permitted",
    async (via) => {
      const s = await seed();
      expect(
        await inTx((tx) =>
          selectDeviceReader(tx, {
            deviceId: s.deviceA,
            selection: { id: randomUUID() },
            via,
          }),
        ),
      ).toEqual({ ok: false, refusal: "not_permitted" });
    },
  );

  it("reads only the reader, device with profile and busy payments for an explicit pick", async () => {
    const s = await seed();
    await list(s, [s.r1, s.r2], s.r1);
    await inTx(async (tx) => {
      const reads = vi.spyOn(tx, "select");
      try {
        expect(
          await selectDeviceReader(tx, {
            deviceId: s.deviceA,
            selection: { id: s.r2 },
            via: "list",
          }),
        ).toEqual({ ok: true, previousHolderDeviceId: null });
        expect(reads.mock.calls.length).toBeLessThanOrEqual(3);
      } finally {
        reads.mockRestore();
      }
    });
    expect(await holders(s.r1, s.r2)).toEqual({ [s.r2]: s.deviceA });
  });

  it("a listed, active reader is accepted", async () => {
    const s = await seed();
    await list(s, [s.r1]);
    const result = await inTx((tx) =>
      selectDeviceReader(tx, { deviceId: s.deviceA, selection: { id: s.r1 }, via: "manage" }),
    );
    expect(result).toEqual({ ok: true, previousHolderDeviceId: null });
    expect(await chosen(s.deviceA)).toBe(s.r1);
  });

  it("a default held by another device resolves None and reports its holder, taking nothing", async () => {
    const s = await seed();
    await list(s, [s.r1], s.r1);
    await hold(s.r1, s.deviceB);
    await inTx((tx) =>
      selectDeviceReader(tx, { deviceId: s.deviceA, selection: "default", via: "list" }),
    );
    expect(await inTx((tx) => resolveDeviceReaderId(tx, s.deviceA))).toBeNull();
    expect(await inTx((tx) => readReaderRole(tx, s.deviceA))).toEqual({
      chosenId: null,
      chosenHolderDeviceId: null,
      defaultId: s.r1,
      defaultHolderDeviceId: s.deviceB,
      resolvedId: null,
    });
    expect(await holders(s.r1)).toEqual({ [s.r1]: s.deviceB });
  });

  it("an explicit reader choice this device does not hold resolves None", async () => {
    const s = await seed();
    await list(s, [s.r1]);
    await inTx((tx) =>
      tx.update(devices).set({ cardReaderId: s.r1 }).where(eq(devices.id, s.deviceA)),
    );
    await hold(s.r1, s.deviceB);
    expect(await inTx((tx) => resolveDeviceReaderId(tx, s.deviceA))).toBeNull();
    expect(await inTx((tx) => readReaderRole(tx, s.deviceA))).toMatchObject({
      chosenId: s.r1,
      chosenHolderDeviceId: s.deviceB,
      resolvedId: null,
    });
  });

  it("choosing Use default takes a free default", async () => {
    const s = await seed();
    await list(s, [s.r1], s.r1);
    await inTx((tx) =>
      selectDeviceReader(tx, { deviceId: s.deviceA, selection: "default", via: "list" }),
    );
    expect(await holders(s.r1)).toEqual({ [s.r1]: s.deviceA });
  });

  it("a free default another device has a payment in progress on is not taken", async () => {
    const s = await seed();
    await list(s, [s.r1], s.r1);
    await paymentOn(s, s.r1, s.deviceB, "attempting");
    await inTx((tx) => settleDeviceReader(tx, s.deviceA, { acquire: true }));
    expect(await holders(s.r1)).toEqual({});
  });

  it("assigns a newly saved default to the only active till following the profile", async () => {
    const s = await seed();
    await suite.db.update(devices).set({ active: false }).where(eq(devices.id, s.deviceB));
    const { deviceId } = await seedDevice(suite.db, { profileId: s.profileId });
    await list(s, [s.r3]);
    await inTx((tx) => selectDeviceReader(tx, { deviceId, selection: { id: s.r3 }, via: "list" }));

    await list(s, [s.r1, s.r3], s.r1);

    expect(await inTx((tx) => resolveDeviceReaderId(tx, s.deviceA))).toBe(s.r1);
    expect(await chosen(s.deviceA)).toBeNull();
    expect(await holders(s.r1, s.r3)).toEqual({ [s.r1]: s.deviceA, [s.r3]: deviceId });
  });

  it.each(["default", "item"] as const)(
    "gives the replacement default to the till that held the removed reader by %s",
    async (selection) => {
      const s = await seed();
      const oldHolder = s.deviceA > s.deviceB ? s.deviceA : s.deviceB;
      await list(s, [s.r1], s.r1);
      await inTx((tx) =>
        selectDeviceReader(tx, {
          deviceId: oldHolder,
          selection: selection === "default" ? "default" : { id: s.r1 },
          via: "list",
        }),
      );

      await list(s, [s.r2], s.r2);

      expect(await holders(s.r1, s.r2)).toEqual({ [s.r2]: oldHolder });
      expect(await chosen(oldHolder)).toBeNull();
    },
  );

  it.each(["held", "busy"] as const)(
    "does not acquire a replacement %s at another till",
    async (state) => {
      const s = await seed();
      await list(s, [s.r1], s.r1);
      await inTx((tx) => settleDeviceReader(tx, s.deviceB, { acquire: true }));
      if (state === "held") await hold(s.r2, s.deviceC);
      else await paymentOn(s, s.r2, s.deviceC, "attempting");

      await list(s, [s.r2], s.r2);

      expect(await holders(s.r1, s.r2)).toEqual(state === "held" ? { [s.r2]: s.deviceC } : {});
      expect(await inTx((tx) => resolveDeviceReaderId(tx, s.deviceB))).toBeNull();
    },
  );

  it("a shared profile with no previous holder leaves the default free to choose", async () => {
    const s = await seed();
    await list(s, [s.r1], s.r1);
    expect(await holders(s.r1)).toEqual({});
    expect(await inTx((tx) => resolveDeviceReaderId(tx, s.deviceA))).toBeNull();
  });

  it("a disabled reader stays chosen and held", async () => {
    const s = await seed();
    await list(s, [s.r1]);
    await inTx((tx) =>
      selectDeviceReader(tx, { deviceId: s.deviceA, selection: { id: s.r1 }, via: "list" }),
    );
    await inTx((tx) =>
      tx
        .update(cardReaders)
        .set({ disabledAt: "2026-11-01T00:00:00.000Z" })
        .where(eq(cardReaders.id, s.r1)),
    );
    await list(s, [s.r1, s.r2]);
    expect(await inTx((tx) => resolveDeviceReaderId(tx, s.deviceA))).toBe(s.r1);
    expect(await holders(s.r1)).toEqual({ [s.r1]: s.deviceA });
  });

  it("a list edit clears an explicit choice no longer listed, back to Use default, and releases its hold", async () => {
    const s = await seed();
    await list(s, [s.r1, s.r2]);
    await inTx((tx) =>
      selectDeviceReader(tx, { deviceId: s.deviceA, selection: { id: s.r1 }, via: "list" }),
    );
    await list(s, [s.r2]);
    expect(await chosen(s.deviceA)).toBeNull();
    expect(await holders(s.r1)).toEqual({});
  });

  it("a list edit keeps a choice still listed", async () => {
    const s = await seed();
    await list(s, [s.r1, s.r2]);
    await inTx((tx) =>
      selectDeviceReader(tx, { deviceId: s.deviceA, selection: { id: s.r1 }, via: "list" }),
    );
    await list(s, [s.r1]);
    expect(await chosen(s.deviceA)).toBe(s.r1);
    expect(await holders(s.r1)).toEqual({ [s.r1]: s.deviceA });
  });

  it("a list edit settles every device on the profile in four reads, releasing only what each no longer uses", async () => {
    const s = await seed();
    await list(s, [s.r1, s.r2], s.r2);
    await inTx((tx) =>
      selectDeviceReader(tx, { deviceId: s.deviceA, selection: { id: s.r1 }, via: "list" }),
    );
    await inTx((tx) => settleDeviceReader(tx, s.deviceB, { acquire: true }));
    expect(await holders(s.r1, s.r2)).toEqual({ [s.r1]: s.deviceA, [s.r2]: s.deviceB });
    await suite.db
      .update(deviceProfiles)
      .set({ cardReaders: { ids: [s.r2], defaultId: s.r2 } })
      .where(eq(deviceProfiles.id, s.profileId));

    const reads = await inTx(async (tx) => {
      const selects = vi.spyOn(tx, "select");
      try {
        await settleProfileReaderDevices(tx, s.profileId);
        return selects.mock.calls.length;
      } finally {
        selects.mockRestore();
      }
    });

    expect(reads).toBe(4);
    expect(await chosen(s.deviceA)).toBeNull();
    expect(await holders(s.r1, s.r2)).toEqual({ [s.r2]: s.deviceB });
  });

  it("settling a profile with an empty list clears every device's choice and hold", async () => {
    const s = await seed();
    await list(s, [s.r1], s.r1);
    await inTx((tx) =>
      selectDeviceReader(tx, { deviceId: s.deviceA, selection: { id: s.r1 }, via: "list" }),
    );
    await inTx((tx) =>
      setProfileReaderList(tx, s.profileId, { readerIds: [], defaultReaderId: null }),
    );
    await inTx((tx) => settleProfileReaderDevices(tx, s.profileId));
    expect(await chosen(s.deviceA)).toBeNull();
    expect(await holders(s.r1)).toEqual({});
  });

  it("after a move to another profile, clears a choice that profile does not list, keeping a listed one disabled or not", async () => {
    const s = await seed();
    await list(s, [s.r1, s.r2]);
    await inTx((tx) =>
      selectDeviceReader(tx, { deviceId: s.deviceA, selection: { id: s.r1 }, via: "list" }),
    );
    await inTx((tx) =>
      selectDeviceReader(tx, { deviceId: s.deviceB, selection: { id: s.r2 }, via: "list" }),
    );
    await inTx((tx) =>
      setProfileReaderList(tx, s.otherProfileId, { readerIds: [s.r1], defaultReaderId: null }),
    );
    await inTx((tx) =>
      tx
        .update(cardReaders)
        .set({ disabledAt: "2026-11-01T00:00:00.000Z" })
        .where(eq(cardReaders.id, s.r1)),
    );
    await suite.db
      .update(devices)
      .set({ deviceProfileId: s.otherProfileId })
      .where(inArray(devices.id, [s.deviceA, s.deviceB]));
    await inTx((tx) => clearUnlistedReaderChoice(tx, s.deviceA));
    await inTx((tx) => clearUnlistedReaderChoice(tx, s.deviceB));
    expect(await chosen(s.deviceA)).toBe(s.r1);
    expect(await chosen(s.deviceB)).toBeNull();
  });

  it("clearing an unknown device's unlisted choice changes nothing", async () => {
    const s = await seed();
    await list(s, [s.r1]);
    await inTx((tx) =>
      selectDeviceReader(tx, { deviceId: s.deviceA, selection: { id: s.r1 }, via: "list" }),
    );
    await inTx((tx) => clearUnlistedReaderChoice(tx, randomUUID()));
    expect(await chosen(s.deviceA)).toBe(s.r1);
  });

  it("a profile with no readers clears the device's choice", async () => {
    const s = await seed();
    await inTx((tx) =>
      tx.update(devices).set({ cardReaderId: s.r1 }).where(eq(devices.id, s.deviceC)),
    );
    await inTx((tx) => clearUnlistedReaderChoice(tx, s.deviceC));
    expect(await chosen(s.deviceC)).toBeNull();
  });

  it("a profile with no readers leaves the row of a device with no reader chosen unwritten", async () => {
    const s = await seed();
    expect(await chosen(s.deviceC)).toBeNull();
    suite.db.run(sql`create table probe_device_updates (id text)`);
    try {
      suite.db.run(
        sql`create trigger probe_device_updated after update on devices
          begin insert into probe_device_updates values (new.id); end`,
      );
      try {
        await inTx((tx) => clearUnlistedReaderChoice(tx, s.deviceC));
        const [row] = suite.db.all<{ n: number }>(
          sql`select count(*) as n from probe_device_updates where id = ${s.deviceC}`,
        );
        expect(row!.n).toBe(0);
      } finally {
        suite.db.run(sql`drop trigger probe_device_updated`);
      }
    } finally {
      suite.db.run(sql`drop table probe_device_updates`);
    }
    expect(await chosen(s.deviceC)).toBeNull();
  });

  it("the reader clear for a profile names an unlisted choice only, writing nothing", async () => {
    const s = await seed();
    await list(s, [s.r1]);
    await inTx((tx) =>
      tx.update(devices).set({ cardReaderId: s.r2 }).where(eq(devices.id, s.deviceA)),
    );
    expect(await inTx((tx) => readerChoiceClearedOnProfile(tx, s.r2, s.profileId))).toEqual({
      cardReaderId: null,
    });
    expect(await inTx((tx) => readerChoiceClearedOnProfile(tx, s.r1, s.profileId))).toEqual({});
    expect(await inTx((tx) => readerChoiceClearedOnProfile(tx, null, s.profileId))).toEqual({});
    expect(await chosen(s.deviceA)).toBe(s.r2);
  });

  it("choosing another reader lets go of the one it held", async () => {
    const s = await seed();
    await list(s, [s.r1, s.r2]);
    await inTx((tx) =>
      selectDeviceReader(tx, { deviceId: s.deviceA, selection: { id: s.r1 }, via: "list" }),
    );
    await inTx((tx) =>
      selectDeviceReader(tx, { deviceId: s.deviceA, selection: { id: s.r2 }, via: "list" }),
    );
    expect(await holders(s.r1, s.r2)).toEqual({ [s.r2]: s.deviceA });
  });

  it("release lets go of every hold and keeps the explicit choice", async () => {
    const s = await seed();
    await list(s, [s.r1, s.r2], s.r2);
    await inTx((tx) =>
      selectDeviceReader(tx, { deviceId: s.deviceA, selection: { id: s.r1 }, via: "list" }),
    );
    await hold(s.r3, s.deviceA);
    await inTx((tx) => releaseDeviceReader(tx, s.deviceA));
    expect(await chosen(s.deviceA)).toBe(s.r1);
    expect(await holders(s.r1, s.r2, s.r3)).toEqual({});
  });

  describe("a kept choice after release", () => {
    async function released() {
      const s = await seed();
      await list(s, [s.r1, s.r2], s.r2);
      await inTx((tx) =>
        selectDeviceReader(tx, { deviceId: s.deviceA, selection: { id: s.r1 }, via: "list" }),
      );
      await inTx((tx) => releaseDeviceReader(tx, s.deviceA));
      return s;
    }

    it("is taken again by a settle that acquires, when nobody holds it", async () => {
      const s = await released();
      await inTx((tx) => settleDeviceReader(tx, s.deviceA, { acquire: true }));
      expect(await chosen(s.deviceA)).toBe(s.r1);
      expect(await holders(s.r1)).toEqual({ [s.r1]: s.deviceA });
      expect(await inTx((tx) => resolveDeviceReaderId(tx, s.deviceA))).toBe(s.r1);
    });

    it("is cleared back to Use default by a settle that acquires, when another device holds it", async () => {
      const s = await released();
      await inTx((tx) =>
        selectDeviceReader(tx, { deviceId: s.deviceB, selection: { id: s.r1 }, via: "scan" }),
      );
      await inTx((tx) => settleDeviceReader(tx, s.deviceA, { acquire: true }));
      expect(await chosen(s.deviceA)).toBeNull();
      expect(await holders(s.r1, s.r2)).toEqual({ [s.r1]: s.deviceB, [s.r2]: s.deviceA });
      expect(await inTx((tx) => resolveDeviceReaderId(tx, s.deviceA))).toBe(s.r2);
    });

    it.each<PaymentState>(["attempting", "initiated"])(
      "is cleared back to Use default by a settle that acquires, when nobody holds it but another device has a payment %s on it",
      async (state) => {
        const s = await released();
        await paymentOn(s, s.r1, s.deviceB, state);
        await inTx((tx) => settleDeviceReader(tx, s.deviceA, { acquire: true }));
        expect(await chosen(s.deviceA)).toBeNull();
        expect(await holders(s.r1, s.r2)).toEqual({ [s.r2]: s.deviceA });
        expect(await inTx((tx) => resolveDeviceReaderId(tx, s.deviceA))).toBe(s.r2);
      },
    );

    it("takes neither the released choice nor its default while both have payments elsewhere", async () => {
      const s = await released();
      await paymentOn(s, s.r1, s.deviceB, "attempting");
      await paymentOn(s, s.r2, s.deviceB, "initiated");
      await inTx((tx) => settleDeviceReader(tx, s.deviceA, { acquire: true }));
      expect(await chosen(s.deviceA)).toBeNull();
      expect(await holders(s.r1, s.r2)).toEqual({});
    });

    it("is neither taken nor cleared by a settle that acquires nothing", async () => {
      const s = await released();
      await inTx((tx) => settleDeviceReader(tx, s.deviceA, { acquire: false }));
      expect(await chosen(s.deviceA)).toBe(s.r1);
      expect(await holders(s.r1)).toEqual({});
    });
  });
});

describe("selecting a reader another device holds", () => {
  async function heldByB() {
    const s = await seed();
    await list(s, [s.r1, s.r2], s.r2);
    await inTx((tx) =>
      selectDeviceReader(tx, { deviceId: s.deviceB, selection: { id: s.r1 }, via: "list" }),
    );
    return s;
  }

  it.each([
    ["list", undefined],
    ["list", false],
    ["manage", true],
  ] as const)(
    "via %s with takeOver %s is refused as held, naming the holder",
    async (via, takeOver) => {
      const s = await heldByB();
      const result = await inTx((tx) =>
        selectDeviceReader(tx, {
          deviceId: s.deviceA,
          selection: { id: s.r1 },
          via,
          ...(takeOver === undefined ? {} : { takeOver }),
        }),
      );
      expect(result).toEqual({ ok: false, refusal: "held", holderDeviceId: s.deviceB });
      expect(await chosen(s.deviceA)).toBeNull();
      expect(await chosen(s.deviceB)).toBe(s.r1);
      expect(await holders(s.r1)).toEqual({ [s.r1]: s.deviceB });
    },
  );

  it.each([
    ["scan", undefined],
    ["list", true],
  ] as const)(
    "via %s with takeOver %s takes it over, clearing the previous holder's choice, which acquires nothing",
    async (via, takeOver) => {
      const s = await heldByB();
      const result = await inTx((tx) =>
        selectDeviceReader(tx, {
          deviceId: s.deviceA,
          selection: { id: s.r1 },
          via,
          ...(takeOver === undefined ? {} : { takeOver }),
        }),
      );
      expect(result).toEqual({ ok: true, previousHolderDeviceId: s.deviceB });
      expect(await chosen(s.deviceA)).toBe(s.r1);
      expect(await chosen(s.deviceB)).toBeNull();
      expect(await holders(s.r1, s.r2)).toEqual({ [s.r1]: s.deviceA });
      expect(await inTx((tx) => resolveDeviceReaderId(tx, s.deviceB))).toBeNull();
    },
  );

  it("a reader with another device's payment in progress is refused busy before asking to take it over", async () => {
    const s = await heldByB();
    await paymentOn(s, s.r1, s.deviceB, "attempting");
    for (const via of ["list", "scan"] as const) {
      const result = await inTx((tx) =>
        selectDeviceReader(tx, { deviceId: s.deviceA, selection: { id: s.r1 }, via }),
      );
      expect(result).toEqual({ ok: false, refusal: "busy" });
    }
    expect(await holders(s.r1)).toEqual({ [s.r1]: s.deviceB });
  });
});

const readerEquipmentFor = async (tx: Transaction, ids: string[]) => {
  const rows = await tx
    .select({
      id: devices.id,
      profileId: devices.deviceProfileId,
      cardReaderId: devices.cardReaderId,
      cardReaders: deviceProfiles.cardReaders,
    })
    .from(devices)
    .innerJoin(deviceProfiles, eq(deviceProfiles.id, devices.deviceProfileId))
    .where(inArray(devices.id, ids));
  return readReaderEquipment(tx, rows, { lists: true });
};

describe("the card readers that profiles list", () => {
  it("lists none for a profile whose list was never saved", async () => {
    const s = await seed();
    await inTx((tx) =>
      setProfileReaderList(tx, s.profileId, { readerIds: [s.r1], defaultReaderId: null }),
    );
    const { listed } = await inTx((tx) => readerEquipmentFor(tx, [s.deviceA, s.deviceC]));
    expect(listed).toEqual([{ profileId: s.profileId, id: s.r1, isDefault: false }]);
  });
});

describe("reader automatic-slip equipment projection", () => {
  it("reports false on a newly registered reader", async () => {
    const s = await seed();
    await inTx((tx) =>
      setProfileReaderList(tx, s.profileId, { readerIds: [s.r1], defaultReaderId: s.r1 }),
    );
    const equipment = await inTx((tx) => readerEquipmentFor(tx, [s.deviceA]));
    expect(equipment.readers.get(s.r1)).toHaveProperty("printsOwnSlipAutomatically", false);
  });
});
