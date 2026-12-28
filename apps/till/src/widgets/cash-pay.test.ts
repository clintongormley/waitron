import { EMPTY_REQUIRED } from "@waitron/ui";
import { afterEach, describe, expect, it } from "vitest";
import { LitElement, nothing } from "lit";
import { catalogues } from "../i18n/strings.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { CashPayHost, cashCheck, cashPayStyles } from "./cash-pay.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import {
  cashField,
  cashFoot,
  cashTiles,
  deepActive,
  pressCashFoot,
  typeCash,
} from "../../test/cash-pay.js";

describe("cashCheck", () => {
  it.each([
    ["", "80.52", { valid: false, short: false, change: null }],
    ["0", "80.52", { valid: false, short: false, change: null }],
    ["50", "80.52", { valid: true, short: true, change: null }],
    ["80.52", "80.52", { valid: true, short: false, change: "0.00" }],
    ["90", "80.52", { valid: true, short: false, change: "9.48" }],
    ["90.00", "80.52", { valid: true, short: false, change: "9.48" }],
    ["05,50", "5.00", { valid: true, short: false, change: "0.50" }],
    ["05,50", "6.00", { valid: true, short: true, change: null }],
    ["1,234.56", "5.00", { valid: false, short: false, change: null }],
    ["abc", "5.00", { valid: false, short: false, change: null }],
    ["90", null, { valid: true, short: false, change: null }],
    ["90", "", { valid: true, short: false, change: null }],
  ] as const)("checks %j handed over against %j due", (tendered, due, expected) => {
    expect(cashCheck(tendered, due)).toEqual(expected);
  });
});

/** A bare host for the Cash screen, so its check can be read with cash chosen as a person would. */
class CashHostTest extends LitElement {
  static override styles = [cashPayStyles];
  readonly cash = new CashPayHost(this);
  override render() {
    return this.cash.shown
      ? this.cash.render({
          billName: "",
          due: "80.52",
          change: null,
          error: "",
          refusal: "",
          notices: [],
          recovery: nothing,
          busy: false,
          ready: true,
          back() {},
          proceed() {},
        })
      : nothing;
  }
}
customElements.define("cash-host-test", CashHostTest);

async function withCash(typed: string): Promise<CashPayHost> {
  const { el } = await mountWidget<CashHostTest>("cash-host-test", {});
  el.cash.open(undefined);
  await el.updateComplete;
  if (typed !== "") await typeCash(el, typed);
  return el.cash;
}

