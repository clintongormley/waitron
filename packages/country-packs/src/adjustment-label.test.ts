import { describe, expect, it } from "vitest";
import { adjustmentLabel } from "./adjustment-label.js";
import { receiptLabelsFor } from "./registry.js";

describe("adjustmentLabel", () => {
  it("words a percentage in the receipt's language", () => {
    expect(
      adjustmentLabel({ kind: "discount", percentBp: 1250 }, "ca-ES", receiptLabelsFor("ca-ES")),
    ).toBe("Descompte 12,5%");
    expect(
      adjustmentLabel({ kind: "discount", percentBp: 1000 }, "en-GB", receiptLabelsFor("en-GB")),
    ).toBe("Discount 10%");
  });

  it("words a comp as 100% and a fixed amount as the bare word", () => {
    const labels = receiptLabelsFor("es-ES");
    expect(adjustmentLabel({ kind: "comp" }, "es-ES", labels)).toBe(`${labels.discount} 100%`);
    expect(adjustmentLabel({ kind: "discount" }, "es-ES", labels)).toBe(labels.discount);
  });
});
