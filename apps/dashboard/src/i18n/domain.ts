import {
  BUILT_IN_ROLE_NAMES,
  PERSON_STATUS_NAMES,
  type AllergenCode,
  type Kind,
  type RegionalStaffText,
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
import type { PagePrinterRow, Printer } from "../api/printing-api.js";
import type { AllergenDeclaration } from "../api/orders-api.js";
import { fill, t } from "./t.js";

const UNIT_NAMES: NameTable = {
  each: { en: "Per unit", es: "Por unidad" },
  weight: { en: "By weight", es: "Por peso" },
};

// These must read as three distinct strings: a screen reader and a colour-blind operator have to
// tell them apart without relying on colour.
const ALLERGEN_STATE_NAMES: NameTable = {
  pending: { en: "Not reviewed", es: "Sin revisar" },
  none: { en: "None", es: "Ninguno" },
  declared: { en: "Declared", es: "Declarado" },
};

// Regulated text (Regulation (EU) No 1169/2011, Annex II), copied from
// `apps/till/src/i18n/allergen-names.ts`; `scripts/allergen-names-drift.test.ts` pins the two equal.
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

const REGIONAL_ALLERGEN_NAMES: Record<string, RegionalStaffText> = {
  gluten: { "ca-ES": "Cereals amb gluten" },
  crustaceans: { "ca-ES": "Crustacis" },
  eggs: { "ca-ES": "Ous" },
  fish: { "ca-ES": "Peix" },
  peanuts: { "ca-ES": "Cacauets" },
  soybeans: { "ca-ES": "Soja" },
  milk: { "ca-ES": "Llet" },
  nuts: { "ca-ES": "Fruita seca de clofolla", "ca-ES-valencia": "Fruits de corfa" },
  celery: { "ca-ES": "Api" },
  mustard: { "ca-ES": "Mostassa" },
  sesame: { "ca-ES": "Grans de sèsam" },
  sulphites: { "ca-ES": "Diòxid de sofre i sulfits" },
  lupin: { "ca-ES": "Tramussos" },
  molluscs: { "ca-ES": "Mol·luscs", "ca-ES-valencia": "Mol·luscos" },
  wheat: { "ca-ES": "Blat" },
  rye: { "ca-ES": "Sègol" },
  barley: { "ca-ES": "Ordi" },
  oats: { "ca-ES": "Civada", "ca-ES-valencia": "Avena" },
  spelt: { "ca-ES": "Espelta" },
  kamut: { "ca-ES": "Blat khorasan" },
  almonds: { "ca-ES": "Ametlles", "ca-ES-valencia": "Ametles" },
  hazelnuts: { "ca-ES": "Avellanes" },
  walnuts: { "ca-ES": "Nous", "ca-ES-valencia": "Anous" },
  cashews: { "ca-ES": "Anacards" },
  pecans: { "ca-ES": "Pacanes" },
  brazil_nuts: { "ca-ES": "Nous del Brasil", "ca-ES-valencia": "Anous del Brasil" },
  pistachios: { "ca-ES": "Festucs", "ca-ES-valencia": "Pistatxos" },
  macadamia: {
    "ca-ES": "Nous de macadàmia o d’Austràlia",
    "ca-ES-valencia": "Anous de macadàmia o d’Austràlia",
  },
} satisfies Record<AllergenCode | Kind, RegionalStaffText>;

const BREACH_KIND_NAMES: NameTable = {
  rest_too_short: {
    en: "Too little rest between shifts",
    es: "Descanso insuficiente entre turnos",
  },
  exceeds_daily_max: { en: "Over the daily maximum", es: "Supera el máximo diario" },
  exceeds_weekly_max: { en: "Over the weekly maximum", es: "Supera el máximo semanal" },
  overtime_cap_exceeded: { en: "Over the overtime cap", es: "Supera el límite de horas extra" },
  weekly_rest_insufficient: { en: "Insufficient weekly rest", es: "Descanso semanal insuficiente" },
  break_owed: { en: "A break is owed", es: "Se debe un descanso" },
  night_work: { en: "Night work", es: "Trabajo nocturno" },
};

const ABSENCE_KIND_NAMES: NameTable = {
  holiday: { en: "Holiday", es: "Vacaciones" },
  sick_leave: { en: "Sick leave", es: "Baja" },
  leave: { en: "Leave", es: "Permiso" },
  unpaid: { en: "Unpaid leave", es: "Permiso sin sueldo" },
};

// Feminine agreement: "ausencia" is feminine.
const ABSENCE_STATUS_NAMES: NameTable = {
  requested: { en: "Requested", es: "Solicitada" },
  approved: { en: "Approved", es: "Aprobada" },
  rejected: { en: "Rejected", es: "Rechazada" },
};

// Masculine agreement: "cambio" is masculine.
const SWAP_STATUS_NAMES: NameTable = {
  requested: { en: "Requested", es: "Solicitado" },
  accepted: { en: "Accepted", es: "Aceptado" },
  approved: { en: "Approved", es: "Aprobado" },
  rejected: { en: "Rejected", es: "Rechazado" },
};

const SWAP_DIRECTION_NAMES: NameTable = {
  offered_to_me: { en: "Offered to me", es: "Me lo ofrecen" },
  requested_by_me: { en: "Requested by me", es: "Lo pido yo" },
};

const PURCHASE_REGIME_NAMES: NameTable = {
  general: { en: "General regime", es: "Régimen general" },
  equivalence_surcharge: { en: "Equivalence surcharge", es: "Recargo de equivalencia" },
};

const PURCHASE_VAT_KIND_NAMES: NameTable = {
  ordinary: { en: "Ordinary", es: "Corriente" },
  capital: { en: "Capital goods", es: "Bien de inversión" },
};

// "USB" and "TCP" stay as-is in both columns: they are protocol names.
const PRINT_TRANSPORT_NAMES: NameTable = {
  usb: { en: "USB", es: "USB", "ca-ES": "USB" },
  network_tcp: { en: "Network (TCP)", es: "Red (TCP)", "ca-ES": "Xarxa (TCP)" },
  bluetooth: { en: "Bluetooth", es: "Bluetooth", "ca-ES": "Bluetooth" },
  cloud_poll: { en: "Cloud poll", es: "Sondeo en la nube", "ca-ES": "Sondeig al núvol" },
};

const PRINT_JOB_STATUS_NAMES: NameTable = {
  queued: { en: "Queued", es: "En cola", "ca-ES": "En cua" },
  printing: { en: "Printing", es: "Imprimiendo", "ca-ES": "Imprimint" },
  held: { en: "Held", es: "En espera", "ca-ES": "En espera" },
  done: { en: "Done", es: "Hecho", "ca-ES": "Fet" },
  failed: { en: "Failed", es: "Fallido", "ca-ES": "Ha fallat" },
  unknown: {
    en: "May have printed",
    es: "Puede haberse impreso",
    "ca-ES": "Pot haver-se imprès",
    "ca-ES-valencia": "Pot haver-se imprés",
  },
};

const DASHBOARD_ACCESS_ROLE_NAMES = {
  staff: { ...BUILT_IN_ROLE_NAMES.staff, "ca-ES": "Personal" },
  supervisor: { ...BUILT_IN_ROLE_NAMES.supervisor, "ca-ES": "Supervisor" },
  manager: { ...BUILT_IN_ROLE_NAMES.manager, "ca-ES": "Responsable" },
  admin: { ...BUILT_IN_ROLE_NAMES.admin, "ca-ES": "Administrador" },
} satisfies Record<keyof typeof BUILT_IN_ROLE_NAMES, NameTable[string]>;

const DASHBOARD_PERSON_STATUS_NAMES = {
  pending: { ...PERSON_STATUS_NAMES.pending, "ca-ES": "Pendent" },
  active: { ...PERSON_STATUS_NAMES.active, "ca-ES": "Actiu" },
  suspended: { ...PERSON_STATUS_NAMES.suspended, "ca-ES": "Desactivat" },
} satisfies Record<keyof typeof PERSON_STATUS_NAMES, NameTable[string]>;

export function roleName(value: string, locale: string = currentLocale()): string {
  return resolveNameTable(DASHBOARD_ACCESS_ROLE_NAMES, value, locale);
}

export function accessRoleName(
  role: Pick<AccessRole, "builtInKey" | "name">,
  locale = currentLocale(),
): string {
  return role.builtInKey === null ? role.name! : roleName(role.builtInKey, locale);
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
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(Number(rate));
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

function localizedAllergenName(names: NameTable, code: string, locale: string): string {
  if (!Object.hasOwn(names, code)) return code;
  return pickLocale({ ...names[code]!, ...REGIONAL_ALLERGEN_NAMES[code] }, locale);
}

export function allergenName(code: string, locale: string = currentLocale()): string {
  return localizedAllergenName(ALLERGEN_NAMES, code, locale);
}

export function allergenKindName(kind: string, locale: string = currentLocale()): string {
  return localizedAllergenName(ALLERGEN_KIND_NAMES, kind, locale);
}

export function allergenLabel(
  code: string,
  entry: { kinds?: readonly string[] },
  locale: string = currentLocale(),
): string {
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

/** An A4 printer's name, marked as one where it is listed among receipt printers. */
export function a4PrinterName(name: string): string {
  return fill("device_profiles.a4_choice", { name });
}

/** A4 printers as entries of a list that also holds receipt printers. */
export function a4Choices(
  printers: readonly { id: string; name: string; active: boolean }[],
): { id: string; name: string; active: boolean }[] {
  return printers.map(({ id, name, active }) => ({ id, name: a4PrinterName(name), active }));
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

/** A printer a device's equipment field lists: its paper, and whether it is switched off. */
export type ChoicePrinter = { paperWidth: PrinterPaper; active: boolean };

/** The muted text after a printer in a device's equipment field; switched off outranks busy. */
export function printerChoiceDetail(
  printer: ChoicePrinter,
  { busy = false, offProfile = false } = {},
): string {
  const state = !printer.active ? "switched_off" : busy ? "busy" : undefined;
  const detail = printerDetail(currentLocale(), { paper: printer.paperWidth, state });
  return offProfile ? `${detail} · ${t("devices.printer_not_on_profile_mark")}` : detail;
}

/** A printer's name, marked when it is switched off. */
export function printerLabel(printer: Pick<Printer, "name" | "active">): string {
  return printer.active ? printer.name : `${printer.name} (${t("printers.status_disabled")})`;
}
