import type { StringKey } from "./i18n/strings.js";

export const RECEIPT_LANGUAGES: Readonly<Record<string, { selectionLabel: StringKey }>> = {
  "es-ES": { selectionLabel: "venue.locale.es_es" },
  "ca-ES": { selectionLabel: "venue.locale.ca_es" },
  "ca-ES-valencia": { selectionLabel: "venue.locale.ca_es_valencia" },
  "gl-ES": { selectionLabel: "venue.locale.gl_es" },
  "eu-ES": { selectionLabel: "venue.locale.eu_es" },
};
