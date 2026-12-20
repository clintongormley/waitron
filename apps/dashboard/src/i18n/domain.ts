import {
  BUILT_IN_ROLE_NAMES,
  PERSON_STATUS_NAMES,
  foldForUniqueness,
  formatDecimalNumber,
  allergenKindName as sharedAllergenKindName,
  allergenLabel as sharedAllergenLabel,
  allergenName as sharedAllergenName,
} from "@waitron/shared";
import {
  currentLocale,
  pickLocale,
  resolveNameTable,
  type NameTable,
} from "@waitron/dashboard-kit";
import type { AccessRole } from "../api/staff-api.js";
import type { PersonRole } from "../api/account-api.js";
import { printerDetail, type PrinterPaper } from "@waitron/ui";
import type { PagePrinterRow } from "../api/printing-api.js";
import type { AllergenDeclaration } from "../api/orders-api.js";
import { t } from "./t.js";

const UNIT_NAMES: NameTable = {
  each: { en: "Per unit", es: "Por unidad" },
  weight: { en: "By weight", es: "Por peso" },
};

// These must read as three distinct strings: a screen reader and a colour-blind operator have to
// tell them apart without relying on colour.
const ALLERGEN_STATE_NAMES: NameTable = {
  pending: { en: "Not reviewed", es: "Sin revisar", "gl-ES": "Sen revisar" },
  none: { en: "None", es: "Ninguno", "gl-ES": "Ningún" },
  declared: { en: "Declared", es: "Declarado", "gl-ES": "Declarado" },
};

// Keep the EN/ES names aligned with the shared catalogue (scripts/allergen-names-drift.test.ts).
const ALLERGEN_NAMES: NameTable = {
  gluten: { en: "Cereals containing gluten", es: "Cereales con gluten" },
  crustaceans: { en: "Crustaceans", es: "Crustáceos" },
  eggs: { en: "Eggs", es: "Huevos" },
  fish: { en: "Fish", es: "Pescado" },
  peanuts: { en: "Peanuts", es: "Cacahuetes" },
  soybeans: { en: "Soybeans", es: "Soja" },
  milk: { en: "Milk", es: "Leche" },
  nuts: { en: "Nuts", es: "Frutos de cáscara" },
  celery: { en: "Celery", es: "Apio" },
  mustard: { en: "Mustard", es: "Mostaza" },
  sesame: { en: "Sesame seeds", es: "Granos de sésamo" },
  sulphites: { en: "Sulphur dioxide and sulphites", es: "Dióxido de azufre y sulfitos" },
  lupin: { en: "Lupin", es: "Altramuces" },
  molluscs: { en: "Molluscs", es: "Moluscos" },
};

const ALLERGEN_KIND_NAMES: NameTable = {
  wheat: { en: "Wheat", es: "Trigo" },
  rye: { en: "Rye", es: "Centeno" },
  barley: { en: "Barley", es: "Cebada" },
  oats: { en: "Oats", es: "Avena" },
  spelt: { en: "Spelt", es: "Espelta" },
  kamut: { en: "Khorasan wheat", es: "Trigo khorasan" },
  almonds: { en: "Almonds", es: "Almendras" },
  hazelnuts: { en: "Hazelnuts", es: "Avellanas" },
  walnuts: { en: "Walnuts", es: "Nueces" },
  cashews: { en: "Cashews", es: "Anacardos" },
  pecans: { en: "Pecans", es: "Pacanas" },
  brazil_nuts: { en: "Brazil nuts", es: "Nueces de Brasil" },
  pistachios: { en: "Pistachios", es: "Pistachos" },
  macadamia: { en: "Macadamia or Queensland nuts", es: "Nueces macadamia o nueces de Australia" },
};

const BREACH_KIND_NAMES: NameTable = {
  rest_too_short: {
    en: "Too little rest between shifts",
    es: "Descanso insuficiente entre turnos",
    "gl-ES": "Descanso insuficiente entre quendas",
  },
  exceeds_daily_max: {
    en: "Over the daily maximum",
    es: "Supera el máximo diario",
    "gl-ES": "Supera o máximo diario",
  },
  exceeds_weekly_max: {
    en: "Over the weekly maximum",
    es: "Supera el máximo semanal",
    "gl-ES": "Supera o máximo semanal",
  },
  overtime_cap_exceeded: {
    en: "Over the overtime cap",
    es: "Supera el límite de horas extra",
    "gl-ES": "Supera o límite de horas extra",
  },
  weekly_rest_insufficient: {
    en: "Insufficient weekly rest",
    es: "Descanso semanal insuficiente",
    "gl-ES": "Descanso semanal insuficiente",
  },
  break_owed: { en: "A break is owed", es: "Se debe un descanso", "gl-ES": "Falta un descanso" },
  night_work: { en: "Night work", es: "Trabajo nocturno", "gl-ES": "Traballo nocturno" },
};

