import { afterEach, describe, expect, it } from "vitest";
import { currentLocale, setLocale } from "./t.js";
import { helpBadgeLabel, helpEn, helpEs, helpText } from "./help-strings.js";
import { en, es } from "./strings.js";

const original = currentLocale();
afterEach(() => setLocale(original));

describe("the till's help strings", () => {
  it("falls back to English for an unknown locale and for a region it does not list", () => {
    expect(helpText("help.label", "fr-FR")).toBe(helpEn["help.label"]);
    expect(helpText("help.label", "es-MX")).toBe(helpEn["help.label"]);
    expect(helpText("help.label", "en-GB")).toBe(helpEn["help.label"]);
  });

  it("reads Spanish for es and es-ES", () => {
    expect(helpText("help.label", "es")).toBe(helpEs["help.label"]);
    expect(helpText("help.label", "es-ES")).toBe(helpEs["help.label"]);
    expect(helpEs["help.label"]).not.toBe(helpEn["help.label"]);
  });

  it("reads the active locale when none is given", () => {
    setLocale("es-ES");
    expect(helpText("help.label")).toBe(helpEs["help.label"]);
    setLocale("en-GB");
    expect(helpText("help.label")).toBe(helpEn["help.label"]);
  });

  it("fills the badge label's part as written, in the active locale", () => {
    setLocale("en-GB");
    expect(helpBadgeLabel("Profile")).toBe(helpEn["help.badge_label"].replace("{part}", "Profile"));
    expect(helpBadgeLabel("$& {part}")).toBe(
      helpEn["help.badge_label"].replace("{part}", () => "$& {part}"),
    );
    setLocale("es-ES");
    expect(helpBadgeLabel("Perfil")).toBe(helpEs["help.badge_label"].replace("{part}", "Perfil"));
  });

  it("no Spanish help text says menú", () => {
    const menuWord = /(?<!\p{L})men[úu]s?(?!\p{L})/iu;
    const saysMenu = Object.entries(helpEs)
      .filter(([, text]) => menuWord.test(text.replace(/\{[^}]*\}/g, "")))
      .map(([key]) => key);
    expect(saysMenu).toEqual([]);
  });

  it("no Spanish help text says tique", () => {
    const ticketWord = /(?<!\p{L})tiques?(?!\p{L})/iu;
    const saysTicket = Object.entries(helpEs).filter(([, text]) =>
      ticketWord.test(text.replace(/\{[^}]*\}/g, "")),
    );
    expect(saysTicket).toEqual([]);
  });

  it("no Spanish help text says retenido", () => {
    const saysHeld = Object.entries(helpEs).filter(([, text]) => /retenid/i.test(text));
    expect(saysHeld).toEqual([]);
  });

  it("no Spanish help text says «pedido del mostrador»", () => {
    const saysCounterOrder = Object.entries(helpEs).filter(([, text]) =>
      /(?<!\p{L})pedidos? del mostrador(?!\p{L})/iu.test(text),
    );
    expect(saysCounterOrder).toEqual([]);
  });
});

describe("the order screen's help", () => {
  it("the order screen's Send help calls a held group by the same word", () => {
    expect(helpEs["help.order.send"]).toContain(es["table.group_held"].toLowerCase());
  });
});

describe("the Transfers help", () => {
  it('help.more.transfers drops its third sentence (owner, 2026-11-10: "Drop the third sentence (Rec.)")', () => {
    const sentences = (text: string) => text.split(/(?<=\.)\s+/).length;
    expect(sentences(helpEn["help.more.transfers"])).toBe(2);
    expect(sentences(helpEs["help.more.transfers"])).toBe(sentences(helpEn["help.more.transfers"]));
    expect(helpEn["help.more.transfers"]).not.toContain(
      "A tab offered to your department, or still yours in the zones this device serves, shows how many items it has, then how many are unsent, held, waiting or ready.",
    );
  });
});

describe("the floor's help on table warnings", () => {
  for (const [language, help, words] of [
    ["en", helpEn, en],
    ["es", helpEs, es],
  ] as const) {
    it(`names the warning and action on the list and map in ${language}`, () => {
      for (const key of ["help.floor.tables_list", "help.floor.tables_map"] as const) {
        expect(help[key]).toContain(words["floor.take_order"]);
        expect(help[key]).toContain(words["floor.check_table"]);
        expect(help[key]).toContain(words["floor.snooze_warning"]);
        expect(help[key]).toContain(words["floor.checked_warning"]);
      }
      expect(help["help.floor.tables_list"]).toContain(words["floor.job_clear"]);
      expect(help["help.floor.tables_list"]).toContain(words["floor.job_move"]);
      expect(help["help.floor.tables_map_view"]).toContain(words["floor.take_order"]);
      expect(help["help.floor.tables_map_view"]).not.toContain(words["floor.snooze_warning"]);
    });
  }
});

describe("the kitchen board's help", () => {
  for (const [language, help, words, card, columns] of [
    [
      "English",
      helpEn,
      en,
      "Use Start or Ready beside a dish, or the button below for the whole card. Undo returns one row to Preparing. On a Ready card, Back to Preparing returns all its dishes. A dashed card is on hold. Cards turn amber, then red, as they wait.",
      "Tap a heading to fold its column. Use Columns to choose which columns show, and in what order.",
    ],
    [
      "Spanish",
      helpEs,
      es,
      "Toca Empezar o Listo junto a un plato, o el botón de abajo para toda la tarjeta. Deshacer devuelve una fila a Preparando. En una tarjeta lista, Devolver a Preparando devuelve todos los platos. Una tarjeta con borde discontinuo está en espera. Las tarjetas pasan a ámbar y luego a rojo mientras esperan.",
      "Toca una cabecera para plegar su columna. Con Columnas eliges qué columnas se ven y en qué orden.",
    ],
  ] as const) {
    it(`the kitchen help texts name the board's buttons and flags by their own words (${language})`, () => {
      expect(help["help.kitchen.card"]).toContain(words["station.start"]);
      expect(help["help.kitchen.notices"]).toContain(words["station.notice.acknowledge"]);
      expect(help["help.kitchen.columns"]).toContain(words["station.columns"]);
    });

    it(`the station card's help explains how to reverse a Ready dish (${language})`, () => {
      expect(help["help.kitchen.card"]).toBe(card);
    });

    it(`the Columns badge's help is the owner's text of 2026-11-03 (${language})`, () => {
      expect(help["help.kitchen.columns"]).toBe(columns);
    });
  }
});

describe("the pass's help", () => {
  for (const [language, help, words] of [
    ["English", helpEn, en],
    ["Spanish", helpEs, es],
  ] as const) {
    it(`the pass card's help names Fire and Waiting for the pass by their own words (${language})`, () => {
      expect(help["help.pass.card"]).toContain(words["pass.fire"]);
      expect(help["help.pass.card"]).toContain(words["pass.waiting_for_pass"]);
    });
  }
});
