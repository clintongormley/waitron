import type { StarterStaffLanguage, StarterTranslations } from "@waitron/country-packs";

/** The standard booking profile's name, keyed by the English name in `online/profile.ts`. */
export const STARTER_BOOKING_PROFILE_NAMES = {
  Standard: { es: "Estándar", ca: "Estàndard", gl: "Estándar", eu: "Estandarra" },
} as const satisfies StarterTranslations<Exclude<StarterStaffLanguage, "en">>;
