import { and, desc, eq, inArray, isNull, ne, notInArray, or, sql } from "drizzle-orm";
import { deviceProfiles, devices } from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { equipmentRole, equipmentChanges, checkEquipmentPick } from "@waitron/shared";
import type { EquipmentRoleState, EquipmentVia } from "@waitron/shared";
import { IN_PROGRESS_PAYMENT_STATES } from "./provider.js";
import { cardReaders } from "./schema/card-readers.js";
import { payments } from "./schema/payments.js";

export type ProfileReaderList = { readerIds: string[]; defaultReaderId: string | null };
export type ReaderRoleState = EquipmentRoleState;
export type SelectDeviceReaderInput = {
  deviceId: string;
  selection: "default" | { id: string };
  via: EquipmentVia;
  takeOver?: boolean;
};
export type SelectDeviceReaderResult =
  | { ok: true; previousHolderDeviceId: string | null }
  | { ok: false; refusal: "not_permitted" }
  | { ok: false; refusal: "deleted" }
  | { ok: false; refusal: "busy" }
  | { ok: false; refusal: "held"; holderDeviceId: string };

export async function readProfileReaderList(
  tx: Transaction,
  profileId: string,
): Promise<ProfileReaderList> {
  const [row] = await tx
    .select({ list: deviceProfiles.cardReaders })
    .from(deviceProfiles)
    .where(eq(deviceProfiles.id, profileId));
  return { readerIds: row?.list.ids ?? [], defaultReaderId: row?.list.defaultId ?? null };
}

export async function setProfileReaderList(
  tx: Transaction,
  profileId: string,
  list: ProfileReaderList,
): Promise<
  | { ok: true }
  | { ok: false; refusal: "duplicate" | "default_not_listed" }
  | { ok: false; refusal: "unknown_reader"; readerId: string }
> {
  if (new Set(list.readerIds).size !== list.readerIds.length)
    return { ok: false, refusal: "duplicate" };
  if (list.readerIds.length > 0) {
    const rows = await tx
      .select({ id: cardReaders.id })
      .from(cardReaders)
      .where(
        and(
          isNull(cardReaders.deletedAt),
          sql`${cardReaders.id} in (select value from json_each(${JSON.stringify(list.readerIds)}))`,
        ),
      );
    const known = new Set(rows.map((row) => row.id));
    const readerId = list.readerIds.find((id) => !known.has(id));
    if (readerId !== undefined) return { ok: false, refusal: "unknown_reader", readerId };
  }
  if (list.defaultReaderId !== null && !list.readerIds.includes(list.defaultReaderId))
    return { ok: false, refusal: "default_not_listed" };
  const oldDefault =
    list.defaultReaderId === null
      ? null
      : (await readProfileReaderList(tx, profileId)).defaultReaderId;
  // Settling the profile releases the old hold and clears choices removed from the list.
  const oldHolder = oldDefault === null ? null : await readerHeldBy(tx, oldDefault);
  await tx
    .update(deviceProfiles)
    .set({ cardReaders: { ids: list.readerIds, defaultId: list.defaultReaderId } })
    .where(eq(deviceProfiles.id, profileId));
  await settleProfileReaderDevices(tx, profileId);
  if (list.defaultReaderId !== null) {
    const [first, second] = await tx
      .select({ id: devices.id })
      .from(devices)
      .where(
        and(
          eq(devices.deviceProfileId, profileId),
          eq(devices.active, true),
          isNull(devices.cardReaderId),
        ),
      )
      .orderBy(oldHolder === null ? devices.id : desc(eq(devices.id, oldHolder)))
      .limit(2);
    if (first !== undefined && (first.id === oldHolder || second === undefined))
      await settleDeviceReader(tx, first.id, { acquire: true });
  }
  return { ok: true };
}

export async function appendReaderToProfiles(
  tx: Transaction,
  readerId: string,
  profileIds: readonly string[],
): Promise<void> {
  if (profileIds.length === 0) return;
  const profiles = await tx
    .select({ id: deviceProfiles.id, list: deviceProfiles.cardReaders })
    .from(deviceProfiles)
    .where(inArray(deviceProfiles.id, [...profileIds]));
  for (const profile of profiles) {
    const ids = profile.list.ids ?? [];
    if (ids.includes(readerId)) continue;
    await tx
      .update(deviceProfiles)
      .set({ cardReaders: { ids: [...ids, readerId], defaultId: profile.list.defaultId ?? null } })
      .where(eq(deviceProfiles.id, profile.id));
  }
}

export async function readerHeldBy(tx: Transaction, readerId: string): Promise<string | null> {
  const [row] = await tx
    .select({ deviceId: cardReaders.heldByDeviceId })
    .from(cardReaders)
    .where(eq(cardReaders.id, readerId));
  return row?.deviceId ?? null;
}

export async function readerPaymentInProgress(
  tx: Transaction,
  readerId: string,
  deviceId: string,
): Promise<boolean> {
  const [row] = await tx
    .select({ id: payments.id })
    .from(payments)
    .where(
      and(
        eq(payments.readerId, readerId),
        inArray(payments.state, IN_PROGRESS_PAYMENT_STATES),
        or(isNull(payments.deviceId), ne(payments.deviceId, deviceId)),
      ),
    )
    .limit(1);
  return row !== undefined;
}

