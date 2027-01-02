import { afterEach, describe, expect, it } from "vitest";
import { render } from "lit";
import { quietTenderActions } from "./quiet-pay.js";

const run = () => {};
const holders: HTMLElement[] = [];

afterEach(() => holders.splice(0).forEach((holder) => holder.remove()));

function footOrder(row: boolean, ways: Parameters<typeof quietTenderActions>[3]) {
  const holder = document.body.appendChild(document.createElement("div"));
  holders.push(holder);
  render(quietTenderActions("€10.00", false, row, ways), holder);
  return [...holder.querySelectorAll("wt-foot-button-bar > wt-button:not([slot])")].map((button) =>
    button.getAttributeNames().find((name) => name.startsWith("data-quiet-pay-"))!,
  );
}

describe("quietTenderActions", () => {
  const card = { run, retry: false };

  it("draws the main button first upright and last when sideways", () => {
    const withCard = { card, cash: { run }, manual: { run } };
    expect(footOrder(false, withCard)).toEqual(["data-quiet-pay-card", "data-quiet-pay-cash"]);
    expect(footOrder(true, withCard)).toEqual(["data-quiet-pay-cash", "data-quiet-pay-card"]);
    const manualMain = { cash: { run }, manual: { run, primary: true } };
    expect(footOrder(false, manualMain)).toEqual(["data-quiet-pay-manual", "data-quiet-pay-cash"]);
    expect(footOrder(true, manualMain)).toEqual(["data-quiet-pay-cash", "data-quiet-pay-manual"]);
    const cashMain = { cash: { run, primary: true }, manual: { run } };
    expect(footOrder(true, cashMain)).toEqual(["data-quiet-pay-cash"]);
  });
});

it("offers the full tip beside Cash even when it exceeds the debt, and alone without Cash", async () => {
  const holder = document.body.appendChild(document.createElement("div"));
  holders.push(holder);
  let presses = 0;
  const tip = { available: "12.00", run: () => presses++ };
  const button = () =>
    holder.querySelector<HTMLElementTagNameMap["wt-button"]>("wt-button[data-quiet-pay-use-tip]")!;
  render(quietTenderActions("€10.00", false, false, { cash: { run }, tip }), holder);
  expect(button()?.previousElementSibling?.hasAttribute("data-quiet-pay-cash")).toBe(true);
  expect(button().textContent).toContain("From tip");
  expect(button().textContent).toContain("12.00");
  await button().updateComplete;
  button().click();
  expect(presses).toBe(1);
  for (const flags of [{ offline: true }, { busy: true }, { disabled: true }]) {
    render(
      quietTenderActions("€10.00", !!flags.busy, true, {
        offline: flags.offline,
        tip: { ...tip, disabled: flags.disabled },
      }),
      holder,
    );
    expect(button().disabled).toBe(true);
  }
  render(quietTenderActions("€10.00", false, true, { tip }), holder);
  expect(button().disabled).toBe(false);
});
