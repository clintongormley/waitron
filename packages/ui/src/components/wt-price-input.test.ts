import { expect, test, afterEach, onTestFinished } from "vitest";
import { page, userEvent } from "vitest/browser";
import { stringToCents } from "@waitron/shared";
import { WtInput } from "@waitron/ui-core/components/wt-input";
import {
  cleanup,
  host,
  inputContentBox as contentBox,
  mount,
  mountInShadowRoot,
  typedTextBox,
} from "../test-helpers.js";
import { applyTokens } from "../tokens/index.js";
import "./wt-price-input.js";
import type { WtPriceInput } from "./wt-price-input.js";

afterEach(cleanup);

test("a price uses the shared decimal control and supplies its unit in the end slot", async () => {
  const el = await mount(
    '<wt-price-input label="Price" name="price" unit="kg" readonly></wt-price-input>',
  );
  expect(el).toBeInstanceOf(WtInput);
  const root = el.shadowRoot!;
  expect(root.querySelectorAll("input")).toHaveLength(1);
  const input = root.querySelector("input")!;
  expect(input.type).toBe("text");
  expect(input.inputMode).toBe("decimal");
  expect(input.readOnly).toBe(true);
  const unit = root.querySelector<HTMLButtonElement>('slot[name="end"] button.unit')!;
  expect(unit.textContent?.trim()).toBe("kg");
  expect(unit.disabled).toBe(false);
});

test("associates the label with the field so it has an accessible name", async () => {
  const el = await mount('<wt-price-input label="Price" name="price"></wt-price-input>');
  const label = el.shadowRoot!.querySelector("label")!;
  const input = el.shadowRoot!.querySelector("input")!;
  expect(input.id).toBe("price");
  expect(label.htmlFor).toBe(input.id);
});

test("shows the pricing unit on the trailing button", async () => {
  const el = await mount('<wt-price-input label="Price" unit="kg"></wt-price-input>');
  const button = el.shadowRoot!.querySelector<HTMLButtonElement>("button.unit")!;
  expect(button.type).toBe("button");
  expect(button.textContent?.trim()).toBe("kg");
});

test("unit-haspopup tells assistive technology what the unit button opens; without it the button claims nothing", async () => {
  const el = await mount(
    '<wt-price-input label="Price" unit="kg" unit-haspopup="dialog"></wt-price-input>',
  );
  const button = () => el.shadowRoot!.querySelector<HTMLButtonElement>("button.unit")!;
  expect(button().getAttribute("aria-haspopup")).toBe("dialog");
  el.removeAttribute("unit-haspopup");
  await (el as WtPriceInput).updateComplete;
  expect(button().hasAttribute("aria-haspopup")).toBe(false);
});

test("the unit button is a link-style control: text from the primary-text token, chevron from the primary (icon) token, no border or fill", async () => {
  const el = await mount('<wt-price-input unit="kg"></wt-price-input>');
  host.style.setProperty("--wt-color-primary-text", "rgb(4, 5, 6)");
  host.style.setProperty("--wt-color-primary", "rgb(7, 8, 9)");
  const button = el.shadowRoot!.querySelector("button.unit")!;
  const styles = getComputedStyle(button);
  expect(styles.borderTopStyle).toBe("none");
  expect(styles.backgroundColor).toBe("rgba(0, 0, 0, 0)");
  expect(styles.color).toBe("rgb(4, 5, 6)");
  const icon = button.querySelector('wt-icon[name="chevron-down"]')!;
  expect(icon).not.toBeNull();
  expect(getComputedStyle(icon).color).toBe("rgb(7, 8, 9)");
});

test("reflects the initial value into the native input", async () => {
  const el = await mount('<wt-price-input value="1.25"></wt-price-input>');
  const input = el.shadowRoot!.querySelector("input") as HTMLInputElement;
  expect(input.value).toBe("1.25");
});

test.each([
  ["en-GB", "3.5", "3.50"],
  ["es-ES", "3,5", "3,50"],
])(
  "shows two money decimals in %s after leaving the field without changing the draft",
  async (locale, typed, shown) => {
    const { el, input } = await mountPrice(
      `<wt-price-input locale="${locale}" fixed-unit value="2"></wt-price-input>`,
    );
    expect(input.value).toBe(locale === "es-ES" ? "2,00" : "2.00");
    const values: string[] = [];
    el.addEventListener("wt-change", (event) =>
      values.push((event as CustomEvent<{ value: string }>).detail.value),
    );
    input.focus();
    input.value = typed;
    input.setSelectionRange(1, 1);
    input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await el.updateComplete;
    expect(input.value).toBe(typed);
    expect(input.selectionStart).toBe(1);
    input.blur();
    await el.updateComplete;
    expect(input.value).toBe(shown);
    expect(el.value).toBe("3.5");
    expect(values).toEqual(["3.5"]);
    input.focus();
    input.select();
    await el.updateComplete;
    expect(input.value).toBe(shown);
    expect(input.selectionStart).toBe(0);
    expect(input.selectionEnd).toBe(shown.length);
  },
);

test("keeps the typed amount while a keypad button takes focus", async () => {
  const { el, input } = await mountPrice(
    '<wt-price-input locale="en-GB" fixed-unit value="3"></wt-price-input>',
  );
  const key = document.createElement("button");
  const outside = document.createElement("button");
  host.append(key, outside);
  key.addEventListener("focus", () => el.setAttribute("keep-editing", ""));
  key.addEventListener("blur", () => el.removeAttribute("keep-editing"));
  input.focus();
  key.focus();
  el.value = "3.5";
  await el.updateComplete;
  expect(input.value).toBe("3.5");
  outside.focus();
  await el.updateComplete;
  expect(input.value).toBe("3.50");
  expect(el.value).toBe("3.5");
});

test("formats an inherited price without turning it into an override or hiding invalid precision", async () => {
  const { el, input } = await mountPrice(
    '<wt-price-input locale="es-ES" fixed-unit></wt-price-input>',
  );
  el.inherited = { value: "3.5" };
  await el.updateComplete;
  expect(input.placeholder).toBe("3,50");
  expect(input.value).toBe("");
  input.focus();
  input.value = "3,501";
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  input.blur();
  await el.updateComplete;
  expect(input.value).toBe("3,501");
  expect(el.value).toBe("3.501");
  input.focus();
  input.value = "007";
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  input.blur();
  await el.updateComplete;
  expect(input.value).toBe("007");
});

test.each(["", 'unit="each"'])(
  "keeps the currency next to an end-aligned English amount %s",
  async (unit) => {
    const { el, input, currency } = await mountPrice(
      `<wt-price-input locale="en-GB" fixed-unit align-amount-end value="12.50" ${unit} style="width: 350px"></wt-price-input>`,
    );
    const amount = typedTextBox(input, input.value);
    const sign = currency!.getBoundingClientRect();
    const end =
      el.shadowRoot!.querySelector('[part="unit"]')?.getBoundingClientRect().left ??
      el.getBoundingClientRect().right;
    expect(getComputedStyle(input).textAlign).toBe("end");
    expect(amount.left - sign.right).toBeGreaterThanOrEqual(0);
    expect(amount.left - sign.right).toBeLessThan(12);
    expect(end - amount.right).toBeLessThan(16);
  },
);

test("starts a Spanish amount alongside its currency in a form", async () => {
  const { input, currency } = await mountPrice(
    '<wt-price-input label="Price" locale="es-ES" fixed-unit value="12.50" style="width: 350px"></wt-price-input>',
  );
  const amount = typedTextBox(input, input.value);
  expect(amount.left - input.getBoundingClientRect().left).toBeLessThan(24);
  expect(currency!.getBoundingClientRect().left - amount.right).toBeLessThan(12);
});

test("the browser offers no remembered amounts in the amount input", async () => {
  const el = await mount('<wt-price-input label="Price" name="price"></wt-price-input>');
  const input = el.shadowRoot!.querySelector<HTMLInputElement>('input[part="amount"]')!;
  expect(input.getAttribute("autocomplete")).toBe("off");
});

test("emits wt-change with the typed value", async () => {
  const el = await mount("<wt-price-input></wt-price-input>");
  let received: string | undefined;
  el.addEventListener("wt-change", (e) => {
    received = (e as CustomEvent<{ value: string }>).detail.value;
  });

  const input = el.shadowRoot!.querySelector("input") as HTMLInputElement;
  input.value = "2.50";
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));

  expect(received).toBe("2.50");
});

test("wt-change bubbles and crosses shadow boundaries, so an ancestor outside a wrapping shadow root receives it", async () => {
  const el = await mountInShadowRoot("<wt-price-input></wt-price-input>");
  let received: CustomEvent<{ value: string }> | undefined;
  document.addEventListener(
    "wt-change",
    (e) => {
      received = e as CustomEvent<{ value: string }>;
    },
    { once: true },
  );

  const input = el.shadowRoot!.querySelector("input") as HTMLInputElement;
  input.value = "3.00";
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));

  expect(received?.detail.value).toBe("3.00");
});

test("clicking the unit button emits exactly one wt-unit-click and no leaked native click", async () => {
  const el = await mount('<wt-price-input unit="each"></wt-price-input>');
  let unitClicks = 0;
  let nativeClicks = 0;
  el.addEventListener("wt-unit-click", () => unitClicks++);
  host.addEventListener("click", () => nativeClicks++);

  el.shadowRoot!.querySelector<HTMLButtonElement>("button.unit")!.click();

  expect(unitClicks).toBe(1);
  // stopPropagation on the native click keeps the consumer from observing the change twice.
  expect(nativeClicks).toBe(0);
});

test("focusUnit puts focus on the unit button, where a host focus would land on the amount", async () => {
  const el = (await mount(
    '<wt-price-input label="Price" unit="kg"></wt-price-input>',
  )) as WtPriceInput;
  el.focusUnit();
  expect(document.activeElement).toBe(el);
  expect(el.shadowRoot!.activeElement).toBe(el.shadowRoot!.querySelector("button.unit"));
});

test("focusUnit leaves focus where it was on a field with a fixed unit, which has no button", async () => {
  const el = (await mount(
    '<wt-price-input label="Price" unit="kg" fixed-unit></wt-price-input>',
  )) as WtPriceInput;
  const before = document.activeElement;
  el.focusUnit();
  expect(document.activeElement).toBe(before);
  expect(el.shadowRoot!.activeElement).toBeNull();
});

test("wt-unit-click bubbles and crosses shadow boundaries, so an ancestor outside a wrapping shadow root receives it", async () => {
  const el = await mountInShadowRoot('<wt-price-input unit="each"></wt-price-input>');
  let received: CustomEvent | undefined;
  document.addEventListener(
    "wt-unit-click",
    (e) => {
      received = e as CustomEvent;
    },
    { once: true },
  );

  el.shadowRoot!.querySelector<HTMLButtonElement>("button.unit")!.click();

  expect(received).toBeDefined();
});

