import { describe, expect, it } from "vitest";
import { printerDetail } from "../printer-detail.js";

describe("printerDetail's words", () => {
  it.each([
    ["es-ES", "papel de ticket · ocupada", "Carta · desactivada"],
    ["es", "papel de ticket · ocupada", "Carta · desactivada"],
    ["ca-ES", "paper de tiquet · en ús", "Carta · desactivada"],
    ["ca-ES-valencia", "paper de tiquet · en ús", "Carta · desactivada"],
    ["CA-es-VALENCIA", "paper de tiquet · en ús", "Carta · desactivada"],
    ["gl-ES", "papel de tícket · ocupada", "Carta · desactivada"],
    ["eu-ES", "tiket-papera · lanpetuta", "Letter · desaktibatuta"],
  ] as const)("words it in %s", (locale, receiptBusy, letterOff) => {
    expect(printerDetail(locale, { paper: "receipt", state: "busy" })).toBe(receiptBusy);
    expect(printerDetail(locale, { paper: "letter", state: "switched_off" })).toBe(letterOff);
    expect(printerDetail(locale, { paper: "a4" })).toBe("A4");
    expect(printerDetail(locale, { paper: "58mm" })).toBe("58 mm");
  });
});
