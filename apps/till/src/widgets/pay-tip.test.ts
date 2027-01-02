import { afterEach, expect, it, onTestFinished } from "vitest";
import { page, userEvent } from "vitest/browser";
import { balanceOf } from "../../test/bill-pay-app.js";
import { setLocale, t } from "../i18n/t.js";
import { cleanupWidgets, mountWidget, usePhoneFont } from "./test-helpers.js";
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
  expect(root.querySelector("wt-top-bar")?.heading).toBe("From tip");
  expect(root.querySelector("wt-price-input")?.value).toBe("5.00");
  expect(root.querySelector("till-numeric-pad")?.value).toBe("");
  root.querySelector("wt-top-bar")!.dispatchEvent(new CustomEvent("wt-back"));
  await expect.poll(() => root.activeElement).toBeTruthy();
  expect(root.activeElement).toBe(tip());
});

it("replaces the proposed tip on the first keyboard digit and keeps the next edit", async () => {
  const { el, root, tip } = await pay();
  tip()!.click();
  await el.updateComplete;
  const field = root.querySelector("wt-price-input")!;
  const input = field.shadowRoot!.querySelector("input")!;
  await userEvent.click(input);
  await userEvent.keyboard("{Home}2");
  expect(field.value).toBe("2");
  await userEvent.keyboard(".5");
  expect(field.value).toBe("2.5");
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
  el.boxOffline = true;
  await el.updateComplete;
  expect(submit.disabled).toBe(true);
  enter();
  expect(sent).toEqual([]);
  el.boxOffline = false;
  await el.updateComplete;
  expect(submit.disabled).toBe(false);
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

it("fits Tip and both links in one row on a sideways phone in Basque", async () => {
  await usePhoneFont();
  await page.viewport(640, 360);
  onTestFinished(() => page.viewport(1280, 900));
  const { el, root } = await pay({
    takesCash: true,
    takesManualCard: true,
    cardReader: "sumup_cloud",
    deferredOffered: { state: "offered" },
    balance: balanceOf({
      total: "1235.00",
      outstanding: "1235.00",
      tipAvailable: "110.00",
      tipToUse: "110.00",
    }),
  });
  setLocale("eu-ES");
  onTestFinished(() => setLocale("en"));
  el.requestUpdate();
  await el.updateComplete;
  await document.fonts.ready;
  const buttons = [...root.querySelectorAll<HTMLElement>(".quiet-pay-footer wt-button")];
  expect(buttons).toHaveLength(5);
  const boxes = buttons.map((button) => button.getBoundingClientRect());
  const top = Math.min(...boxes.map((box) => box.top));
  expect(Math.max(...boxes.map((box) => box.bottom)) - top).toBe(52);
  const links = [...root.querySelectorAll(".pay-links wt-button")];
  expect(links).toHaveLength(2);
  const words = links.map((link) => {
    const range = document.createRange();
    range.selectNodeContents(link);
    const text = range.getBoundingClientRect();
    const button = link.getBoundingClientRect();
    expect(text.width).toBeGreaterThan(0);
    expect(text.left).toBeGreaterThanOrEqual(button.left);
    expect(text.right).toBeLessThanOrEqual(button.right);
    expect(text.top).toBeGreaterThanOrEqual(button.top);
    expect(text.bottom).toBeLessThanOrEqual(button.bottom);
    return text;
  });
  expect(words[0]!.right).toBeLessThan(words[1]!.left);
});
