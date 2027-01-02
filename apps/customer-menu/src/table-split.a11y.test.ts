import { expectNoA11yViolations } from "@waitron/ui/src/a11y-helpers.js";
import { WAITRON_DEFAULTS } from "@waitron/ui-core/theme/waitron";
import { expect, it } from "vitest";
import { menuAppearances } from "../test/published-menu.js";
import { button, enterSplit, field, none, three } from "../test/split-bill.js";
import { prepareMenuAppearance } from "./customer-menu-appearance.js";

it.each(["light", "dark"] as const)(
  "set-up, share and Change are accessible in %s",
  async (theme) => {
    const split = await enterSplit();
    const { customer } = split;
    customer.appearance = prepareMenuAppearance(WAITRON_DEFAULTS, menuAppearances[theme]);
    await button("Tip for the whole table?").click();
    await button("Other").click();
    await expectNoA11yViolations(customer.parentElement!);
    await split.poll({ split: none });
    await button("Leave a tip?").click();
    await expect.element(button("10%")).toBeVisible();
    await expectNoA11yViolations(customer.parentElement!);
    await split.poll({ split: three });
    await expectNoA11yViolations(customer.parentElement!);
    await button("Change tip").click();
    await expect.element(field("Tip included")).toBeVisible();
    await expectNoA11yViolations(customer.parentElement!);
    await button("Change split").click();
    await expect.element(button("Save")).toBeVisible();
    await expectNoA11yViolations(customer.parentElement!);
    await split.step(-1);
    await button("Save").click();
    await expect.element(button("Try again")).toBeVisible();
    await expectNoA11yViolations(customer.parentElement!);
  },
);
