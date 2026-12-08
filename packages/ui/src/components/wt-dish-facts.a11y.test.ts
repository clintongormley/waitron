import { afterEach, describe, test } from "vitest";
import { page } from "vitest/browser";
import { cleanup, host } from "../test-helpers.js";
import { expectNoA11yViolations, mountThemed } from "../a11y-helpers.js";
import "./wt-dish-facts.js";

afterEach(cleanup);

describe.each(["light", "dark"] as const)("wt-dish-facts a11y (%s theme)", (theme) => {
  test("caption, title, price, lines and pills", async () => {
    await mountThemed(
      '<wt-dish-facts caption="Sent 13:16 by Clinton · Kitchen" heading="2 Croquettes" price="€15.60">Ham · <strong>Note:</strong> one without parsley<br>Fired 12 min ago<span slot="pills">Gluten</span><span slot="pills">Milk</span></wt-dish-facts>',
      theme,
    );
    await expectNoA11yViolations(host);
  });

  test("title and lines only", async () => {
    await mountThemed('<wt-dish-facts heading="Croquettes">Ham</wt-dish-facts>', theme);
    await expectNoA11yViolations(host);
  });

  test("named icons and their expanded lists", async () => {
    const el = (await mountThemed(
      '<wt-dish-facts heading="Croquettes">Ham</wt-dish-facts>',
      theme,
    )) as HTMLElementTagNameMap["wt-dish-facts"];
    el.nutrition = {
      allergens: { milk: {} },
      diets: ["no_fish"],
      locale: "en",
      contains: "Contains",
      dietary: "Dietary",
    };
    await el.updateComplete;
    await expectNoA11yViolations(host);
    await page.getByRole("button", { name: /Milk.*No fish/ }).click();
    await expectNoA11yViolations(host);
  });
});
