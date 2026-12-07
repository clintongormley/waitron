import type { FrozenOffer, MenuDocument } from "@waitron/shared";
import { describe, expect, it } from "vitest";
import { aLaCarteUnitCents, offersByProduct } from "./a-la-carte-price.js";

function offer(productId: string, unitPrice: string, variants: [string, string][] = []) {
  return {
    productId,
    unitPrice,
    variants: variants.map(([id, price]) => ({ id, unitPrice: price })),
  } as unknown as FrozenOffer;
}

const own = { dishCents: 900, variantCents: null };

describe("a set-menu dish's price outside the set menu", () => {
  it("takes the holding menu's price for a dish with no variant", () => {
    expect(aLaCarteUnitCents(offer("p1", "12.50"), null, own)).toBe(1250);
  });

  it("takes the holding menu's price for the chosen variant", () => {
    const listed = offer("p1", "12.50", [
      ["small", "8.00"],
      ["large", "14.20"],
    ]);
    expect(aLaCarteUnitCents(listed, "large", { dishCents: 900, variantCents: 1000 })).toBe(1420);
  });

  it("falls back to the variant's own price when the holding menu does not list that variant", () => {
    const listed = offer("p1", "12.50", [["small", "8.00"]]);
    expect(aLaCarteUnitCents(listed, "large", { dishCents: 900, variantCents: 1000 })).toBe(1000);
  });

  it("falls back to the variant's own price when no menu lists the dish", () => {
    expect(aLaCarteUnitCents(undefined, "large", { dishCents: 900, variantCents: 1100 })).toBe(
      1100,
    );
  });

  it("falls back to the dish's own price when no menu lists it and no variant is chosen", () => {
    expect(aLaCarteUnitCents(undefined, null, own)).toBe(900);
  });

  it("falls back to the dish's own price when the chosen variant has no price of its own", () => {
    expect(aLaCarteUnitCents(undefined, "small", own)).toBe(900);
  });
});

describe("offersByProduct", () => {
  it("indexes a document's offers by the product they offer", () => {
    const first = offer("p1", "1.00");
    const second = offer("p2", "2.00");
    const document = { offers: { a: first, b: second } } as unknown as MenuDocument;
    const byProduct = offersByProduct(document);
    expect([...byProduct.keys()]).toEqual(["p1", "p2"]);
    expect(byProduct.get("p2")).toBe(second);
  });
});
