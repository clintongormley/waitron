import { pickLocale } from "@waitron/dashboard-kit";
const words = {
  listFailed: {
    en: "The contracts could not be loaded.",
    es: "No se han podido cargar los contratos.",
    "ca-ES": "No s’han pogut carregar els contractes.",
    "gl-ES": "Non se puideron cargar os contratos.",
    "eu-ES": "Ezin izan dira kontratuak kargatu.",
  },
  profilesFailed: {
    en: "The rule profiles could not be loaded.",
    es: "No se han podido cargar los perfiles de reglas.",
    "ca-ES": "No s’han pogut carregar els perfils de regles.",
    "gl-ES": "Non se puideron cargar os perfís de regras.",
    "eu-ES": "Ezin izan dira arau-profilak kargatu.",
  },
  profileUnavailable: {
    en: "This rule profile could not be opened.",
    es: "No se ha podido abrir este perfil de reglas.",
    "ca-ES": "No s’ha pogut obrir aquest perfil de regles.",
    "ca-ES-valencia": "No s’ha pogut obrir este perfil de regles.",
    "gl-ES": "Non se puido abrir este perfil de regras.",
    "eu-ES": "Ezin izan da arau-profil hau ireki.",
  },
  noRules: {
    en: "None",
    es: "Ninguna",
    "ca-ES": "Cap",
    "gl-ES": "Ningunha",
    "eu-ES": "Bat ere ez",
  },
  unavailable: {
    en: "This contract could not be opened.",
    es: "No se ha podido abrir este contrato.",
    "ca-ES": "No s’ha pogut obrir aquest contracte.",
    "ca-ES-valencia": "No s’ha pogut obrir este contracte.",
    "gl-ES": "Non se puido abrir este contrato.",
    "eu-ES": "Ezin izan da kontratu hau ireki.",
  },
  rule: { en: "Rule", es: "Regla", "ca-ES": "Regla", "gl-ES": "Regra", "eu-ES": "Araua" },
  maximum: {
    en: "At most",
    es: "Como máximo",
    "ca-ES": "Com a màxim",
    "gl-ES": "Como máximo",
    "eu-ES": "Gehienez",
  },
  minimum: {
    en: "At least",
    es: "Como mínimo",
    "ca-ES": "Com a mínim",
    "gl-ES": "Como mínimo",
    "eu-ES": "Gutxienez",
  },
  add: {
    en: "Add rule",
    es: "Añadir regla",
    "ca-ES": "Afegeix una regla",
    "ca-ES-valencia": "Afig una regla",
    "gl-ES": "Engade unha regra",
    "eu-ES": "Gehitu araua",
  },
  remove: {
    en: "Remove",
    es: "Quitar",
    "ca-ES": "Treu",
    "ca-ES-valencia": "Trau",
    "gl-ES": "Retira",
    "eu-ES": "Kendu",
  },
  check: {
    en: "Check this rule",
    es: "Comprobar esta regla",
    "ca-ES": "Comprova aquesta regla",
    "ca-ES-valencia": "Comprova esta regla",
    "gl-ES": "Comproba esta regra",
    "eu-ES": "Egiaztatu arau hau",
  },
  help: {
    en: "A rule profile sets the rules for several people. Custom rules apply to one contract only.",
    es: "Un perfil de reglas define las reglas de varias personas. Las reglas propias solo se aplican a un contrato.",
    "ca-ES":
      "Un perfil de regles defineix les regles de diverses persones. Les regles pròpies només s’apliquen a un contracte.",
    "ca-ES-valencia":
      "Un perfil de regles definix les regles de diverses persones. Les regles pròpies només s’apliquen a un contracte.",
    "gl-ES":
      "Un perfil de regras define as regras de varias persoas. As regras propias só se aplican a un contrato.",
    "eu-ES":
      "Arau-profil batek hainbat pertsonaren arauak zehazten ditu. Arau propioak kontratu bati bakarrik aplikatzen zaizkio.",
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
    "ca-ES-valencia": "Busca contractes",
    "gl-ES": "Busca contratos",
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
    "ca-ES": "Va acabar el dia {date}",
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

export const contractsLabel = words.contracts;
