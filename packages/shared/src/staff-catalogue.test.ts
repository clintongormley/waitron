import { expect, it } from "vitest";
import { staffCatalogueText } from "./staff-catalogue.js";

it("uses Catalan for a missing Valencian key and leaves other missing locales to the caller", () => {
  const read = (tag: string) => (tag === "ca-ES" ? "Catalan text" : undefined);
  expect(staffCatalogueText("ca-ES-valencia", read)).toBe("Catalan text");
  expect(staffCatalogueText("es-ES", read)).toBeUndefined();
});

it("keeps a present Valencian value even when Catalan is available", () => {
  const read = (tag: string) => (tag === "ca-ES-valencia" ? "Valencian text" : "Catalan text");
  expect(staffCatalogueText("ca-ES-valencia", read)).toBe("Valencian text");
});

it("does not borrow a Valencian override for Catalan", () => {
  const read = (tag: string) => (tag === "ca-ES-valencia" ? "Valencian text" : undefined);
  expect(staffCatalogueText("ca-ES", read)).toBeUndefined();
});
