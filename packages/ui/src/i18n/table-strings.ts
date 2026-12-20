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

export function tableDefaultWords(locale: string) {
  const language = locale.toLowerCase().split("-")[0];
  if (language === "es") return tableSpanish;
  if (language === "ca") return tableCatalan;
  return tableEnglish;
}
