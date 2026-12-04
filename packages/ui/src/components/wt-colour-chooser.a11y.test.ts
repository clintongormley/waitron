import { afterEach, describe, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, host } from "../test-helpers.js";
import { expectNoA11yViolations, mountThemed } from "../a11y-helpers.js";
import "./wt-colour-chooser.js";
import type { ColourChoice, WtColourChooser } from "./wt-colour-chooser.js";
import { registerIcons } from "./wt-icon.js";
import { DROPDOWN_ICONS } from "./wt-combobox.js";

afterEach(cleanup);

registerIcons(DROPDOWN_ICONS);

const CHOICES: readonly ColourChoice[] = [
  { value: "red", label: "Red", fill: "var(--wt-color-palette-red)", usedBy: ["Waiter"] },
  { value: "amber", label: "Amber", fill: "var(--wt-color-palette-amber)" },
  { value: "grey", label: "Grey", fill: "var(--wt-color-palette-grey)" },
  {
    value: "blue",
    label: "Blue",
    fill: "var(--wt-color-palette-blue)",
    usedBy: ["Runner", "Cook"],
  },
  { value: "green", label: "Green", fill: "var(--wt-color-palette-green)" },
  { value: "purple", label: "Purple", fill: "var(--wt-color-palette-purple)" },
];

const SIXTEEN: readonly ColourChoice[] = [
  "red",
  "orange",
  "amber",
  "yellow",
  "lime",
  "green",
  "teal",
  "cyan",
  "sky",
  "blue",
  "indigo",
  "purple",
  "magenta",
  "pink",
  "brown",
  "grey",
].map((value) => ({
  value,
  label: value[0]!.toUpperCase() + value.slice(1),
  fill: `var(--wt-color-palette-${value})`,
  ...(value === "amber"
    ? { usedBy: ["Lunch", "Bar"] }
    : value === "red"
      ? { usedBy: ["Dinner"] }
      : {}),
}));

async function mountChooser(attributes: string, theme: "light" | "dark") {
  const el = (await mountThemed(
    `<wt-colour-chooser name="colour" label="Colour" ${attributes}></wt-colour-chooser>`,
    theme,
  )) as WtColourChooser;
  el.choices = CHOICES;
  await el.updateComplete;
  return el;
}

describe.each(["light", "dark"] as const)("wt-colour-chooser a11y (%s theme)", (theme) => {
  test("closed, with a chosen colour", async () => {
    await mountChooser('value="blue"', theme);
    await expectNoA11yViolations(host);
  });

  test("an inherited colour and a No colour choice", async () => {
    const el = await mountChooser('value="follow"', theme);
    el.choices = [
      {
        value: "follow",
        label: "Follow",
        selectedLabel: "Blue inherited",
        inherited: true,
        fill: "var(--wt-color-palette-blue)",
      },
      { value: "", label: "No colour" },
      ...CHOICES,
    ];
    await el.updateComplete;
    await expectNoA11yViolations(host);
    el.show();
    await el.updateComplete;
    await expectNoA11yViolations(host);
  });

  test("closed, with a value in no choice", async () => {
    await mountChooser('value="pink"', theme);
    await expectNoA11yViolations(host);
  });

  test("required", async () => {
    await mountChooser('value="blue" required', theme);
    await expectNoA11yViolations(host);
  });

  test("a required combobox trigger, closed and then open", async () => {
    const el = await mountChooser('value="blue" required', theme);
    const trigger = el.shadowRoot!.querySelector("button.trigger")!;
    const panel = el.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
    expect(trigger.getAttribute("role")).toBe("combobox");
    expect(trigger.getAttribute("aria-required")).toBe("true");
    await expectNoA11yViolations(host);
    await userEvent.click(trigger);
    await vi.waitFor(() => expect(panel.matches(":popover-open")).toBe(true));
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    await expectNoA11yViolations(host);
  });

  test("hide-label, required", async () => {
    await mountChooser('value="blue" hide-label required', theme);
    await expectNoA11yViolations(host);
  });

  test("with an error", async () => {
    await mountChooser('value="pink" error="Choose a colour."', theme);
    await expectNoA11yViolations(host);
  });

  test("disabled", async () => {
    await mountChooser('value="blue" disabled', theme);
    await expectNoA11yViolations(host);
  });

  test("open, with marks", async () => {
    const el = await mountChooser('value="blue"', theme);
    const panel = el.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
    await userEvent.click(el.shadowRoot!.querySelector("button.trigger")!);
    await vi.waitFor(() => expect(panel.matches(":popover-open")).toBe(true));
    expect(panel.querySelectorAll(".used-by")).toHaveLength(2);
    await expectNoA11yViolations(host);
  });

  for (const [width, height, count] of [
    [1280, 800, 2],
    [390, 600, 1],
  ] as const) {
    test(`open, sixteen colours at ${width}px`, async () => {
      const [oldWidth, oldHeight] = [innerWidth, innerHeight];
      await page.viewport(width, height);
      try {
        expect(window.innerWidth).toBe(width);
        const el = await mountChooser('value="blue"', theme);
        el.style.cssText = "width: 398px; max-width: 100%";
        if (count === 1) el.style.setProperty("--wt-colour-chooser-single-column", "1");
        el.choices = SIXTEEN;
        await el.updateComplete;
        const panel = el.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
        await userEvent.click(el.shadowRoot!.querySelector("button.trigger")!);
        await vi.waitFor(() => expect(panel.matches(":popover-open")).toBe(true));
        const group = panel.querySelector<HTMLElement>('[role="radiogroup"]')!;
        expect(getComputedStyle(group).gridTemplateColumns.split(" ")).toHaveLength(count);
        expect(panel.querySelectorAll(".used-by")).toHaveLength(2);
        if (count === 1) expect(panel.scrollHeight).toBeGreaterThan(panel.clientHeight);
        await expectNoA11yViolations(host);
      } finally {
        await page.viewport(oldWidth, oldHeight);
      }
    });
  }
});
