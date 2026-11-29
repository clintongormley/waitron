import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets } from "../widgets/test-helpers.js";
import type { TillTenderPay } from "../widgets/tender-pay.js";
import { footerBill, mountFooter } from "./till-table-order-screen.panel-footer.test-helpers.js";

beforeEach(() => setLocale("en"));
afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});

const total = (el: HTMLElement) => el.shadowRoot!.querySelector("[data-pay-sheet] .foot-amount");

describe("an open bill's Pay amount is the box's figure", () => {
  it("shows the bill's total when it was read at the lines' revision", async () => {
    const { el } = await mountFooter({ revision: 7, bills: [{ ...footerBill, total: "8.00" }] });
    expect(total(el)!.textContent!.trim()).toBe("€8.00");
  });

  it("shows the lines' sum while the bill was read at another revision", async () => {
    const { el } = await mountFooter({ revision: 6, bills: [{ ...footerBill, total: "8.00" }] });
    expect(total(el)!.textContent!.trim()).toBe("€10.00");
  });

  it("follows a bills read that lands after the lines read", async () => {
    const { el } = await mountFooter({ revision: 7, bills: [] });
    expect(total(el)!.textContent!.trim()).toBe("€10.00");
    el.bills = [{ ...footerBill, total: "8.00" }];
    await el.updateComplete;
    expect(total(el)!.textContent!.trim()).toBe("€8.00");
  });

  const zeroBill = { ...footerBill, total: "0.00", outstanding: "0.00" };
  const tenderOf = (el: HTMLElement) =>
    el.shadowRoot!.querySelector<TillTenderPay>("till-tender-pay");

  it("charges the box's zero in the embedded tender", async () => {
    const { el } = await mountFooter({ revision: 7, bills: [zeroBill] });
    expect(tenderOf(el)!.store.total).toBe("0.00");
  });

  it("offers the Pay sheet, not a tender charging the lines, while a zero bill's revision differs", async () => {
    const { el } = await mountFooter({ revision: 8, bills: [zeroBill] });
    expect(tenderOf(el)).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-pay-sheet]")).not.toBeNull();
    el.revision = 7;
    await el.updateComplete;
    expect(tenderOf(el)!.store.total).toBe("0.00");
  });

  it("keeps the tender's guest count through a bills read that changes nothing it charges", async () => {
    const { el } = await mountFooter({ revision: 7, bills: [zeroBill] });
    const guests = () =>
      tenderOf(el)!.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-number-stepper"]>(
        '[name="guests"]',
      )!;
    await guests().updateComplete;
    expect(guests().value).toBe("3");
    guests().shadowRoot!.querySelector<HTMLElement>('button[data-step="1"]')!.click();
    await tenderOf(el)!.updateComplete;
    expect(guests().value).toBe("4");
    el.bills = [{ ...zeroBill }];
    await el.updateComplete;
    await tenderOf(el)!.updateComplete;
    expect(guests().value).toBe("4");
    el.lines = [...el.lines];
    await el.updateComplete;
    await tenderOf(el)!.updateComplete;
    expect(guests().value, "a lines read starts the tender again, as it always has").toBe("3");
  });
});
