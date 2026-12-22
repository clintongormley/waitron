import { expect, it } from "vitest";
import { tableDefaultWords } from "./table-strings.js";

it.each(["ca-ES", "ca-ES-valencia", "CA-ES"])("uses Catalan table words for %s", (locale) => {
  expect(tableDefaultWords(locale)).toEqual({
    loading: "S’està carregant",
    expand: "Desplega",
    collapse: "Replega",
    selectRow: "Selecciona la fila",
    selectAll: "Selecciona-ho tot",
  });
});

it.each(["es", "es-ES"])("uses Spanish table words for %s", (locale) => {
  expect(tableDefaultWords(locale)).toEqual({
    loading: "Cargando",
    expand: "Expandir",
    collapse: "Contraer",
    selectRow: "Seleccionar fila",
    selectAll: "Seleccionar todo",
  });
});

it.each(["en-GB", "fr-FR", ""])("uses English table words for %j", (locale) => {
  expect(tableDefaultWords(locale)).toEqual({
    loading: "Loading",
    expand: "Expand",
    collapse: "Collapse",
    selectRow: "Select row",
    selectAll: "Select all",
  });
});

it("uses Galician table words for gl-ES", () => {
  expect(tableDefaultWords("gl-ES")).toEqual({
    loading: "Cargando",
    expand: "Expande",
    collapse: "Contrae",
    selectRow: "Selecciona a fila",
    selectAll: "Selecciona todo",
  });
});
