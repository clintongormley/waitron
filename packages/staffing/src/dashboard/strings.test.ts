import { afterEach, describe, expect, it } from "vitest";
import { codeMessage, holderNames, setLocale } from "@waitron/dashboard-kit";
import { droppedNotice } from "./painter-parts.js";
import { countWords, peopleNeeded, STAFFING_STRINGS, t, tf } from "./strings.js";

afterEach(() => setLocale("en"));

describe("staffing strings", () => {
  it("names the page in both languages", () => {
    expect(STAFFING_STRINGS.en["nav.staff_roles"]).toBe("Staff roles");
    expect(STAFFING_STRINGS.es["nav.staff_roles"]).toBe("Roles de personal");
  });

  it("fills each placeholder, and leaves one with no value as written", () => {
    expect(tf("staffing.role.actions", { name: "Waiter" }, "en")).toBe("Actions for Waiter");
    expect(tf("staffing.role.actions", {}, "en")).toBe("Actions for {name}");
  });

  it("says which places are no longer available in Spanish", () => {
    expect(tf("staffing.role.places_unavailable_one", { places: "«Barra»" }, "es")).toBe(
      "«Barra» ya no está disponible.",
    );
    expect(
      tf("staffing.role.places_unavailable_other", { places: "«Barra» y «Cocina»" }, "es"),
    ).toBe("«Barra» y «Cocina» ya no están disponibles.");
  });

  it("names the holders, and past the cut-off says how many more", () => {
    const names = (count: number) => Array.from({ length: count }, (_, index) => `P${index + 1}`);
    expect(holderNames([], 5, "en")).toBe("No people");
    expect(holderNames([], 5, "es")).toBe("Sin personas");
    expect(holderNames(["Ana", "Marc"], 5, "en")).toBe("Ana, Marc");
    expect(holderNames(names(5), 5, "en")).toBe("P1, P2, P3, P4, P5");
    expect(holderNames(names(6), 5, "en")).toBe("P1, P2, P3, P4, P5 plus 1 more");
    expect(holderNames(names(12), 5, "en")).toBe("P1, P2, P3, P4, P5 plus 7 more");
    expect(holderNames(names(12), 5, "es")).toBe("P1, P2, P3, P4, P5 y 7 más");
  });

  it("says how many people a block needs in the singular and the plural", () => {
    expect(peopleNeeded(1, "en")).toBe("1 person");
    expect(peopleNeeded(3, "en")).toBe("3 people");
    expect(peopleNeeded(1, "es")).toBe("1 persona");
    expect(peopleNeeded(3, "es")).toBe("3 personas");
  });

  it("says the rota's counts in the singular and the plural", () => {
    expect(countWords("unfilled", 1, "en")).toBe("1 unfilled");
    expect(countWords("unfilled", 3, "en")).toBe("3 unfilled");
    expect(countWords("partly", 1, "en")).toBe("1 partly uncovered");
    expect(countWords("partly", 3, "en")).toBe("3 partly uncovered");
    expect(countWords("over", 1, "en")).toBe("1 not needed");
    expect(countWords("over", 3, "en")).toBe("3 not needed");
    expect(countWords("unfilled", 1, "es")).toBe("1 sin cubrir");
    expect(countWords("unfilled", 3, "es")).toBe("3 sin cubrir");
    expect(countWords("partly", 1, "es")).toBe("1 parcialmente cubierto");
    expect(countWords("partly", 3, "es")).toBe("3 parcialmente cubiertos");
    expect(countWords("over", 1, "es")).toBe("1 no necesario");
    expect(countWords("over", 3, "es")).toBe("3 no necesarios");
  });

  it("says one or several areas and dates were removed", () => {
    setLocale("en");
    expect(droppedNotice(["Bar"], ["Fri 25 Dec"])).toBe(
      "Bar was removed; its changes were dropped. Fri 25 Dec was removed from this special day; its changes were dropped.",
    );
    expect(droppedNotice(["Bar", "Kitchen"], ["Thu 24 Dec", "Fri 25 Dec"])).toBe(
      "Bar and Kitchen were removed; their changes were dropped. Thu 24 Dec and Fri 25 Dec were removed from this special day; their changes were dropped.",
    );
    setLocale("es");
    expect(droppedNotice(["Barra", "Cocina"], ["jue 24 dic", "vie 25 dic"])).toBe(
      "Barra y Cocina se eliminaron; sus cambios se descartaron. jue 24 dic y vie 25 dic se quitaron de este día especial; sus cambios se descartaron.",
    );
  });

  it("names a season's week 'semana estándar' in Spanish", () => {
    expect(STAFFING_STRINGS.es["staffing.rota.paint_week"]).toBe(
      "Pintar la semana estándar de {season}",
    );
    expect(STAFFING_STRINGS.es["staffing.day.edit_week"]).toBe(
      "Editar la semana estándar de {season}",
    );
    expect(STAFFING_STRINGS.es["staffing.day.show_week"]).toBe(
      "Ver la semana estándar de {season}",
    );
    expect(STAFFING_STRINGS.es["staffing.rota.unpainted_season"]).toContain(
      "Pinta una vez la semana estándar de {season}",
    );
    expect(
      Object.values(STAFFING_STRINGS.es).filter((text) => text.includes("semana habitual")),
    ).toEqual([]);
  });

  it("registers a message for each code the page can meet", () => {
    for (const code of ["staff_role.name_taken", "staff_role.not_found", "staffing.invalid"]) {
      expect(codeMessage(code, "en")).not.toBe(codeMessage("server.internal", "en"));
      expect(codeMessage(code, "es")).not.toBe(codeMessage("server.internal", "es"));
    }
    expect(codeMessage("staff_role.name_taken", "en")).toBe("Another staff role has this name");
  });
});

it("calls a staff role a rol in Spanish, as its page does", () => {
  for (const key of [
    "staffing.role.new",
    "staffing.role.delete_question_one",
    "staffing.role.delete_question",
  ] as const) {
    expect(STAFFING_STRINGS.es[key]).toMatch(/\brol(es)?\b/);
    expect(STAFFING_STRINGS.es[key]).not.toContain("puesto");
  }
});

it.each(Object.keys(STAFFING_STRINGS))("matches the shift card in %s", (locale) => {
  expect(countWords("over", 1, locale)).toBe("1 " + t("staffing.rota.over", locale));
});
