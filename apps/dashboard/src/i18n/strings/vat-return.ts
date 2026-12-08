import type { StringKey } from "../strings.js";

export const catalanVatReturn = {
  "vat_return.title": "Declaració de l’IVA (model 303)",
  "vat_return.intro":
    "Descarrega aquest fitxer per presentar-lo a l’AEAT (presentació mitjançant fitxer). Des d’aquí no s’envia res. Demana al teu assessor que el revisi abans de presentar-lo. El fitxer no inclou les rectificacions ni els tiquets emesos després del tancament del període. Descarrega també les correccions abans de presentar la declaració.",
  "vat_return.year": "Exercici",
  "vat_return.period": "Període",
  "vat_return.quarters": "Trimestres",
  "vat_return.months": "Mesos",
  "vat_return.quarter_1": "1r trimestre (1T)",
  "vat_return.quarter_2": "2n trimestre (2T)",
  "vat_return.quarter_3": "3r trimestre (3T)",
  "vat_return.quarter_4": "4t trimestre (4T)",
  "vat_return.declaration_type": "Tipus de declaració",
  "vat_return.choose_type": "Tria un tipus",
  "vat_return.type_C": "C — Sol·licitud de compensació",
  "vat_return.type_D": "D — Devolució",
  "vat_return.type_G": "G — Ingrés en compte corrent tributari",
  "vat_return.type_I": "I — Ingrés",
  "vat_return.type_N": "N — Sense activitat o resultat zero",
  "vat_return.type_V": "V — Devolució en compte corrent tributari",
  "vat_return.type_required": "Tria un tipus de declaració",
  "vat_return.year_refused": "L’exercici indicat no és vàlid",
  "vat_return.period_refused": "El període indicat no correspon a cap mes ni trimestre vàlid",
  "vat_return.type_refused": "El tipus de declaració indicat no és vàlid",
  "vat_return.download": "Descarrega el fitxer",
  "vat_return.download_corrections": "Descarrega les correccions (XLSX)",
} satisfies Record<Extract<StringKey, `vat_return.${string}`>, string>;

export const valencianVatReturn = {
  "vat_return.intro":
    "Descarrega este fitxer per a presentar-lo a l’AEAT (presentació mitjançant fitxer). Des d’ací no s’envia res. Demana al teu assessor que el revise abans de presentar-lo. El fitxer no inclou les rectificacions ni els tiquets emesos després del tancament del període. Descarrega també les correccions abans de presentar la declaració.",
} satisfies Partial<typeof catalanVatReturn>;
