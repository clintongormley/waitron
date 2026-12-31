import { it, expect } from "vitest";
import { contractText, stretchText, nightText } from "./shift-warnings.js";
it("names the stretch, the source and its limit", () => {
  expect(stretchText(360, 300, "Floor, full time", "en")).toBe(
    "6 h without a gap. Floor, full time: at most 5 h.",
  );
  expect(stretchText(360, 300, "Sala, jornada completa", "es")).toBe(
    "6 h sin interrupción. Sala, jornada completa: como máximo 5 h.",
  );
});
it("names the actual work and the full night window", () => {
  expect(nightText(75, 1320, 360, "Kitchen, full time", "en")).toBe(
    "1 h 15 min at night, 22:00–06:00. Kitchen, full time.",
  );
  expect(nightText(75, 1320, 360, "Cocina, jornada completa", "es")).toBe(
    "1 h 15 min de noche, 22:00–06:00. Cocina, jornada completa.",
  );
});
it("uses the business date for tense, including on the contract date", () => {
  const end = { endedOn: "2027-01-31" },
    start = { startsOn: "2027-02-01" };
  expect(contractText(end, "2027-01-31", "en")).toBe("Contract ends on 31\u00a0Jan 2027.");
  expect(contractText(end, "2027-02-01", "en")).toBe("Contract ended on 31\u00a0Jan 2027.");
  expect(contractText(start, "2027-01-31", "en")).toBe("Contract starts on 1\u00a0Feb 2027.");
  expect(contractText(start, "2027-02-02", "en")).toBe("Contract started on 1\u00a0Feb 2027.");
  expect(contractText(end, "2027-02-01", "es")).toBe("El contrato terminó el 31\u00a0ene 2027.");
});

it.each(["ca-ES", "ca-ES-valencia"])("introduces a contract date with the day in %s", (locale) => {
  expect(contractText({ endedOn: "2027-01-01" }, "2027-01-02", locale)).toContain("el dia 1\u00a0");
});

it.each(["ca-ES", "ca-ES-valencia"])(
  "lets the year wrap after the day and month in %s",
  (locale) => {
    expect(contractText({ endedOn: "2026-12-30" }, "2027-01-02", locale)).toContain(
      "30\u00a0de\u00a0des. 2026.",
    );
  },
);

it("lets the year wrap before the month and day in Basque", () => {
  expect(contractText({ endedOn: "2026-12-30" }, "2027-01-02", "eu-ES")).toContain(
    "2026 abe.\u00a030(a).",
  );
});
