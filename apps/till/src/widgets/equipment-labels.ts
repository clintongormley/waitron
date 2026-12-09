import { currentLocale, fill, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import { type ComboboxOption, type PrinterState, printerDetail } from "@waitron/ui";
import type {
  DeviceEquipment,
  EquipmentRole,
  EquipmentChange,
  EquipmentItem,
  RoleEquipment,
} from "../api/device-session-api.js";
import { printerRolesSet } from "../state/pay-equipment.js";

function optionLabel(item: EquipmentItem): string {
  if (item.busy) return fill(t("equipment.option_busy"), { item: item.name });
  if (item.heldBy !== null)
    return fill(t("equipment.option_held"), { item: item.name, device: item.heldBy.deviceName });
  if (!item.available) return fill(t("equipment.switched_off"), { item: item.name });
  return item.name;
}

/** A printer's paper and, switched off outranking held, its state. */
function printerTrailing(item: EquipmentItem | null | undefined): string {
  let state: PrinterState | undefined;
  if (item && !item.available) state = "switched_off";
  else if (item?.heldBy) state = "busy";
  return printerDetail(currentLocale(), { paper: item?.kind, state });
}

function printerChoiceOption(item: EquipmentItem): ComboboxOption {
  const trailing = printerTrailing(item);
  return { value: item.id, label: item.name, ...(trailing ? { trailing } : {}) };
}

/** A piece of equipment's row in its role's list. */
export function equipmentOption(role: EquipmentRole, item: EquipmentItem): ComboboxOption {
  return role === "card_terminal"
    ? { value: item.id, label: optionLabel(item) }
    : printerChoiceOption(item);
}

/** "None" for a role; some languages give printers and other equipment different words. */
/** The choice a role holds that its list no longer offers, drawn as the list would draw it. */
export function savedChoiceOption(
  role: RoleEquipment | undefined,
  shown: { id: string; name: string },
): ComboboxOption {
  const item = [role?.chosen, role?.default].find((each) => each?.id === shown.id);
  const printer =
    item && role && role.role !== "card_terminal" ? equipmentOption(role.role, item) : null;
  return { value: shown.id, label: shown.name, ...printer, fixed: true };
}

export function noneFor(role: EquipmentRole): string {
  const printer = role === "receipt" || role === "payment_slip" || role === "invoice";
  return t(printer ? "equipment.none_printer" : "equipment.none");
}

/** The printer Inherit names; the resolved printer carries no paper, so it is found by id. */
function followed(equipment: RoleEquipment): EquipmentItem | null | undefined {
  if (equipment.selection !== "default") return equipment.default;
  const id = equipment.resolved?.id;
  return [equipment.default, ...equipment.choices].find((item) => item?.id === id);
}

export function inheritEquipmentOption(equipment: RoleEquipment): ComboboxOption {
  const item = equipment.default;
  // An unclaimed reader still names the reader staff can claim through Inherit.
  const name =
    equipment.selection === "default" && equipment.role !== "card_terminal"
      ? equipment.resolved?.name
      : item?.heldBy
        ? undefined
        : item?.name;
  const valueLabel = name ?? noneFor(equipment.role);
  const trailing =
    name === undefined || equipment.role === "card_terminal"
      ? ""
      : printerTrailing(followed(equipment));
  return {
    value: "",
    inherited: true,
    label: fill(t("inherit.value"), { value: valueLabel }),
    valueLabel,
    ...(trailing ? { trailing } : {}),
  };
}

export function pickedUpMessage(
  change: EquipmentChange,
  stored: DeviceEquipment,
  item: string,
  noRole: StringKey = "equipment.no_printer_role",
): string {
  const printer = "kind" in change && change.kind === "printer";
  const roles = printerRolesSet(change, stored);
  const receipt = roles.includes("receipt");
  const slip = roles.includes("payment_slip");
  if (printer && !receipt && !slip) return t(noRole);
  const picked =
    receipt === slip
      ? "equipment.picked_up"
      : receipt
        ? "equipment.picked_up_receipt_only"
        : "equipment.picked_up_slip_only";
  return fill(t(picked), { item });
}