test("gives each unnamed instance a unique fallback id shaped wt-price-input-N", async () => {
  const a = await mount('<wt-price-input label="A"></wt-price-input>');
  const b = await mount('<wt-price-input label="B"></wt-price-input>');
  const idA = a.shadowRoot!.querySelector("input")!.id;
  const idB = b.shadowRoot!.querySelector("input")!.id;
  expect(idA).not.toBe(idB);
  expect(idA).toMatch(/^wt-price-input-\d+$/);
  expect(idB).toMatch(/^wt-price-input-\d+$/);
});

test("the money field meets the minimum tap target", async () => {
  const el = await mount("<wt-price-input></wt-price-input>");
  const input = el.shadowRoot!.querySelector("input") as HTMLInputElement;
  expect(input.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
});

test("a disabled field refuses typing and refuses to open the unit picker", async () => {
  const el = await mount('<wt-price-input unit="kg" disabled></wt-price-input>');
  let unitClicks = 0;
  el.addEventListener("wt-unit-click", () => unitClicks++);
  const input = el.shadowRoot!.querySelector("input") as HTMLInputElement;
  const button = el.shadowRoot!.querySelector<HTMLButtonElement>("button.unit")!;

  expect(input.disabled).toBe(true);
  expect(button.disabled).toBe(true);
  // A disabled control fires no click, so the consumer never sees the unit picker request.
  button.click();
  expect(unitClicks).toBe(0);
});

test("a disabled field keeps its amount at full opacity and dims the unit button via the disabled-opacity token", async () => {
  const el = await mount('<wt-price-input unit="kg" disabled></wt-price-input>');
  host.style.setProperty("--wt-opacity-disabled", "0.3");
  expect(getComputedStyle(el.shadowRoot!.querySelector("input")!).opacity).toBe("1");
  expect(getComputedStyle(el.shadowRoot!.querySelector("button.unit")!).opacity).toBe("0.3");
});

test("a price field created with nothing set is empty, unlabelled, unmarked and optional", async () => {
  const el = await mount("<wt-price-input></wt-price-input>");
  const input = el.shadowRoot!.querySelector("input")!;
  expect(input.value).toBe("");
  expect(el.shadowRoot!.querySelector("label")).toBeNull();
  expect(el.shadowRoot!.querySelector("button.unit")!.textContent!.trim()).toBe("");
  expect(input.required).toBe(false);
  expect(el.hasAttribute("required")).toBe(false);
});

test("shows its placeholder on the inner field only while the field is empty", async () => {
  const el = await mount('<wt-price-input placeholder="4.50"></wt-price-input>');
  const input = el.shadowRoot!.querySelector("input")!;
  expect(input.placeholder).toBe("4.50");
  expect(input.matches(":placeholder-shown")).toBe(true);

  input.value = "5.00";
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  expect(input.matches(":placeholder-shown")).toBe(false);

  input.value = "";
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  expect(input.matches(":placeholder-shown")).toBe(true);
});

test("a field given a value does not show its placeholder", async () => {
  const el = await mount('<wt-price-input placeholder="4.50" value="5.00"></wt-price-input>');
  expect(el.shadowRoot!.querySelector("input")!.matches(":placeholder-shown")).toBe(false);
});

test("a field with no placeholder carries no placeholder attribute", async () => {
  const el = await mount("<wt-price-input></wt-price-input>");
  expect(el.shadowRoot!.querySelector("input")!.hasAttribute("placeholder")).toBe(false);
});

test("a named field submits under its own name, and an unnamed one carries no name at all", async () => {
  const named = await mount('<wt-price-input name="price"></wt-price-input>');
  expect(named.shadowRoot!.querySelector("input")!.getAttribute("name")).toBe("price");
  const unnamed = await mount("<wt-price-input></wt-price-input>");
  expect(unnamed.shadowRoot!.querySelector("input")!.hasAttribute("name")).toBe(false);
});

test("each error message gets its own id shaped wt-price-input-error-N, and the field points at it", async () => {
  const a = await mount('<wt-price-input error="Enter a price"></wt-price-input>');
  const b = await mount('<wt-price-input error="Enter a price"></wt-price-input>');
  const idA = a.shadowRoot!.querySelector("[data-error]")!.id;
  const idB = b.shadowRoot!.querySelector("[data-error]")!.id;
  expect(idA).toMatch(/^wt-price-input-error-\d+$/);
  expect(idB).toMatch(/^wt-price-input-error-\d+$/);
  expect(idA).not.toBe(idB);
  expect(a.shadowRoot!.querySelector("input")!.getAttribute("aria-describedby")).toBe(idA);
});

test("hide-label names the field for assistive technology but draws no label", async () => {
  const el = await mount(
    '<wt-price-input label="Price" name="price" required hide-label></wt-price-input>',
  );
  const input = el.shadowRoot!.querySelector("input")!;
  expect(el.shadowRoot!.querySelector("label")).toBeNull();
  expect(el.shadowRoot!.querySelector("[data-required]")).toBeNull();
  expect(input.getAttribute("aria-label")).toBe("Price");
  expect(input.required).toBe(true);
});

test("a drawn label names the field, so the field carries no aria-label of its own", async () => {
  const el = await mount('<wt-price-input label="Price" name="price"></wt-price-input>');
  expect(el.shadowRoot!.querySelector("input")!.hasAttribute("aria-label")).toBe(false);
});

test("fixed-unit shows the unit as text, with no control to focus or press", async () => {
  const el = await mount('<wt-price-input label="Price" unit="kg" fixed-unit></wt-price-input>');
  let unitClicks = 0;
  el.addEventListener("wt-unit-click", () => unitClicks++);
  const unit = el.shadowRoot!.querySelector<HTMLElement>(".unit")!;

  expect(el.shadowRoot!.querySelector("button")).toBeNull();
  expect(unit.textContent!.trim()).toBe("kg");
  expect(unit.tabIndex).toBe(-1);
  unit.click();
  expect(unitClicks).toBe(0);
});

test("a fixed unit is read out with the field, after any error", async () => {
  const el = await mount(
    '<wt-price-input label="Price" unit="kg" fixed-unit error="Enter a price"></wt-price-input>',
  );
  const input = el.shadowRoot!.querySelector("input")!;
  const unit = el.shadowRoot!.querySelector<HTMLElement>(".unit")!;
  const error = el.shadowRoot!.querySelector<HTMLElement>("[data-error]")!;
  expect(input.getAttribute("aria-describedby")).toBe(`${error.id} ${unit.id}`);
});

test("a fixed unit has no border and stands as tall as the field", async () => {
  const el = await mount('<wt-price-input unit="kg" fixed-unit></wt-price-input>');
  const unit = el.shadowRoot!.querySelector<HTMLElement>(".unit")!;
  const input = el.shadowRoot!.querySelector("input")!;
  const styles = getComputedStyle(unit);
  expect(styles.borderTopStyle).toBe("none");
  expect(styles.cursor).not.toBe("pointer");
  expect(unit.getBoundingClientRect().height).toBe(input.getBoundingClientRect().height);
});

test("a fixed unit is a tighter box than the unit button, padded by --wt-space-2", async () => {
  const el = await mount('<wt-price-input unit="kg" fixed-unit></wt-price-input>');
  host.style.setProperty("--wt-space-2", "5px");
  host.style.setProperty("--wt-space-3", "11px");
  const unit = getComputedStyle(el.shadowRoot!.querySelector(".unit")!);
  expect([unit.paddingInlineStart, unit.paddingInlineEnd]).toEqual(["5px", "5px"]);
});

test("a fixed unit that is empty draws no unit box, and the amount reaches the field box's trailing edge", async () => {
  const el = await mount("<wt-price-input fixed-unit></wt-price-input>");
  const input = el.shadowRoot!.querySelector("input")!;
  expect(el.shadowRoot!.querySelector(".unit")).toBeNull();
  expect(input.hasAttribute("aria-describedby")).toBe(false);
  expect(input.getBoundingClientRect().right).toBe(
    el.shadowRoot!.querySelector(".field")!.getBoundingClientRect().right,
  );
});

test("the amount box is --wt-price-field-width wide when nothing stretches it", async () => {
  const el = await mount(
    '<wt-price-input unit="kg" style="display: inline-block"></wt-price-input>',
  );
  host.style.setProperty("--wt-price-field-width", "91px");
  expect(el.shadowRoot!.querySelector("input")!.getBoundingClientRect().width).toBe(91);
});

test("the amount box still fills a wider field, up to the unit button --wt-space-1 from its end", async () => {
  const el = await mount('<wt-price-input unit="kg" style="width: 400px"></wt-price-input>');
  host.style.setProperty("--wt-space-1", "5px");
  const input = el.shadowRoot!.querySelector("input")!.getBoundingClientRect();
  const unit = el.shadowRoot!.querySelector(".unit")!.getBoundingClientRect();
  expect(input.width + unit.width + 5).toBe(400);
});

test("a fixed unit follows the amount directly, with no border at the seam", async () => {
  const el = await mount('<wt-price-input unit="kg" fixed-unit></wt-price-input>');
  const input = el.shadowRoot!.querySelector("input")!;
  const unit = el.shadowRoot!.querySelector<HTMLElement>(".unit")!;
  expect(unit.getBoundingClientRect().left).toBe(input.getBoundingClientRect().right);
  expect(getComputedStyle(input).borderInlineEndWidth).toBe("0px");
  expect(getComputedStyle(unit).borderInlineStartWidth).toBe("0px");
});

test("exposes the amount and a fixed unit as parts, so a host can move the unit under the amount", async () => {
  const beside = await mount(
    '<wt-price-input unit="kilogramos" fixed-unit style="display: inline-block"></wt-price-input>',
  );
  const besideBox = beside.shadowRoot!.querySelector("input")!.getBoundingClientRect();
  const besideUnit = beside.shadowRoot!.querySelector(".unit")!.getBoundingClientRect();
  expect([besideUnit.top, besideUnit.left]).toEqual([besideBox.top, besideBox.right]);

  // Styled from a shadow root of its own, as a consuming screen restyles it.
  const outer = document.createElement("div");
  document.body.append(outer);
  applyTokens(outer);
  try {
    const shadow = outer.attachShadow({ mode: "open" });
    shadow.innerHTML = `<style>
        wt-price-input::part(unit) { flex-basis: 100%; }
        wt-price-input::part(amount) { border-start-end-radius: 3px; }
      </style>
      <wt-price-input unit="kilogramos" fixed-unit style="display: inline-block"></wt-price-input>`;
    const el = shadow.querySelector("wt-price-input")! as HTMLElement & {
      updateComplete: Promise<unknown>;
    };
    await el.updateComplete;
    const input = el.shadowRoot!.querySelector("input")!;
    const box = input.getBoundingClientRect();
    const unit = el.shadowRoot!.querySelector(".unit")!.getBoundingClientRect();
    expect(unit.top).toBeGreaterThanOrEqual(box.bottom);
    expect(unit.left).toBe(box.left);
    expect(box.width).toBe(besideBox.width);
    expect(getComputedStyle(input).borderStartEndRadius).toBe("3px");
  } finally {
    outer.remove();
  }
});

// The sign is measured after layout, so a test reads positions two frames after mounting.
const settled = () =>
  new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  );