const ABSENCE_KIND_NAMES: NameTable = {
  holiday: { en: "Holiday", es: "Vacaciones", "gl-ES": "Vacacións" },
  sick_leave: { en: "Sick leave", es: "Baja", "gl-ES": "Baixa médica" },
  leave: { en: "Leave", es: "Permiso", "gl-ES": "Permiso" },
  unpaid: { en: "Unpaid leave", es: "Permiso sin sueldo", "gl-ES": "Permiso sen soldo" },
};

// Feminine agreement: "ausencia" is feminine.
const ABSENCE_STATUS_NAMES: NameTable = {
  requested: { en: "Requested", es: "Solicitada", "gl-ES": "Solicitada" },
  approved: { en: "Approved", es: "Aprobada", "gl-ES": "Aprobada" },
  rejected: { en: "Rejected", es: "Rechazada", "gl-ES": "Rexeitada" },
};

// Masculine agreement: "cambio" is masculine.
const SWAP_STATUS_NAMES: NameTable = {
  requested: { en: "Requested", es: "Solicitado", "gl-ES": "Solicitado" },
  accepted: { en: "Accepted", es: "Aceptado", "gl-ES": "Aceptado" },
  approved: { en: "Approved", es: "Aprobado", "gl-ES": "Aprobado" },
  rejected: { en: "Rejected", es: "Rechazado", "gl-ES": "Rexeitado" },
};

const SWAP_DIRECTION_NAMES: NameTable = {
  offered_to_me: { en: "Offered to me", es: "Me lo ofrecen", "gl-ES": "Ofrécenmo" },
  requested_by_me: { en: "Requested by me", es: "Lo pido yo", "gl-ES": "Soliciteino eu" },
};

const PURCHASE_REGIME_NAMES: NameTable = {
  general: {
    en: "General regime",
    "ca-ES": "Règim general",
    es: "Régimen general",
    "gl-ES": "Réxime xeral",
  },
  equivalence_surcharge: {
    en: "Equivalence surcharge",
    "ca-ES": "Recàrrec d’equivalència",
    es: "Recargo de equivalencia",
    "gl-ES": "Recarga de equivalencia",
  },
};

const PURCHASE_VAT_KIND_NAMES: NameTable = {
  ordinary: {
    en: "Ordinary",
    "ca-ES": "Operació corrent",
    es: "Corriente",
    "gl-ES": "Operación corrente",
  },
  capital: {
    en: "Capital goods",
    "ca-ES": "Bé d’inversió",
    es: "Bien de inversión",
    "gl-ES": "Ben de investimento",
  },
};

const PRINT_TRANSPORT_NAMES: NameTable = {
  usb: { en: "USB", es: "USB", "ca-ES": "USB", "gl-ES": "USB" },
  network_tcp: {
    en: "Network (TCP)",
    es: "Red (TCP)",
    "ca-ES": "Xarxa (TCP)",
    "gl-ES": "Rede (TCP)",
  },
  bluetooth: { en: "Bluetooth", es: "Bluetooth", "ca-ES": "Bluetooth", "gl-ES": "Bluetooth" },
  cloud_poll: {
    en: "Cloud poll",
    es: "Sondeo en la nube",
    "ca-ES": "Sondeig al núvol",
    "gl-ES": "Consulta na nube",
  },
};

const PRINT_JOB_STATUS_NAMES: NameTable = {
  queued: { en: "Queued", es: "En cola", "ca-ES": "En cua", "gl-ES": "En cola" },
  printing: { en: "Printing", es: "Imprimiendo", "ca-ES": "Imprimint", "gl-ES": "Imprimindo" },
  held: { en: "Held", es: "En espera", "ca-ES": "En espera", "gl-ES": "En espera" },
  done: { en: "Done", es: "Hecho", "ca-ES": "Fet", "gl-ES": "Feito" },
  failed: { en: "Failed", es: "Fallido", "ca-ES": "Ha fallat", "gl-ES": "Fallou" },
  unknown: {
    en: "May have printed",
    es: "Puede haberse impreso",
    "ca-ES": "Pot haver-se imprès",
    "ca-ES-valencia": "Pot haver-se imprés",
    "gl-ES": "Pode que se imprimise",
  },
};

