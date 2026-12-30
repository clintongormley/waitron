import type {
  StarterContentLanguage,
  StarterStaffLanguage,
  StarterTranslations,
} from "@waitron/country-packs";

/** A one-name row holds the staff language only, so these carry each staff language but English. */
type StaffNames = StarterTranslations<Exclude<StarterStaffLanguage, "en">>;

/** The default seasons' names, keyed by their English names in `season-rules.ts`. */
export const STARTER_SEASON_NAMES = {
  Spring: { es: "Primavera", ca: "Primavera", gl: "Primavera", eu: "Udaberria" },
  Summer: { es: "Verano", ca: "Estiu", gl: "Verán", eu: "Uda" },
  Autumn: { es: "Otoño", ca: "Tardor", gl: "Outono", eu: "Udazkena" },
  Winter: { es: "Invierno", ca: "Hivern", gl: "Inverno", eu: "Negua" },
} as const satisfies StaffNames;

/** The starter counter zone's name, keyed by the English name in `provisioning.ts`. */
export const STARTER_ZONE_NAMES = {
  Counter: { es: "Mostrador", ca: "Taulell", gl: "Mostrador", eu: "Mostradorea" },
} as const satisfies StaffNames;

/** The starter menu period's name, keyed by the English name in `menu-timetable.ts`. */
export const STARTER_PERIOD_NAMES = {
  Open: { es: "Abierto", ca: "Obert", gl: "Aberto", eu: "Irekita" },
} as const satisfies StaffNames;

export const STARTER_COURSE_NAMES = {
  Drinks: {
    es: "Bebidas",
    ca: "Begudes",
    "ca-ES-valencia": "Begudes",
    gl: "Bebidas",
    eu: "Edariak",
  },
  "Sharing plates": {
    es: "Pica pica",
    ca: "Plats per compartir",
    "ca-ES-valencia": "Plats per compartir",
    gl: "Pratos para compartir",
    eu: "Partekatzeko platerak",
  },
  Starters: {
    es: "Entradas",
    ca: "Entrants",
    "ca-ES-valencia": "Entrants",
    gl: "Entrantes",
    eu: "Hasierakoak",
  },
  Mains: {
    es: "Platos principales",
    ca: "Plats principals",
    "ca-ES-valencia": "Plats principals",
    gl: "Pratos principais",
    eu: "Plater nagusiak",
  },
  Desserts: {
    es: "Postres",
    ca: "Postres",
    "ca-ES-valencia": "Postres",
    gl: "Sobremesas",
    eu: "Postreak",
  },
  Coffee: { es: "Café", ca: "Cafè", "ca-ES-valencia": "Café", gl: "Café", eu: "Kafea" },
} as const satisfies StarterTranslations<StarterContentLanguage>;

export const STARTER_TABLE_NAMES = {
  "Table for N": {
    es: "Mesa para N",
    ca: "Taula per a N",
    gl: "Mesa para N",
    eu: "N lagunentzako mahaia",
  },
} as const satisfies StaffNames;
