import { afterEach, describe, it } from "vitest";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import { setLocale } from "../i18n/t.js";
import "./custom-item-dialog.js";
import type { TillCustomItemDialog } from "./custom-item-dialog.js";

afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});

const STATIONS = [{ id: "11111111-1111-4111-8111-111111111111", name: "Kitchen" }];
const RATES = ["0.00", "4.00", "10.00", "21.00"];

async function mount(theme: "light" | "dark", takeaway: boolean, rates = RATES) {
  setLocale("es-ES");
  const mounted = await mountWidget<TillCustomItemDialog>(
    "till-custom-item-dialog",
    { stations: STATIONS, rates, takeaway },
    theme,
  );
  await mounted.el.shadowRoot!.querySelector("wt-dialog")!.updateComplete;
  return mounted;
}

async function fill(el: TillCustomItemDialog, name: string) {
  const input = el
    .shadowRoot!.querySelector('wt-input[name="name"]')!
    .shadowRoot!.querySelector("input")!;
  input.value = name;
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  for (const key of "12.5")
    el.shadowRoot!.querySelector("till-numeric-pad")!
      .shadowRoot!.querySelector<HTMLElement>(`[data-key="${key}"]`)!
      .click();
  await el.updateComplete;
}

describe.each(["light", "dark"] as const)("till-custom-item-dialog a11y (%s theme)", (theme) => {
  it("has no violations when it opens empty", async () => {
    const { host } = await mount(theme, false);
    await expectNoA11yViolations(host);
  });

  it("has no violations once filled in", async () => {
    const { el, host } = await mount(theme, false);
    await fill(el, "Cheesecake");
    await expectNoA11yViolations(host);
  });

  it("has no violations on a takeaway order with a rate chosen", async () => {
    const { el, host } = await mount(theme, true);
    await fill(el, "Cheesecake");
    el.shadowRoot!.querySelector('wt-combobox[name="takeawayRate"]')!.dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "10.00" }, bubbles: true, composed: true }),
    );
    await el.updateComplete;
    await expectNoA11yViolations(host);
  });

  it("has no violations with a name refused under the field", async () => {
    const { el, host } = await mount(theme, false);
    await fill(el, "x".repeat(61));
    el.shadowRoot!.querySelector<HTMLElement>("[data-custom-add]")!.click();
    await el.updateComplete;
    await expectNoA11yViolations(host);
  });

  it("has no violations with every empty field of a takeaway order marked", async () => {
    const { el, host } = await mount(theme, true);
    el.shadowRoot!.querySelector("till-numeric-pad")!
      .shadowRoot!.querySelector<HTMLElement>('[data-key="0"]')!
      .click();
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>("[data-custom-add]")!.click();
    await el.updateComplete;
    await expectNoA11yViolations(host);
  });

  it("has no violations on a takeaway order with no takeaway rates", async () => {
    const { host } = await mount(theme, true, []);
    await expectNoA11yViolations(host);
  });
});
