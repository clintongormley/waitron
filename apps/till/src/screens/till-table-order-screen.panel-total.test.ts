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

  it("shows the bill's total while the lines were read before it, and none while read after it", async () => {
    const { el } = await mountFooter({ revision: 6, bills: [{ ...footerBill, total: "8.00" }] });
    expect(total(el)!.textContent!.trim()).toBe("€8.00");
    el.revision = 8;
    await el.updateComplete;
    expect(total(el)).toBeNull();
    expect(
      el.shadowRoot!.querySelector("[data-pay-sheet] [data-held-label] > span")!.textContent,
    ).toBe("Pay");
  });

  it.each([
    [
      "a sent bill's lines were read after it",
      { revision: 8, bills: [{ ...footerBill, status: "placed" as const }] },
      "",
    ],
    [
      "the lines shown are another bill's",
      { revision: 8, linesRead: { billId: "wo-3" } },
      "€10.00",
    ],
    [
      "the bill's lines could not be read",
      { revision: 8, linesRead: { billId: "wo-4", failed: true as const } },
      "€10.00",
    ],
    ["the bill itself is not read", { bills: [], linesRead: { billId: "wo-4" } }, ""],
  ])("when %s", async (_, over, says) => {
    const { el } = await mountFooter({ revision: 7, ...over });
    expect(total(el)?.textContent?.trim() ?? "").toBe(says);
    expect(el.shadowRoot!.querySelector("[data-pay-sheet]")).not.toBeNull();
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

  it("offers the Pay sheet, not the tender, while a zero bill's dishes are newer than its total", async () => {
    const { el } = await mountFooter({ revision: 8, bills: [zeroBill] });
    expect(tenderOf(el)).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-pay-sheet]")).not.toBeNull();
    el.revision = 7;
    await el.updateComplete;
    expect(tenderOf(el)!.store.total).toBe("0.00");
  });
});
