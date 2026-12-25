import { describe, expect, it } from "vitest";
import { searchPhone, searchQuestion, searchWords } from "./word-search.js";

const text = (typed: string, word: string) => ({ typed: [typed], words: [word], phone: undefined });

describe("searchWords", () => {
  it("cuts a text to its letters and digits, without accents or capitals", () => {
    expect(searchWords("Zoë-Anna, Noël (12B)")).toEqual(["zoe", "anna", "noel", "12b"]);
    expect(searchWords("bo.li@example.org")).toEqual(["bo", "li", "example", "org"]);
    expect(searchWords(" · ")).toEqual([]);
    expect(searchWords("")).toEqual([]);
  });
});

describe("searchPhone", () => {
  it("drops only the venue country's prefix", () => {
    for (const phone of [
      "612 345 678",
      "612.34-56.78",
      "+34 612345678",
      "(+34) 612 345 678",
      "0034 612 345 678",
      "00 34 612345678",
    ]) {
      expect(searchPhone(phone, "34")).toBe("612345678");
    }
    expect(searchPhone("34612345678", "34")).toBe("34612345678");
    expect(searchPhone("+34 612345678", undefined)).toBe("34612345678");
  });

  it("keeps +44", () => {
    expect(searchPhone("+44 20 7946 0018", "34")).toBe("442079460018");
    expect(searchPhone("0044 20 7946 0018", "34")).toBe("442079460018");
  });
});

describe("searchQuestion", () => {
  it("offers number words in a row as one phone and as words", () => {
    expect(searchQuestion("Marta 612 345 678 Ruiz", "34")).toEqual([
      text("Marta", "marta"),
      { typed: ["612", "345", "678"], words: ["612", "345", "678"], phone: "612345678" },
      text("Ruiz", "ruiz"),
    ]);
  });

  it.each([
    ["+34 612345678", "612345678"],
    ["(+34) 612-345", "612345"],
    ["612 - 345", "612345"],
    ["612345", "612345"],
    ["0034 612 345", "612345"],
    ["+44 20 7946", "44207946"],
  ])("reads %s as the phone %s", (typed, phone) => {
    expect(searchQuestion(typed, "34").map((part) => part.phone)).toEqual([phone]);
  });

  it("offers no phone below six digits", () => {
    expect(searchQuestion("12 345", "34")).toEqual([
      { typed: ["12", "345"], words: ["12", "345"], phone: undefined },
    ]);
  });

  it("starts a new phone at a plus sign", () => {
    expect(searchQuestion("3 +34 612345678", "34")).toEqual([
      text("3", "3"),
      { typed: ["+34", "612345678"], words: ["34", "612345678"], phone: "612345678" },
    ]);
  });

  it("keeps S/4 together", () => {
    expect(searchQuestion("Marta S/4", "34")).toEqual([
      text("Marta", "marta"),
      { typed: ["S/4"], words: ["s", "4"], phone: undefined },
    ]);
  });

  it("keeps an amount as it was typed", () => {
    expect(searchQuestion("12.50 €", "34")).toEqual([
      { typed: ["12.50"], words: ["12", "50"], phone: undefined },
    ]);
  });

  it("a typed quote mark or star is no search command", () => {
    const words = searchQuestion(`"mar*" OR words:li ^bo NEAR(a) ' ; --`, "34").flatMap(
      (part) => part.words,
    );
    expect(words).toEqual(["mar", "or", "words", "li", "bo", "near", "a"]);
    expect(searchQuestion(`"*" ( ) ·`, "34")).toEqual([]);
    expect(searchQuestion("   ", "34")).toEqual([]);
  });
});