describe("CashPayHost's check of the cash chosen", () => {
  afterEach(() => {
    cleanupWidgets();
  });

  it("starts fresh after closing Cash with a failed press", async () => {
    const { el } = await mountWidget<CashHostTest>("cash-host-test", {});
    el.cash.open(undefined);
    await el.updateComplete;
    await pressCashFoot(el);
    expect(cashFoot(el).disabled).toBe(true);
    el.cash.close();
    el.cash.open(undefined);
    await el.updateComplete;
    expect(cashFoot(el).disabled).toBe(false);
    expect(cashField(el)!.error).toBe("");
  });

  it.each([
    ["", null],
    ["1.234", "amount.invalid"],
    ["50", "bill_pay.tendered_short"],
  ] as const)("checks %j on the first press and accepts an exact tile", async (value, message) => {
    const { el } = await mountWidget<CashHostTest>("cash-host-test", {});
    el.cash.open(undefined);
    await el.updateComplete;
    expect(cashField(el)!.hasAttribute("required")).toBe(true);
    const key = el
      .shadowRoot!.querySelector("till-numeric-pad")!
      .shadowRoot!.querySelector("[data-key]")!;
    const top = key.getBoundingClientRect().top;
    if (value) await typeCash(el, value);
    expect(cashFoot(el).disabled).toBe(false);
    expect(cashField(el)!.error).toBe("");
    await pressCashFoot(el);
    expect(cashField(el)!.error).toBe(message ? t(message) : EMPTY_REQUIRED);
    expect(cashFoot(el).disabled).toBe(true);
    await expect.poll(deepActive).toBe(cashField(el)!.shadowRoot!.querySelector("input"));
    expect(key.getBoundingClientRect().top).toBe(top);
    cashTiles(el)[0]!.click();
    await el.updateComplete;
    expect(cashField(el)!.error).toBe("");
    expect(cashFoot(el).disabled).toBe(false);
    expect(key.getBoundingClientRect().top).toBe(top);
    expect(el.cash.toSend("80.52")).toBe("80.52");
  });

  it.each([
    ["", "80.52", { short: false, change: null, ready: false }, null],
    ["0", "80.52", { short: false, change: null, ready: false }, null],
    ["50", "80.52", { short: true, change: null, ready: false }, null],
    ["80.52", "80.52", { short: false, change: "0.00", ready: true }, "80.52"],
    ["90", "80.52", { short: false, change: "9.48", ready: true }, "90"],
    ["90,5", "80.52", { short: false, change: "9.98", ready: true }, "90.5"],
    ["90", null, { short: false, change: null, ready: true }, "90"],
  ] as const)("%j handed over against %j due", async (typed, due, expected, sent) => {
    const cash = await withCash(typed);
    expect(cash.check(due)).toEqual(expected);
    expect(cash.toSend(due)).toBe(sent);
  });

  it.each(["ca-ES", "ca-ES-valencia"])("shows the amount and cash labels in %s", async (locale) => {
    const previous = currentLocale();
    setLocale(locale);
    try {
      const { el } = await mountWidget<CashHostTest>("cash-host-test", {});
      el.cash.open(undefined);
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector("wt-amount-block [slot=label]")?.textContent).toBe(
        "Per pagar",
      );
      const amount = el.shadowRoot!.querySelector("[data-quiet-pay-amount]");
      expect(amount?.textContent?.replace(/\s/g, " ")).toBe("80,52 €");
      expect(el.shadowRoot!.querySelector(".cash-tiles")?.getAttribute("aria-label")).toBe(
        "Efectiu rebut",
      );
      expect
        .soft(el.shadowRoot!.querySelector("[data-cash-change] span")?.textContent?.trim())
        .toBe("Canvi per tornar");
      expect(el.shadowRoot!.querySelector("wt-choice-tile")?.label).toBe("Exacte");
      await typeCash(el, "50");
      await pressCashFoot(el);
      expect(cashField(el)!.error).toBe("L’import no arriba al total del pagament.");
    } finally {
      setLocale(previous);
    }
  });

  it.each(["gl-ES", "eu-ES"])("shows the Cash screen and a short payment in %s", async (locale) => {
    const previous = currentLocale();
    setLocale(locale);
    try {
      const { el } = await mountWidget<CashHostTest>("cash-host-test", {});
      el.cash.open(undefined);
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector("wt-amount-block [slot=label]")?.textContent).toBe(
        catalogues[locale]["bill_pay.quiet_amount"],
      );
      const amount = el.shadowRoot!.querySelector("[data-quiet-pay-amount]");
      expect(amount?.textContent?.replace(/\s/g, " ")).toBe("80,52 €");
      expect(el.shadowRoot!.querySelector(".cash-tiles")?.getAttribute("aria-label")).toBe(
        catalogues[locale]["bill_pay.tendered"],
      );
      await typeCash(el, "50");
      await pressCashFoot(el);
      expect(cashField(el)!.error).toBe(catalogues[locale]["bill_pay.tendered_short"]);
    } finally {
      setLocale(previous);
    }
  });

  it("a host that does not take cash now is never ready, though it still shows the change", async () => {
    const cash = await withCash("90");
    expect(cash.check("80.52", false)).toEqual({
      short: false,
      change: "9.48",
      ready: false,
    });
  });
});
