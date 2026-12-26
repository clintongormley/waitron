import type { FileInputCopy } from "@waitron/ui/src/components/wt-file-input.js";
import type { CustodyLocale } from "./custodian/strings.js";

const ca: FileInputCopy = {
  drop: "Deixa anar aquí un fitxer",
  choose: "Tria un fitxer",
  replace: "Tria un altre fitxer",
  previewAlt: "Previsualització del fitxer triat",
};

export const fileInputCopy: Record<CustodyLocale, FileInputCopy> = {
  "ca-ES": ca,
  "ca-ES-valencia": { ...ca, drop: "Deixa anar ací un fitxer" },
  "eu-ES": {
    drop: "Jaregin fitxategi bat hemen",
    choose: "Aukeratu fitxategia",
    replace: "Aukeratu beste fitxategi bat",
    previewAlt: "Aukeratutako fitxategiaren aurrebista",
  },
  en: {
    drop: "Drop a file here",
    choose: "Choose file",
    replace: "Choose another file",
    previewAlt: "Selected file preview",
  },
  es: {
    drop: "Suelta aquí un archivo",
    choose: "Elegir archivo",
    replace: "Elegir otro archivo",
    previewAlt: "Vista previa del archivo elegido",
  },
};
