export const initialSetupStrings = {
  en: {
    heading: "Fiscal setup",
    unavailable: "This setup screen is unavailable. Reload to reconnect.",
    proof: "Confirm your administrator password",
    password: "Administrator password",
    required: "Enter your password.",
    block: "Confirm before selecting an hour or making your recovery pack.",
    activation: "Confirm before activation.",
    reissue: "Confirm before making a new master key.",
    confirm: "Confirm",
    cancel: "Cancel",
    next: "Review",
    fix: "Correct the highlighted field.",
    reconnect: "Reconnect to check the saved result before continuing.",
    reload: "Reconnect",
    download: "Download offline tool",
    outside:
      "Use the downloaded tool offline on your custodian’s separate computer. Keep its key, passphrase and secret recovery paper off this box.",
  },
  es: {
    heading: "Configuración fiscal",
    unavailable: "Esta pantalla no está disponible. Recarga para reconectar.",
    proof: "Confirma tu contraseña de administrador",
    password: "Contraseña de administrador",
    required: "Introduce tu contraseña.",
    block: "Confirma antes de seleccionar una hora o hacer el paquete de recuperación.",
    activation: "Confirma antes de activar.",
    reissue: "Confirma antes de crear una clave maestra nueva.",
    confirm: "Confirmar",
    cancel: "Cancelar",
    next: "Revisar",
    fix: "Corrige el campo señalado.",
    reconnect: "Reconecta para comprobar el resultado guardado antes de continuar.",
    reload: "Reconectar",
    download: "Descargar herramienta sin conexión",
    outside:
      "Usa la herramienta descargada sin conexión en el ordenador separado del custodio. No introduzcas en este servidor su clave, contraseña ni papel secreto de recuperación.",
  },
} as const;

export const initialSetupCa: Record<keyof typeof initialSetupStrings.en, string> = {
  heading: "Configuració fiscal",
  unavailable: "Aquesta pantalla no està disponible. Torna a connectar.",
  proof: "Confirma la contrasenya d’administrador",
  password: "Contrasenya d’administrador",
  required: "Introdueix la contrasenya.",
  block: "Confirma abans de triar l’hora o crear el paquet de recuperació.",
  activation: "Confirma abans d’activar el servidor.",
  reissue: "Confirma abans de crear una clau mestra nova.",
  confirm: "Confirma",
  cancel: "Cancel·la",
  next: "Revisa",
  fix: "Corregeix el camp marcat.",
  reconnect: "Torna a connectar per comprovar el resultat desat abans de continuar.",
  reload: "Torna a connectar",
  download: "Descarrega l’eina sense connexió",
  outside:
    "Fes servir l’eina sense connexió en un altre ordinador del custodi. Mantén la clau, la contrasenya i el full secret de recuperació fora d’aquest servidor.",
};

export const initialSetupValencia = {
  unavailable: "Esta pantalla no està disponible. Torna a connectar.",
  required: "Introduïx la contrasenya.",
  fix: "Corregix el camp marcat.",
  reconnect: "Torna a connectar per a comprovar el resultat guardat abans de continuar.",
  outside:
    "Fes servir l’eina sense connexió en un altre ordinador del custodi. Mantín la clau, la contrasenya i el full secret de recuperació fora d’este servidor.",
} satisfies Partial<typeof initialSetupCa>;

const valencian = { ...initialSetupCa, ...initialSetupValencia };

export function initialSetupWords(locale: string): typeof initialSetupCa {
  if (locale === "ca-ES-valencia") return valencian;
  if (locale === "ca-ES") return initialSetupCa;
  return initialSetupStrings[locale.startsWith("es") ? "es" : "en"];
}
