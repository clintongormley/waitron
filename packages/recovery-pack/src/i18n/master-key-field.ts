import { packCoverLocaleFor, type PackLocale } from "./pack-words.js";

/** Every master-key field's words; structurally `@waitron/ui`'s `MasterKeyInputCopy`. */
type MasterKeyFieldWords = {
  label: string;
  button: string;
  /** The show/hide button's names, and what is said once it is pressed. */
  visibility: { show: string; hide: string; shown: string; hidden: string };
  /** Said to screen readers once a chosen PDF or a scan filled the field; never the key itself. */
  loaded: string;
  notPack: string;
  damaged: string;
  damagedNoScan: string;
  notWhole: string;
  wrongKey: (keyName: string | null) => string;
  elsewhere: (heldBy: number | null) => string;
  scan: string;
  scanning: string;
  notKeyCode: string;
  cameraFailed: string;
  camera: string;
  stopScan: string;
};

const catalan: MasterKeyFieldWords = {
  label: "Clau mestra",
  button: "Tria el PDF del paquet de recuperació",
  visibility: {
    show: "Mostra la clau",
    hide: "Amaga la clau",
    shown: "Clau visible",
    hidden: "Clau amagada",
  },
  loaded: "Clau carregada",
  notPack: "Aquest PDF no és un paquet de recuperació.",
  damaged: "El PDF del paquet de recuperació està malmès.",
  damagedNoScan: "El PDF del paquet de recuperació està malmès.",
  notWhole: "La clau mestra no és completa.",
  wrongKey: (keyName) =>
    keyName === null
      ? "La clau mestra és incorrecta."
      : `La clau mestra és incorrecta. La clau esperada és la del ${keyName}.`,
  elsewhere: (heldBy) =>
    heldBy === null
      ? "Aquest paquet de recuperació no conté la clau mestra."
      : `Aquest paquet de recuperació no conté la clau mestra. És al paquet de recuperació ${heldBy}.`,
  scan: "Escaneja el paquet de recuperació",
  scanning: "Posa el codi QR de la clau mestra davant de la càmera.",
  notKeyCode: "Aquest no és el codi QR de la clau mestra.",
  cameraFailed: "La càmera no està disponible.",
  camera: "Càmera",
  stopScan: "Deixa d’escanejar",
};

export const MASTER_KEY_FIELD_WORDS: Record<
  PackLocale | "eu-ES" | "gl-ES" | "ca-ES" | "ca-ES-valencia",
  MasterKeyFieldWords
