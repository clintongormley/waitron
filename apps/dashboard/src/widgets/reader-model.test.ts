import { describe, expect, it } from "vitest";
import { modelName } from "./reader-model.js";

describe("modelName", () => {
  it("names SumUp's solo by its product name", () => {
    expect(modelName("solo")).toBe("SumUp Solo");
  });

  it("shows any other model as the provider reports it", () => {
    expect(modelName("WisePOS E")).toBe("WisePOS E");
  });
});
