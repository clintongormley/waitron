import { masterKeyFieldWords as fieldWords } from "@waitron/recovery-pack/src/i18n/master-key-field.js";
import { packCoverLocaleFor } from "@waitron/recovery-pack/src/i18n/pack-words.js";
import { currentLocale } from "./t.js";

export function wordsLanguage() {
  return packCoverLocaleFor(currentLocale());
}

export function masterKeyFieldWords() {
  if (currentLocale() === "eu-ES") return basqueFieldWords;
  return fieldWords(currentLocale());
}

export { refusedKeyName } from "@waitron/recovery-pack/src/i18n/master-key-field.js";

const basqueFieldWords: ReturnType<typeof fieldWords> = {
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
  notWhole: "Gako nagusia ez dago osorik.",
  wrongKey: (name) =>
    name === null
      ? "Gako nagusia ez da zuzena."
      : "Gako nagusia ez da zuzena. Behar den gakoaren data: " + name + ".",
  elsewhere: (number) =>
    number === null
      ? "Berreskuratze-pakete honek ez du gako nagusia."
      : "Berreskuratze-pakete honek ez du gako nagusia. " +
        number +
        ". berreskuratze-paketean dago.",
  scan: "Eskaneatu berreskuratze-paketea",
  scanning: "Jarri gako nagusiaren QR kodea kameraren aurrean.",
  notKeyCode: "Hau ez da gako nagusiaren QR kodea.",
  cameraFailed: "Kamera ez dago erabilgarri.",
  camera: "Kamera",
  stopScan: "Gelditu eskaneatzea",
};
