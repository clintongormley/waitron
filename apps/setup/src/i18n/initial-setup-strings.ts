export const initialSetupStrings = {
  en: {
    unavailable: "This setup page couldn't be loaded. Reload this page to try again.",
  },
  es: {
    unavailable:
      "Esta página de configuración no se ha podido cargar. Recarga esta página para volver a intentarlo.",
  },
} as const;

export const initialSetupCa: Record<keyof typeof initialSetupStrings.en, string> = {
  unavailable:
    "No s’ha pogut carregar aquesta pàgina de configuració. Torna a carregar la pàgina per tornar-ho a provar.",
};

export const initialSetupValencia = {
  unavailable:
    "No s’ha pogut carregar esta pàgina de configuració. Torna a carregar la pàgina per a tornar-ho a provar.",
} satisfies Partial<typeof initialSetupCa>;

const galician: typeof initialSetupCa = {
  unavailable:
    "Non se puido cargar esta páxina de configuración. Cárgaa de novo para volver tentalo.",
};

const valencian = { ...initialSetupCa, ...initialSetupValencia };

export function initialSetupWords(locale: string): typeof initialSetupCa {
  if (locale === "eu-ES")
    return {
      unavailable:
        "Ezin izan da konfigurazio-orri hau kargatu. Kargatu berriro orria berriz saiatzeko.",
    };
  if (locale === "gl-ES") return galician;
  if (locale === "ca-ES-valencia") return valencian;
  if (locale === "ca-ES") return initialSetupCa;
  return initialSetupStrings[locale.startsWith("es") ? "es" : "en"];
}
