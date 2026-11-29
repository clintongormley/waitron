import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "../i18n/t.js";
import type { CancelBelowPaidView } from "../state/cancel-below-paid.js";
import type { RemoveDiscountDetail } from "./bill-discount-row.js";
import { cleanupWidgets, mountWidget, tokenColour } from "./test-helpers.js";
import "./cancel-item-dialog.js";
import type { TillCancelItemDialog } from "./cancel-item-dialog.js";

beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);

const view = (over: Partial<CancelBelowPaidView> = {}): CancelBelowPaidView => ({
  sentence: "Cancelling this leaves the bill below the €5.00 already paid.",
  removals: [
    {
      discountId: "d-5",
      label: "Remove the €5.00 off",
      name: "Remove the €5.00 off the bill",
      removed: "€5.00 off the bill removed",
    },
    {
      discountId: "d-10",
      label: "Remove the 10% off",
      name: "Remove the 10% off the bill",
      removed: "10% off the bill removed",
    },
  ],
  removing: null,
  ...over,
});

async function mount(over: Partial<TillCancelItemDialog> = {}) {
  const mounted = await mountWidget<TillCancelItemDialog>("till-cancel-item-dialog", {
    name: "Burger",
    lineId: "dish",
    belowPaid: view(),
    ...over,
  });
  await mounted.el.updateComplete;
  return mounted;
}
const removals = (el: TillCancelItemDialog) => [
  ...el.shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-button"]>(
    "[data-cancel-discount-remove]",
  ),
];

describe("the Cancel item window's part-paid statement (dt-e 1)", () => {
  it("states the problem in the text colour above the foot, then one outlined Remove per discount", async () => {
    const { el } = await mount();
    const sentence = el.shadowRoot!.querySelector<HTMLElement>("[data-cancel-below-paid]")!;

    expect(sentence.textContent!.trim()).toBe(
      "Cancelling this leaves the bill below the €5.00 already paid.",
    );
    expect(getComputedStyle(sentence).color).toBe(tokenColour(el.shadowRoot!, "--wt-color-text"));
    expect(removals(el).map((button) => button.textContent!.trim())).toEqual([
      "Remove the €5.00 off",
      "Remove the 10% off",
    ]);
    expect(removals(el).map((button) => button.getAttribute("aria-label"))).toEqual([
      "Remove the €5.00 off the bill",
      "Remove the 10% off the bill",
    ]);
    expect(removals(el).map((button) => button.variant)).toEqual(["secondary", "secondary"]);
    const actions = el.shadowRoot!.querySelector("wt-form-actions")!;
    expect(
      removals(el).every(
        (button) => button.compareDocumentPosition(actions) & Node.DOCUMENT_POSITION_FOLLOWING,
      ),
    ).toBe(true);
  });

  it("paints the button full width and at least the action height", async () => {
    const { el } = await mount();
    const body = el.shadowRoot!.querySelector<HTMLElement>(".below-paid")!;
    const [button] = removals(el);
    const inner = button!.shadowRoot!.querySelector("button")!;

    expect(button!.getBoundingClientRect().width).toBe(body.getBoundingClientRect().width);
    expect(inner.getBoundingClientRect().height).toBeGreaterThanOrEqual(52);
  });

  it("Remove asks for that discount by id, naming what the bar says once it went", async () => {
    const { el } = await mount({ counter: true });
    const asked = vi.fn();
    el.addEventListener("remove-discount", (event) =>
      asked((event as CustomEvent<RemoveDiscountDetail>).detail),
    );

    removals(el)[1]!.click();

    expect(asked).toHaveBeenCalledExactlyOnceWith({
      discountId: "d-10",
      removed: "10% off the bill removed",
      counter: true,
    });
  });

  it("while one Remove is out, it shows it is working and every Remove waits", async () => {
    const { el } = await mount({ belowPaid: view({ removing: "d-5" }) });

    expect(removals(el).map((button) => [button.loading, button.disabled])).toEqual([
      [true, true],
      [false, true],
    ]);
  });

  it("draws nothing without the statement", async () => {
    const { el } = await mount({ belowPaid: null });

    expect(el.shadowRoot!.querySelector("[data-cancel-below-paid]")).toBeNull();
    expect(removals(el)).toEqual([]);
  });
});
