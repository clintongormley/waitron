export const DEMO_STARTER_STAFF_LANGUAGES = ["en", "es"] as const;
export const STARTER_STAFF_LANGUAGES = [
  ...DEMO_STARTER_STAFF_LANGUAGES,
  "ca",
  "ca-ES-valencia",
  "gl",
  "eu",
] as const;

export type StarterStaffLanguage = (typeof STARTER_STAFF_LANGUAGES)[number];

export function isStarterStaffLanguage(value: unknown): value is StarterStaffLanguage {
  return STARTER_STAFF_LANGUAGES.some((language) => language === value);
}

export function isDemoStarterStaffLanguage(
  value: unknown,
): value is (typeof DEMO_STARTER_STAFF_LANGUAGES)[number] {
  return DEMO_STARTER_STAFF_LANGUAGES.some((language) => language === value);
}