async function mountPrice(html: string) {
  const el = (await mount(html)) as WtPriceInput;
  await settled();
  const input = el.shadowRoot!.querySelector("input")!;
  const currency = el.shadowRoot!.querySelector<HTMLElement>('[part~="currency"]');
  return { el, input, currency };
}

test.each(["en-GB", "es-ES"])(
  "a fixed unit follows the displayed price in %s after typing or clearing the amount",
  async (locale) => {
    const { el, input, currency } = await mountPrice(
      `<wt-price-input label="Price" locale="${locale}" unit="kg" fixed-unit></wt-price-input>`,
    );
    el.inherited = { value: "12.50", suffix: "inherited" };
    const unit = el.shadowRoot!.querySelector("span.unit")!;
    for (const value of ["", "5", "1234.50", ""]) {
      el.value = value;
      await el.updateComplete;
      await settled();
      const price = typedTextBox(input, input.value || input.placeholder);
      const content = contentBox(input);
      expect(price.left).toBeGreaterThanOrEqual(content.left - 1);
      expect(price.right).toBeLessThanOrEqual(content.right + 1);
      const sign = currency!.getBoundingClientRect();
      const unitText = document.createRange();
      unitText.selectNodeContents(unit);
      const gap = unitText.getBoundingClientRect().left - Math.max(price.right, sign.right);
      expect(gap).toBeGreaterThanOrEqual(0);
      expect(gap).toBeLessThanOrEqual(7);
    }
  },
);

test.each([
  { field: "a labelled field", value: "5", locale: "en-GB", attributes: "" },
  { field: "an externally labelled field", value: "21", locale: "es-ES", attributes: "hide-label" },
  {
    field: "a field with help below",
    value: "10",
    locale: "en-GB",
    attributes: 'help-text="Optional"',
  },
])(
  "a fixed percent sign sits beside the amount in $field and clicking it focuses the amount",
  async ({ value, locale, attributes }) => {
    const { el, input } = await mountPrice(
      `<wt-price-input label="Percentage" value="${value}" decimal-locale="${locale}" unit="%" fixed-unit ${attributes}></wt-price-input>`,
    );
    const unit = el.shadowRoot!.querySelector("span.unit")!;
    const drawn = document.createRange();
    drawn.selectNodeContents(unit);
    const expectSignBesideValue = () => {
      expect(input.getBoundingClientRect().width).toBeGreaterThanOrEqual(44);
      const gap = drawn.getBoundingClientRect().left - typedTextBox(input).right;
      expect(gap).toBeGreaterThanOrEqual(-0.5);
      expect(gap).toBeLessThanOrEqual(1);
    };
    expectSignBesideValue();
    await userEvent.click(page.elementLocator(unit));
    expect(el.shadowRoot!.activeElement).toBe(input);
    await userEvent.fill(input, locale === "es-ES" ? "12,5" : "12.5");
    await el.updateComplete;
    expectSignBesideValue();
  },
);

test.each([
  { locale: "en-GB", initial: "100%", typed: "10.50", blurred: "10.5%" },
  { locale: "es-ES", initial: "100\u00a0%", typed: "10,50", blurred: "10,5\u00a0%" },
])(
  "a percentage uses the shared display format in $locale and preserves the draft",
  async (example) => {
    const { el, input } = await mountPrice(
      `<wt-price-input label="VAT rate" name="rate" value="100.00" unit="%" fixed-unit decimal-locale="${example.locale}"></wt-price-input>`,
    );
    const unit = el.shadowRoot!.querySelector("span.unit")!;
    const display = () => input.value + unit.textContent;
    expect(display()).toBe(example.initial);
    expect(el.value).toBe("100.00");
    input.focus();
    await el.updateComplete;
    expect(input.value).toBe(example.locale === "en-GB" ? "100.00" : "100,00");
    await userEvent.fill(input, example.typed);
    expect(input.value).toBe(example.typed);
    input.blur();
    await el.updateComplete;
    expect(display()).toBe(example.blurred);
    expect(el.value).toBe("10.50");
  },
);

test("keeps a refused percentage's entered digits visible for correction", async () => {
  const { el, input } = await mountPrice(
    '<wt-price-input label="Margin" unit="%" fixed-unit decimal-locale="es-ES"></wt-price-input>',
  );
  await userEvent.fill(input, "30,555");
  el.error = "Use up to two decimal places";
  input.blur();
  await el.updateComplete;
  expect(input.value).toBe("30,555");
  expect(el.value).toBe("30.555");
});

test("a long price with a fixed unit stays within the configured amount width", async () => {
  const { input } = await mountPrice(
    '<wt-price-input label="Price" value="123456789012.50" unit="kg" fixed-unit></wt-price-input>',
  );
  host.style.setProperty("--wt-price-field-width", "91px");
  expect(input.getBoundingClientRect().width).toBe(91);
});

function expectInsideField(currency: HTMLElement, input: HTMLInputElement) {
  const sign = currency.getBoundingClientRect();
  const box = input.getBoundingClientRect();
  expect(sign.width).toBeGreaterThan(0);
  expect(sign.left).toBeGreaterThanOrEqual(box.left);
  expect(sign.right).toBeLessThanOrEqual(box.right);
  expect(sign.top).toBeGreaterThanOrEqual(box.top);
  expect(sign.bottom).toBeLessThanOrEqual(box.bottom);
}

test("with an English locale the euro sign sits inside the field, before the typed amount", async () => {
  const { input, currency } = await mountPrice(
    '<wt-price-input label="Price" unit="kg" value="9.00" locale="en-GB"></wt-price-input>',
  );
  expect(currency!.textContent!.trim()).toBe("€");
  expectInsideField(currency!, input);
  expect(currency!.getBoundingClientRect().right).toBeLessThanOrEqual(typedTextBox(input).left);
});

test("with a Spanish locale the euro sign sits inside the field, after the typed amount", async () => {
  const { input, currency } = await mountPrice(
    '<wt-price-input label="Price" unit="kg" value="9,00" locale="es-ES"></wt-price-input>',
  );
  expect(currency!.textContent!.trim()).toBe("€");
  expectInsideField(currency!, input);
  expect(currency!.getBoundingClientRect().left).toBeGreaterThanOrEqual(typedTextBox(input).right);
});

test("with no locale the field draws no currency sign", async () => {
  const { input, currency } = await mountPrice(
    '<wt-price-input label="Price" unit="kg" value="9.00"></wt-price-input>',
  );
  expect(currency).toBeNull();
  expect(input.hasAttribute("aria-describedby")).toBe(false);
});

test.each(["en-GB", "es-ES"])(
  "a %s sign never sits over the typed amount, however long the amount runs",
  async (locale) => {
    const { input, currency } = await mountPrice(
      `<wt-price-input unit="kg" fixed-unit locale="${locale}" value="123456789012345678,00"></wt-price-input>`,
    );
    const sign = currency!.getBoundingClientRect();
    const content = contentBox(input);
    expect(sign.right <= content.left || sign.left >= content.right).toBe(true);
  },
);

test.each(["en-GB", "es-ES"])(
  "in the outlined look a %s sign stays clear of the text area",
  async (locale) => {
    const { el, input, currency } = await mountPrice(
      `<wt-price-input variant="outlined" label="Price" unit="kg" locale="${locale}" value="9,00" style="width: 320px"></wt-price-input>`,
    );
    for (const focused of [false, true]) {
      if (focused) el.focus();
      await settled();
      expect(signClearsAmount(currency!, input), `focused: ${focused}`).toBe(true);
    }
  },
);

test.each([
  ["en-GB", "before", "a unit button"],
  ["es-ES", "after", "a unit button"],
  ["es-ES", "after", "a fixed unit"],
])(
  "in a wide %s field the amount sits against the sign %s it, --wt-space-1 away, beside %s",
  async (locale, side, unit) => {
    const fixed = unit === "a fixed unit" ? "fixed-unit" : "";
    const { input, currency } = await mountPrice(
      `<wt-price-input unit="kg" ${fixed} locale="${locale}" value="9,00" style="width: 400px"></wt-price-input>`,
    );
    host.style.setProperty("--wt-space-1", "5px");
    await settled();
    const sign = currency!.getBoundingClientRect();
    const text = typedTextBox(input);
    const gap = side === "before" ? text.left - sign.right : sign.left - text.right;
    expect(gap).toBeCloseTo(5, 0);
  },
);

test("the currency sign paints from the muted-text token", async () => {
  const { currency } = await mountPrice('<wt-price-input locale="en-GB"></wt-price-input>');
  host.style.setProperty("--wt-color-text-muted", "rgb(7, 8, 9)");
  expect(getComputedStyle(currency!).color).toBe("rgb(7, 8, 9)");
});

test("a disabled field keeps its currency sign muted, at full opacity", async () => {
  const { currency } = await mountPrice(
    '<wt-price-input locale="en-GB" disabled></wt-price-input>',
  );
  host.style.setProperty("--wt-opacity-disabled", "0.3");
  host.style.setProperty("--wt-color-text-muted", "rgb(7, 8, 9)");
  expect(getComputedStyle(currency!).opacity).toBe("1");
  expect(getComputedStyle(currency!).color).toBe("rgb(7, 8, 9)");
});

test("pressing the currency sign reaches the amount box beneath it", async () => {
  const { el, input, currency } = await mountPrice(
    '<wt-price-input locale="es-ES" value="9,00"></wt-price-input>',
  );
  const sign = currency!.getBoundingClientRect();
  const hit = el.shadowRoot!.elementFromPoint(
    sign.left + sign.width / 2,
    sign.top + sign.height / 2,
  );
  expect(hit).toBe(input);
});

test("the currency is read out with the field, after any error and before a fixed unit", async () => {
  const { el, input, currency } = await mountPrice(
    '<wt-price-input label="Price" unit="kg" fixed-unit locale="en-GB" error="Enter a price"></wt-price-input>',
  );
  const unit = el.shadowRoot!.querySelector<HTMLElement>(".unit")!;
  const error = el.shadowRoot!.querySelector<HTMLElement>("[data-error]")!;
  expect(currency!.id).toMatch(/^wt-price-input-currency-\d+$/);
  expect(input.getAttribute("aria-describedby")).toBe(`${error.id} ${currency!.id} ${unit.id}`);
});

