import { expect, it } from "vitest";
import { staffCatalogueText, pickStaffText } from "./staff-catalogue.js";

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

it("selects a staff label by exact locale, regional fallback, language or English", () => {
  const labels = { en: "English", es: "Spanish", "ca-ES": "Catalan" };
  expect(pickStaffText({ ...labels, "ca-ES-valencia": "Valencian" }, "ca-ES-valencia")).toBe(
    "Valencian",
  );
  expect(pickStaffText(labels, "ca-ES-valencia")).toBe("Catalan");
  expect(pickStaffText(labels, "es-ES")).toBe("Spanish");
  expect(pickStaffText(labels, "constructor")).toBe("English");
});
