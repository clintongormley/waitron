import { afterEach, expect, it } from "vitest";
import * as dashboardKit from "./index.js";
import { setLocale } from "./i18n.js";

afterEach(() => setLocale("es-ES"));

it("uses the current Dashboard language by default", () => {
  setLocale("en-GB");
  expect(dashboardKit.invalidFieldsMessage(1)).toBe("1 field is not valid.");
});
