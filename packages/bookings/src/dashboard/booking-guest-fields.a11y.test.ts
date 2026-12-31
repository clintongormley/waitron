import { afterEach, beforeEach, describe, it } from "vitest";
import { EMPTY_REQUIRED } from "@waitron/ui";
import { cleanup, host } from "@waitron/ui/src/test-helpers.js";
import { expectNoA11yViolations, mountThemed } from "@waitron/ui/src/a11y-helpers.js";
import { currentLocale, setLocale } from "@waitron/dashboard-kit";
import type { BookingGuestFields } from "./booking-guest-fields.js";
import "./booking-guest-fields.js";

const locale = currentLocale();
beforeEach(() => setLocale("en"));
afterEach(() => {
  cleanup();
  setLocale(locale);
});

describe.each(["light", "dark"] as const)("a booking's guest fields (%s)", (theme) => {
  it.each<[string, Partial<BookingGuestFields>]>([
    ["blank", {}],
    [
      "filled, with allergies",
      { value: { email: "ines@example.com", language: "en", allergens: ["milk", "nuts"] } },
    ],
    [
      "refused",
      {
        value: { email: "ines", language: "", allergens: ["milk"] },
        errors: { email: "Refused.", language: EMPTY_REQUIRED, allergens: "Refused." },
      },
    ],
    [
      "with no allergen chosen",
      {
        value: { email: "", language: "", allergens: null, noneChosen: true },
        errors: { allergens: EMPTY_REQUIRED },
      },
    ],
    [
      "turned off",
      { value: { email: "ines@example.com", language: "en", allergens: ["milk"] }, disabled: true },
    ],
  ])("is accessible %s", async (_, props) => {
    const el = (await mountThemed(
      "<booking-guest-fields></booking-guest-fields>",
      theme,
    )) as BookingGuestFields;
    Object.assign(el, props);
    await el.updateComplete;
    await expectNoA11yViolations(host);
  });
});
