export const EQUIPMENT_CAPABILITIES = {
  receipt: "print-receipt",
  payment_slip: "print-receipt",
  cash_drawer: "open-cash-drawer",
  invoice: "print-receipt",
  card_terminal: "integrated-card-payment",
} as const;

/** How a device asked for an item: a scanned label, a pick from its list, or a manager's edit. */
export type EquipmentVia = "scan" | "list" | "manage";

/**
 * Whether a choice may take an item another device holds: a scan may, a list pick only once the
 * person confirms the takeover, and a manager never.
 */
export function mayTakeOver(via: EquipmentVia, takeOver: boolean | undefined): boolean {
  return via === "scan" || (via === "list" && takeOver === true);
}

export type EquipmentRoleState = {
  chosenId: string | null;
  chosenHolderDeviceId: string | null;
  defaultId: string | null;
  defaultHolderDeviceId: string | null;
  resolvedId: string | null;
};

export function equipmentRole(
  deviceId: string,
  chosenId: string | null,
  defaultId: string | null,
  holder: (id: string) => string | null,
  exclusive: (id: string) => boolean,
): EquipmentRoleState {
  const chosenHolderDeviceId = chosenId === null ? null : holder(chosenId);
  const defaultHolderDeviceId = defaultId === null ? null : holder(defaultId);
  const id = chosenId ?? defaultId;
  const owner = chosenId === null ? defaultHolderDeviceId : chosenHolderDeviceId;
  return {
    chosenId,
    chosenHolderDeviceId,
    defaultId,
    defaultHolderDeviceId,
    resolvedId: id !== null && exclusive(id) && owner !== deviceId ? null : id,
  };
}

export function checkEquipmentPick(
  input: { deviceId: string; via: EquipmentVia; takeOver?: boolean },
  listed: boolean,
  available: { holderDeviceId: string | null } | undefined,
) {
  if (!listed || available === undefined) return { ok: false, refusal: "not_permitted" } as const;
  const { holderDeviceId } = available;
  if (holderDeviceId === null || holderDeviceId === input.deviceId)
    return { ok: true, previousHolderDeviceId: null } as const;
  if (!mayTakeOver(input.via, input.takeOver))
    return { ok: false, refusal: "held", holderDeviceId } as const;
  return { ok: true, previousHolderDeviceId: holderDeviceId } as const;
}

/** Release holds outside the union of all roles' kept IDs. A device losing a takeover acquires nothing. */
export function equipmentChanges(
  deviceId: string,
  role: EquipmentRoleState,
  acquire: boolean,
  exclusive: (id: string) => boolean,
  mayTake: (id: string) => boolean = () => true,
) {
  const { chosenId, chosenHolderDeviceId, defaultId, defaultHolderDeviceId } = role;
  const clear =
    acquire &&
    chosenId !== null &&
    (chosenHolderDeviceId === null ? !mayTake(chosenId) : chosenHolderDeviceId !== deviceId);
  const inherited = clear || chosenId === null;
  const keep = inherited ? defaultId : chosenId;
  const holder = inherited ? defaultHolderDeviceId : chosenHolderDeviceId;
  const take =
    acquire && keep !== null && holder === null && exclusive(keep) && mayTake(keep) ? keep : null;
  return { clear, keep, take };
}
