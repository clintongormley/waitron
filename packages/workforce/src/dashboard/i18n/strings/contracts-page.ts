import { centsToDecimal, formatMoney } from "@waitron/shared";
import type { PayTerms } from "../../../work-cost.js";
import { currentLocale, pickLocale } from "@waitron/dashboard-kit";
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
  paidBy: {
    en: "Paid by",
    es: "Se paga por",
    "ca-ES": "Es paga per",
    "gl-ES": "Págase por",
    "eu-ES": "Ordainketa",
  },
  hourlyWage: {
    en: "Hourly wage",
    es: "Salario por hora",
    "ca-ES": "Salari per hora",
    "gl-ES": "Salario por hora",
    "eu-ES": "Orduko soldata",
  },
  holidays: {
    en: "Paid holidays",
    es: "Vacaciones pagadas",
    "ca-ES": "Vacances pagades",
    "gl-ES": "Vacacións pagadas",
    "eu-ES": "Ordaindutako oporrak",
  },
  social: {
    en: "Social security",
    es: "Seguridad Social",
    "ca-ES": "Seguretat Social",
    "gl-ES": "Seguridade Social",
    "eu-ES": "Gizarte Segurantza",
  },
  hourCost: {
    en: "One hour of work costs",
    es: "Una hora de trabajo cuesta",
    "ca-ES": "Una hora de feina costa",
    "gl-ES": "Unha hora de traballo custa",
    "eu-ES": "Lanordu baten kostua",
  },
  hourly: { en: "Hour", es: "Hora", "ca-ES": "Hora", "gl-ES": "Hora", "eu-ES": "Ordua" },
  monthly: { en: "Month", es: "Mes", "ca-ES": "Mes", "gl-ES": "Mes", "eu-ES": "Hilabetea" },
  yearly: { en: "Year", es: "Año", "ca-ES": "Any", "gl-ES": "Ano", "eu-ES": "Urtea" },
  gross: {
    en: "Gross wage",
    es: "Salario bruto",
    "ca-ES": "Salari brut",
    "gl-ES": "Salario bruto",
    "eu-ES": "Soldata gordina",
  },
  beforeHoliday: {
    en: "Gross wage before holiday pay",
    es: "Salario bruto sin la parte de vacaciones",
    "ca-ES": "Salari brut sense la part de vacances",
    "gl-ES": "Salario bruto sen a parte de vacacións",
    "eu-ES": "Soldata gordina oporren ordainsaririk gabe",
  },
  payments: {
    en: "Payments a year",
    es: "Pagas al año",
    "ca-ES": "Pagues a l’any",
    "gl-ES": "Pagas ao ano",
    "eu-ES": "Ordainsariak urtean",
  },
  extra: {
    en: "Extra hour",
    es: "Hora adicional",
    "ca-ES": "Hora addicional",
    "gl-ES": "Hora adicional",
    "eu-ES": "Ordu gehigarria",
  },
  extraIfPaid: {
    en: "Extra hour, if paid",
    es: "Hora adicional, si se paga",
    "ca-ES": "Hora addicional, si es paga",
    "gl-ES": "Hora adicional, se se paga",
    "eu-ES": "Ordu gehigarria, ordainduz gero",
  },
  extraRange: {
    en: "The amount must be 0 or more, with up to two decimals and no thousands separator.",
    es: "El importe debe ser 0 o más, con dos decimales como máximo y sin separador de miles.",
    "ca-ES":
      "L’import ha de ser 0 o més, amb dos decimals com a màxim i sense separador de milers.",
    "gl-ES":
      "O importe debe ser 0 ou máis, con dous decimais como máximo e sen separador de millares.",
    "eu-ES":
      "Zenbatekoak 0 edo handiagoa izan behar du, gehienez bi hamartarrekin eta milakoen bereizlerik gabe.",
  },
  positive: {
    en: "The wage must be above 0, with up to two decimals and no thousands separator.",
    es: "El salario debe ser mayor que 0, con dos decimales como máximo y sin separador de miles.",
    "ca-ES":
      "El salari ha de ser superior a 0, amb dos decimals com a màxim i sense separador de milers.",
    "gl-ES":
      "O salario debe ser maior que 0, con dous decimais como máximo e sen separador de millares.",
    "eu-ES":
      "Soldatak 0 baino handiagoa izan behar du, gehienez bi hamartarrekin eta milakoen bereizlerik gabe.",
  },
  paymentRange: {
    en: "Payments must be between 12 and 16.",
    es: "Debe haber entre 12 y 16 pagas.",
    "ca-ES": "Hi ha d’haver entre 12 i 16 pagues.",
    "gl-ES": "Debe haber entre 12 e 16 pagas.",
    "eu-ES": "12 eta 16 ordainsari artean egon behar dira.",
  },
  pay: { en: "Pay", es: "Salario", "ca-ES": "Salari", "gl-ES": "Salario", "eu-ES": "Soldata" },
  hour: {
    en: "{amount} an hour",
    es: "{amount} por hora",
    "ca-ES": "{amount} per hora",
    "gl-ES": "{amount} por hora",
    "eu-ES": "{amount} orduko",
  },
  month: {
    en: "{amount} a month",
    es: "{amount} al mes",
    "ca-ES": "{amount} al mes",
    "gl-ES": "{amount} ao mes",
    "eu-ES": "{amount} hilean",
  },
  year: {
    en: "{amount} a year",
    es: "{amount} al año",
    "ca-ES": "{amount} a l’any",
    "gl-ES": "{amount} ao ano",
    "eu-ES": "{amount} urtean",
  },
  keepPay: {
    en: "Keep this pay",
    es: "Mantener este salario",
    "ca-ES": "Mantén aquest salari",
    "ca-ES-valencia": "Mantín este salari",
    "gl-ES": "Manter este salario",
    "eu-ES": "Mantendu soldata hau",
  },
  noWageOnDate: {
    en: "There is no wage on this date.",
    es: "No hay salario en esta fecha.",
    "ca-ES": "No hi ha salari en aquesta data.",
    "ca-ES-valencia": "No hi ha salari en esta data.",
    "gl-ES": "Non hai salario nesta data.",
    "eu-ES": "Ez dago soldatarik data honetan.",
  },
  checkPay: {
    en: "Hours changed, check the pay",
    es: "Han cambiado las horas, revisa el salario",
    "ca-ES": "Han canviat les hores, revisa el salari",
    "gl-ES": "Cambiaron as horas, revisa o salario",
    "eu-ES": "Orduak aldatu dira, egiaztatu soldata",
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

export function wageText(pay: PayTerms) {
  return pageText(pay.unit).replace(
    "{amount}",
    formatMoney(centsToDecimal(pay.amountCents), currentLocale()),
  );
}
