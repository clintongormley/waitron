import { contractsLabel } from "./i18n/strings/contracts-page.js";
import { profilesLabel } from "./i18n/strings/contracts.js";

function labels(locale: keyof typeof contractsLabel) {
  return { "nav.contracts": contractsLabel[locale], "contracts.profiles": profilesLabel[locale] };
}

export const WORKFORCE_STRINGS = {
  en: { ...labels("en"), "nav.hours": "Hours" },
  es: { ...labels("es"), "nav.hours": "Horas" },
  "ca-ES": { ...labels("ca-ES"), "nav.hours": "Hores" },
  "eu-ES": { ...labels("eu-ES"), "nav.hours": "Orduak" },
  "gl-ES": { ...labels("gl-ES"), "nav.hours": "Horas" },
};
