import { afterEach, expect, test } from "vitest";
import { cleanup, emulateForcedColours, mount } from "../test-helpers.js";
import "./wt-date-range-filter.js";

afterEach(async () => {
  cleanup();
  await emulateForcedColours(null);
});

test("keeps the date chip outline and rounded shape in forced colours", async () => {
  await emulateForcedColours("active");
  const el = (await mount(
    '<wt-date-range-filter heading="Dates" chosen="today"></wt-date-range-filter>',
  )) as HTMLElementTagNameMap["wt-date-range-filter"];
  el.choices = [{ key: "today", label: "Today" }];
  await el.updateComplete;
  const button = el
    .shadowRoot!.querySelector("wt-row-actions")!
    .shadowRoot!.querySelector('[part="trigger"]')!;
  const style = getComputedStyle(button);
  expect(style.borderTopStyle).toBe("solid");
  expect(style.borderTopWidth).toBe("1px");
  expect(style.borderTopColor).not.toBe(style.backgroundColor);
  expect(style.borderTopLeftRadius).toBe(
    getComputedStyle(el).getPropertyValue("--wt-radius-full").trim(),
  );
});
