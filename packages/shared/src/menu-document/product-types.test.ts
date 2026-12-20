import { expectTypeOf, it } from "vitest";
import type { Product } from "./product-types.js";

it("Product has one category key", () => {
  expectTypeOf<"primaryCategoryId">().not.toExtend<keyof Product>();
  expectTypeOf<Product["categoryId"]>().toEqualTypeOf<string | null>();
});
