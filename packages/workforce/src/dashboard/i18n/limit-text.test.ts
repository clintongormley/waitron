import { afterEach, expect, it } from "vitest";
import { currentLocale, setLocale } from "@waitron/dashboard-kit";
import type { LimitValues } from "../../person-limits.js";
import { limitKindText, limitSentence, limitWhenText } from "../limit-text.js";

const original = currentLocale();
afterEach(() => setLocale(original));
const limit: LimitValues = {
  kind: "cannot",
  weekdays: [2],
  startsAt: null,
  endsAt: null,
  fromDate: null,
  untilDate: null,
};
const morning: LimitValues = {
  ...limit,
  kind: "works_only",
  weekdays: [1, 2, 3, 4],
  startsAt: "09:00",
  endsAt: "14:00",
};
const friday = { ...morning, weekdays: [5], startsAt: "19:00", endsAt: "00:00" };

it.each([
  [
    "en",
    "Cannot work on Tuesdays.",
    "Prefers not to work on Sundays.",
    "Prefers to work on Saturdays.",
    "Works only Monday to Thursday, 09:00–14:00, and Fridays, 19:00–00:00.",
  ],
  [
    "es",
    "No puede trabajar los martes.",
    "Prefiere no trabajar los domingos.",
    "Prefiere trabajar los sábados.",
    "Solo trabaja de lunes a jueves, 09:00–14:00 y los viernes, 19:00–00:00.",
  ],
])("writes whole sentences with one verb in %s", (locale, cannot, negative, positive, only) => {
  setLocale(locale);
  expect(limitSentence([limit])).toBe(cannot);
  expect(limitSentence([{ ...limit, kind: "prefers_not", weekdays: [0] }])).toBe(negative);
  expect(limitSentence([{ ...limit, kind: "prefers", weekdays: [6] }])).toBe(positive);
  expect(limitSentence([morning, friday])).toBe(only);
});

it.each([
  ["ca-ES", "No pot treballar els dimarts."],
  ["ca-ES-valencia", "No pot treballar els dimarts."],
  ["gl-ES", "Non pode traballar os martes."],
  ["eu-ES", "Astearteetan ezin du lan egin."],
])("names the weekday in %s", (locale, text) => {
  setLocale(locale);
  expect(limitSentence([limit])).toBe(text);
});

it.each([
  [[2, 3], "Tuesdays and Wednesdays", "Martes y miércoles"],
  [[1, 3, 5], "Mondays, Wednesdays and Fridays", "Lunes, miércoles y viernes"],
  [[0, 1, 6], "Mondays, Saturdays and Sundays", "Lunes, sábados y domingos"],
  [[1, 2, 3, 4, 5], "Monday to Friday", "De lunes a viernes"],
  [[0, 1, 2, 3, 4, 5, 6], "Every day", "Todos los días"],
] as const)("names %j Monday first and keeps two days separate", (days, en, es) => {
  const entry = { ...limit, weekdays: [...days] };
  setLocale("en");
  expect(limitWhenText(entry)).toBe(en);
  setLocale("es");
  expect(limitWhenText(entry)).toBe(es);
});

it.each([
  ["2027-01-04", "2027-01-10", "4 – 10 Jan 2027", "4–10 ene 2027"],
  ["2026-11-30", "2026-12-06", "30 Nov – 6 Dec 2026", "30 nov – 6 dic 2026"],
  ["2026-12-28", "2027-01-03", "28 Dec 2026 – 3 Jan 2027", "28 dic 2026 – 3 ene 2027"],
  ["2027-01-04", null, "from 4 Jan 2027", "desde el 4 ene 2027"],
  [null, "2027-01-10", "until 10 Jan 2027", "hasta el 10 ene 2027"],
] as const)("shows dates %s to %s only where requested", (fromDate, untilDate, en, es) => {
  const entry = { ...friday, fromDate, untilDate };
  setLocale("en");
  expect(limitKindText(entry.kind)).toBe("Works only");
  expect(limitWhenText(entry, { dates: false })).toBe("Fridays, 19:00–00:00");
  expect(limitWhenText(entry, { dates: true }).replaceAll("\u00a0", " ")).toBe(
    "Fridays, 19:00–00:00, " + en,
  );
  setLocale("es");
  expect(limitWhenText(entry, { dates: true }).replaceAll("\u00a0", " ")).toBe(
    "Viernes, 19:00–00:00, " + es,
  );
});

it("inflects both ends of a Basque weekday range", () => {
  setLocale("eu-ES");
  expect(limitWhenText({ ...limit, weekdays: [1, 2, 3, 4, 5] })).toBe("Astelehenetik ostiralera");
  expect(limitWhenText({ ...limit, weekdays: [5, 6, 0] })).toBe("Ostiraletik igandera");
});
