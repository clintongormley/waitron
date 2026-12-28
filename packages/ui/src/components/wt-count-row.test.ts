import { EMPTY_REQUIRED } from "@waitron/ui-core/field-styles";
import { afterEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, host, mountInShadowRoot } from "../test-helpers.js";
import { mountThemed } from "../a11y-helpers.js";
import { applyTokens } from "../tokens/index.js";
import { focusFirstInvalid } from "../interactive.js";
import type { WtCountRow } from "./wt-count-row.js";
import type { WtStepper } from "./wt-stepper.js";
import "./wt-count-row.js";

afterEach(cleanup);

const stepper = (el: Element) => el.shadowRoot!.querySelector<WtStepper>("wt-stepper")!;
const part = (el: Element, name: string) =>
  el.shadowRoot!.querySelector<HTMLElement>(`[part~="${name}"]`)!;

/** Mounts a row whose page takes each step as its new value, unless `ignore`. */
async function countRow(
  attributes = 'label="How many" value="1" min="1" max="2"',
  { ignore = false } = {},
) {
  const el = (await mountInShadowRoot(`<wt-count-row ${attributes}></wt-count-row>`)) as WtCountRow;
  applyTokens((el.getRootNode() as ShadowRoot).host as HTMLElement);
  if (!ignore)
    el.addEventListener("wt-count-change", (event) => {
      el.value = (event as CustomEvent<{ value: number | null }>).detail.value;
    });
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

  it("uses the requested size for the round stepper's buttons and count", async () => {
    const { el } = await countRow('label="Seats" value="2" variant="round"');
    el.style.setProperty("--wt-stepper-round-size", "64px");
    el.style.setProperty("--wt-stepper-round-number", "48px");
    const control = stepper(el);
    await control.updateComplete;
    const plus = control.renderRoot.querySelector('button[data-step="1"]')!;
    const count = control.renderRoot.querySelector("[aria-live]")!;
    expect(plus.getBoundingClientRect().width).toBe(64);
    expect(getComputedStyle(count).fontSize).toBe("48px");
  });

  it("insets the row and its error by --wt-count-row-inset, from the row's edges to the label and box", async () => {
    const { el } = await countRow();
    el.style.setProperty("--wt-count-row-inset", "0px");
    el.error = "Enter how many.";
    await el.updateComplete;
    const edges = el.getBoundingClientRect();
    const error = el
      .shadowRoot!.querySelector<HTMLElement>("[data-error]")!
      .getBoundingClientRect();
    const errorText = getComputedStyle(el.shadowRoot!.querySelector("[data-error]")!);
    expect(part(el, "label").getBoundingClientRect().left).toBe(edges.left);
    expect(stepper(el).getBoundingClientRect().right).toBe(edges.right);
    expect([error.left, errorText.paddingLeft, errorText.paddingRight]).toEqual([
      edges.left,
      "0px",
      "0px",
    ]);
  });

  it("wraps a long error within the width the row sets, in a container sized by its content", async () => {
    const { el } = await countRow();
    el.style.width = "fit-content";
    const atRest = el.getBoundingClientRect().width;
    el.error = "A refusal much longer than the label and the box beside it put together.";
    await el.updateComplete;
    expect(el.getBoundingClientRect().width).toBe(atRest);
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

  it("keeps showing its page's value when the page ignores a step", async () => {
    const { el, events } = await countRow('label="How many" value="1" min="1" max="3"', {
      ignore: true,
    });
    await userEvent.click(page.getByRole("button", { name: "Increase How many" }));
    expect(events.map((event) => (event as CustomEvent).detail)).toEqual([{ value: 2 }]);
    await el.updateComplete;
    await stepper(el).updateComplete;
    expect([el.value, stepper(el).value]).toEqual([1, 1]);
    expect(stepper(el).shadowRoot!.querySelector("[aria-live]")!.textContent!.trim()).toBe("1");
  });

  it("shows the step at once when its page takes it", async () => {
    const { el } = await countRow('label="How many" value="1" min="1" max="3"');
    await userEvent.click(page.getByRole("button", { name: "Increase How many" }));
    await el.updateComplete;
    await stepper(el).updateComplete;
    expect([el.value, stepper(el).value]).toEqual([2, 2]);
    expect(stepper(el).shadowRoot!.querySelector("[aria-live]")!.textContent!.trim()).toBe("2");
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

describe("blank, clearable, error, required and disabled", () => {
  it("passes a blank value through and draws an en dash", async () => {
    const { el } = await countRow();
    el.value = null;
    await el.updateComplete;
    await stepper(el).updateComplete;
    expect(stepper(el).value).toBeNull();
    expect(stepper(el).shadowRoot!.querySelector("[aria-live]")!.textContent!.trim()).toBe("–");
  });

  it("passes clearable through, so − at min sends wt-count-change with null", async () => {
    const { el, events } = await countRow('label="Guests" value="1" min="1" max="9" clearable');
    expect(stepper(el).clearable).toBe(true);
    await userEvent.click(page.getByRole("button", { name: "Decrease Guests" }));
    expect(events.map((event) => [event.type, (event as CustomEvent).detail])).toEqual([
      ["wt-count-change", { value: null }],
    ]);
    expect(el.value).toBeNull();
  });

  it("is not clearable unless asked", async () => {
    const { el } = await countRow();
    expect(stepper(el).clearable).toBe(false);
  });

  it("marks a missing count without displaying or announcing the marker", async () => {
    const { el } = await countRow('label="Seats" required variant="round"');
    el.value = null;
    el.error = EMPTY_REQUIRED;
    await el.updateComplete;
    await stepper(el).updateComplete;
    expect(el.shadowRoot!.querySelector("[data-error]")).toBeNull();
    expect(el.getAttribute("aria-invalid")).toBe("true");
    const danger = getComputedStyle(el.shadowRoot!.querySelector("[data-required]")!).color;
    expect(getComputedStyle(part(el, "label")).color).toBe(danger);
    const plus = stepper(el).shadowRoot!.querySelector('[data-step="1"]')!;
    expect(getComputedStyle(plus).borderTopColor).toBe(danger);
    expect(part(stepper(el), "stepper").getAttribute("aria-description")).toBe("Required");
    el.error = "";
    await el.updateComplete;
    expect(getComputedStyle(plus).borderTopColor).not.toBe(danger);
  });

  it("draws an error under the row, marks the host invalid, reads it on the group, and clears it", async () => {
    const { el } = await countRow('label="Guests" value="1" min="1"');
    expect(el.hasAttribute("aria-invalid")).toBe(false);
    expect(el.shadowRoot!.querySelector("[data-error]")).toBeNull();
    el.error = "Enter how many guests.";
    await el.updateComplete;
    await stepper(el).updateComplete;
    const error = el.shadowRoot!.querySelector<HTMLElement>("[data-error]")!;
    expect(error.textContent!.trim()).toBe("Enter how many guests.");
    expect(error.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      part(el, "row").getBoundingClientRect().bottom,
    );
    const probe = document.createElement("span");
    (el.getRootNode() as ShadowRoot).append(probe);
    probe.style.color = "var(--wt-color-danger)";
    probe.style.fontSize = "var(--wt-font-size-sm)";
    const drawn = getComputedStyle(error);
    expect([drawn.color, drawn.fontSize, drawn.paddingLeft]).toEqual([
      getComputedStyle(probe).color,
      getComputedStyle(probe).fontSize,
      getComputedStyle(part(el, "row")).paddingLeft,
    ]);
    expect(el.getAttribute("aria-invalid")).toBe("true");
    await expect
      .element(page.getByRole("group", { name: "Guests" }))
      .toHaveAttribute("aria-description", "Enter how many guests.");
    el.error = "";
    await el.updateComplete;
    await stepper(el).updateComplete;
    expect(el.hasAttribute("aria-invalid")).toBe(false);
    expect(el.shadowRoot!.querySelector("[data-error]")).toBeNull();
    await expect
      .element(page.getByRole("group", { name: "Guests" }))
      .not.toHaveAttribute("aria-description");
  });

  it("is found and focused by focusFirstInvalid, on its first enabled button", async () => {
    const { el } = await countRow('label="Guests" value="1" min="1"');
    el.error = "Enter how many guests.";
    const found = await focusFirstInvalid(el.getRootNode() as ShadowRoot);
    expect(found).toBe(el);
    expect(stepper(el).shadowRoot!.activeElement).toBe(
      stepper(el).shadowRoot!.querySelector('button[data-step="1"]'),
    );
  });

  it("announces required as the group's description until an error describes it", async () => {
    const { el } = await countRow('label="Seats" value="1" min="1" required');
    const group = () => page.getByRole("group", { name: "Seats" });
    await expect.element(group()).toHaveAttribute("aria-description", "Required");
    el.requiredLabel = "Obligatorio";
    await el.updateComplete;
    await expect.element(group()).toHaveAttribute("aria-description", "Obligatorio");
    el.error = "Enter the seats.";
    await el.updateComplete;
    await expect.element(group()).toHaveAttribute("aria-description", "Enter the seats.");
    el.error = "";
    el.required = false;
    await el.updateComplete;
    await expect.element(group()).not.toHaveAttribute("aria-description");
  });

  it("marks the label with * when required", async () => {
    const { el } = await countRow('label="Seats" value="1" min="1"');
    expect(el.shadowRoot!.querySelector("[data-required]")).toBeNull();
    el.required = true;
    await el.updateComplete;
    const mark = el.shadowRoot!.querySelector<HTMLElement>("[data-required]")!;
    expect(mark.textContent).toBe("*");
    expect(mark.getAttribute("aria-hidden")).toBe("true");
    const probe = document.createElement("span");
    (el.getRootNode() as ShadowRoot).append(probe);
    probe.style.color = "var(--wt-color-danger)";
    expect(getComputedStyle(mark).color).toBe(getComputedStyle(probe).color);
    expect(part(el, "label").contains(mark)).toBe(true);
  });

  it("passes disabled through, locking both buttons", async () => {
    const { el, events } = await countRow('label="Guests" value="2" min="1" max="9" disabled');
    await stepper(el).updateComplete;
    expect(stepper(el).disabled).toBe(true);
    await expect.element(page.getByRole("button", { name: "Decrease Guests" })).toBeDisabled();
    await expect.element(page.getByRole("button", { name: "Increase Guests" })).toBeDisabled();
    for (const button of stepper(el).shadowRoot!.querySelectorAll("button")) button.click();
    await stepper(el).updateComplete;
    expect(events).toEqual([]);
    expect(el.value).toBe(2);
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
