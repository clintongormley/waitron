import { expect, it } from "vitest";
import { boxEmailMessage } from "../box-alert-email.js";

it.each([
  ["ca-ES", "Aquest", "servei", "desar"],
  ["ca-ES-valencia", "Este", "servici", "guardar"],
] as const)("uses regional alert wording in %s", (locale, article, service, save) => {
  const message = (code: Parameters<typeof boxEmailMessage>[0]) =>
    boxEmailMessage(code, locale, "Bistro");
  expect(message("start.replaced").subject).toBe(
    "Bistro: " + article + " servidor s’ha substituït",
  );
  expect(message("clock.unusable").text).toContain(service + " d’hora");
  expect(message("storage.space_low").text).toContain("no es podrà " + save + " res");
  expect(message("storage.disk_full").subject).toContain("no es pot " + save + " res");
  expect(
    boxEmailMessage("clock.corrected", locale, "Bistro", { person: "Ben", source: "admin" }).text,
  ).toContain("S’ha ajustat el rellotge del servidor amb l’hora del dispositiu de Ben");
  expect(message("backup.archives_deleted").subject).toContain("esborrat");
  if (locale === "ca-ES-valencia") {
    expect(message("clock.unusable").text).toContain("ha arrancat");
    expect(message("start.selling_unconfirmed").subject).toContain("ha arrancat");
  }
  expect(message("backup.run_stopped").text).toContain("Còpia no feta");
  expect(
    boxEmailMessage("backup.archives_deleted", locale, "Bistro", { count: 2, date: "2026-01-21" })
      .text,
  ).toContain("el servidor ha esborrat les 2 còpies més antigues");
});
