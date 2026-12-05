import { describe, expect, it } from "vitest";
import { validateSpanishNif } from "./index.js";

describe("validateSpanishNif", () => {
  it.each([
    ["12345678z", "12345678Z", "personal"],
    [" X-2482300-W ", "X2482300W", "foreigner"],
    ["b 1234567 4", "B12345674", "entity"],
    ["A12345674", "A12345674", "entity"],
    ["N1234567D", "N1234567D", "entity"],
    ["P1234567D", "P1234567D", "entity"],
    ["C1234567D", "C1234567D", "entity"],
    ["K1234567L", "K1234567L", "tax-assigned-personal"],
    ["L12A4567Z", "L12A4567Z", "tax-assigned-personal"],
  ] as const)("normalises and accepts %s", (input, normalized, kind) => {
    expect(validateSpanishNif(input)).toEqual({ valid: true, normalized, kind });
  });

  it.each([
    ["", "empty"],
    ["123", "format"],
    ["12345678A", "checksum"],
    ["X2482300A", "checksum"],
    ["B12345678", "checksum"],
    ["A1234567D", "checksum"],
    ["N12345674", "checksum"],
    ["P12345674", "checksum"],
    ["K1234567A", "checksum"],
  ] as const)("rejects %s with reason %s", (input, reason) => {
    expect(validateSpanishNif(input)).toEqual({ valid: false, reason });
  });
});
