import { finishEu } from "./strings/finish-eu.js";
import { handoverEu } from "./strings/handover-eu.js";
import { restoreEu } from "./strings/restore-eu.js";
import { shellEu } from "./strings/shell-eu.js";
import { startEu } from "./strings/start-eu.js";
import { venueEu } from "./strings/venue-eu.js";
import { finishGl } from "./strings/finish-gl.js";
import { handoverGl } from "./strings/handover-gl.js";
import { restoreGl } from "./strings/restore-gl.js";
import { shellGl } from "./strings/shell-gl.js";
import { startGl } from "./strings/start-gl.js";
import { venueGl } from "./strings/venue-gl.js";
import { handoverCa, handoverEn, handoverEs, handoverValencia } from "./strings/handover.js";
import { finishCa, finishEn, finishEs, finishValencia } from "./strings/finish.js";
import { restoreCa, restoreEn, restoreEs, restoreValencia } from "./strings/restore.js";
import { shellCa, shellEn, shellEs, shellValencia } from "./strings/shell.js";
import { startCa, startEn, startEs, startValencia } from "./strings/start.js";
import { venueCa, venueEn, venueEs, venueValencia } from "./strings/venue.js";

export const commonEn = {
  "unsaved.heading": "Discard unsaved changes?",
  "unsaved.message": "Your changes have not been saved.",
  "unsaved.keep": "Keep editing",
  "unsaved.discard": "Discard changes",
  "file_input.drop": "Drop a file here",
  "file_input.choose": "Choose file",
  "file_input.replace": "Choose another file",
  "file_input.preview": "Selected file preview",
} as const;

const commonGl: Record<keyof typeof commonEn, string> = {
  "unsaved.heading": "Queres descartar os cambios sen gardar?",
  "unsaved.message": "Os cambios aínda non se gardaron.",
  "unsaved.keep": "Continúa editando",
  "unsaved.discard": "Descarta os cambios",
  "file_input.drop": "Solta aquí un ficheiro",
  "file_input.choose": "Escolle un ficheiro",
  "file_input.replace": "Escolle outro ficheiro",
  "file_input.preview": "Vista previa do ficheiro seleccionado",
};

export const commonCa: Record<keyof typeof commonEn, string> = {
  "unsaved.heading": "Vols descartar els canvis sense desar?",
  "unsaved.message": "Els canvis encara no s’han desat.",
  "unsaved.keep": "Continua editant",
  "unsaved.discard": "Descarta els canvis",
  "file_input.drop": "Arrossega un fitxer aquí",
  "file_input.choose": "Tria un fitxer",
  "file_input.replace": "Tria un altre fitxer",
  "file_input.preview": "Previsualització del fitxer seleccionat",
};

export const commonValencia = {
  "unsaved.heading": "Vols descartar els canvis sense guardar?",
  "unsaved.message": "Els canvis encara no s’han guardat.",
  "file_input.drop": "Arrossega un fitxer ací",
} satisfies Partial<typeof commonCa>;

export const en = {
  ...commonEn,
  ...shellEn,
  ...startEn,
  ...venueEn,
  ...restoreEn,
  ...finishEn,
  ...handoverEn,
} as const;

export type StringKey = keyof typeof en;

export const es: Record<StringKey, string> = {
  "unsaved.heading": "¿Descartar los cambios sin guardar?",
  "unsaved.message": "Tus cambios no se han guardado.",
  "unsaved.keep": "Seguir editando",
  "unsaved.discard": "Descartar cambios",
  "file_input.drop": "Suelta aquí un archivo",
  "file_input.choose": "Elegir archivo",
  "file_input.replace": "Elegir otro archivo",
  "file_input.preview": "Vista previa del archivo elegido",
  ...shellEs,
  ...startEs,
  ...venueEs,
  ...restoreEs,
  ...finishEs,
  ...handoverEs,
};

export const catalogues: Record<string, Partial<Record<StringKey, string>>> = {
  "en-GB": en,
  "es-ES": es,
  "eu-ES": {
    "unsaved.heading": "Gorde gabeko aldaketak baztertu nahi dituzu?",
    "unsaved.message": "Aldaketak ez dira gorde.",
    "unsaved.keep": "Jarraitu editatzen",
    "unsaved.discard": "Baztertu aldaketak",
    "file_input.drop": "Jaregin fitxategia hemen",
    "file_input.choose": "Aukeratu fitxategia",
    "file_input.replace": "Aukeratu beste fitxategi bat",
    "file_input.preview": "Hautatutako fitxategiaren aurrebista",
    ...shellEu,
    ...startEu,
    ...venueEu,
    ...restoreEu,
    ...finishEu,
    ...handoverEu,
  },
  "gl-ES": {
    ...commonGl,
    ...finishGl,
    ...handoverGl,
    ...restoreGl,
    ...shellGl,
    ...startGl,
    ...venueGl,
  },
  "ca-ES": {
    ...commonCa,
    ...shellCa,
    ...startCa,
    ...venueCa,
    ...restoreCa,
    ...finishCa,
    ...handoverCa,
  },
  "ca-ES-valencia": {
    ...commonValencia,
    ...shellValencia,
    ...startValencia,
    ...venueValencia,
    ...restoreValencia,
    ...finishValencia,
    ...handoverValencia,
  },
};
