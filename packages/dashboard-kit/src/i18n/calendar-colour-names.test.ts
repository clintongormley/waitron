import { afterEach, expect, it } from "vitest";
import { calendarColourName } from "./calendar-colour-names.js";
import { setLocale } from "../i18n.js";

afterEach(() => setLocale("en"));

it.each([
  ["red", "Red", "Rojo"],
  ["orange", "Orange", "Naranja"],
  ["amber", "Amber", "Ámbar"],
  ["yellow", "Yellow", "Amarillo"],
  ["lime", "Lime", "Lima"],
  ["green", "Green", "Verde"],
  ["teal", "Teal", "Turquesa"],
  ["cyan", "Cyan", "Cian"],
  ["sky", "Sky", "Celeste"],
  ["blue", "Blue", "Azul"],
  ["indigo", "Indigo", "Índigo"],
  ["purple", "Purple", "Morado"],
  ["magenta", "Magenta", "Magenta"],
  ["pink", "Pink", "Rosa"],
  ["brown", "Brown", "Marrón"],
  ["grey", "Grey", "Gris"],
] as const)("names the calendar colour %s in both languages", (colour, en, es) => {
  expect(calendarColourName(colour, "en")).toBe(en);
  expect(calendarColourName(colour, "es")).toBe(es);
});

it("uses the current Dashboard language when no locale is supplied", () => {
  setLocale("es");
  expect(calendarColourName("teal")).toBe("Turquesa");
});

it.each([
  ["ca-ES", "Vermell", "Blau"],
  ["ca-ES-valencia", "Roig", "Blau"],
  ["eu-ES", "Gorria", "Urdina"],
  ["gl-ES", "Vermello", "Azul"],
] as const)("names red and blue in the shared colour picker in %s", (locale, red, blue) => {
  expect(calendarColourName("red", locale)).toBe(red);
  expect(calendarColourName("blue", locale)).toBe(blue);
});
