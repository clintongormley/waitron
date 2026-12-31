import { pickLocale } from "@waitron/dashboard-kit";
const words = {
  restBetween: {
    en: "{time} rest between working days",
    es: "{time} de descanso entre jornadas",
    "ca-ES": "{time} de descans entre jornades",
    "gl-ES": "{time} de descanso entre xornadas",
    "eu-ES": "{time} atseden lanegunen artean",
  },
  title: {
    en: "Contract for {name}",
    es: "Contrato de {name}",
    "ca-ES": "Contracte de {name}",
    "gl-ES": "Contrato de {name}",
    "eu-ES": "{name} erabiltzailearen kontratua",
  },
  contract: {
    en: "Contract",
    es: "Contrato",
    "ca-ES": "Contracte",
    "gl-ES": "Contrato",
    "eu-ES": "Kontratua",
  },
  starts: {
    en: "Start date",
    es: "Fecha de inicio",
    "ca-ES": "Data d’inici",
    "gl-ES": "Data de inicio",
    "eu-ES": "Hasiera-data",
  },
  ends: {
    en: "End date",
    es: "Fecha de fin",
    "ca-ES": "Data de fi",
    "gl-ES": "Data de fin",
    "eu-ES": "Amaiera-data",
  },
  working: {
    en: "Working time",
    es: "Jornada",
    "ca-ES": "Jornada",
    "gl-ES": "Xornada",
    "eu-ES": "Lanaldia",
  },
  full: {
    en: "Full time",
    es: "Completa",
    "ca-ES": "Completa",
    "gl-ES": "Completa",
    "eu-ES": "Osoa",
  },
  part: {
    en: "Part time",
    es: "Parcial",
    "ca-ES": "Parcial",
    "gl-ES": "Parcial",
    "eu-ES": "Partziala",
  },
  weekly: {
    en: "Hours a week",
    es: "Horas por semana",
    "ca-ES": "Hores per setmana",
    "gl-ES": "Horas por semana",
    "eu-ES": "Orduak astean",
  },
  profile: {
    en: "Rule profile",
    es: "Perfil de reglas",
    "ca-ES": "Perfil de regles",
    "gl-ES": "Perfil de regras",
    "eu-ES": "Arauen profila",
  },
  noHours: {
    en: "No fixed hours",
    es: "Sin horas fijas",
    "ca-ES": "Sense hores fixes",
    "gl-ES": "Sen horas fixas",
    "eu-ES": "Ordu finkorik gabe",
  },
  add: {
    en: "Add contract",
    es: "Añadir contrato",
    "ca-ES": "Afegeix un contracte",
    "gl-ES": "Engade un contrato",
    "eu-ES": "Gehitu kontratua",
    "ca-ES-valencia": "Afig un contracte",
  },
  remove: {
    en: "Remove this change",
    es: "Quitar este cambio",
    "ca-ES": "Treu aquest canvi",
    "gl-ES": "Retira este cambio",
    "eu-ES": "Kendu aldaketa hau",
    "ca-ES-valencia": "Trau este canvi",
  },
  done: { en: "Done", es: "Listo", "ca-ES": "Fet", "gl-ES": "Feito", "eu-ES": "Eginda" },
  conflict: {
    en: "Not saved. Someone changed this contract while you were editing. Your changes are kept until you reload.",
    es: "No se ha guardado. Alguien cambió este contrato mientras editabas. Tus cambios se conservan hasta que recargues.",
    "ca-ES":
      "No s’ha desat. Algú ha canviat aquest contracte mentre l’editaves. Els canvis es conserven fins que tornis a carregar les dades.",
    "gl-ES":
      "Non se gardou. Alguén cambiou este contrato mentres o editabas. Os cambios consérvanse ata que volvas cargar os datos.",
    "eu-ES":
      "Ez da gorde. Norbaitek kontratua aldatu du editatzen ari zinen bitartean. Aldaketak berriro kargatu arte gordeko dira.",
    "ca-ES-valencia":
      "No s’ha guardat. Algú ha canviat este contracte mentre l’editaves. Els canvis es conserven fins que tornes a carregar les dades.",
  },
  overlap: {
    en: "Overlaps another contract ({dates}).",
    es: "Coincide con otro contrato ({dates}).",
    "ca-ES": "Coincideix amb un altre contracte ({dates}).",
    "gl-ES": "Coincide con outro contrato ({dates}).",
    "eu-ES": "Beste kontratu batekin gainjartzen da ({dates}).",
    "ca-ES-valencia": "Coincidix amb un altre contracte ({dates}).",
  },
  order: {
    en: "The end date is before the start date.",
    es: "La fecha de fin es anterior a la de inicio.",
    "ca-ES": "La data de fi és anterior a la d’inici.",
    "gl-ES": "A data de fin é anterior á de inicio.",
    "eu-ES": "Amaiera-data hasiera-data baino lehenagokoa da.",
  },
  range: {
    en: "Hours must be between 0 and 168.",
    es: "Las horas deben estar entre 0 y 168.",
    "ca-ES": "Les hores han d’estar entre 0 i 168.",
    "gl-ES": "As horas deben estar entre 0 e 168.",
    "eu-ES": "Ordu kopuruak 0 eta 168 artean egon behar du.",
  },
};
export function contractText(key: keyof typeof words) {
  return pickLocale(words[key]);
}
