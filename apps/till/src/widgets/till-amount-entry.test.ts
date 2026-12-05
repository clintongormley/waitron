import { html, render } from "lit";
import { afterEach, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { currentLocale, setLocale } from "../i18n/t.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { amountEntry } from "./till-amount-entry.js";

const previousLocale = currentLocale();
afterEach(() => {
  cleanupWidgets();
  setLocale(previousLocale);
});

it("pairs the keypad with its own editable amount field", async () => {
  setLocale("es-ES");
  const { el } = await mountWidget("div", {});
  let first = "10";
  let second = "";
  const redraw = () => {
    const total = amountEntry({
      name: "total",
      label: "Total",
      value: first,
      change: (event) => {
        first = event.detail.value;
        redraw();
      },
    });
    const extra = amountEntry({
      name: "extra",
      label: "Extra",
      value: second,
      change: (event) => {
        second = event.detail.value;
        redraw();
      },
    });
    render(html`${total.field}${total.pad}${extra.field}${extra.pad}`, el);
  };

  redraw();
  const field = el.querySelector<HTMLElementTagNameMap["wt-price-input"]>(
    'wt-price-input[name="extra"]',
  )!;
  const pad = el.querySelectorAll("till-numeric-pad")[1]!;
  await field.updateComplete;
  await pad.updateComplete;

  const input = field.shadowRoot!.querySelector("input")!;
  expect(input.inputMode).toBe("none");
  input.focus();
  await userEvent.keyboard("3,");
  const key = pad.shadowRoot!.querySelector<HTMLElement>('[data-key="5"]')!;
  await userEvent.click(key);
  expect([first, second]).toEqual(["10", "3.5"]);
  expect(input.value).toBe("3,5");

  const other = el.querySelector("wt-price-input")!.shadowRoot!.querySelector("input")!;
  other.focus();
  await field.updateComplete;
  expect(input.value).toBe("3,50");

  input.focus();
  input.setSelectionRange(1, 1);
  await expect.poll(() => [input.value, input.selectionStart]).toEqual(["3,5", 1]);
  input.setSelectionRange(input.value.length, input.value.length);
  await userEvent.keyboard("0");
  expect(second).toBe("3.50");
  await userEvent.keyboard("{Tab}");
  expect(pad.shadowRoot!.activeElement?.getAttribute("data-key")).toBe("1");
});

it("hides the field's own label where the screen draws it beside the field", async () => {
  const { el } = await mountWidget("div", {});
  const entry = (hideLabel: boolean) =>
    amountEntry({
      name: hideLabel ? "hidden" : "shown",
      label: "Refund",
      value: "",
      hideLabel,
      change: () => {},
    });
  render(html`${entry(true).field}${entry(false).field}`, el);
  const [hidden, shown] =
    el.querySelectorAll<HTMLElementTagNameMap["wt-price-input"]>("wt-price-input");
  expect(hidden!.hasAttribute("hide-label")).toBe(true);
  expect(shown!.hasAttribute("hide-label")).toBe(false);
  expect(hidden!.label).toBe("Refund");
});

it("gives the field the class a screen finds it by, and none otherwise", async () => {
  const { el } = await mountWidget("div", {});
  const entry = (className?: string) =>
    amountEntry({
      name: className ?? "plain",
      label: "Tip",
      value: "",
      className,
      change: () => {},
    });
  render(html`${entry("tip-input").field}${entry().field}`, el);
  const [named, plain] =
    el.querySelectorAll<HTMLElementTagNameMap["wt-price-input"]>("wt-price-input");
  expect(named!.className).toBe("tip-input");
  expect(plain!.hasAttribute("class")).toBe(false);
});

it("gives the field the hint a screen passes, and none otherwise", async () => {
  const { el } = await mountWidget("div", {});
  const entry = (hint?: string) =>
    amountEntry({
      name: hint ? "hinted" : "plain",
      label: "Left",
      value: "",
      hint,
      change: () => {},
    });
  render(html`${entry("Same as the last close.").field}${entry().field}`, el);
  const [hinted, plain] =
    el.querySelectorAll<HTMLElementTagNameMap["wt-price-input"]>("wt-price-input");
  expect(hinted!.hint).toBe("Same as the last close.");
  expect(plain!.hint).toBe("");
});
