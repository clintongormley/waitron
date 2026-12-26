export const initialSetupStrings = {
  en: {
    unavailable: "This setup screen is unavailable.",
  },
  es: {
    unavailable: "Esta pantalla no está disponible.",
  },
} as const;

export const initialSetupCa: Record<keyof typeof initialSetupStrings.en, string> = {
  unavailable: "Aquesta pantalla no està disponible.",
};

export const initialSetupValencia = {
  unavailable: "Esta pantalla no està disponible.",
} satisfies Partial<typeof initialSetupCa>;

const galician: typeof initialSetupCa = {
  unavailable: "Esta pantalla non está dispoñible.",
};

const valencian = { ...initialSetupCa, ...initialSetupValencia };

export function initialSetupWords(locale: string): typeof initialSetupCa {
  if (locale === "eu-ES") return { unavailable: "Konfigurazio-pantaila hau ez dago erabilgarri." };
  if (locale === "gl-ES") return galician;
  if (locale === "ca-ES-valencia") return valencian;
  if (locale === "ca-ES") return initialSetupCa;
  return initialSetupStrings[locale.startsWith("es") ? "es" : "en"];
}
