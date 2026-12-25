import { kitchenAllergenLabel } from "./kitchen-allergy.js";
import { describe, expect, it } from "vitest";
import {
  KITCHEN_TICKET_WORDS,
  kitchenLanguageFor,
  kitchenTicketWords,
  type KitchenLanguage,
} from "./kitchen-ticket.js";

describe("A964 frame catalogue", () => {
  it.each(["es", "es-ES", "es-MX", "ES-mx"])("selects Spanish for %s", (locale) => {
    expect(kitchenLanguageFor(locale)).toBe("es");
    expect(kitchenTicketWords(locale)).toBe(KITCHEN_TICKET_WORDS.es);
  });
  it.each(["en", "en-GB", "de-DE", "", "esperanto"])("falls back to English for %s", (locale) => {
    expect(kitchenLanguageFor(locale)).toBe("en");
    expect(kitchenTicketWords(locale)).toBe(KITCHEN_TICKET_WORDS.en);
  });
  it.each(
    (Object.keys(KITCHEN_TICKET_WORDS) as KitchenLanguage[]).filter(
      (language) => language !== "en",
    ),
  )("provides every frame word in %s, with translated operational markers", (language) => {
    const words = KITCHEN_TICKET_WORDS[language];
    expect(Object.keys(words).sort()).toEqual(Object.keys(KITCHEN_TICKET_WORDS.en).sort());
    for (const key of [
      "group",
      "hold",
      "fire",
      "void",
      "recalled",
      "holdChanged",
      "holdCancelled",
      "reprint",
    ] as const) {
      expect(words[key]).not.toBe(KITCHEN_TICKET_WORDS.en[key]);
      expect(words[key].trim()).not.toBe("");
    }
  });
  it.each([
    ["en", "ADD:", "CANCEL:"],
    ["es", "AÑADIR:", "QUITAR:"],
    ["ca", "AFEGIR:", "TREURE:"],
    ["ca-ES-valencia", "AFEGIR:", "LLEVAR:"],
    ["gl", "ENGADIR:", "RETIRAR:"],
    ["eu", "GEHITU:", "KENDU:"],
  ])("words a dish added to and taken off held work in %s", (locale, add, cancel) => {
    expect(kitchenTicketWords(locale)).toMatchObject({ add, cancel });
  });
  it("names the cancelled hold in Spanish", () => {
    expect(kitchenTicketWords("es").holdCancelled).toBe("RETENCIÓN LEVANTADA");
  });
  it.each([
    ["ca-ES", "ca", "Comanda"],
    ["ca-ES-valencia", "ca-ES-valencia", "Comanda"],
    ["gl-ES", "gl", "Pedido"],
    ["eu-ES", "eu", "Eskaera"],
  ])("selects the installed frame for %s", (locale, key, order) => {
    expect(kitchenLanguageFor(locale)).toBe(key);
    expect(kitchenTicketWords(locale).order).toBe(order);
  });
  it("uses the Valencian names for the nut group and its kinds", () => {
    const declaration = { kinds: ["walnuts"] };
    expect(kitchenAllergenLabel("nuts", declaration, "ca")).toBe("Fruita seca de clofolla (Nous)");
    expect(kitchenAllergenLabel("nuts", declaration, "ca-ES-valencia")).toBe(
      "Fruits de corfa (Anous)",
    );
  });
  it("uses the Valencian wording for the counter", () => {
    expect(kitchenTicketWords("ca-ES").counter).toBe("(taulell)");
    expect(kitchenTicketWords("ca-ES-valencia").counter).toBe("(mostrador)");
  });
});