export async function readReaderRole(
  tx: Transaction,
  deviceId: string,
): Promise<ReaderRoleState | null> {
  const rows = await tx
    .select({
      id: devices.id,
      profileId: devices.deviceProfileId,
      cardReaderId: devices.cardReaderId,
      cardReaders: deviceProfiles.cardReaders,
    })
    .from(devices)
    .innerJoin(deviceProfiles, eq(deviceProfiles.id, devices.deviceProfileId))
    .where(eq(devices.id, deviceId));
  return (await readReaderEquipment(tx, rows, { lists: false })).roles.get(deviceId) ?? null;
}

export type ReaderInfo = {
  id: string;
  name: string;
  provider: string;
  active: boolean;
  unpairedAt: string | null;
  printsOwnSlipAutomatically: boolean;
  holderDeviceId: string | null;
};
export type ListedReader = { profileId: string; id: string; isDefault: boolean };
export type ReaderEquipment = {
  roles: Map<string, ReaderRoleState>;
  readers: Map<string, ReaderInfo>;
  listed: ListedReader[];
};

export async function readReaderEquipment(
  tx: Transaction,
  deviceRows: readonly {
    id: string;
    profileId: string;
    cardReaderId: string | null;
    cardReaders: typeof deviceProfiles.$inferSelect.cardReaders;
  }[],
  { lists: withLists }: { lists: boolean },
): Promise<ReaderEquipment> {
  const profiles = new Map(deviceRows.map((d) => [d.profileId, d.cardReaders]));
  const listed = [...profiles].flatMap(([profileId, list]) =>
    (withLists ? (list.ids ?? []) : list.defaultId ? [list.defaultId] : []).map((id) => ({
      profileId,
      id,
      isDefault: id === list.defaultId,
    })),
  );
  const readerIds = [
    ...new Set([
      ...deviceRows.flatMap((d) => (d.cardReaderId === null ? [] : [d.cardReaderId])),
      ...listed.map((r) => r.id),
    ]),
  ];
  const rows =
    readerIds.length === 0
      ? []
      : await tx
          .select({
            id: cardReaders.id,
            name: cardReaders.name,
            provider: cardReaders.provider,
            active: sql<boolean>`${cardReaders.disabledAt} is null`.mapWith(Boolean),
            unpairedAt: cardReaders.unpairedAt,
            printsOwnSlipAutomatically: cardReaders.printsOwnSlipAutomatically,
            holderDeviceId: cardReaders.heldByDeviceId,
          })
          .from(cardReaders)
          .where(inArray(cardReaders.id, readerIds));
  const readers = new Map(rows.map((r) => [r.id, r]));
  const roles = new Map(
    deviceRows.map(
      (d) =>
        [
          d.id,
          equipmentRole(
            d.id,
            d.cardReaderId,
            d.cardReaders.defaultId ?? null,
            (id) => readers.get(id)?.holderDeviceId ?? null,
            () => true,
          ),
        ] as const,
    ),
  );
  return { roles, readers, listed: withLists ? listed : [] };
}

export async function resolveDeviceReaderId(
  tx: Transaction,
  deviceId: string,
): Promise<string | null> {
  return (await readReaderRole(tx, deviceId))?.resolvedId ?? null;
}

export async function selectDeviceReader(
  tx: Transaction,
  input: SelectDeviceReaderInput,
): Promise<SelectDeviceReaderResult> {
  const { deviceId, selection } = input;
  const [device] = await tx
    .select({ list: deviceProfiles.cardReaders })
    .from(devices)
    .innerJoin(deviceProfiles, eq(deviceProfiles.id, devices.deviceProfileId))
    .where(eq(devices.id, deviceId));
  let previousHolderDeviceId: string | null = null;
  if (selection === "default") {
    if (!device) return { ok: false, refusal: "not_permitted" };
    await tx.update(devices).set({ cardReaderId: null }).where(eq(devices.id, deviceId));
    await settleDeviceReader(tx, deviceId, { acquire: true });
  } else {
    const [reader] = await tx
      .select({
        id: cardReaders.id,
        deletedAt: cardReaders.deletedAt,
        disabledAt: cardReaders.disabledAt,
        unpairedAt: cardReaders.unpairedAt,
        holderDeviceId: cardReaders.heldByDeviceId,
      })
      .from(cardReaders)
      .where(eq(cardReaders.id, selection.id));
    if (reader?.deletedAt != null || (!reader && input.via === "manage"))
      return { ok: false, refusal: "deleted" };
    const listed = device?.list.ids?.includes(selection.id) ?? false;
    const available =
      reader?.disabledAt === null && reader.unpairedAt === null ? reader : undefined;
    // Refuse busy before asking staff to confirm a takeover that would then be refused.
    if (listed && available && (await readerPaymentInProgress(tx, selection.id, deviceId)))
      return { ok: false, refusal: "busy" };
    const check = checkEquipmentPick(input, listed, available);
    if (!check.ok) return check;
    previousHolderDeviceId = check.previousHolderDeviceId;
    await tx
      .update(cardReaders)
      .set({ heldByDeviceId: deviceId })
      .where(eq(cardReaders.id, selection.id));
    if (previousHolderDeviceId !== null) {
      await tx
        .update(devices)
        .set({ cardReaderId: null })
        .where(and(eq(devices.id, previousHolderDeviceId), eq(devices.cardReaderId, selection.id)));
      await settleDeviceReader(tx, previousHolderDeviceId, { acquire: false });
    }
    await tx.update(devices).set({ cardReaderId: selection.id }).where(eq(devices.id, deviceId));
    await releaseOtherReaders(tx, deviceId, selection.id);
  }
  return { ok: true, previousHolderDeviceId };
}

