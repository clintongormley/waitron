import type { EquipmentItem, RoleEquipment } from "../api/device-session-api.js";
import { currentLocale } from "../i18n/t.js";

/** A list of printers as a person chooses from it: the default first, then the rest by name in
 * the till's language. */
export function byDefaultThenName<T extends { name: string }>(
  printers: readonly T[],
  isDefault: (printer: T) => boolean,
): T[] {
  const collator = new Intl.Collator(currentLocale());
  return [
    ...printers.filter(isDefault),
    ...printers
      .filter((printer) => !isDefault(printer))
      .sort((a, b) => collator.compare(a.name, b.name)),
  ];
}

/** A role's choices as its list shows them: a printer role's in {@link byDefaultThenName} order
 * around its profile's default; a card reader's as sent. */
export function roleChoices(role: RoleEquipment): EquipmentItem[] {
  if (role.role === "card_terminal") return role.choices;
  return byDefaultThenName(role.choices, (choice) => choice.id === role.default?.id);
}
