import { LeaveController, type WtButton } from "@waitron/ui";
import { html, LitElement } from "lit";
import { afterEach, beforeEach, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { WINDOW_BUTTON_HEIGHT } from "../window-button-size.js";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets, mountWidget, pageAt, resetPage } from "./test-helpers.js";
import { holdPressClock, pastEarlyPress, usePressClock } from "./early-press.test-helpers.js";

import "./bill-use-tip-dialog.js";
usePressClock();
beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);
afterEach(resetPage);

async function openStep() {
  const tag = "till-bill-use-tip-dialog";
  const { el } = await mountWidget<HTMLElementTagNameMap[typeof tag]>(tag, {
    limit: "2.00",
    outstanding: "3.00",
  });
  const sent: string[] = [];
  el.addEventListener("use-tip", (event) => sent.push((event as CustomEvent<string>).detail));
  const root = el.shadowRoot!;
  const pad = root.querySelector("till-numeric-pad")!;
  const field = root.querySelector("wt-price-input")!;
  const use = root.querySelector<WtButton>("wt-button[variant=primary]")!;
  async function key(digit: string) {
    pad.shadowRoot!.querySelector<HTMLElement>(`[data-key="${digit}"]`)!.click();
    await el.updateComplete;
  }
  return { el, root, field, pad, use, sent, key };
}

it("replaces the offer on the first key and sends only the typed amount once on Enter", async () => {
  holdPressClock();
  const { root, use, sent, key, field, el, pad } = await openStep();
  expect(use.textContent).toContain("Use €2.00 of the tip");
  expect(root.textContent).toContain("€1.00 left to pay.");
  use.dispatchEvent(new PointerEvent("pointerdown"));
  use.click();
  pastEarlyPress();
  field.focus();
  await userEvent.keyboard("{Enter}");
  expect(sent).toEqual([]);
  await key("1");
  expect(root.textContent).toContain("€2.00 left to pay.");
  await userEvent.keyboard("{Enter}");
  use.click();
  await el.updateComplete;
  expect(sent).toEqual(["1.00"]);
  expect(pad.disabled && field.disabled && use.loading).toBe(true);
});

it("follows the offer until edited and marks an excessive edit when the limit falls", async () => {
  const { el, root, field, use, key, sent } = await openStep();
  el.limit = "1.50";
  await el.updateComplete;
  expect(use.textContent).toContain("Use €1.50 of the tip");
  await key("1");
  el.limit = "0.50";
  await el.updateComplete;
  expect(field.error).toContain("up to €0.50");
  expect(root.querySelector("[role=status]")!.textContent).toBe("up to €0.50");
  expect(use.disabled).toBe(true);
  el.limit = "2.00";
  await el.updateComplete;
  expect(use.disabled).toBe(false);
  use.click();
  expect(sent).toEqual(["1.00"]);
});

it.each(["0", "3"])("rejects %s on the first press", async (digit) => {
  const { key, sent, field, use, el } = await openStep();
  await key(digit);
  expect(use.textContent!.trim()).toBe("Use the tip");
  use.click();
  await el.updateComplete;
  expect(sent).toEqual([]);
  expect(field.error).toContain("over 0 and up to €2.00");
  expect(use.disabled).toBe(true);
});

class TipHost extends LitElement {
  readonly leave = new LeaveController(this);
  override render() {
    return html`<button>Use the tip</button
      >${this.leave.render({ heading: "Unsaved", message: "Discard?", keepLabel: "Keep", discardLabel: "Discard" })}`;
  }
}
customElements.define("test-tip-host", TipHost);

it("protects the draft on Escape and returns focus on Cancel without using the tip", async () => {
  const { el: app } = await mountWidget<TipHost>("test-tip-host", {});
  const button = app.shadowRoot!.querySelector("button")!;
  button.focus();
  const el = document.createElement("till-bill-use-tip-dialog");
  el.limit = el.outstanding = "2.00";
  app.shadowRoot!.append(el);
  await el.updateComplete;
  const root = el.shadowRoot!;
  const sheet = root.querySelector("wt-step-sheet")!;
  await sheet.updateComplete;
  const sent: Event[] = [];
  el.addEventListener("use-tip", (event) => sent.push(event));
  root
    .querySelector("till-numeric-pad")!
    .shadowRoot!.querySelector<HTMLElement>('[data-key="1"]')!
    .click();
  await el.updateComplete;
  expect(app.leave.coordinator.isDirty()).toBe(true);
  await userEvent.keyboard("{Escape}");
  expect(app.leave.asking).toBe(true);
  app
    .shadowRoot!.querySelector("wt-unsaved-changes")!
    .shadowRoot!.querySelector<WtButton>('[data-choice="keep"]')!
    .click();
  await app.updateComplete;
  expect(sheet.open).toBe(true);
  await expect.poll(() => app.leave.coordinator.isAsking()).toBe(false);
  expect(app.leave.coordinator.isDirty()).toBe(true);
  const closed = new Promise((resolve) =>
    el.addEventListener("use-tip-close", resolve, { once: true }),
  );
  root.querySelector<WtButton>('[slot="cancel"]')!.click();
  await closed;
  await el.updateComplete;
  await sheet.updateComplete;
  expect(sheet.open).toBe(false);
  expect(app.shadowRoot!.activeElement).toBe(button);
  expect(sent).toEqual([]);
});

it("keeps the amount above the keys or alongside them on a sideways phone", async () => {
  await pageAt(844, 390);
  const { el, root, field, pad } = await openStep();
  el.style.setProperty("--wt-form-actions-button-height", WINDOW_BUTTON_HEIGHT);
  await root.querySelector("wt-step-sheet")!.updateComplete;
  await userEvent.click(pad.shadowRoot!.querySelector<HTMLElement>('[data-key="1"]')!);
  await new Promise(requestAnimationFrame);
  const first = pad.shadowRoot!.querySelector('[data-key="1"]')!;
  expect(first.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    root
      .querySelector("wt-step-sheet")!
      .shadowRoot!.querySelector("wt-icon-button")!
      .getBoundingClientRect().bottom,
  );
  expect(field.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    root
      .querySelector("wt-step-sheet")!
      .shadowRoot!.querySelector("wt-icon-button")!
      .getBoundingClientRect().bottom,
  );
});
