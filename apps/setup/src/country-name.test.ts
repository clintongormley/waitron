import { expect, it } from "vitest";
import { countryNameFor } from "@waitron/country-packs";
import { WIZARD_LOCALE } from "./country-name.js";

it("names countries for the wizard in British English, where American English differs", () => {
  expect(countryNameFor("VI", WIZARD_LOCALE)).toBe("US Virgin Islands");
});