> = {
  en: {
    label: "Master key",
    button: "Choose the recovery pack PDF",
    visibility: {
      show: "Show key",
      hide: "Hide key",
      shown: "Key shown",
      hidden: "Key hidden",
    },
    loaded: "Key loaded",
    notPack: "This PDF is not a recovery pack.",
    damaged: "This recovery pack PDF is damaged.",
    damagedNoScan: "This recovery pack PDF is damaged.",
    notWhole: "Not a whole master key.",
    wrongKey: (keyName) =>
      keyName === null
        ? "Wrong master key."
        : `Wrong master key. The expected key is dated ${keyName}.`,
    elsewhere: (heldBy) =>
      heldBy === null
        ? "This recovery pack does not hold the master key."
        : `This recovery pack does not hold the master key. It is on recovery pack ${heldBy}.`,
    scan: "Scan the recovery pack",
    scanning: "Hold the master key's QR code up to the camera.",
    notKeyCode: "That is not the master key's QR code.",
    cameraFailed: "The camera is not available.",
    camera: "Camera",
    stopScan: "Stop scanning",
  },
  es: {
    label: "Clave maestra",
    button: "Elegir el PDF del paquete de recuperación",
    visibility: {
      show: "Mostrar clave",
      hide: "Ocultar clave",
      shown: "Clave visible",
      hidden: "Clave oculta",
    },
    loaded: "Clave cargada",
    notPack: "Este PDF no es un paquete de recuperación.",
    damaged: "Este PDF del paquete de recuperación está dañado.",
    damagedNoScan: "Este PDF del paquete de recuperación está dañado.",
    notWhole: "No es una clave maestra completa.",
    wrongKey: (keyName) =>
      keyName === null
        ? "Clave maestra incorrecta."
        : `Clave maestra incorrecta. La clave esperada es la del ${keyName}.`,
    elsewhere: (heldBy) =>
      heldBy === null
        ? "Este paquete de recuperación no tiene la clave maestra."
        : `Este paquete de recuperación no tiene la clave maestra. Está en el paquete de recuperación ${heldBy}.`,
    scan: "Escanear el paquete de recuperación",
    scanning: "Pon el código QR de la clave maestra delante de la cámara.",
    notKeyCode: "Ese no es el código QR de la clave maestra.",
    cameraFailed: "La cámara no está disponible.",
    camera: "Cámara",
    stopScan: "Dejar de escanear",
  },
  "eu-ES": {
    label: "Gako nagusia",
    button: "Aukeratu berreskuratze-paketearen PDFa",
    visibility: {
      show: "Erakutsi gakoa",
      hide: "Ezkutatu gakoa",
      shown: "Gakoa ikusgai",
      hidden: "Gakoa ezkutatuta",
    },
    loaded: "Gakoa kargatu da",
    notPack: "PDF hau ez da berreskuratze-pakete bat.",
    damaged: "Berreskuratze-paketearen PDFa hondatuta dago.",
    damagedNoScan: "Berreskuratze-paketearen PDFa hondatuta dago.",
    notWhole: "Gako nagusia osatu gabe dago.",
    wrongKey: (keyName) =>
      keyName === null
        ? "Gako nagusia okerra da."
        : `Gako nagusia okerra da. Espero den gakoaren data hau da: ${keyName}.`,
    elsewhere: (heldBy) =>
      heldBy === null
        ? "Berreskuratze-pakete honek ez du gako nagusia."
        : `Berreskuratze-pakete honek ez du gako nagusia. ${heldBy}. berreskuratze-paketean dago.`,
    scan: "Eskaneatu berreskuratze-paketea",
    scanning: "Jarri gako nagusiaren QR kodea kameraren aurrean.",
    notKeyCode: "Hau ez da gako nagusiaren QR kodea.",
    cameraFailed: "Kamera ez dago erabilgarri.",
    camera: "Kamera",
    stopScan: "Utzi eskaneatzeari",
  },
  "gl-ES": {
    label: "Chave mestra",
    button: "Escolle o PDF do paquete de recuperación",
    visibility: {
      show: "Amosa a chave",
      hide: "Oculta a chave",
      shown: "Chave visible",
      hidden: "Chave oculta",
    },
    loaded: "Chave cargada",
    notPack: "Este PDF non é un paquete de recuperación.",
    damaged: "O PDF do paquete de recuperación está danado.",
    damagedNoScan: "O PDF do paquete de recuperación está danado.",
    notWhole: "A chave mestra está incompleta.",
    wrongKey: (keyName) =>
      keyName === null
        ? "A chave mestra é incorrecta."
        : `A chave mestra é incorrecta. A chave esperada é a do ${keyName}.`,
    elsewhere: (heldBy) =>
      heldBy === null
        ? "Este paquete de recuperación non contén a chave mestra."
        : `Este paquete de recuperación non contén a chave mestra. Está no paquete de recuperación ${heldBy}.`,
    scan: "Escanea o paquete de recuperación",
    scanning: "Pon o código QR da chave mestra diante da cámara.",
    notKeyCode: "Ese non é o código QR da chave mestra.",
    cameraFailed: "A cámara non está dispoñible.",
    camera: "Cámara",
    stopScan: "Deixa de escanear",
  },
  "ca-ES": catalan,
  "ca-ES-valencia": {
    ...catalan,
    notPack: "Este PDF no és un paquet de recuperació.",
    damaged: "El PDF del paquet de recuperació està danyat.",
    damagedNoScan: "El PDF del paquet de recuperació està danyat.",
    elsewhere: (heldBy) =>
      heldBy === null
        ? "Este paquet de recuperació no conté la clau mestra."
        : `Este paquet de recuperació no conté la clau mestra. Està en el paquet de recuperació ${heldBy}.`,
    notKeyCode: "Este no és el codi QR de la clau mestra.",
  },
};

export function masterKeyFieldWords(locale: string): MasterKeyFieldWords {
  return MASTER_KEY_FIELD_WORDS[locale === "eu-ES" ? locale : packCoverLocaleFor(locale)];
}

type KeyRefusal = { code?: unknown; params?: Record<string, unknown> } | undefined;

export function refusedKeyName(refusal: KeyRefusal): string | undefined;
export function refusedKeyName(refusal: KeyRefusal, supplied: boolean): string | null | undefined;
/** A name identifies the expected key. Null means a confirmed mismatch without a name.
 * A missing opening key can give the same refusal and id, so needs the neutral line. */
export function refusedKeyName(refusal: KeyRefusal, supplied = false): string | null | undefined {
  if (refusal?.code !== "promotion.break_glass_invalid") return undefined;
  const { keyName, masterKeyId } = refusal.params ?? {};
  if (keyName !== undefined)
    return typeof keyName === "string" && keyName.trim() ? keyName : undefined;
  return supplied && typeof masterKeyId === "string" && /^[a-f0-9]{16}$/i.test(masterKeyId)
    ? null
    : undefined;
}
