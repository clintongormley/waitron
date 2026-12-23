import { expect, it } from "vitest";
import { readStateCopy } from "./read-state-strings.js";

it.each(["ca-ES", "ca-ES-valencia", "CA-ES"])("uses Catalan read labels for %s", (locale) => {
  expect(readStateCopy(locale)).toEqual({
    waiting: "Esperant el servidor…",
    retry: "Torna-ho a provar",
    unreachable: "No es pot connectar amb el servidor.",
  });
});

it.each(["es", "es-ES"])("uses Spanish read labels for %s", (locale) => {
  expect(readStateCopy(locale)).toEqual({
    waiting: "Esperando al servidor…",
    retry: "Reintentar",
    unreachable: "No se puede conectar con el servidor.",
  });
});

it("uses Galician read labels", () => {
  expect(readStateCopy("gl-ES")).toEqual({
    waiting: "Aínda agardando polo servidor…",
    retry: "Téntao de novo",
    unreachable: "Non se pode conectar co servidor.",
  });
});

it.each(["en-GB", "und"])("uses English read labels for %s", (locale) => {
  expect(readStateCopy(locale)).toEqual({
    waiting: "Still waiting for the box…",
    retry: "Try again",
    unreachable: "Can't reach the box.",
  });
});

it("uses Basque while waiting and after a failed read", () => {
  expect(readStateCopy("eu-ES")).toEqual({
    waiting: "Waitron zerbitzariaren erantzunaren zain…",
    retry: "Saiatu berriro",
    unreachable: "Ezin da Waitron zerbitzariarekin konektatu.",
  });
});