test("changing the locale moves the sign to the side the new locale writes it, and clearing it removes the sign", async () => {
  const { el } = await mountPrice(
    '<wt-price-input unit="kg" value="9.00" locale="en-GB"></wt-price-input>',
  );
  const price = el as HTMLElementTagNameMap["wt-price-input"];
  const input = el.shadowRoot!.querySelector("input")!;
  price.locale = "es-ES";
  await price.updateComplete;
  await settled();
  const sign = el.shadowRoot!.querySelector<HTMLElement>('[part~="currency"]')!;
  expect(sign.getBoundingClientRect().left).toBeGreaterThanOrEqual(typedTextBox(input).right);

  price.locale = "";
  await price.updateComplete;
  expect(el.shadowRoot!.querySelector('[part~="currency"]')).toBeNull();
  expect(el.shadowRoot!.querySelector("input")!.hasAttribute("aria-describedby")).toBe(false);
});

test("with a locale the amount part is still the input, wider by its sign, and a fixed unit still follows it directly", async () => {
  const { el, input, currency } = await mountPrice(
    '<wt-price-input unit="kg" fixed-unit locale="es-ES" style="display: inline-block"></wt-price-input>',
  );
  host.style.setProperty("--wt-price-field-width", "91px");
  host.style.setProperty("--wt-space-1", "5px");
  expect(el.shadowRoot!.querySelector('[part~="amount"]')).toBe(input);
  const box = input.getBoundingClientRect();
  const unit = el.shadowRoot!.querySelector(".unit")!.getBoundingClientRect();
  expect(box.width).toBeCloseTo(91 + currency!.getBoundingClientRect().width + 5, 1);
  expect([unit.top, unit.left]).toEqual([box.top, box.right]);
});

test("with a locale and a unit button, the amount box fills a wider field and meets the button", async () => {
  const { el, input } = await mountPrice(
    '<wt-price-input unit="kg" locale="en-GB" style="width: 400px"></wt-price-input>',
  );
  host.style.setProperty("--wt-space-1", "5px");
  const box = input.getBoundingClientRect();
  const unit = el.shadowRoot!.querySelector(".unit")!.getBoundingClientRect();
  expect(box.width + unit.width + 5).toBe(400);
  expect(unit.left).toBe(box.right);
});

test("with a locale and no unit, the amount box reaches the field box's trailing edge", async () => {
  const { el, input } = await mountPrice(
    '<wt-price-input fixed-unit locale="en-GB"></wt-price-input>',
  );
  expect(input.getBoundingClientRect().right).toBe(
    el.shadowRoot!.querySelector(".field")!.getBoundingClientRect().right,
  );
});

const unstretched = [
  ["en-GB", "a unit button", ""],
  ["en-GB", "a fixed unit", "fixed-unit"],
  ["es-ES", "a unit button", ""],
  ["es-ES", "a fixed unit", "fixed-unit"],
] as const;

test.each(unstretched)(
  "an unstretched %s field beside %s grows by its sign, so its amount has the room it had without one",
  async (locale, _unit, fixed) => {
    const plain = await mountPrice(
      `<wt-price-input unit="kg" ${fixed} style="display: inline-block"></wt-price-input>`,
    );
    const signed = await mountPrice(
      `<wt-price-input unit="kg" ${fixed} locale="${locale}" style="display: inline-block"></wt-price-input>`,
    );
    const room = (input: HTMLInputElement) => {
      const content = contentBox(input);
      return content.right - content.left;
    };
    expect(room(signed.input)).toBeCloseTo(room(plain.input), 1);
  },
);

test.each(unstretched)(
  "an unstretched %s field beside %s shows 9999.99 whole",
  async (locale, _unit, fixed) => {
    const typed = locale === "es-ES" ? "9999,99" : "9999.99";
    const { input } = await mountPrice(
      `<wt-price-input unit="kg" ${fixed} locale="${locale}" value="${typed}" style="display: inline-block"></wt-price-input>`,
    );
    expect(input.scrollWidth).toBeLessThanOrEqual(input.clientWidth);
  },
);

test.each([
  ["a unit button", ""],
  ["a fixed unit", "fixed-unit"],
])(
  "with no locale an unstretched field beside %s is exactly --wt-price-field-width wide",
  async (_unit, fixed) => {
    const { input } = await mountPrice(
      `<wt-price-input unit="kg" ${fixed} style="display: inline-block"></wt-price-input>`,
    );
    host.style.setProperty("--wt-price-field-width", "91px");
    expect(input.getBoundingClientRect().width).toBe(91);
  },
);

function signClearsAmount(currency: HTMLElement, input: HTMLInputElement): boolean {
  const sign = currency.getBoundingClientRect();
  const content = contentBox(input);
  if (sign.width === 0) return false;
  if (!currency.closest(".currency-position")) {
    return sign.right <= content.left || sign.left >= content.right;
  }
  const styles = getComputedStyle(input);
  if (currency.closest(".after")) {
    return (
      parseFloat(styles.paddingInlineEnd) >= sign.width &&
      sign.left >= Math.min(typedTextBox(input).right, content.right)
    );
  }
  return (
    parseFloat(styles.paddingInlineStart) >= sign.width &&
    sign.right <= Math.max(typedTextBox(input).left, content.left)
  );
}

function expectSignClearOfText(currency: HTMLElement, input: HTMLInputElement) {
  expect(signClearsAmount(currency, input)).toBe(true);
}

test("a field hidden when it renders measures its sign once it is shown", async () => {
  const hidden = await mount(
    '<div style="display: none"><wt-price-input locale="en-GB" value="9.00"></wt-price-input></div>',
  );
  const el = hidden.querySelector("wt-price-input")!;
  await el.updateComplete;
  await settled();
  hidden.style.display = "";
  await settled();
  expectSignClearOfText(
    el.shadowRoot!.querySelector<HTMLElement>('[part~="currency"]')!,
    el.shadowRoot!.querySelector("input")!,
  );
});

test("a field moved elsewhere in the page re-measures its sign", async () => {
  const { el, input, currency } = await mountPrice(
    '<wt-price-input locale="es-ES" value="9,00"></wt-price-input>',
  );
  el.remove();
  host.style.setProperty("--wt-font-size-md", "40px");
  host.append(el);
  await settled();
  expectSignClearOfText(currency!, input);
});

