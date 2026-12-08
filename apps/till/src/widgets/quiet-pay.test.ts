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

  it("puts the main button first upright and last, at the right, on a sideways phone", () => {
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
