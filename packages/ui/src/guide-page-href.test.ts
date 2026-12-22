import { expect, it } from "vitest";
import { guidePageHref } from "./guide-page-href.js";

it.each([
  ["es", "/help/es/products#course"],
  ["es-ES", "/help/es/products#course"],
  ["ca-ES", "/help/ca/products#course"],
  ["ca-ES-valencia", "/help/ca-ES-valencia/products#course"],
  ["gl-ES", "/help/gl/products#course"],
  ["fr-FR", "/help/en/products#course"],
])("builds the guide address for %s", (locale, href) => {
  expect(guidePageHref({ page: "products", section: "course" }, locale)).toBe(href);
});

it("links to the whole guide when the destination has no section", () => {
  expect(guidePageHref({ page: "backups" }, "en-GB")).toBe("/help/en/backups");
});
