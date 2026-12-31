const en = {
  cannot: "Cannot work",
  works_only: "Works only",
  prefers_not: "Prefers not to work",
  prefers: "Prefers to work",
  every: "every day",
  any: "any day",
  allDay: "all day",
  on: "on ",
  from: "from ",
  until: "until ",
  days: "Sundays Mondays Tuesdays Wednesdays Thursdays Fridays Saturdays",
  range: (a: string, b: string) => a + " to " + b,
};
const es = {
  cannot: "No puede trabajar",
  works_only: "Solo trabaja",
  prefers_not: "Prefiere no trabajar",
  prefers: "Prefiere trabajar",
  every: "todos los días",
  any: "ningún día",
  allDay: "todo el día",
  on: "los ",
  from: "desde el ",
  until: "hasta el ",
  days: "domingos lunes martes miércoles jueves viernes sábados",
  range: (a: string, b: string) => "de " + a + " a " + b,
};
const ca = {
  cannot: "No pot treballar",
  works_only: "Només treballa",
  prefers_not: "Prefereix no treballar",
  prefers: "Prefereix treballar",
  every: "cada dia",
  any: "cap dia",
  allDay: "tot el dia",
  on: "els ",
  from: "des del dia ",
  until: "fins al dia ",
  days: "diumenges dilluns dimarts dimecres dijous divendres dissabtes",
  range: es.range,
};
const gl = {
  cannot: "Non pode traballar",
  works_only: "Só traballa",
  prefers_not: "Prefire non traballar",
  prefers: "Prefire traballar",
  every: "todos os días",
  any: "ningún día",
  allDay: "todo o día",
  on: "os ",
  from: "desde o ",
  until: "ata o ",
  days: "domingos luns martes mércores xoves venres sábados",
  range: es.range,
};
export const eu = {
  cannot: "Ezin du lan egin",
  works_only: "Egun hauetan bakarrik egiten du lan",
  only: "Soilik ",
  works: " egiten du lan",
  prefers_not: "Nahiago du lanik ez egin",
  prefers: "Nahiago du lan egin",
  every: "egunero",
  any: "inongo egunetan",
  allDay: "egun osoan",
  on: "",
  from: "Hasiera: ",
  until: "Amaiera: ",
  days: "igandeetan astelehenetan astearteetan asteazkenetan ostegunetan ostiraletan larunbatetan",
  range: (a: string, b: string) => a.replace(/e?a$/, "") + "etik " + b.replace(/e?a$/, "") + "era",
};
export function limitWords(locale: string) {
  switch (locale.split("-")[0]) {
    case "es":
      return es;
    case "ca":
      return locale === "ca-ES-valencia"
        ? { ...ca, prefers_not: "Preferix no treballar", prefers: "Preferix treballar" }
        : ca;
    case "gl":
      return gl;
    case "eu":
      return eu;
    default:
      return en;
  }
}
