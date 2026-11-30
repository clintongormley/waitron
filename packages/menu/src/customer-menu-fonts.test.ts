import { expect, it } from "vitest";
import { menuFontBytes, menuFontName } from "../test/customer-menu-font.js";
import { prepareCustomerMenuFont } from "./customer-menu-fonts.js";

function refuse(): never {
  throw new Error("Font upload refused");
}

it("distinguishes leaving a font in place from clearing it", () => {
  expect(prepareCustomerMenuFont(undefined, refuse)).toBeUndefined();
  expect(prepareCustomerMenuFont(null, refuse)).toBeNull();
});

it.each([
  ["an array", [{ name: menuFontName, base64: menuFontBytes.toString("base64") }]],
  [
    "a directory in the name",
    { name: "fonts/menu.woff2", base64: menuFontBytes.toString("base64") },
  ],
  [
    "whitespace in the encoding",
    { name: menuFontName, base64: ` ${menuFontBytes.toString("base64")}` },
  ],
])("refuses a font upload with %s", (_description, input) => {
  expect(() => prepareCustomerMenuFont(input, refuse)).toThrowError("Font upload refused");
});
