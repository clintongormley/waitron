import { expect, it } from "vitest";
import { catalanPrefix } from "./catalan-mail.js";

it.each(["1", "01", "11", " abril", "hora", "últim"])("elides before %s", (next) => {
  expect(catalanPrefix("el", next)).toBe("l’");
  expect(catalanPrefix("de", next)).toBe("d’");
});

it.each(["10", "12", "1.000", "iogurt"])("keeps the article before %s", (next) => {
  expect(catalanPrefix("el", next)).toBe("el ");
});
