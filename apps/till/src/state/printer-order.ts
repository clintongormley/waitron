import { createLabelComparator } from "@waitron/shared";
import type { EquipmentItem, RoleEquipment } from "../api/device-session-api.js";
import { currentLocale } from "../i18n/t.js";

/** A list of printers as a person chooses from it: the default first, then the rest by name in
 * the till's language. */
export function byDefaultThenName<T extends { name: string }>(
  printers: readonly T[],
  isDefault: (printer: T) => boolean,
): T[] {
  const compare = createLabelComparator(currentLocale());
  return [
    ...printers.filter(isDefault),
    ...printers.filter((printer) => !isDefault(printer)).sort((a, b) => compare(a.name, b.name)),
  ];
}

/** A role's choices in the order its list keeps: a printer role's in {@link byDefaultThenName}
 * order around its profile's default; a card reader's unchanged, for its list to sort by label. */
export function roleChoices(role: RoleEquipment): EquipmentItem[] {
  if (role.role === "card_terminal") return role.choices;
  return byDefaultThenName(role.choices, (choice) => choice.id === role.default?.id);
}
