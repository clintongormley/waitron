import { html, render } from "lit";
import { expect, it, onTestFinished } from "vitest";
import { allergenChoices, allergenKindChoices } from "./allergen-choices.js";

it("draws the allergen marks in order and opens kinds below the rows they belong to", () => {
  const host = document.createElement("div");
  document.body.append(host);
  onTestFinished(() => host.remove());
  const draw = (...selected: string[]) =>
    render(
      html`${allergenChoices(
        (code) => ({
          label: code,
          pressed: selected.includes(code),
          onClick() {},
        }),
        {
          columns: 2,
          renderKinds: (code) =>
            html`<div aria-label=${code} role="group">
              ${allergenKindChoices(code, (kind) => ({ label: kind, pressed: false, onClick() {} }))}
            </div>`,
        },
      )}`,
      host,
    );
  draw("milk");
  expect([...host.querySelectorAll("wt-icon")].map((icon) => icon.getAttribute("name"))).toEqual([
    "allergen-gluten",
    "allergen-crustaceans",
    "allergen-eggs",
    "allergen-fish",
    "allergen-peanuts",
    "allergen-soybeans",
    "allergen-milk",
    "allergen-nuts",
    "allergen-celery",
    "allergen-mustard",
    "allergen-sesame",
    "allergen-sulphites",
    "allergen-lupin",
    "allergen-molluscs",
  ]);
  expect(host.querySelector('button[aria-pressed="true"]')?.textContent?.trim()).toBe("milk");
  expect(host.querySelector('[role="group"]')).toBeNull();
  draw("gluten", "nuts");
  const cereals = host.querySelector('[aria-label="gluten"]')!;
  expect(cereals.previousElementSibling?.textContent?.trim()).toBe("crustaceans");
  expect(
    [...cereals.querySelectorAll("button")].map((button) => button.textContent?.trim()),
  ).toEqual(["wheat", "rye", "barley", "oats", "spelt", "kamut"]);
  const nuts = host.querySelector('[aria-label="nuts"]')!;
  expect(nuts.previousElementSibling?.textContent?.trim()).toBe("nuts");
  expect([...nuts.querySelectorAll("button")].map((button) => button.textContent?.trim())).toEqual([
    "almonds",
    "hazelnuts",
    "walnuts",
    "cashews",
    "pecans",
    "brazil_nuts",
    "pistachios",
    "macadamia",
  ]);
});
