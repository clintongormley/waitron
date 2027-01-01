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

/** A printer's paper and state; only an A4 printer is called switched off. */
function printerTrailing(item: EquipmentItem | null | undefined): string {
  let state: PrinterState | undefined;
  if (item?.kind === "a4" && !item.available) state = "switched_off";
  else if (item?.heldBy) state = "busy";
  return printerDetail(currentLocale(), { paper: item?.kind, state });
}

function printerChoiceOption(item: EquipmentItem): ComboboxOption {
  const trailing = printerTrailing(item);
  return { value: item.id, label: item.name, ...(trailing ? { trailing } : {}) };
}

/** A piece of equipment's row in its role's list. */
export function equipmentOption(role: EquipmentRole, item: EquipmentItem): ComboboxOption {
  const option =
    role === "card_terminal"
      ? { value: item.id, label: optionLabel(item) }
      : printerChoiceOption(item);
  return item.busy ? { ...option, disabled: true } : option;
}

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

/** "None" for a role; some languages give printers and other equipment different words. */
export function noneFor(role: EquipmentRole): string {
  const printer = role === "receipt" || role === "payment_slip" || role === "invoice";
  return t(printer ? "equipment.none_printer" : "equipment.none");
}

export function freeToChoose(role: RoleEquipment | undefined): boolean {
  const item = role?.default;
  return (
    !!item?.portable &&
    role?.selection === "default" &&
    role.resolved === null &&
    item.available &&
    !item.busy &&
    item.heldBy === null
  );
}

/** The printer a role resolves to; `resolved` carries no paper, so it is found by id. */
function resolvedPrinter(equipment: RoleEquipment): EquipmentItem | null | undefined {
  const id = equipment.resolved?.id;
  return [equipment.chosen, equipment.default, ...equipment.choices].find(
    (item) => item?.id === id,
  );
}

/** The sentence for a role whose A4 printer is switched off; `null` for any other printer. */
export function printerSwitchedOff(equipment: RoleEquipment): string | null {
  const printer = resolvedPrinter(equipment);
  return printer?.kind === "a4" && !printer.available
    ? fill(t("equipment.printer_switched_off"), { item: printer.name })
    : null;
}

export function inheritEquipmentOption(equipment: RoleEquipment): ComboboxOption {
  const item = equipment.default;
  const name =
    equipment.selection === "default" && !item?.portable
      ? equipment.resolved?.name
      : item?.heldBy
        ? undefined
        : item?.name;
  const valueLabel = name ?? noneFor(equipment.role);
  const trailing =
    name === undefined || equipment.role === "card_terminal" ? "" : printerTrailing(item);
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