const DASHBOARD_ACCESS_ROLE_NAMES = {
  staff: { ...BUILT_IN_ROLE_NAMES.staff, "ca-ES": "Personal", "gl-ES": "Persoal" },
  supervisor: { ...BUILT_IN_ROLE_NAMES.supervisor, "ca-ES": "Supervisor", "gl-ES": "Supervisor" },
  manager: { ...BUILT_IN_ROLE_NAMES.manager, "ca-ES": "Responsable", "gl-ES": "Responsable" },
  admin: { ...BUILT_IN_ROLE_NAMES.admin, "ca-ES": "Administrador", "gl-ES": "Administrador" },
} satisfies Record<keyof typeof BUILT_IN_ROLE_NAMES, NameTable[string]>;

const BUILT_IN_LABEL = {
  en: "Built in",
  es: "Integrado",
  "ca-ES": "Integrat",
  "gl-ES": "Integrado",
};

export function builtInLabel(locale = currentLocale()): string {
  return pickLocale(BUILT_IN_LABEL, locale);
}

const DASHBOARD_PERSON_STATUS_NAMES = {
  pending: { ...PERSON_STATUS_NAMES.pending, "ca-ES": "Pendent", "gl-ES": "Pendente" },
  active: { ...PERSON_STATUS_NAMES.active, "ca-ES": "Actiu", "gl-ES": "Activo" },
  suspended: { ...PERSON_STATUS_NAMES.suspended, "ca-ES": "Desactivat", "gl-ES": "Desactivado" },
} satisfies Record<keyof typeof PERSON_STATUS_NAMES, NameTable[string]>;

export function roleName(value: string, locale: string = currentLocale()): string {
  return resolveNameTable(DASHBOARD_ACCESS_ROLE_NAMES, value, locale);
}

type AccessRoleName = Pick<AccessRole, "builtInKey" | "name">;

export function accessRoleNameParts(
  role: AccessRoleName,
  venueRoles: readonly AccessRoleName[],
  locale = currentLocale(),
): { name: string; qualifier?: string } {
  if (role.builtInKey === null) return { name: role.name! };
  const name = roleName(role.builtInKey, locale);
  const key = foldForUniqueness(name);
  const sameName = venueRoles.some(
    (other) =>
      other.builtInKey === null && other.name !== null && foldForUniqueness(other.name) === key,
  );
  return sameName ? { name, qualifier: builtInLabel(locale) } : { name };
}

export function accessRoleName(
  role: AccessRoleName,
  venueRoles: readonly AccessRoleName[],
  locale = currentLocale(),
): string {
  const { name, qualifier } = accessRoleNameParts(role, venueRoles, locale);
  return qualifier ? `${name} (${qualifier})` : name;
}

export const ROLES: readonly PersonRole[] = ["staff", "supervisor", "manager", "admin"];

export function rolesByName(locale: string = currentLocale()): PersonRole[] {
  const collator = new Intl.Collator(locale, { sensitivity: "base" });
  return [...ROLES].sort((a, b) => collator.compare(roleName(a, locale), roleName(b, locale)));
}

export function transportName(value: string, locale: string = currentLocale()): string {
  return resolveNameTable(PRINT_TRANSPORT_NAMES, value, locale);
}

export function jobStatusName(value: string, locale: string = currentLocale()): string {
  return resolveNameTable(PRINT_JOB_STATUS_NAMES, value, locale);
}

export function breachKindName(kind: string, locale: string = currentLocale()): string {
  return resolveNameTable(BREACH_KIND_NAMES, kind, locale);
}

export function absenceKindName(kind: string, locale: string = currentLocale()): string {
  return resolveNameTable(ABSENCE_KIND_NAMES, kind, locale);
}

export function absenceStatusName(status: string, locale: string = currentLocale()): string {
  return resolveNameTable(ABSENCE_STATUS_NAMES, status, locale);
}

export function swapStatusName(status: string, locale: string = currentLocale()): string {
  return resolveNameTable(SWAP_STATUS_NAMES, status, locale);
}

export function swapDirectionName(direction: string, locale: string = currentLocale()): string {
  return resolveNameTable(SWAP_DIRECTION_NAMES, direction, locale);
}

export function statusName(value: string, locale: string = currentLocale()): string {
  return resolveNameTable(DASHBOARD_PERSON_STATUS_NAMES, value, locale);
}

