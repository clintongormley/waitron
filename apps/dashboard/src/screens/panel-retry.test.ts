import { afterEach, expect, it, vi } from "vitest";
import { LitElement, html, nothing } from "lit";
import { property } from "lit/decorators.js";
import "@waitron/ui/src/components/wt-button.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { PanelRetry } from "./panel-retry.js";

afterEach(cleanupWidgets);

class PanelRetryHost extends LitElement {
  @property() place = "a";
  read: () => Promise<unknown> = () => Promise.resolve();
  readonly retry = new PanelRetry(this, "section", () => this.read());

  override render() {
    return ["a", "b", "c"].map(
      (place) =>
        html`<section id=${place}>
          ${place === this.place ? html`<wt-button data-first-read-retry>Retry</wt-button>` : nothing}
        </section>`,
    );
  }
}
customElements.define("panel-retry-host", PanelRetryHost);

async function mounted() {
  const { el } = await mountWidget<PanelRetryHost>("panel-retry-host", {});
  const button = (place: string) =>
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(`#${place} wt-button`);
  await button("a")!.updateComplete;
  button("a")!.focus();
  expect(el.shadowRoot!.activeElement).toBe(button("a"));
  return { el, button };
}

it("gives a second start the retry already out, and starts another once that has ended", async () => {
  const { el } = await mounted();
  let finish!: () => void;
  el.read = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
  const first = el.retry.start();
  expect(el.retry.start()).toBe(first);
  expect(el.read).toHaveBeenCalledOnce();
  finish();
  await first;
  expect(el.retry.out).toBe(false);
  void el.retry.start();
  expect(el.read).toHaveBeenCalledTimes(2);
});

it("takes the keyboard to where the panel ends when it moves twice before the first move has landed", async () => {
  const { el, button } = await mounted();
  el.read = () => new Promise(() => {});
  void el.retry.start();
  el.place = "b";
  await el.updateComplete;
  expect(document.activeElement).toBe(document.body);
  el.place = "c";
  await el.updateComplete;
  await vi.waitFor(() => expect(button("c")!.loading).toBe(true));
  await button("c")!.updateComplete;
  expect(el.shadowRoot!.activeElement).toBe(button("c"));
});

it("has the keyboard on a panel its last answer moved by the time the retry settles", async () => {
  const { el, button } = await mounted();
  el.read = async () => {
    el.place = "b";
  };
  await el.retry.start();
  expect(el.shadowRoot!.activeElement).toBe(button("b"));
});
