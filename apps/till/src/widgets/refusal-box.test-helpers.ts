import { expect } from "vitest";
import { page } from "vitest/browser";
import { LitElement } from "lit";
import { baseStyles } from "@waitron/ui";
import { t } from "../i18n/t.js";
import { RefusalBox, refusalBoxStyles } from "./refusal-box.js";

/** The app's refusal boxes for a screen mounted without the app: drawn by the real controller, in the
 * page beside whichever screen last asked. */
class TestRefusalBox extends LitElement {
  static override styles = [refusalBoxStyles, baseStyles];
  readonly refusals = new RefusalBox(this, () => {});

  override render() {
    return this.refusals.render(String, undefined, undefined);
  }
}
customElements.define("test-refusal-box", TestRefusalBox);

let beside: TestRefusalBox | undefined;
window.addEventListener("refusal-box-ask", (event) => {
  const top = event.composedPath().find((node) => (node as Node).parentNode === document.body);
  beside = document.createElement("test-refusal-box") as TestRefusalBox;
  (top as Element).append(beside);
  beside.dispatchEvent(
    new CustomEvent("refusal-box-ask", { detail: (event as CustomEvent).detail }),
  );
});

/** The box or band saying that the bill has unsent dishes, in `app`, or for a screen mounted without
 * it. */
export async function payUnsent(app?: LitElement): Promise<HTMLElement | null> {
  const owner = app ?? beside!;
  await owner.updateComplete;
  return (
    [
      ...owner.shadowRoot!.querySelectorAll<HTMLElement>(
        "[data-refusal-stack] > wt-banner, p.error",
      ),
    ].find((said) => said.textContent!.trim() === t("bill_pay.unsent")) ?? null
  );
}

/** How far `box` sits above the screen's dock. */
export const aboveDock = (box: HTMLElement, screen: HTMLElement): number =>
  screen.shadowRoot!.querySelector("[data-order-dock]")!.getBoundingClientRect().top -
  box.getBoundingClientRect().bottom;

/** Closes the refusal box with its ✕, as staff do, and waits until it is gone. */
export async function closeRefusalBox(): Promise<void> {
  const close = page.getByRole("button", { name: t("refusal.close_message"), exact: true });
  await close.click();
  await expect.poll(() => close.query()).toBeNull();
}
