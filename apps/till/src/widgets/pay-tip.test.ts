import { afterEach, expect, it } from "vitest";
import { balanceOf } from "../../test/bill-pay-app.js";
import { setLocale, t } from "../i18n/t.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { holdPressClock, pastEarlyPress, usePressClock } from "./early-press.test-helpers.js";
import "./bill-pay-dialog.js";
import type { TillBillPayDialog } from "./bill-pay-dialog.js";
import { refundAmountInvalid } from "./refund-payout.js";

usePressClock();
afterEach(cleanupWidgets);

async function pay(over: Partial<TillBillPayDialog> = {}) {
  setLocale("en");
  const { el } = await mountWidget<TillBillPayDialog>("till-bill-pay-dialog", {
    quiet: true,
    way: "whole",
    takesCash: false,
    ownReceiptOffered: true,
    balance: balanceOf({ outstanding: "5.00", tipAvailable: "8.00", tipToUse: "5.00" }),
    ...over,
  });
  const root = el.shadowRoot!;
  const tip = () =>
    root.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-quiet-pay-use-tip]");
  return { el, root, tip };
}

it("uses the tip alone without a Cash quote and returns to Pay with Back", async () => {
  const { el, root, tip } = await pay();
  expect(tip()?.disabled).toBe(false);
  expect(root.textContent).not.toContain(t("bill_pay.no_method"));
  expect(tip()!.textContent).toContain("€8.00");
  tip()!.click();
  await el.updateComplete;
  expect(root.querySelector("wt-top-bar")?.heading).toBe("Tip");
  expect(root.querySelector("wt-price-input")?.value).toBe("5.00");
  expect(root.querySelector("till-numeric-pad")?.value).toBe("");
  root.querySelector("wt-top-bar")!.dispatchEvent(new CustomEvent("wt-back"));
  await expect.poll(() => root.activeElement).toBeTruthy();
  expect(root.activeElement).toBe(tip());
});

it("keeps Tip off other people's shares and chosen dishes", async () => {
  for (const way of ["items", "share", "contribution"] as const)
    expect((await pay({ way })).tip()).toBeNull();
});

it("refuses too much, zero and empty amounts and uses a valid part once without a separate receipt", async () => {
  holdPressClock();
  const { el, root, tip } = await pay();
  const sent: string[] = [];
  el.addEventListener("bill-pay-use-tip", (event) =>
    sent.push((event as CustomEvent<string>).detail),
  );
  expect(tip()).not.toBeNull();
  tip()!.click();
  await el.updateComplete;
  const pad = root.querySelector("till-numeric-pad")!;
  const type = async (value: string) => {
    pad.dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
    await el.updateComplete;
  };
  const submit = root.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-amount-continue]")!;
  const enter = () => pad.dispatchEvent(new CustomEvent("pad-enter"));
  enter();
  submit.click();
  expect(sent).toEqual([]);
  pastEarlyPress();
  await type("6");
  expect(submit.textContent?.trim()).toBe("Use the tip");
  submit.click();
  await el.updateComplete;
  for (const value of ["6", "0", ""]) {
    await type(value);
    expect(submit.disabled).toBe(true);
    expect(root.querySelector("wt-price-input")?.error).toBeTruthy();
    expect(getComputedStyle(root.querySelector("[data-amount-remainder]")!).visibility).toBe(
      "hidden",
    );
    enter();
  }
  await type("2");
  expect(root.querySelector("[data-amount-remainder]")?.textContent).toContain("€3.00");
  expect(root.querySelector("[data-amount-receipt]")).toBeNull();
  expect(submit.disabled).toBe(false);
  el.balance = { ...el.balance!, tipToUse: "1.00", tipAvailable: "1.00" };
  await el.updateComplete;
  expect(root.querySelector("wt-price-input")?.error).toBe(refundAmountInvalid("1.00"));
  await type("1");
  enter();
  expect(sent).toEqual(["1.00"]);
});

it("returns to Pay when a fresh balance has no tip left", async () => {
  const { el, root, tip } = await pay();
  tip()!.click();
  await el.updateComplete;
  expect(root.querySelector("[data-amount-pay]")).not.toBeNull();
  el.balance = { ...el.balance!, tipToUse: undefined, tipAvailable: undefined };
  await el.updateComplete;
  expect(root.querySelector("[data-quiet-pay]")).not.toBeNull();
  expect(tip()).toBeNull();
});