export async function settleDeviceReader(
  tx: Transaction,
  deviceId: string,
  options: { acquire: boolean },
): Promise<void> {
  const state = await readReaderRole(tx, deviceId);
  if (state === null) return;
  const busy = new Set<string>();
  if (options.acquire) {
    for (const [id, holder] of [
      [state.chosenId, state.chosenHolderDeviceId],
      [state.defaultId, state.defaultHolderDeviceId],
    ] as const) {
      if (id !== null && holder === null && (await readerPaymentInProgress(tx, id, deviceId)))
        busy.add(id);
    }
  }
  const {
    clear,
    keep: used,
    take,
  } = equipmentChanges(
    deviceId,
    state,
    options.acquire,
    () => true,
    (id) => !busy.has(id),
  );
  if (clear) await tx.update(devices).set({ cardReaderId: null }).where(eq(devices.id, deviceId));
  if (take !== null) {
    await tx
      .update(cardReaders)
      .set({ heldByDeviceId: deviceId })
      .where(and(eq(cardReaders.id, take), isNull(cardReaders.heldByDeviceId)));
  }
  await releaseOtherReaders(tx, deviceId, used);
}

async function releaseOtherReaders(tx: Transaction, deviceId: string, used: string | null) {
  await tx
    .update(cardReaders)
    .set({ heldByDeviceId: null })
    .where(
      used === null
        ? eq(cardReaders.heldByDeviceId, deviceId)
        : and(eq(cardReaders.heldByDeviceId, deviceId), ne(cardReaders.id, used)),
    );
}

export async function releaseDeviceReader(tx: Transaction, deviceId: string): Promise<void> {
  await releaseOtherReaders(tx, deviceId, null);
}

/**
 * The reader column a device choosing `cardReaderId` would put back on Use default on
 * `profileId`, writing nothing: its choice, when that profile does not list it.
 */
export async function readerChoiceClearedOnProfile(
  tx: Transaction,
  cardReaderId: string | null,
  profileId: string,
): Promise<{ cardReaderId?: null }> {
  if (cardReaderId === null) return {};
  const { readerIds } = await readProfileReaderList(tx, profileId);
  return readerIds.includes(cardReaderId) ? {} : { cardReaderId: null };
}

export async function clearUnlistedReaderChoice(tx: Transaction, deviceId: string): Promise<void> {
  const [device] = await tx
    .select({ profileId: devices.deviceProfileId, cardReaderId: devices.cardReaderId })
    .from(devices)
    .where(eq(devices.id, deviceId));
  if (device === undefined) return;
  const cleared = await readerChoiceClearedOnProfile(tx, device.cardReaderId, device.profileId);
  if (Object.keys(cleared).length > 0) {
    await tx.update(devices).set(cleared).where(eq(devices.id, deviceId));
  }
}

export async function settleProfileReaderDevices(
  tx: Transaction,
  profileId: string,
): Promise<void> {
  const onProfile = await tx
    .select({ id: devices.id })
    .from(devices)
    .where(eq(devices.deviceProfileId, profileId));
  if (onProfile.length === 0) return;
  const ids = onProfile.map((d) => d.id);
  const list = await readProfileReaderList(tx, profileId);
  await tx
    .update(devices)
    .set({ cardReaderId: null })
    .where(
      list.readerIds.length === 0
        ? inArray(devices.id, ids)
        : and(inArray(devices.id, ids), notInArray(devices.cardReaderId, list.readerIds)),
    );
  const choices = await tx
    .select({ deviceId: devices.id, readerId: devices.cardReaderId })
    .from(devices)
    .where(inArray(devices.id, ids));
  const choiceOf = new Map(choices.map((d) => [d.deviceId, d.readerId]));
  const held = await tx
    .select({ readerId: cardReaders.id, deviceId: cardReaders.heldByDeviceId })
    .from(cardReaders)
    .where(inArray(cardReaders.heldByDeviceId, ids));
  const release = held
    .filter((r) => r.readerId !== (choiceOf.get(r.deviceId!) ?? list.defaultReaderId))
    .map((r) => r.readerId);
  if (release.length > 0)
    await tx
      .update(cardReaders)
      .set({ heldByDeviceId: null })
      .where(inArray(cardReaders.id, release));
}
