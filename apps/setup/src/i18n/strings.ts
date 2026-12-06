import { handoverCa, handoverEn, handoverEs, handoverValencia } from "./strings/handover.js";
import { finishCa, finishEn, finishEs, finishValencia } from "./strings/finish.js";
import { restoreCa, restoreEn, restoreEs, restoreValencia } from "./strings/restore.js";
import { shellCa, shellEn, shellEs, shellValencia } from "./strings/shell.js";
import { startCa, startEn, startEs, startValencia } from "./strings/start.js";
import { venueCa, venueEn, venueEs, venueValencia } from "./strings/venue.js";

export const commonEn = {
  "form.invalid_field": "1 field is not valid.",
  "form.invalid_fields": "{count} fields are not valid.",
  "unsaved.heading": "Discard unsaved changes?",
  "unsaved.message": "Your changes have not been saved.",
  "unsaved.keep": "Keep editing",
  "unsaved.discard": "Discard changes",
  "file_input.drop": "Drop a file here",
  "file_input.choose": "Choose file",
  "file_input.replace": "Choose another file",
  "file_input.preview": "Selected file preview",
} as const;

export const commonCa: Record<keyof typeof commonEn, string> = {
  "form.invalid_field": "1 camp no és vàlid.",
  "form.invalid_fields": "{count} camps no són vàlids.",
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
  "form.invalid_field": "1 campo no es válido.",
  "form.invalid_fields": "{count} campos no son válidos.",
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
