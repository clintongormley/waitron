import { afterEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, host, mountInShadowRoot } from "../test-helpers.js";
import { mountThemed } from "../a11y-helpers.js";
import { applyTokens } from "../tokens/index.js";
import type { WtCountRow } from "./wt-count-row.js";
import type { WtStepper } from "./wt-stepper.js";
import "./wt-count-row.js";

afterEach(cleanup);

const stepper = (el: Element) => el.shadowRoot!.querySelector<WtStepper>("wt-stepper")!;
const part = (el: Element, name: string) =>
  el.shadowRoot!.querySelector<HTMLElement>(`[part~="${name}"]`)!;

async function countRow(attributes = 'label="How many" value="1" min="1" max="2"') {
  const el = (await mountInShadowRoot(`<wt-count-row ${attributes}></wt-count-row>`)) as WtCountRow;
  applyTokens((el.getRootNode() as ShadowRoot).host as HTMLElement);
  const events: Event[] = [];
  for (const type of ["wt-count-change", "wt-change"])
    document.addEventListener(type, (event) => events.push(event));
  return { el, events };
}

describe("counting", () => {
  it("draws the label at the start and the box stepper at the end, named by the label", async () => {
    const { el } = await countRow();
    expect(part(el, "label").textContent!.trim()).toBe("How many");
    expect(stepper(el).variant).toBe("box");
    await expect.element(page.getByRole("group", { name: "How many" })).toBeVisible();
    const label = part(el, "label").getBoundingClientRect();
    const box = stepper(el).getBoundingClientRect();
    expect(box.left).toBeGreaterThan(label.right);
    expect(Math.abs(box.right - (el.getBoundingClientRect().right - 20))).toBeLessThan(1);
  });

  it("passes value, min and max to the stepper and sends wt-count-change, not wt-change, on each step", async () => {
    const { el, events } = await countRow();
    expect([stepper(el).value, stepper(el).min, stepper(el).max]).toEqual([1, 1, 2]);
    await userEvent.click(page.getByRole("button", { name: "Increase How many" }));
    expect(events.map((event) => [event.type, (event as CustomEvent).detail])).toEqual([
      ["wt-count-change", { value: 2 }],
    ]);
    expect([events[0]!.bubbles, events[0]!.composed]).toEqual([true, true]);
    expect(el.value).toBe(2);
    await expect.element(page.getByRole("button", { name: "Increase How many" })).toBeDisabled();
    await userEvent.click(page.getByRole("button", { name: "Decrease How many" }));
    expect(events.map((event) => (event as CustomEvent).detail)).toEqual([
      { value: 2 },
      { value: 1 },
    ]);
    await expect.element(page.getByRole("button", { name: "Decrease How many" })).toBeDisabled();
  });

  it("follows a value its page sets", async () => {
    const { el } = await countRow();
    el.value = 2;
    await el.updateComplete;
    expect(stepper(el).value).toBe(2);
  });

  it("names the buttons with the page's own words", async () => {
    const { el } = await countRow('label="Portions" value="1" min="1" max="3"');
    el.decreaseLabel = (label) => `Fewer ${label}`;
    el.increaseLabel = (label) => `More ${label}`;
    await el.updateComplete;
    await stepper(el).updateComplete;
    await expect.element(page.getByRole("button", { name: "More Portions" })).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Fewer Portions" })).toBeVisible();
  });
});

describe.each(["light", "dark"] as const)("painted from tokens (%s theme)", (theme) => {
  it("draws the label from tokens and pads the row from the menu row's start", async () => {
    const el = (await mountThemed(
      '<wt-count-row label="How many" value="1" min="1" max="2"></wt-count-row>',
      theme,
    )) as WtCountRow;
    const probe = document.createElement("span");
    host.append(probe);
    probe.style.color = "var(--wt-color-text)";
    const text = getComputedStyle(probe).color;
    host.style.setProperty("--wt-menu-row-padding-start", "21px");
    host.style.setProperty("--wt-font-size-md", "16px");
    const row = getComputedStyle(part(el, "row"));
    expect([row.paddingTop, row.paddingLeft, row.paddingRight, row.paddingBottom]).toEqual([
      "6px",
      "21px",
      "21px",
      "12px",
    ]);
    const label = getComputedStyle(part(el, "label"));
    expect([label.color, label.fontSize]).toEqual([text, "16.5px"]);
    expect(stepper(el).getBoundingClientRect().height).toBe(44);
  });
});
