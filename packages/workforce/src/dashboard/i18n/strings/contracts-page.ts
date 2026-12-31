import { pickLocale } from "@waitron/dashboard-kit";
const words = {
  unavailable: {
    en: "This contract could not be opened.",
    es: "No se ha podido abrir este contrato.",
    "ca-ES": "No s’ha pogut obrir aquest contracte.",
    "ca-ES-valencia": "No s’ha pogut obrir este contracte.",
    "gl-ES": "Non se puido abrir este contrato.",
    "eu-ES": "Ezin izan da kontratu hau ireki.",
  },
  rule: { en: "Rule", es: "Regla", "ca-ES": "Regla", "gl-ES": "Regra", "eu-ES": "Araua" },
  add: {
    en: "Add rule",
    es: "Añadir regla",
    "ca-ES": "Afegeix una regla",
    "gl-ES": "Engadir regra",
    "eu-ES": "Gehitu araua",
  },
  remove: { en: "Remove", es: "Quitar", "ca-ES": "Treu", "gl-ES": "Quitar", "eu-ES": "Kendu" },
  check: {
    en: "Check this rule",
    es: "Comprobar esta regla",
    "ca-ES": "Comprova aquesta regla",
    "gl-ES": "Comprobar esta regra",
    "eu-ES": "Egiaztatu arau hau",
  },
  contracts: {
    en: "Contracts",
    es: "Contratos",
    "ca-ES": "Contractes",
    "gl-ES": "Contratos",
    "eu-ES": "Kontratuak",
  },
  search: {
    en: "Search contracts",
    es: "Buscar contratos",
    "ca-ES": "Cerca contractes",
    "gl-ES": "Buscar contratos",
    "eu-ES": "Bilatu kontratuak",
  },
  empty: {
    en: "No people",
    es: "No hay personas",
    "ca-ES": "No hi ha persones",
    "gl-ES": "Non hai persoas",
    "eu-ES": "Ez dago pertsonarik",
  },
  missing: {
    en: "No contract",
    es: "Sin contrato",
    "ca-ES": "Sense contracte",
    "gl-ES": "Sen contrato",
    "eu-ES": "Kontraturik gabe",
  },
  ended: {
    en: "Ended {date}",
    es: "Terminó el {date}",
    "ca-ES": "Va acabar el {date}",
    "gl-ES": "Rematou o {date}",
    "eu-ES": "Amaiera: {date}",
  },
  any: {
    en: "Any profile",
    es: "Cualquier perfil",
    "ca-ES": "Qualsevol perfil",
    "gl-ES": "Calquera perfil",
    "eu-ES": "Edozein profil",
  },
  custom: {
    en: "Custom rules",
    es: "Reglas propias",
    "ca-ES": "Regles pròpies",
    "gl-ES": "Regras propias",
    "eu-ES": "Arau propioak",
  },
};
export function pageText(key: keyof typeof words) {
  return pickLocale(words[key]);
}
