import { expect, it } from "vitest";
import { tableDefaultWords } from "./table-strings.js";

it.each(["ca-ES", "ca-ES-valencia", "CA-ES"])("uses Catalan table words for %s", (locale) => {
  expect(tableDefaultWords(locale)).toMatchObject({
    loading: "S’està carregant",
    filters: "Filtres",
    expand: "Desplega",
    collapse: "Replega",
    selectRow: "Selecciona la fila",
    selectAll: "Selecciona-ho tot",
  });
});

it.each(["es", "es-ES"])("uses Spanish table words for %s", (locale) => {
  expect(tableDefaultWords(locale)).toMatchObject({
    loading: "Cargando",
    filters: "Filtros",
    expand: "Expandir",
    collapse: "Contraer",
    selectRow: "Seleccionar fila",
    selectAll: "Seleccionar todo",
  });
});

it.each(["en-GB", "fr-FR", ""])("uses English table words for %j", (locale) => {
  expect(tableDefaultWords(locale)).toMatchObject({
    loading: "Loading",
    filters: "Filters",
    expand: "Expand",
    collapse: "Collapse",
    selectRow: "Select row",
    selectAll: "Select all",
  });
});

it("uses Galician table words for gl-ES", () => {
  expect(tableDefaultWords("gl-ES")).toMatchObject({
    loading: "Cargando",
    filters: "Filtros",
    expand: "Expande",
    collapse: "Contrae",
    selectRow: "Selecciona a fila",
    selectAll: "Selecciona todo",
  });
});

it("provides shared table controls without a dashboard catalogue", () => {
  expect(tableDefaultWords("eu-ES")).toMatchObject({
    filters: "Iragazkiak",
    customiseColumns: "Pertsonalizatu zutabeak",
  });
  expect(tableDefaultWords("gl-ES")).toMatchObject({
    filters: "Filtros",
    customiseColumns: "Personaliza as columnas",
  });
});
