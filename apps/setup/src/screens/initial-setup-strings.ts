export const initialSetupStrings = {
  en: {
    heading: "Fiscal setup",
    unavailable: "This setup screen is unavailable.",
    proof: "Confirm your administrator password",
    password: "Administrator password",
    required: "Enter your password.",
    block: "Confirm before selecting an hour or making your recovery pack.",
    activation: "Confirm before activation.",
    reissue: "Confirm before making a new master key.",
    confirm: "Confirm",
    cancel: "Cancel",
    next: "Review",
    reconnect: "This page could not verify what was saved.",
    reload: "Reconnect",
    download: "Download offline tool",
    outside:
      "Use the downloaded tool offline on your custodian’s separate computer. Keep its key, passphrase and secret recovery paper off this box.",
  },
  es: {
    heading: "Configuración fiscal",
    unavailable: "Esta pantalla no está disponible.",
    proof: "Confirma tu contraseña de administrador",
    password: "Contraseña de administrador",
    required: "Introduce tu contraseña.",
    block: "Confirma antes de seleccionar una hora o hacer el paquete de recuperación.",
    activation: "Confirma antes de activar.",
    reissue: "Confirma antes de crear una clave maestra nueva.",
    confirm: "Confirmar",
    cancel: "Cancelar",
    next: "Revisar",
    reconnect: "Esta página no pudo comprobar qué se guardó.",
    reload: "Reconectar",
    download: "Descargar herramienta sin conexión",
    outside:
      "Usa la herramienta descargada sin conexión en el ordenador separado del custodio. No introduzcas en este servidor su clave, contraseña ni papel secreto de recuperación.",
  },
} as const;

export const initialSetupCa: Record<keyof typeof initialSetupStrings.en, string> = {
  heading: "Configuració fiscal",
  unavailable: "Aquesta pantalla no està disponible.",
  proof: "Confirma la contrasenya d’administrador",
  password: "Contrasenya d’administrador",
  required: "Introdueix la contrasenya.",
  block: "Confirma abans de triar l’hora o crear el paquet de recuperació.",
  activation: "Confirma abans d’activar el servidor.",
  reissue: "Confirma abans de crear una clau mestra nova.",
  confirm: "Confirma",
  cancel: "Cancel·la",
  next: "Revisa",
  reconnect: "Aquesta pàgina no ha pogut comprovar què s’ha desat.",
  reload: "Torna a connectar",
  download: "Descarrega l’eina sense connexió",
  outside:
    "Fes servir l’eina sense connexió en un altre ordinador del custodi. Mantén la clau, la contrasenya i el full secret de recuperació fora d’aquest servidor.",
};

export const initialSetupValencia = {
  unavailable: "Esta pantalla no està disponible.",
  required: "Introduïx la contrasenya.",
  reconnect: "Esta pàgina no ha pogut comprovar què s’ha guardat.",
  outside:
    "Fes servir l’eina sense connexió en un altre ordinador del custodi. Mantín la clau, la contrasenya i el full secret de recuperació fora d’este servidor.",
} satisfies Partial<typeof initialSetupCa>;

const galician: typeof initialSetupCa = {
  heading: "Configuración fiscal",
  unavailable: "Esta pantalla non está dispoñible.",
  proof: "Confirma o contrasinal de administrador",
  password: "Contrasinal de administrador",
  required: "Introduce o contrasinal.",
  block: "Confirma antes de escoller a hora ou crear o paquete de recuperación.",
  activation: "Confirma antes de activar o servidor.",
  reissue: "Confirma antes de crear unha chave mestra nova.",
  confirm: "Confirma",
  cancel: "Cancela",
  next: "Revisa",
  reconnect: "Esta páxina non puido comprobar que se gardou.",
  reload: "Volve conectar",
  download: "Descarga a ferramenta sen conexión",
  outside:
    "Usa a ferramenta sen conexión noutro ordenador do custodio. Mantén a chave, o contrasinal e a folla secreta de recuperación fóra deste servidor.",
};

const valencian = { ...initialSetupCa, ...initialSetupValencia };

export function initialSetupWords(locale: string): typeof initialSetupCa {
  if (locale === "gl-ES") return galician;
  if (locale === "ca-ES-valencia") return valencian;
  if (locale === "ca-ES") return initialSetupCa;
  return initialSetupStrings[locale.startsWith("es") ? "es" : "en"];
}
