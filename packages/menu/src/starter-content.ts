import type {
  StarterContentLanguage,
  StarterStaffLanguage,
  StarterTranslations,
} from "@waitron/country-packs";

/** A one-name row holds the staff language only, so these carry each staff language but English. */
type StaffNames = StarterTranslations<Exclude<StarterStaffLanguage, "en">>;

/** The starter units' names in each language a new venue can start with, keyed by the English
 * staff name `provisioning.ts` seeds. */
export const STARTER_UNIT_NAMES = {
  Gram: { es: "Gramo", ca: "Gram", "ca-ES-valencia": "Gram", gl: "Gramo", eu: "Gramoa" },
  Kilogram: {
    es: "Kilogramo",
    ca: "Quilogram",
    "ca-ES-valencia": "Quilogram",
    gl: "Quilogramo",
    eu: "Kilogramoa",
  },
  Milligram: {
    es: "Miligramo",
    ca: "Mil·ligram",
    "ca-ES-valencia": "Mil·ligram",
    gl: "Miligramo",
    eu: "Miligramoa",
  },
  Millilitre: {
    es: "Mililitro",
    ca: "Mil·lilitre",
    "ca-ES-valencia": "Mil·lilitre",
    gl: "Mililitro",
    eu: "Mililitroa",
  },
  Litre: { es: "Litro", ca: "Litre", "ca-ES-valencia": "Litre", gl: "Litro", eu: "Litroa" },
} as const satisfies StarterTranslations<StarterContentLanguage>;

/** The first menu's name, keyed by the English name in `provisioning.ts`. */
export const STARTER_MENU_NAMES = {
  Menu: { es: "Carta", ca: "Carta", gl: "Carta", eu: "Menua" },
} as const satisfies StaffNames;

export const STARTER_CUSTOMER_MENU_STYLE_NAMES = {
  Default: { es: "Predeterminado", ca: "Predeterminat", gl: "Predeterminado", eu: "Lehenetsia" },
} as const satisfies StaffNames;
