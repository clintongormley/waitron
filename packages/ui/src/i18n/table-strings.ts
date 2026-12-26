const tableEnglish = {
  loading: "Loading",
  expand: "Expand",
  collapse: "Collapse",
  selectRow: "Select row",
  selectAll: "Select all",
};
const tableSpanish = {
  loading: "Cargando",
  expand: "Expandir",
  collapse: "Contraer",
  selectRow: "Seleccionar fila",
  selectAll: "Seleccionar todo",
};
const tableCatalan = {
  loading: "S’està carregant",
  expand: "Desplega",
  collapse: "Replega",
  selectRow: "Selecciona la fila",
  selectAll: "Selecciona-ho tot",
};

export const tableWords: Readonly<Record<string, typeof tableEnglish>> = {
  en: tableEnglish,
  es: tableSpanish,
  ca: tableCatalan,
  eu: {
    loading: "Kargatzen",
    expand: "Zabaldu",
    collapse: "Tolestu",
    selectRow: "Hautatu errenkada",
    selectAll: "Hautatu dena",
  },
  gl: {
    loading: "Cargando",
    expand: "Expande",
    collapse: "Contrae",
    selectRow: "Selecciona a fila",
    selectAll: "Selecciona todo",
  },
};

export function tableDefaultWords(locale: string) {
  const language = locale.toLowerCase().split("-")[0]!;
  return Object.hasOwn(tableWords, language) ? tableWords[language]! : tableEnglish;
}
