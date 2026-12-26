import {
  BUILT_IN_LABEL,
  PERSON_ROLE_NAMES,
  PERSON_STATUS_NAMES,
  shownRoleName,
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

// These must read as three distinct strings: a screen reader and a colour-blind operator have to
// tell them apart without relying on colour.
const ALLERGEN_STATE_NAMES: NameTable = {
  pending: {
    en: "Not reviewed",
    es: "Sin revisar",
    "ca-ES": "Pendent de revisar",
    "eu-ES": "Berrikusi gabe",
    "gl-ES": "Sen revisar",
  },
  none: { en: "None", es: "Ninguno", "ca-ES": "Cap", "eu-ES": "Bat ere ez", "gl-ES": "Ningún" },
  declared: {
    en: "Declared",
    es: "Declarado",
    "ca-ES": "Declarat",
    "eu-ES": "Adierazita",
    "gl-ES": "Declarado",
  },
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

const ABSENCE_KIND_NAMES: NameTable = {
  holiday: {
    en: "Holiday",
    es: "Vacaciones",
    "ca-ES": "Vacances",
    "eu-ES": "Oporrak",
    "gl-ES": "Vacacións",
  },
  sick_leave: {
    en: "Sick leave",
    es: "Baja",
    "ca-ES": "Baixa mèdica",
    "eu-ES": "Gaixotasunagatiko baja",
    "gl-ES": "Baixa médica",
  },
  leave: { en: "Leave", es: "Permiso", "ca-ES": "Permís", "eu-ES": "Baimena", "gl-ES": "Permiso" },
  unpaid: {
    en: "Unpaid leave",
    es: "Permiso sin sueldo",
    "ca-ES": "Permís sense sou",
    "eu-ES": "Soldatarik gabeko baimena",
    "gl-ES": "Permiso sen soldo",
  },
};

// Feminine agreement: "ausencia" is feminine.
const ABSENCE_STATUS_NAMES: NameTable = {
  requested: {
    en: "Requested",
    es: "Solicitada",
    "ca-ES": "Sol·licitada",
    "eu-ES": "Eskatuta",
    "gl-ES": "Solicitada",
  },
  approved: {
    en: "Approved",
    es: "Aprobada",
    "ca-ES": "Aprovada",
    "eu-ES": "Onartuta",
    "gl-ES": "Aprobada",
  },
  rejected: {
    en: "Rejected",
    es: "Rechazada",
    "ca-ES": "Rebutjada",
    "eu-ES": "Baztertuta",
    "gl-ES": "Rexeitada",
  },
};

// Masculine agreement: "cambio" is masculine.
const SWAP_STATUS_NAMES: NameTable = {
  requested: {
    en: "Requested",
    es: "Solicitado",
    "ca-ES": "Sol·licitat",
    "eu-ES": "Eskatuta",
    "gl-ES": "Solicitado",
  },
  accepted: {
    en: "Accepted",
    es: "Aceptado",
    "ca-ES": "Acceptat",
    "eu-ES": "Lankideak onartuta",
    "gl-ES": "Aceptado",
  },
  approved: {
    en: "Approved",
    es: "Aprobado",
    "ca-ES": "Aprovat",
    "eu-ES": "Onartuta",
    "gl-ES": "Aprobado",
  },
  rejected: {
    en: "Rejected",
    es: "Rechazado",
    "ca-ES": "Rebutjat",
    "eu-ES": "Baztertuta",
    "gl-ES": "Rexeitado",
  },
};

const SWAP_DIRECTION_NAMES: NameTable = {
  offered_to_me: {
    en: "Offered to me",
    es: "Me lo ofrecen",
    "ca-ES": "Me l’ofereixen",
    "ca-ES-valencia": "Me l’oferixen",
    "eu-ES": "Niri eskainita",
    "gl-ES": "Ofrécenmo",
  },
  requested_by_me: {
    en: "Requested by me",
    es: "Lo pido yo",
    "ca-ES": "L’he sol·licitat jo",
    "eu-ES": "Nik eskatuta",
    "gl-ES": "Soliciteino eu",
  },
};

const PURCHASE_REGIME_NAMES: NameTable = {
  general: {
    en: "General regime",
    "ca-ES": "Règim general",
    es: "Régimen general",
    "gl-ES": "Réxime xeral",
    "eu-ES": "Araubide orokorra",
  },
  equivalence_surcharge: {
    en: "Equivalence surcharge",
    "ca-ES": "Recàrrec d’equivalència",
    es: "Recargo de equivalencia",
    "gl-ES": "Recarga de equivalencia",
    "eu-ES": "Baliokidetasun-errekargua",
  },
};

const PURCHASE_VAT_KIND_NAMES: NameTable = {
  ordinary: {
    en: "Ordinary",
    "ca-ES": "Corrent",
    es: "Corriente",
    "gl-ES": "Operación corrente",
    "eu-ES": "Eragiketa arrunta",
  },
  capital: {
    en: "Capital goods",
    "ca-ES": "Bé d’inversió",
    es: "Bien de inversión",
    "gl-ES": "Ben de investimento",
    "eu-ES": "Inbertsio-ondasuna",
  },
};

const PRINT_TRANSPORT_NAMES: NameTable = {
  usb: { en: "USB", es: "USB", "ca-ES": "USB", "eu-ES": "USB", "gl-ES": "USB" },
  network_tcp: {
    en: "Network (TCP)",
    es: "Red (TCP)",
    "ca-ES": "Xarxa (TCP)",
    "eu-ES": "Sarea (TCP)",
    "gl-ES": "Rede (TCP)",
  },
  bluetooth: {
    en: "Bluetooth",
    es: "Bluetooth",
    "ca-ES": "Bluetooth",
    "eu-ES": "Bluetooth",
    "gl-ES": "Bluetooth",
  },
  cloud_poll: {
    en: "Cloud poll",
    es: "Sondeo en la nube",
    "ca-ES": "Sondeig al núvol",
    "eu-ES": "Hodeiko kontsulta",
    "gl-ES": "Consulta na nube",
  },
};

const PRINT_JOB_STATUS_NAMES: NameTable = {
  queued: { en: "Queued", es: "En cola", "ca-ES": "En cua", "eu-ES": "Ilaran", "gl-ES": "En cola" },
  printing: {
    en: "Printing",
    es: "Imprimiendo",
    "ca-ES": "Imprimint",
    "eu-ES": "Inprimatzen",
    "gl-ES": "Imprimindo",
  },
  held: {
    en: "Held",
    es: "En espera",
    "ca-ES": "En espera",
    "eu-ES": "Zain",
    "gl-ES": "En espera",
  },
  done: { en: "Done", es: "Hecho", "ca-ES": "Fet", "eu-ES": "Eginda", "gl-ES": "Feito" },
  failed: {
    en: "Failed",
    es: "Fallido",
    "ca-ES": "Ha fallat",
    "eu-ES": "Huts egin du",
    "gl-ES": "Fallou",
  },
  unknown: {
    en: "May have printed",
    es: "Puede haberse impreso",
    "ca-ES": "Pot haver-se imprès",
    "ca-ES-valencia": "Pot haver-se imprés",
    "eu-ES": "Baliteke inprimatu izana",
    "gl-ES": "Pode que se imprimise",
  },
};

export const DOMAIN_TABLES = {
  ALLERGEN_STATE_NAMES,
  ABSENCE_KIND_NAMES,
  ABSENCE_STATUS_NAMES,
  SWAP_STATUS_NAMES,
  SWAP_DIRECTION_NAMES,
  PURCHASE_REGIME_NAMES,
  PURCHASE_VAT_KIND_NAMES,
  PRINT_TRANSPORT_NAMES,
  PRINT_JOB_STATUS_NAMES,
};

export function builtInLabel(locale = currentLocale()): string {
  return pickLocale(BUILT_IN_LABEL, locale);
}

export function roleName(value: string, locale: string = currentLocale()): string {
  return resolveNameTable(PERSON_ROLE_NAMES, value, locale);
}

type AccessRoleName = Pick<AccessRole, "builtInKey" | "name">;

export function accessRoleNameParts(
  role: AccessRoleName,
  venueRoles: readonly AccessRoleName[],
  locale = currentLocale(),
) {
  return shownRoleName(role, venueRoles, locale);
}

export function accessRoleName(
  role: AccessRoleName,
  venueRoles: readonly AccessRoleName[],
  locale = currentLocale(),
): string {
  return accessRoleNameParts(role, venueRoles, locale).label;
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
  return resolveNameTable(PERSON_STATUS_NAMES, value, locale);
}

/** A rate ("7.50") as the person's locale writes a number, "7.5" or "7,5". */
export function vatRateNumber(rate: string, locale: string = currentLocale()): string {
  return formatDecimalNumber(Number(rate), locale, 2);
}

/** A rate ("7.50") as a percentage: "7.5%", "7,5 %". */
export function vatRateText(rate: string, locale: string = currentLocale()): string {
  return t("editor.rate_percent", locale).replace("{rate}", () => vatRateNumber(rate, locale));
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
  return (
    locale === "ca-ES" || locale === "ca-ES-valencia" || locale === "gl-ES" || locale === "eu-ES"
  );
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