test("describes the amount by its hint first, then by any error, the currency and a fixed unit", async () => {
  const el = await mount(
    '<wt-price-input label="Price" name="price" unit="kg" fixed-unit locale="en-GB" hint="Leave it empty to use the product price."></wt-price-input>',
  );
  const input = el.shadowRoot!.querySelector("input")!;
  const hint = el.shadowRoot!.querySelector<HTMLElement>("[data-hint]")!;
  const currency = el.shadowRoot!.querySelector<HTMLElement>('[part~="currency"]')!;
  const unit = el.shadowRoot!.querySelector<HTMLElement>(".unit")!;
  expect(hint.textContent).toBe("Leave it empty to use the product price.");
  expect(hint.id).toMatch(/^wt-price-input-hint-\d+$/);
  expect(input.getAttribute("aria-describedby")).toBe(`${hint.id} ${currency.id} ${unit.id}`);
  expect(hint.compareDocumentPosition(input) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
  el.setAttribute("error", "Enter a price");
  await (el as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
  const error = el.shadowRoot!.querySelector<HTMLElement>("[data-error]")!;
  expect(input.getAttribute("aria-describedby")).toBe(
    `${hint.id} ${error.id} ${currency.id} ${unit.id}`,
  );
  expect(error.compareDocumentPosition(hint) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
});

test("a price field with no hint renders no hint description", async () => {
  const el = await mount('<wt-price-input label="Price"></wt-price-input>');
  expect(el.shadowRoot!.querySelector("[data-hint]")).toBeNull();
  expect(el.shadowRoot!.querySelector("input")!.hasAttribute("aria-describedby")).toBe(false);
});

test("shows the hint inside the empty amount as its placeholder when no placeholder is given", async () => {
  const el = await mount('<wt-price-input label="Price" hint="Leave it empty"></wt-price-input>');
  const input = el.shadowRoot!.querySelector("input")!;
  expect(input.getAttribute("placeholder")).toBe("Leave it empty");
  expect(input.matches(":placeholder-shown")).toBe(true);
});

test("an explicit placeholder wins over the hint, which still describes the amount", async () => {
  const el = await mount(
    '<wt-price-input label="Price" placeholder="12.00" hint="Leave it empty"></wt-price-input>',
  );
  const input = el.shadowRoot!.querySelector("input")!;
  const hint = el.shadowRoot!.querySelector<HTMLElement>("[data-hint]")!;
  expect(input.getAttribute("placeholder")).toBe("12.00");
  expect(hint.textContent).toBe("Leave it empty");
  expect(input.getAttribute("aria-describedby")).toBe(hint.id);
});

test("draws no hint line: the description is visually hidden and takes no room", async () => {
  const hinted = await mount(
    '<wt-price-input label="Price" hint="Leave it empty to use the product price."></wt-price-input>',
  );
  const plain = await mount('<wt-price-input label="Price"></wt-price-input>');
  const hint = hinted.shadowRoot!.querySelector<HTMLElement>("[data-hint]")!;
  const box = hint.getBoundingClientRect();
  expect(box.width).toBeLessThanOrEqual(1);
  expect(box.height).toBeLessThanOrEqual(1);
  const style = getComputedStyle(hint);
  expect(style.position).toBe("absolute");
  expect(style.overflow).toBe("hidden");
  expect(style.clip).toBe("rect(0px, 0px, 0px, 0px)");
  expect(style.whiteSpace).toBe("nowrap");
  expect(hinted.getBoundingClientRect().height).toBe(plain.getBoundingClientRect().height);
});

test("cuts a placeholder too long for the amount with an ellipsis", async () => {
  const el = await mount('<wt-price-input label="Price" hint="Optional"></wt-price-input>');
  expect(getComputedStyle(el.shadowRoot!.querySelector("input")!).textOverflow).toBe("ellipsis");
});

test("a hint shown as the placeholder paints from the muted-text token", async () => {
  const el = await mount('<wt-price-input label="Price" hint="Optional"></wt-price-input>');
  host.style.setProperty("--wt-color-text-muted", "rgb(7, 8, 9)");
  const input = el.shadowRoot!.querySelector("input")!;
  expect(getComputedStyle(input, "::placeholder").color).toBe("rgb(7, 8, 9)");
});

// ── The filled field (A178) ──

function field(el: Element) {
  const root = el.shadowRoot!;
  return {
    field: root.querySelector<HTMLElement>(".field")!,
    label: root.querySelector<HTMLLabelElement>("label"),
    input: root.querySelector("input")!,
  };
}

test("an empty price field's resting label and typed text follow the body size", async () => {
  const el = await mount('<wt-price-input label="Price" unit="kg"></wt-price-input>');
  const { field: box, label, input } = field(el);
  expect(box.getAttribute("data-label")).toBe("rest");
  expect(getComputedStyle(label!).fontSize).toBe("14px");
  host.style.setProperty("--wt-font-size-md", "15px");
  expect(getComputedStyle(input).fontSize).toBe("15px");
  expect(getComputedStyle(label!).fontSize).toBe("15px");
});

test("draws the amount in a filled field box, its label resting large inside it while empty", async () => {
  const el = await mount('<wt-price-input label="Price" unit="kg"></wt-price-input>');
  host.style.setProperty("--wt-field-height", "70px");
  host.style.setProperty("--wt-font-size-md", "17px");
  host.style.setProperty("--wt-color-field-fill", "rgb(8, 8, 8)");
  host.style.setProperty("--wt-color-field-underline", "rgb(7, 7, 7)");
  host.style.setProperty("--wt-field-line-width", "1px");
  const { field: box, label, input } = field(el);
  expect(box.getAttribute("part")).toBe("field");
  expect(box.getAttribute("data-label")).toBe("rest");
  expect(box.hasAttribute("data-compact")).toBe(false);
  expect(box.getBoundingClientRect().height).toBe(70);
  expect(getComputedStyle(box).backgroundColor).toBe("rgb(8, 8, 8)");
  expect(getComputedStyle(box).boxShadow).toBe("rgb(7, 7, 7) 0px -1px 0px 0px inset");
  expect(box.contains(label)).toBe(true);
  expect(box.contains(input)).toBe(true);
  expect(getComputedStyle(label!).fontSize).toBe("17px");
  expect(getComputedStyle(input).borderTopStyle).toBe("none");
  const boxRect = box.getBoundingClientRect();
  const labelRect = label!.getBoundingClientRect();
  expect(
    Math.abs(labelRect.top + labelRect.height / 2 - (boxRect.top + boxRect.height / 2)),
  ).toBeLessThanOrEqual(1);
});

for (const [what, attrs] of [
  ["a value", 'value="9.00"'],
  ["a hint", 'hint="Optional"'],
  ["a placeholder", 'placeholder="4.50"'],
] as const) {
  test(`with ${what}, the label floats small at the top of the box`, async () => {
    const el = await mount(`<wt-price-input label="Price" unit="kg" ${attrs}></wt-price-input>`);
    host.style.setProperty("--wt-font-size-sm", "11px");
    const { field: box, label } = field(el);
    expect(box.getAttribute("data-label")).toBe("float");
    expect(getComputedStyle(label!).fontSize).toBe("11px");
    expect(label!.getBoundingClientRect().top - box.getBoundingClientRect().top).toBe(8);
  });
}

test("the amount paints its value from the field-value token", async () => {
  const el = await mount('<wt-price-input label="Price" value="9.00"></wt-price-input>');
  host.style.setProperty("--wt-color-field-value", "rgb(31, 32, 33)");
  expect(getComputedStyle(field(el).input).color).toBe("rgb(31, 32, 33)");
});

test("an overriding field draws its value bold and upright, with a primary bar at its start, from tokens", async () => {
  const el = await mount('<wt-price-input label="Price" value="2.50" overriding></wt-price-input>');
  host.style.setProperty("--wt-color-primary", "rgb(1, 2, 3)");
  // 800, not 700: a hardcoded `bold` also computes to 700, so 700 could not tell the token from it.
  host.style.setProperty("--wt-font-weight-bold", "800");
  host.style.setProperty("--wt-field-line-width-active", "3px");
  const { field: box, input } = field(el);
  expect(el.hasAttribute("overriding")).toBe(true);
  expect(getComputedStyle(input).fontWeight).toBe("800");
  expect(getComputedStyle(input).fontStyle).toBe("normal");
  const bar = getComputedStyle(box, "::before");
  expect(bar.backgroundColor).toBe("rgb(1, 2, 3)");
  expect(bar.width).toBe("3px");
  expect(bar.position).toBe("absolute");
  expect(box.getBoundingClientRect().height).toBeGreaterThan(0);
  expect(parseFloat(bar.height)).toBeCloseTo(box.getBoundingClientRect().height, 1);
});

test("a field that is not overriding draws no bar and its placeholder muted, its value at the inherited weight", async () => {
  const el = await mount('<wt-price-input label="Price" placeholder="3.00"></wt-price-input>');
  const { field: box, input } = field(el);
  expect(el.hasAttribute("overriding")).toBe(false);
  expect(getComputedStyle(box, "::before").content).toBe("none");
  host.style.setProperty("--wt-color-text-muted", "rgb(7, 8, 9)");
  expect(getComputedStyle(input, "::placeholder").color).toBe("rgb(7, 8, 9)");
  // The control takes `font: inherit` (packages/ui-core/src/field-styles.ts:73).
  expect(getComputedStyle(input).fontWeight).toBe(getComputedStyle(el).fontWeight);
});

test("overriding follows the property, and a disabled overriding field draws no bar", async () => {
  const el = (await mount(
    '<wt-price-input label="Price" value="2.50"></wt-price-input>',
  )) as WtPriceInput;
  el.overriding = true;
  await el.updateComplete;
  expect(el.hasAttribute("overriding")).toBe(true);
  expect(getComputedStyle(field(el).field, "::before").content).toBe('""');
  el.disabled = true;
  await el.updateComplete;
  expect(getComputedStyle(field(el).field, "::before").content).toBe("none");
  el.disabled = false;
  el.overriding = false;
  await el.updateComplete;
  expect(el.hasAttribute("overriding")).toBe(false);
  expect(getComputedStyle(field(el).field, "::before").content).toBe("none");
});

test("focusing the amount draws the focus line and label colour, and no focus ring on the amount", async () => {
  const el = await mount('<wt-price-input label="Price" unit="kg"></wt-price-input>');
  host.style.setProperty("--wt-color-primary", "rgb(1, 2, 3)");
  host.style.setProperty("--wt-color-field-label-focus", "rgb(4, 5, 6)");
  host.style.setProperty("--wt-field-line-width-active", "3px");
  const { field: box, label, input } = field(el);
  input.focus();
  expect(input.matches(":focus-visible")).toBe(true);
  expect(getComputedStyle(box).boxShadow).toBe("rgb(1, 2, 3) 0px -3px 0px 0px inset");
  expect(getComputedStyle(label!).color).toBe("rgb(4, 5, 6)");
  expect(getComputedStyle(input).outlineStyle).toBe("none");
});

test("hide-label makes the field box compact, the tap-target height", async () => {
  const el = await mount(
    '<wt-price-input label="Price" unit="kg" hide-label value="9.00"></wt-price-input>',
  );
  host.style.setProperty("--wt-tap-min", "47px");
  const { field: box } = field(el);
  expect(box.hasAttribute("data-compact")).toBe(true);
  expect(box.getBoundingClientRect().height).toBe(47);
  const labelled = await mount('<wt-price-input label="Price"></wt-price-input>');
  expect(field(labelled).field.hasAttribute("data-compact")).toBe(false);
});

test("the unit button sits inside the field box at its trailing end, its label on the amount's line", async () => {
  const el = await mount(
    '<wt-price-input label="Price" unit="kg" value="9.00" style="width: 300px"></wt-price-input>',
  );
  host.style.setProperty("--wt-space-1", "5px");
  const box = field(el).field.getBoundingClientRect();
  const button = el.shadowRoot!.querySelector<HTMLButtonElement>("button.unit")!;
  const unit = button.getBoundingClientRect();
  expect(box.right - unit.right).toBe(5);
  expect(unit.top).toBeGreaterThanOrEqual(box.top);
  expect(unit.bottom).toBeLessThanOrEqual(box.bottom);
  expect(Math.abs(baselineIn(button) - amountBaseline(field(el).input))).toBeLessThanOrEqual(1);
});

test("a long label never runs under the unit button", async () => {
  const el = await mount(
    `<wt-price-input label="${"Selling price to the public including taxes ".repeat(3)}" unit="portion" value="9,00" style="width: 300px"></wt-price-input>`,
  );
  const label = field(el).label!.getBoundingClientRect();
  const unit = el.shadowRoot!.querySelector("button.unit")!.getBoundingClientRect();
  expect(label.right).toBeLessThanOrEqual(unit.left);
});

test("a unit too long for the field is cut with an ellipsis inside the box, keeping the amount's room and its whole name", async () => {
  const unit = "per large catering platter";
  const { el, input } = await mountPrice(
    `<wt-price-input label="Price" unit="${unit}" locale="en-GB" value="12.50" style="width: 264px"></wt-price-input>`,
  );
  const { el: short } = await mountPrice(
    '<wt-price-input label="Price" unit="kg" locale="en-GB" value="12.50" style="display: inline-block"></wt-price-input>',
  );
  const { field: box } = field(el);
  const button = el.shadowRoot!.querySelector<HTMLButtonElement>("button.unit")!;
  const chevron = button.querySelector("wt-icon")!.getBoundingClientRect();
  expect(box.scrollWidth).toBeLessThanOrEqual(box.clientWidth);
  expect(button.getBoundingClientRect().right).toBeLessThanOrEqual(
    box.getBoundingClientRect().right,
  );
  expect(chevron.right).toBeLessThanOrEqual(button.getBoundingClientRect().right);
  expect(chevron.width).toBeGreaterThan(0);
  expect(input.getBoundingClientRect().width).toBeGreaterThanOrEqual(
    field(short).input.getBoundingClientRect().width,
  );
  expect(button.getBoundingClientRect().height).toBe(
    short.shadowRoot!.querySelector("button.unit")!.getBoundingClientRect().height,
  );
  const text = button.querySelector<HTMLElement>(".unit-text")!;
  expect(getComputedStyle(text).textOverflow).toBe("ellipsis");
  expect(text.scrollWidth).toBeGreaterThan(text.clientWidth);
  expect(button.textContent!.trim()).toBe(unit);
  expect(button.hasAttribute("aria-label")).toBe(false);
});

/** The input's text line: its box less its block padding. */
function valueLine(input: HTMLInputElement) {
  const box = input.getBoundingClientRect();
  const s = getComputedStyle(input);
  return {
    top: box.top + Number.parseFloat(s.paddingTop),
    bottom: box.bottom - Number.parseFloat(s.paddingBottom),
  };
}

test.each(["", "hide-label"])(
  "the currency sign sits inside the field box, on the amount's line (%s)",
  async (hide) => {
    const { el, input, currency } = await mountPrice(
      `<wt-price-input label="Price" unit="kg" locale="en-GB" value="9.00" ${hide}></wt-price-input>`,
    );
    const box = field(el).field.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(currency!);
    const glyph = range.getBoundingClientRect();
    expect(glyph.left).toBeGreaterThanOrEqual(box.left);
    expect(glyph.right).toBeLessThanOrEqual(box.right);
    expect(glyph.top).toBeGreaterThanOrEqual(box.top);
    expect(glyph.bottom).toBeLessThanOrEqual(box.bottom);
    const line = valueLine(input);
    expect(
      Math.abs(glyph.top + glyph.height / 2 - (line.top + line.bottom) / 2),
    ).toBeLessThanOrEqual(1);
  },
);

test.each(["", "hide-label"])(
  "a fixed unit sits inside the field box, after the amount, on the amount's line (%s)",
  async (hide) => {
    const el = await mount(
      `<wt-price-input label="Price" unit="kg" fixed-unit value="9.00" ${hide}></wt-price-input>`,
    );
    const { field: box, input } = field(el);
    const unit = el.shadowRoot!.querySelector<HTMLElement>(".unit")!;
    expect(box.contains(unit)).toBe(true);
    expect(unit.getBoundingClientRect().left).toBeGreaterThanOrEqual(
      input.getBoundingClientRect().right,
    );
    expect(unit.getBoundingClientRect().right).toBeLessThanOrEqual(
      box.getBoundingClientRect().right,
    );
    const range = document.createRange();
    range.selectNodeContents(unit);
    const text = range.getBoundingClientRect();
    const line = valueLine(input);
    expect(Math.abs(text.top + text.height / 2 - (line.top + line.bottom) / 2)).toBeLessThanOrEqual(
      1,
    );
  },
);

test("leaves space between an empty amount's hint and its fixed unit", async () => {
  const el = await mount(
    '<wt-price-input label="Item limit" placeholder="No limit" unit="%" fixed-unit></wt-price-input>',
  );
  const { input } = field(el);
  input.focus();
  const range = document.createRange();
  range.selectNodeContents(el.shadowRoot!.querySelector(".unit")!);
  const style = getComputedStyle(input);
  const canvas = document.createElement("canvas").getContext("2d")!;
  canvas.font = style.font;
  const hintRight =
    input.getBoundingClientRect().left +
    Number.parseFloat(style.paddingLeft) +
    canvas.measureText(input.placeholder).width;
  expect(range.getBoundingClientRect().left - hintRight).toBeGreaterThanOrEqual(7);
});

/** Where a zero-size marker appended to `parent` sits: the top of an empty inline-block is its baseline. */
function baselineIn(parent: Node) {
  const marker = document.createElement("span");
  marker.style.cssText = "display: inline-block; width: 0; height: 0; vertical-align: baseline";
  parent.appendChild(marker);
  const y = marker.getBoundingClientRect().top;
  marker.remove();
  return y;
}

/** The amount's baseline: a probe in the input's font, centred in its content box as the input
 * centres its one line. */
function amountBaseline(input: HTMLInputElement) {
  const box = input.getBoundingClientRect();
  const s = getComputedStyle(input);
  const px = (v: string) => Number.parseFloat(v);
  const probe = document.createElement("div");
  probe.style.cssText = `position: fixed; display: flex; align-items: center; margin: 0;
    left: ${box.left}px; width: ${box.width}px;
    top: ${box.top + px(s.borderTopWidth) + px(s.paddingTop)}px;
    height: ${box.height - px(s.borderTopWidth) - px(s.borderBottomWidth) - px(s.paddingTop) - px(s.paddingBottom)}px`;
  const line = document.createElement("span");
  line.style.cssText = `font: ${s.font}; line-height: ${s.lineHeight}; white-space: pre`;
  line.textContent = input.value;
  probe.append(line);
  document.body.append(probe);
  const y = baselineIn(line);
  probe.remove();
  return y;
}

test.each([
  ["en-GB", "1.60", ""],
  ["en-GB", "1.60", "hide-label"],
  ["es-ES", "1,60", ""],
  ["es-ES", "1,60", "hide-label"],
])(
  "the unit button's label sits on the amount's text line (%s, %s, %s)",
  async (locale, value, hide) => {
    const { el, input } = await mountPrice(
      `<wt-price-input label="Price" unit="Each" locale="${locale}" value="${value}" ${hide}></wt-price-input>`,
    );
    const button = el.shadowRoot!.querySelector<HTMLButtonElement>("button.unit")!;
    expect(field(el).field.hasAttribute("data-compact")).toBe(hide !== "");
    expect(Math.abs(baselineIn(button) - amountBaseline(input))).toBeLessThanOrEqual(1);
  },
);

test("a fixed unit uses muted ink and the unit button keeps its link colour", async () => {
  const el = await mount('<wt-price-input unit="kg" fixed-unit></wt-price-input>');
  host.style.setProperty("--wt-color-text", "rgb(7, 8, 9)");
  host.style.setProperty("--wt-color-text-muted", "rgb(10, 11, 12)");
  const unit = getComputedStyle(el.shadowRoot!.querySelector(".unit")!);
  expect(unit.color).toBe("rgb(10, 11, 12)");
  expect(unit.borderTopStyle).toBe("none");
  expect(unit.backgroundColor).toBe("rgba(0, 0, 0, 0)");
  const selectable = await mount('<wt-price-input unit="kg"></wt-price-input>');
  host.style.setProperty("--wt-color-primary-text", "rgb(13, 14, 15)");
  expect(getComputedStyle(selectable.shadowRoot!.querySelector("button.unit")!).color).toBe(
    "rgb(13, 14, 15)",
  );
});

test.each(["", "hide-label"])(
  "the unit button's hit area is at least the tap-target size and clear of the amount (%s)",
  async (hide) => {
    const el = await mount(
      `<wt-price-input label="Price" unit="kg" value="9.00" ${hide}></wt-price-input>`,
    );
    host.style.setProperty("--wt-tap-min", "47px");
    const unit = el.shadowRoot!.querySelector("button.unit")!.getBoundingClientRect();
    expect(unit.height).toBeGreaterThanOrEqual(47);
    expect(unit.width).toBeGreaterThanOrEqual(47);
    expect(unit.left).toBeGreaterThanOrEqual(field(el).input.getBoundingClientRect().right);
  },
);

test("a disabled field's fixed unit is muted, as its value is", async () => {
  const el = await mount(
    '<wt-price-input label="Limit" unit="%" fixed-unit value="10" disabled></wt-price-input>',
  );
  host.style.setProperty("--wt-color-text", "rgb(4, 5, 6)");
  host.style.setProperty("--wt-color-text-muted", "rgb(24, 25, 26)");
  expect(getComputedStyle(el.shadowRoot!.querySelector(".unit")!).color).toBe("rgb(24, 25, 26)");
});

function visibility(el: Element, selector: string): string {
  return getComputedStyle(el.shadowRoot!.querySelector(selector)!).visibility;
}

test("an empty, unfocused labelled field rests its label like any field, and hides its currency sign under it", async () => {
  const el = await mount(
    '<wt-price-input label="Price" unit="kg" locale="en-GB"></wt-price-input>',
  );
  const { field: box, input } = field(el);
  const currency = el.shadowRoot!.querySelector<HTMLElement>('[part~="currency"]')!;
  expect(box.getAttribute("data-label")).toBe("rest");
  expect(visibility(el, '[part~="currency"]')).toBe("hidden");
  // Hidden from sight only: the amount is still described by the sign.
  expect(input.getAttribute("aria-describedby")).toBe(currency.id);
  expect(currency.textContent!.trim()).toBe("€");
});

test("focusing an empty field with a currency sign floats its label and shows the sign", async () => {
  const el = await mount(
    '<wt-price-input label="Price" unit="kg" locale="en-GB"></wt-price-input>',
  );
  host.style.setProperty("--wt-font-size-sm", "11px");
  field(el).input.focus();
  expect(visibility(el, '[part~="currency"]')).toBe("visible");
  expect(getComputedStyle(field(el).label!).fontSize).toBe("11px");
});

test("an active empty field with a currency sign floats its label and shows the sign without focus", async () => {
  const el = await mount(
    '<wt-price-input label="Price" unit="kg" locale="en-GB" active></wt-price-input>',
  );
  host.style.setProperty("--wt-font-size-sm", "11px");
  expect(el.shadowRoot!.activeElement).toBeNull();
  expect(visibility(el, '[part~="currency"]')).toBe("visible");
  expect(getComputedStyle(field(el).label!).fontSize).toBe("11px");
});

test("a field with a value floats its label and shows its currency sign", async () => {
  const el = await mount(
    '<wt-price-input label="Price" unit="kg" locale="en-GB" value="9.00"></wt-price-input>',
  );
  expect(field(el).field.getAttribute("data-label")).toBe("float");
  expect(visibility(el, '[part~="currency"]')).toBe("visible");
});

test("with no label drawn, an empty field shows its currency sign", async () => {
  const el = await mount(
    '<wt-price-input label="Price" hide-label unit="kg" locale="en-GB"></wt-price-input>',
  );
  expect(visibility(el, '[part~="currency"]')).toBe("visible");
});

test.each(["", "21"])(
  "a fixed percent field fits its label at an intrinsic width with value %j",
  async (value) => {
    const el = await mount(
      `<div style="display: flex; width: 250px"><wt-price-input label="VAT rate" unit="%" fixed-unit value="${value}"></wt-price-input></div>`,
    );
    const amount = el.querySelector("wt-price-input")!;
    await amount.updateComplete;
    const text = amount.shadowRoot!.querySelector<HTMLElement>(".field-label-text")!;
    expect(text.clientWidth).toBeGreaterThan(0);
    expect(text.scrollWidth).toBeLessThanOrEqual(text.clientWidth);
  },
);

test("a labelled field with a fixed unit floats its label across the box, past the amount and over the unit", async () => {
  const el = await mount(
    '<wt-price-input label="Maximum discount per bill" unit="%" fixed-unit value="10" style="width: 400px"></wt-price-input>',
  );
  const { field: box, label, input } = field(el);
  const text = el.shadowRoot!.querySelector<HTMLElement>(".field-label-text")!;
  expect(text.scrollWidth).toBeLessThanOrEqual(text.clientWidth);
  expect(label!.getBoundingClientRect().right).toBeGreaterThan(input.getBoundingClientRect().right);
  expect(label!.getBoundingClientRect().right).toBeLessThanOrEqual(
    box.getBoundingClientRect().right,
  );
  expect(visibility(el, ".unit")).toBe("visible");
});

test("while the label rests, a fixed unit is hidden under it and still describes the amount; focus shows it", async () => {
  const el = await mount(
    '<wt-price-input label="Maximum discount per bill" unit="%" fixed-unit style="width: 400px"></wt-price-input>',
  );
  const { field: box, input } = field(el);
  const unit = el.shadowRoot!.querySelector<HTMLElement>(".unit")!;
  expect(box.getAttribute("data-label")).toBe("rest");
  expect(visibility(el, ".unit")).toBe("hidden");
  expect(input.getAttribute("aria-describedby")).toBe(unit.id);
  input.focus();
  expect(visibility(el, ".unit")).toBe("visible");
});

test("an end-aligned amount sits next to its fixed unit at the end of the field", async () => {
  const el = await mount(
    '<wt-price-input label="Juice" unit="ml" fixed-unit align-amount-end value="250" style="width: 400px"></wt-price-input>',
  );
  const { field: box, input } = field(el);
  const unit = el.shadowRoot!.querySelector<HTMLElement>('[part="unit"]')!;
  const amountStyle = getComputedStyle(input);
  const amountEnd = input.getBoundingClientRect().right - parseFloat(amountStyle.paddingRight);
  const unitBox = unit.getBoundingClientRect();
  const unitStart = unitBox.left + parseFloat(getComputedStyle(unit).paddingLeft);
  expect(amountStyle.textAlign).toBe("end");
  expect(unitStart - amountEnd).toBeGreaterThanOrEqual(8);
  expect(unitStart - amountEnd).toBeLessThan(12);
  expect(box.getBoundingClientRect().right - unitBox.right).toBeLessThan(4);
});

test("a long fixed unit wraps before it hides an end-aligned amount", async () => {
  const el = await mount(
    '<wt-price-input label="Juice" unit="millilitres per standard serving" fixed-unit align-amount-end value="250" style="width: 400px"></wt-price-input>',
  );
  const { input } = field(el);
  const unit = el.shadowRoot!.querySelector<HTMLElement>('[part="unit"]')!;
  el.style.width = `${unit.getBoundingClientRect().width + 12}px`;
  expect(input.getBoundingClientRect().width).toBeGreaterThanOrEqual(32);
  expect(unit.getBoundingClientRect().top).toBeGreaterThan(input.getBoundingClientRect().top);
});

for (const locale of ["en", "es"]) {
  for (const separator of [".", ","]) {
    test(`decimal input accepts ${separator} in ${locale} without changing cents`, async () => {
      const el = (await mount(
        `<wt-price-input locale="${locale}" value="2.80" fixed-unit></wt-price-input>`,
      )) as WtPriceInput;
      const input = el.shadowRoot!.querySelector("input")!;
      expect(input.value).toBe(locale === "es" ? "2,80" : "2.80");
      const values: string[] = [];
      el.addEventListener("wt-change", (event) =>
        values.push((event as CustomEvent<{ value: string }>).detail.value),
      );
      input.value = `5${separator}50`;
      input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
      await el.updateComplete;
      expect(values).toEqual(["5.50"]);
      expect(stringToCents(values[0]!)).toBe(550);
      expect(input.value).toBe(locale === "es" ? "5,50" : "5.50");
      el.value = "9.00";
      await el.updateComplete;
      expect(input.value).toBe(locale === "es" ? "9,00" : "9.00");
    });
  }
}

test("decimal input preserves ambiguous text for the form's refusal", async () => {
  const el = (await mount(
    '<wt-price-input locale="es" fixed-unit></wt-price-input>',
  )) as WtPriceInput;
  const input = el.shadowRoot!.querySelector("input")!;
  for (const text of ["1,234.56", "1.234,56", "1 234,56", "1,2,3", "1.2.3"]) {
    let received = "";
    el.addEventListener(
      "wt-change",
      (event) => {
        received = (event as CustomEvent<{ value: string }>).detail.value;
      },
      { once: true },
    );
    input.value = text;
    input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await el.updateComplete;
    expect(received).toBe(text);
    expect(input.value).toBe(text);
  }
});

for (const locale of ["en", "es"]) {
  test(`decimal input keeps the caret when localizing a separator in ${locale}`, async () => {
    const el = await mount(`<wt-price-input locale="${locale}" value="1250"></wt-price-input>`);
    const input = el.shadowRoot!.querySelector("input")!;
    input.focus();
    input.value = locale === "en" ? "12,50" : "12.50";
    input.setSelectionRange(3, 3);
    input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await (el as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
    expect(input.value).toBe(locale === "en" ? "12.50" : "12,50");
    expect(input.selectionStart).toBe(3);
    expect(input.selectionEnd).toBe(3);
  });
}

test.each(["en-GB", "es-ES"])(
  "measuring the %s currency keeps a watched container clear of resize errors",
  async (locale) => {
    const errors: string[] = [];
    const record = (event: ErrorEvent) => {
      if (event.message.includes("ResizeObserver")) errors.push(event.message);
    };
    addEventListener("error", record);
    onTestFinished(() => removeEventListener("error", record));
    const el = await mount(
      `<wt-price-input label="Price" name="price" locale="${locale}" value="12.50"></wt-price-input>`,
    );
    host.style.display = "inline-block";
    onTestFinished(() => {
      host.style.display = "";
    });
    const observer = new ResizeObserver(() => {});
    observer.observe(host);
    onTestFinished(() => observer.disconnect());
    for (let i = 0; i < 4; i++)
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const input = el.shadowRoot!.querySelector("input")!;
    const currency = el.shadowRoot!.querySelector(".currency")!;
    expect(input.value).toBe(locale === "es-ES" ? "12,50" : "12.50");
    expectSignClearOfText(currency as HTMLElement, input);
    expect(errors).toEqual([]);
    host.style.setProperty("--wt-font-family", "monospace");
    host.style.setProperty("--wt-font-size-base", "24px");
    for (let i = 0; i < 4; i++)
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    expectSignClearOfText(currency as HTMLElement, input);
    expect(errors).toEqual([]);
  },
);

test.each(["en-GB", "es-ES"])(
  "a hidden %s amount reserves sign space at the first visible resize delivery",
  async (locale) => {
    const errors: string[] = [];
    const record = (event: ErrorEvent) => {
      if (event.message.includes("ResizeObserver")) errors.push(event.message);
    };
    addEventListener("error", record);
    onTestFinished(() => removeEventListener("error", record));
    const hidden = await mount(
      `<div style="display: none"><wt-price-input locale="${locale}" value="12.50"></wt-price-input></div>`,
    );
    const el = hidden.querySelector("wt-price-input")!;
    await el.updateComplete;
    await settled();
    const currency = el.shadowRoot!.querySelector<HTMLElement>(".currency")!;
    const input = el.shadowRoot!.querySelector("input")!;
    const delivered = new Promise<boolean>((resolve) => {
      const observer = new ResizeObserver(([entry]) => {
        if (!entry!.contentRect.width) return;
        resolve(signClearsAmount(currency, input));
      });
      observer.observe(currency);
      onTestFinished(() => observer.disconnect());
    });
    hidden.style.display = "";
    expect(await delivered).toBe(true);
    await settled();
    expect(errors).toEqual([]);
  },
);

test("mounting price rows reads their sign widths before changing any row's width", async () => {
  const wrapper = await mount("<div></div>");
  const read = Element.prototype.getBoundingClientRect;
  let readsAfterWrite = 0;
  let signReads = 0;
  Element.prototype.getBoundingClientRect = function () {
    if (
      this.matches(".currency") &&
      wrapper.contains(
        this.getRootNode() instanceof ShadowRoot ? (this.getRootNode() as ShadowRoot).host : this,
      )
    ) {
      signReads++;
      if (
        [...wrapper.querySelectorAll("wt-price-input")].some((el) =>
          el.shadowRoot
            ?.querySelector<HTMLElement>(".amount-box")
            ?.style.getPropertyValue("--currency-width"),
        )
      ) {
        readsAfterWrite++;
      }
    }
    return read.call(this);
  };
  onTestFinished(() => {
    Element.prototype.getBoundingClientRect = read;
  });
  wrapper.innerHTML = Array.from(
    { length: 20 },
    () => '<wt-price-input locale="en-GB" value="12.50"></wt-price-input>',
  ).join("");
  for (const el of wrapper.querySelectorAll("wt-price-input")) await el.updateComplete;
  expect(signReads).toBeGreaterThan(0);
  expect(readsAfterWrite).toBe(0);
  Element.prototype.getBoundingClientRect = read;
  for (const el of wrapper.querySelectorAll("wt-price-input"))
    expectSignClearOfText(
      el.shadowRoot!.querySelector<HTMLElement>(".currency")!,
      el.shadowRoot!.querySelector("input")!,
    );
});

test.each(["en-GB", "es-ES"])(
  "a %s amount reserves a larger sign before its font resize is painted",
  async (locale) => {
    const { input, currency } = await mountPrice(
      `<wt-price-input locale="${locale}" value="12.50"></wt-price-input>`,
    );
    const originalWidth = currency!.getBoundingClientRect().width;
    const delivered = new Promise<boolean>((resolve) => {
      const observer = new ResizeObserver(([entry]) => {
        if (entry!.contentRect.width <= originalWidth) return;
        resolve(signClearsAmount(currency!, input));
      });
      observer.observe(currency!);
      onTestFinished(() => observer.disconnect());
    });
    host.style.setProperty("--wt-font-size-md", "40px");
    expect(await delivered).toBe(true);
    await settled();
    expectSignClearOfText(currency!, input);
  },
);

test("removing the currency during a font resize leaves no stale frame writing to it", async () => {
  const { el, currency } = await mountPrice(
    '<wt-price-input locale="en-GB" value="12.50"></wt-price-input>',
  );
  const originalWidth = currency!.getBoundingClientRect().width;
  const errors: string[] = [];
  const record = (event: ErrorEvent) => errors.push(event.message);
  addEventListener("error", record);
  onTestFinished(() => removeEventListener("error", record));
  const removed = new Promise<void>((resolve) => {
    const observer = new ResizeObserver(([entry]) => {
      if (entry!.contentRect.width <= originalWidth) return;
      observer.disconnect();
      (el as WtPriceInput).locale = "";
      void (el as WtPriceInput).updateComplete.then(() => resolve());
    });
    observer.observe(currency!);
    onTestFinished(() => observer.disconnect());
  });
  host.style.setProperty("--wt-font-size-md", "40px");
  await removed;
  await settled();
  expect(el.shadowRoot!.querySelector(".currency")).toBeNull();
  expect(errors).toEqual([]);
});

test("disconnecting during a font resize cancels the pending width write", async () => {
  const { el, currency } = await mountPrice(
    '<wt-price-input locale="en-GB" value="12.50"></wt-price-input>',
  );
  const box = currency!.parentElement!;
  const reserved = box.style.getPropertyValue("--currency-space");
  const originalWidth = currency!.getBoundingClientRect().width;
  const removed = new Promise<void>((resolve) => {
    const observer = new ResizeObserver(([entry]) => {
      if (entry!.contentRect.width <= originalWidth) return;
      observer.disconnect();
      el.remove();
      resolve();
    });
    observer.observe(currency!);
    onTestFinished(() => observer.disconnect());
  });
  host.style.setProperty("--wt-font-size-md", "40px");
  await removed;
  await settled();
  expect(box.style.getPropertyValue("--currency-space")).toBe(reserved);
  host.append(el);
  await settled();
  expectSignClearOfText(currency!, el.shadowRoot!.querySelector("input")!);
});

test("before its first frame is painted, a lone signed field keeps its sign clear of the amount and the room an unsigned one has", async () => {
  const roomOf = (el: HTMLElement) => {
    const content = contentBox(el.shadowRoot!.querySelector("input")!);
    return content.right - content.left;
  };
  const plain = await mountPrice(
    '<wt-price-input unit="kg" style="display: inline-block"></wt-price-input>',
  );
  const room = roomOf(plain.el);
  // Two in turn, each the only field on the page while it is measured.
  for (const locale of ["en-GB", "es-ES"]) {
    const signed = await mount(
      `<wt-price-input unit="kg" locale="${locale}" style="display: inline-block"></wt-price-input>`,
    );
    expect(roomOf(signed), locale).toBeCloseTo(room, 1);
    expectSignClearOfText(
      signed.shadowRoot!.querySelector<HTMLElement>(".currency")!,
      signed.shadowRoot!.querySelector("input")!,
    );
  }
});

test.each(["en-GB", "es-ES"])(
  "after a font resize, an unstretched %s field grows by its larger sign, keeping the room an unsigned one has",
  async (locale) => {
    const row = await mount(
      `<div><wt-price-input unit="kg" style="display: inline-block"></wt-price-input><wt-price-input unit="kg" locale="${locale}" style="display: inline-block"></wt-price-input></div>`,
    );
    const [plain, signed] = [...row.querySelectorAll("wt-price-input")].map((el) =>
      el.shadowRoot!.querySelector("input")!,
    );
    await settled();
    const room = (input: HTMLInputElement) => {
      const content = contentBox(input);
      return content.right - content.left;
    };
    const before = signed!.getBoundingClientRect().width;
    host.style.setProperty("--wt-font-size-md", "40px");
    await settled();
    await settled();
    expect(signed!.getBoundingClientRect().width).toBeGreaterThan(before);
    expect(room(signed!)).toBeCloseTo(room(plain!), 1);
  },
);

test.each([
  ["a decimal locale alone", 'decimal-locale="es-ES"', "4,50"],
  ["a currency locale alone", 'locale="es-ES"', "4,50"],
  [
    "a decimal locale beside a different currency locale",
    'decimal-locale="en-GB" locale="es-ES"',
    "4.50",
  ],
  ["no locale", "", "4.50"],
])(
  "with %s, the placeholder is written with that locale's decimal mark",
  async (_, attributes, shown) => {
    const el = await mount(`<wt-price-input placeholder="4.50" ${attributes}></wt-price-input>`);
    expect(el.shadowRoot!.querySelector("input")!.placeholder).toBe(shown);
  },
);

test("the amount has room for its text at double browser text size", async () => {
  const rootStyle = document.documentElement.getAttribute("style");
  onTestFinished(() => {
    if (rootStyle === null) document.documentElement.removeAttribute("style");
    else document.documentElement.setAttribute("style", rootStyle);
  });
  document.documentElement.style.fontSize = "32px";
  const shown = "9999.99";
  const { input } = await mountPrice(
    `<wt-price-input label="Price" placeholder="${shown}" style="display:inline-block"></wt-price-input>`,
  );
  expect(getComputedStyle(input).fontSize).toBe("28px");
  const context = document.createElement("canvas").getContext("2d")!;
  context.font = getComputedStyle(input).font;
  const content = contentBox(input);
  expect(context.measureText(shown).width).toBeLessThanOrEqual(content.right - content.left);
});

test.each([
  ["en-GB", "12.50", false, false],
  ["es-ES", "12,50", true, false],
  ["es-ES", "12,50", true, true],
] as const)(
  "puts the arrow before the inherited %s amount (%s, fixed unit: %s, aligned at end: %s)",
  async (locale, shown, fixed, alignAmountEnd) => {
    const { el, input, currency } = await mountPrice(
      `<wt-price-input label="Price" placeholder="Example" unit="kg" locale="${locale}" ${fixed ? "fixed-unit" : ""} ${alignAmountEnd ? "align-amount-end" : ""}></wt-price-input>`,
    );
    el.inherited = { value: "12.50", suffix: "inherited" };
    await el.updateComplete;
    const root = el.shadowRoot!;
    const arrow = root.querySelector('wt-icon[name="inherit"]');
    const unit = root.querySelector("slot[name=end] .unit")!;
    expect(input.placeholder).toBe(shown);
    expect(input.value).toBe("");
    expect(arrow?.checkVisibility()).toBe(true);
    const cue = arrow!.getBoundingClientRect();
    const widthCopy = root.querySelector(".inherit-width");
    if (alignAmountEnd) expect(getComputedStyle(widthCopy!).visibility).toBe("hidden");
    else expect(widthCopy).toBeNull();
    const amount = typedTextBox(input, shown);
    const sign = currency!.getBoundingClientRect();
    expect(cue.right).toBeLessThanOrEqual(amount.left);
    expect(cue.left).toBeGreaterThanOrEqual(input.getBoundingClientRect().left);
    if (fixed) {
      expect(amount.right).toBeLessThanOrEqual(sign.left);
    } else {
      expect(cue.right).toBeLessThanOrEqual(sign.left);
      expect(sign.right).toBeLessThanOrEqual(amount.left);
    }
    expect(Math.max(amount.right, sign.right)).toBeLessThanOrEqual(
      unit.getBoundingClientRect().left,
    );
    const description = input
      .getAttribute("aria-describedby")!
      .split(" ")
      .map((id) => root.getElementById(id)!.textContent!.trim());
    expect(description).toEqual(
      fixed ? [`${shown} inherited`, "€", "kg"] : [`${shown} inherited`, "€"],
    );

    el.value = "12.50";
    await el.updateComplete;
    expect(arrow?.checkVisibility()).toBe(false);
    if (!fixed) expect(currency!.getBoundingClientRect().left).toBeCloseTo(cue.left);
    el.value = "";

    el.inherited = { value: "12.50", inTable: true };
    await el.updateComplete;
    expect(input.placeholder).toBe(shown);
    expect(root.querySelector('wt-icon[name="inherit"]')?.checkVisibility() ?? false).toBe(false);

    el.inherited = { value: "" };
    await el.updateComplete;
    expect(input.placeholder).toBe("Example");
    expect(root.querySelector('wt-icon[name="inherit"]')?.checkVisibility() ?? false).toBe(false);
  },
);

test.each([
  ["es-ES", "12.5", "12,50"],
  ["en-GB", "1234.5", "1234.50"],
])("with a %s locale, an amount of %s is shown to two decimals", async (locale, value, shown) => {
  const { input } = await mountPrice(
    `<wt-price-input locale="${locale}" fixed-unit value="${value}"></wt-price-input>`,
  );
  expect(input.value).toBe(shown);
});

test("a Spanish percentage keeps the space before its sign in the unit, not in the amount", async () => {
  const { el, input } = await mountPrice(
    '<wt-price-input label="VAT rate" value="21" unit="%" fixed-unit decimal-locale="es-ES"></wt-price-input>',
  );
  expect(input.value).toBe("21");
  expect(el.shadowRoot!.querySelector("span.unit")!.textContent).toBe("\u00a0%");
});

test.each([
  ["en-GB", "32.23"],
  ["es-ES", "32,23"],
  ["en-GB", "0"],
])(
  "keeps the sign beside the inherited percentage and its override in %s (%s)",
  async (locale, shown) => {
    const { el, input } = await mountPrice(
      `<wt-price-input label="Rate" decimal-locale="${locale}" unit="%" fixed-unit help-text="Optional"></wt-price-input>`,
    );
    el.inherited = { value: shown.replace(",", ".") };
    await el.updateComplete;
    const unit = el.shadowRoot!.querySelector("span.unit")!;
    const drawn = document.createRange();
    drawn.selectNodeContents(unit);
    const check = () => {
      const amount = typedTextBox(input, input.value || input.placeholder);
      expect(Math.abs(drawn.getBoundingClientRect().left - amount.right)).toBeLessThanOrEqual(1);
    };
    expect(input.placeholder).toBe(shown);
    check();
    await userEvent.fill(input, "0");
    await el.updateComplete;
    check();
    await userEvent.clear(input);
    await el.updateComplete;
    check();
  },
);

test.each([
  ["en-GB", "1,821", "1,900.5", "1900.5", ""],
  ["en-GB", "1,821", "1,900.5", "1900.5", "hide-label"],
  ["es-ES", "1821", "1900,5", "1900,5", ""],
])(
  "keeps the unit beside inherited hours and groups only for display in %s",
  async (locale, inherited, override, editing, attributes) => {
    const { el, input } = await mountPrice(
      `<wt-price-input ${attributes} label="Annual hours" decimal-locale="${locale}" unit="h" fixed-unit help-text="Optional"></wt-price-input>`,
    );
    el.inherited = { value: "1821" };
    await el.updateComplete;
    expect(input.placeholder).toBe(inherited);
    expect(input.value).toBe("");
    const unit = document.createRange();
    unit.selectNodeContents(el.shadowRoot!.querySelector("span.unit")!);
    const gap = unit.getBoundingClientRect().left - typedTextBox(input, inherited).right;
    expect(gap).toBeGreaterThan(0);
    expect(gap).toBeLessThan(7);
    await userEvent.fill(input, "1900.5");
    input.blur();
    await el.updateComplete;
    expect(input.value).toBe(override);
    expect(el.value).toBe("1900.5");
    input.focus();
    await el.updateComplete;
    expect(input.value).toBe(editing);
  },
);

test("the Basque percentage sign precedes the amount in an externally labelled field", async () => {
  const { el, input } = await mountPrice(
    '<wt-price-input hide-label label="Rate" unit="%" fixed-unit decimal-locale="eu-ES" value="40"></wt-price-input>',
  );
  const unit = el.shadowRoot!.querySelector("span.unit")!;
  expect(parseFloat(getComputedStyle(unit).paddingInlineStart)).toBeGreaterThan(0);
  expect(unit.getBoundingClientRect().right).toBeLessThanOrEqual(typedTextBox(input).left + 1);
  expect(input.value).toBe("40");
  el.value = "";
  await el.updateComplete;
  expect(parseFloat(getComputedStyle(unit).paddingInlineStart)).toBeGreaterThan(0);
  expect
    .soft(unit.getBoundingClientRect().right)
    .toBeLessThanOrEqual(typedTextBox(input, "1").left + 1);
  el.inherited = { value: "31" };
  await el.updateComplete;
  const sign = document.createRange();
  sign.selectNodeContents(unit);
  expect(
    el.shadowRoot!.querySelector(".inherit-cue")!.getBoundingClientRect().right,
  ).toBeLessThanOrEqual(sign.getBoundingClientRect().left);
});

test("uses the Spanish decimal mark for an agreed year below a thousand hours", async () => {
  const { el, input } = await mountPrice(
    '<wt-price-input label="Hours" unit="h" fixed-unit decimal-locale="es-ES" value="900.5"></wt-price-input>',
  );
  el.inherited = { value: "1821" };
  await el.updateComplete;
  expect(input.value).toBe("900,5");
});

test("an end-aligned Basque discount keeps the sign beside the typed percentage", async () => {
  const { el, input } = await mountPrice(
    '<wt-price-input label="Discount" unit="%" fixed-unit align-amount-end decimal-locale="eu-ES" value="15" style="width: 350px"></wt-price-input>',
  );
  const sign = el.shadowRoot!.querySelector("span.unit")!;
  const end =
    input.getBoundingClientRect().right - parseFloat(getComputedStyle(input).paddingRight);
  const gap =
    sign.getBoundingClientRect().left + parseFloat(getComputedStyle(sign).paddingLeft) - end;
  expect(gap).toBeGreaterThanOrEqual(0);
  expect(gap).toBeLessThan(12);
});