/** A rate ("7.50") as the person's locale writes a number, "7.5" or "7,5". */
export function vatRateNumber(rate: string, locale: string = currentLocale()): string {
  return formatDecimalNumber(Number(rate), locale, 2);
}

/** A rate ("7.50") as a percentage: "7.5%", "7,5 %". */
export function vatRateText(rate: string, locale: string = currentLocale()): string {
  return t("editor.rate_percent", locale).replace("{rate}", () => vatRateNumber(rate, locale));
}

export function unitName(value: string, locale: string = currentLocale()): string {
  return resolveNameTable(UNIT_NAMES, value, locale);
}

export type AllergenState = "pending" | "none" | "declared";

/**
 * `null` is PENDING (not yet reviewed, never "allergen-free"); `{}` is reviewed with none. The two
 * must stay distinct, so this is a `=== null` test, not a falsy or length one.
 */
export function allergenState(allergens: AllergenDeclaration): AllergenState {
  if (allergens === null) return "pending";
  return Object.keys(allergens).length === 0 ? "none" : "declared";
}

export function allergenStateName(value: string, locale: string = currentLocale()): string {
  return resolveNameTable(ALLERGEN_STATE_NAMES, value, locale);
}

function usesRegionalAllergens(locale: string): boolean {
  return locale === "ca-ES" || locale === "ca-ES-valencia" || locale === "gl-ES";
}

export function allergenName(code: string, locale: string = currentLocale()): string {
  return usesRegionalAllergens(locale)
    ? sharedAllergenName(code, locale)
    : resolveNameTable(ALLERGEN_NAMES, code, locale);
}

export function allergenKindName(kind: string, locale: string = currentLocale()): string {
  return usesRegionalAllergens(locale)
    ? sharedAllergenKindName(kind, locale)
    : resolveNameTable(ALLERGEN_KIND_NAMES, kind, locale);
}

export function allergenLabel(
  code: string,
  entry: { kinds?: readonly string[] },
  locale: string = currentLocale(),
): string {
  if (usesRegionalAllergens(locale)) return sharedAllergenLabel(code, entry, locale);
  const name = allergenName(code, locale);
  return entry.kinds?.length
    ? `${name} (${entry.kinds.map((kind) => allergenKindName(kind, locale)).join(", ")})`
    : name;
}

/** A product's whole allergen answer, `null` meaning nobody has reviewed it. */
export function allergenWords(
  allergens: Readonly<Record<string, { kinds?: readonly string[] }>> | null,
): string {
  if (allergens === null) return t("editor.allergens_unreviewed");
  return (
    Object.entries(allergens)
      .map(([code, entry]) => allergenLabel(code, entry))
      .join(", ") || t("editor.nutrition.allergens_none")
  );
}

// Key order in ALLERGEN_NAMES is the option order in allergen-dietary-picker.ts.
export const ALLERGEN_CODES: readonly string[] = Object.keys(ALLERGEN_NAMES);

export function regimeName(value: string, locale: string = currentLocale()): string {
  return resolveNameTable(PURCHASE_REGIME_NAMES, value, locale);
}

export function vatKindName(value: string, locale: string = currentLocale()): string {
  return resolveNameTable(PURCHASE_VAT_KIND_NAMES, value, locale);
}

function pagePaper(media: PagePrinterRow["media"]): "a4" | "letter" {
  return media === "na_letter_8.5x11in" ? "letter" : "a4";
}

/** Office printers as entries of a list that also holds receipt printers, by their page size. */
export function pagePrinterChoices(
  printers: readonly Pick<PagePrinterRow, "id" | "name" | "active" | "media">[],
): { id: string; name: string; active: boolean; paperWidth: "a4" | "letter" }[] {
  return printers.map(({ id, name, active, media }) => ({
    id,
    name,
    active,
    paperWidth: pagePaper(media),
  }));
}

/** An office printer's name followed by its page size, "Office · A4" or "Office · Letter". */
export function pagePrinterName(name: string, media: PagePrinterRow["media"]): string {
  return `${name} · ${printerDetail(currentLocale(), { paper: pagePaper(media) })}`;
}

/** A printer as a printer list shows it: its paper, and whether it is switched off. */
export type ChoicePrinter = { paperWidth: PrinterPaper; active: boolean };

/** The muted text after a printer's name in a printer list; switched off outranks busy. */
export function printerChoiceDetail(printer: ChoicePrinter, { busy = false } = {}): string {
  const state = !printer.active ? "switched_off" : busy ? "busy" : undefined;
  return printerDetail(currentLocale(), { paper: printer.paperWidth, state });
}
