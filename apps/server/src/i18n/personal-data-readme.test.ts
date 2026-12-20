import { expect, it } from "vitest";
import { personalDataReadme } from "../personal-data-readme.js";
import { PERSONAL_DATA_README_WORDS } from "./personal-data-readme.js";

it("describes signed drawer amounts and the recorded payment outcome time in Spanish", () => {
  const readme = personalDataReadme({
    language: "es",
    venue: "Example Bar",
    person: "Martha",
    date: "2026-11-22",
    files: ["actions.json"],
  });
  expect(readme).toContain("Las salidas de efectivo llevan un signo menos.");
  expect(readme).toContain("lo que se retiró para el banco como un importe positivo o cero.");
  expect(readme).toContain("cuándo consta que se recibió o falló el pago.");
});

it.each([
  [
    "en",
    "today’s menu name",
    "created covers publishing, scheduling and edits to a live menu",
    "the time of the original creation or the cancellation",
    "keeps the original author and time",
    "when you created it",
  ],
  [
    "es",
    "el nombre actual de la carta",
    "created abarca la publicación, la programación y los cambios en una carta publicada",
    "la hora de creación original o la de cancelación",
    "conserva la autoría y la hora originales",
    "cuándo la creaste",
  ],
] as const)(
  "explains menu and booking entries in %s",
  (language, menuName, action, original, replacement, created) => {
    const readme = personalDataReadme({
      language,
      venue: "Example Bar",
      person: "Martha",
      date: "2026-11-22",
      files: ["menu-publications.json", "bookings-created.json"],
    });
    expect(readme).toContain("- menu-publications.json: ");
    expect(readme).toContain(menuName);
    expect(readme).toContain(action);
    expect(readme).toContain(original);
    expect(readme).toContain(replacement);
    expect(readme).toContain("- bookings-created.json: ");
    expect(readme).toContain(created);
  },
);

it.each([
  [
    "en",
    "refunds you authorised or confirmed",
    "dishes credited to you",
    "last parked",
    "can also appear in actions.json",
  ],
  [
    "es",
    "devoluciones que autorizaste o confirmaste",
    "platos que se te atribuyeron",
    "por última vez",
    "también puede aparecer en actions.json",
  ],
] as const)(
  "describes payments, credits and the last park in %s",
  (language, refunds, credits, park, overlap) => {
    const readme = personalDataReadme({
      language,
      venue: "Example Bar",
      person: "Ana",
      date: "2026-12-20",
      files: ["payment-actions.json", "adjustment-credits.json", "service-actions.json"],
    });
    for (const phrase of [refunds, credits, park, "staff-actions.json", overlap])
      expect(readme).toContain(phrase);
  },
);

it.each(["ca-ES", "ca-ES-valencia"] as const)(
  "describes drawer, menu, booking and payment entries in %s in its own words",
  (language) => {
    const files = [
      "actions.json",
      "menu-publications.json",
      "bookings-created.json",
      "payment-actions.json",
      "adjustment-credits.json",
      "service-actions.json",
    ];
    const readme = personalDataReadme({
      language,
      venue: "Example Bar",
      person: "Ana",
      date: "2026-12-20",
      files,
    });
    for (const name of files) {
      const words = PERSONAL_DATA_README_WORDS[language].files[name]!;
      expect(readme).toContain(`- ${name}: ${words.holds} ${words.use}`);
      for (const other of ["en", "es"] as const)
        expect(words.holds, `${name} against ${other}`).not.toBe(
          PERSONAL_DATA_README_WORDS[other].files[name]!.holds,
        );
    }
    expect(PERSONAL_DATA_README_WORDS[language].files["menu-publications.json"]!.holds).toContain(
      "created",
    );
  },
);
