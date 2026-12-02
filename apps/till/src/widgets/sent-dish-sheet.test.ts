import { html, nothing, render } from "lit";
import { afterEach, expect, it } from "vitest";
import {
  currentGroup,
  row,
} from "../screens/till-table-order-screen.current-orders.test-helpers.js";
import { setLocale } from "../i18n/t.js";
import { sentDishSheet } from "./sent-dish-sheet.js";

afterEach(() => setLocale("en"));

it.each(["en", "es"] as const)(
  "keeps the caption's dot on the line of the station after it (%s)",
  (locale) => {
    setLocale(locale);
    const dish = row("l-sirloin", "Sirloin", "1.000");
    const host = document.createElement("div");
    render(
      html`${sentDishSheet({
        row: dish,
        line: undefined,
        extraLine: () => undefined,
        group: currentGroup("g1", 1, "fired", [dish], { sentBy: "Javier Torres" }),
        station: "Kitchen",
        quantity: "1.000",
        price: "€24.00",
        state: nothing,
        served: undefined,
        allergy: undefined,
        disabled: false,
        choices: [],
      })}`,
      host,
    );
    const caption = host.querySelector("[data-sent-facts]")!.getAttribute("caption")!;
    expect(caption).toMatch(/Javier Torres ·\u00a0Kitchen$/);
  },
);
