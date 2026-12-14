import { LitElement } from "lit";
import { baseStyles } from "@waitron/ui";
import { t } from "../i18n/t.js";
import type { CounterError } from "../state/counter-error.js";
import { orderFootLines, orderScreens } from "../../test/order-refusal.js";
import { RefusalBox, refusalBoxStyles } from "./refusal-box.js";

/** The app's refusal boxes for a screen mounted without the app: drawn by the real controller, in the
 * page beside whichever screen last asked. */
class TestRefusalBox extends LitElement {
  static override styles = [refusalBoxStyles, baseStyles];
  readonly refusals = new RefusalBox(this, () => this.say(undefined));
  #error?: CounterError | undefined;

  /** Raises `error` as the app's own refusal, worded by its key; `undefined` ends it. */
  say(error: CounterError | undefined): void {
    this.#error = error;
    this.requestUpdate();
  }

  override render() {
    return this.refusals.render(String, undefined, this.#error);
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

/** The app's stand-in beside the screen that last asked for it. */
export const besideRefusals = (): TestRefusalBox => beside!;

/** The line or band saying that the bill has unsent dishes, in `app`, or for a screen mounted without
 * it. */
export async function payUnsent(app?: LitElement): Promise<HTMLElement | null> {
  const owner = app ?? beside!;
  await owner.updateComplete;
  const root = app?.shadowRoot ?? document.body;
  for (const order of orderScreens(root)) await (order as LitElement).updateComplete;
  return (
    [
      ...orderFootLines(root),
      ...owner.shadowRoot!.querySelectorAll<HTMLElement>(
        "[data-refusal-stack] > wt-banner, p.error",
      ),
    ].find((said) => said.textContent!.trim() === t("bill_pay.unsent")) ?? null
  );
}
