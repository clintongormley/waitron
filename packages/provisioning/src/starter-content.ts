import type { StarterStaffLanguage, StarterTranslations } from "@waitron/country-packs";

/** A one-name row holds the staff language only, so these carry each staff language but English. */
type StaffNames = StarterTranslations<Exclude<StarterStaffLanguage, "en">>;

/** The starter kitchen station's name, keyed by the English name `venue-plan.ts` gives it. */
export const STARTER_STATION_NAMES = {
  Kitchen: { es: "Cocina", ca: "Cuina", gl: "Cociña", eu: "Sukaldea" },
} as const satisfies StaffNames;

/** The starter device profiles' names, keyed by their English names in `@waitron/layouts`. */
export const STARTER_PROFILE_NAMES = {
  Counter: { es: "Mostrador", ca: "Taulell", gl: "Mostrador", eu: "Mostradorea" },
  Kitchen: { es: "Cocina", ca: "Cuina", gl: "Cociña", eu: "Sukaldea" },
  Waiter: { es: "Camarero", ca: "Cambrer", gl: "Camareiro", eu: "Zerbitzaria" },
} as const satisfies StaffNames;

export const STARTER_JOB_ROLE_NAMES = {
  Team: { es: "Equipo", ca: "Equip", gl: "Equipo", eu: "Taldea" },
} as const satisfies StaffNames;

export const DEMO_PROFILE_NAMES = {
  "Deli till": { es: "Caja de charcutería" },
} as const;

export const DEMO_JOB_ROLE_NAMES = {
  Waiter: { es: "Camarero" },
  Kitchen: { es: "Cocina" },
  "Manager on duty": { es: "Encargado de turno" },
} as const;
