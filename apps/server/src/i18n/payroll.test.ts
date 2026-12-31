import { expect, it } from "vitest";
import { payrollWords } from "./payroll.js";
import { tipSheetWords } from "./accountant-export-tips.js";
it("names the payroll columns and distinguishes time off from paid hours", () => {
  const w = payrollWords.es;
  expect([
    w.name,
    w.worked,
    w.contract,
    w.forecast,
    w.year,
    w.part,
    w.full,
    w.changes + " · " + w.part,
    w.changes + " · " + w.full,
    w.days,
    w.owed + " · 30 dic 2026",
    w.makeUp + " · 30 dic 2026",
    w.left + " · 30 dic 2026",
    w.night,
    w.public,
    tipSheetWords.es.amount,
  ]).toEqual([
    "Nombre",
    "Horas trabajadas",
    "Horas de contrato",
    "Diferencia a fin de mes, con el cuadrante",
    "Diferencia anual",
    "Horas complementarias",
    "Horas extraordinarias",
    "Cambios de meses anteriores · Horas complementarias",
    "Cambios de meses anteriores · Horas extraordinarias",
    "Días de vacaciones en nómina",
    "Horas pendientes de librar · 30 dic 2026",
    "Horas por recuperar · 30 dic 2026",
    "Vacaciones pendientes · 30 dic 2026",
    "Horas nocturnas",
    "Horas en festivos",
    "Propinas (EUR)",
  ]);
  expect(w.ended).toBe("contrato terminado el");
});
it.each([
  ["en", "Extra hours on payroll, part time", "Extra hours on payroll, full time"],
  ["ca-ES", "Hores complementàries", "Hores extraordinàries"],
  ["ca-ES-valencia", "Hores complementàries", "Hores extraordinàries"],
  ["gl-ES", "Horas complementarias", "Horas extraordinarias"],
] as const)("keeps the legal names in order in %s", (lang, part, full) => {
  expect([payrollWords[lang].part, payrollWords[lang].full]).toEqual([part, full]);
});
