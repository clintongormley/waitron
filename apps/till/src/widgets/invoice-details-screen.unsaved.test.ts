import { afterEach, beforeEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { LitElement, html } from "lit";
import { LeaveController } from "@waitron/ui";
import { cleanupWidgets, mountWidget, panelBackButton } from "./test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import "./invoice-details-screen.js";
import type { TillInvoiceDetailsScreen } from "./invoice-details-screen.js";

class ScreenLeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  closes = 0;
  override render() {
    return html`<till-invoice-details-screen
        .backLabel=${"Counter"}
        @invoice-recipient-cancel=${() => this.closes++}
      ></till-invoice-details-screen
      >${this.leave.render({ heading: t("unsaved.heading"), message: t("unsaved.message"), keepLabel: t("unsaved.keep"), discardLabel: t("unsaved.discard") })}`;
  }
}
customElements.define("invoice-screen-leave-test-app", ScreenLeaveApp);
beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);

async function mount() {
  const { el: app } = await mountWidget<ScreenLeaveApp>("invoice-screen-leave-test-app", {});
  const screen = app.shadowRoot!.querySelector("till-invoice-details-screen")!;
  await screen.updateComplete;
  return { app, screen };
}

async function question(app: ScreenLeaveApp) {
  await app.updateComplete;
  const q = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await q.updateComplete;
  return q;
}

function back(screen: TillInvoiceDetailsScreen) {
  panelBackButton(screen.shadowRoot!.querySelector<HTMLElement>("wt-top-bar")!).click();
}

it("Back with no change leaves at once", async () => {
  const { app, screen } = await mount();
  back(screen);
  await expect.poll(() => app.closes).toBe(1);
  expect((await question(app)).open).toBe(false);
});

it("Back with a change asks the unsaved-changes question, keeps the edit, then discards once", async () => {
  const { app, screen } = await mount();
  const field = screen.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
    "wt-input[name=legalName]",
  )!;
  await field.updateComplete;
  const input = field.shadowRoot!.querySelector("input")!;
  await userEvent.fill(page.elementLocator(input), "Ana García");
  await screen.updateComplete;
  back(screen);
  const q = await question(app);
  await expect.poll(() => q.open).toBe(true);
  expect(app.closes).toBe(0);
  q.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
  await expect.poll(() => q.open).toBe(false);
  expect(input.value).toBe("Ana García");
  back(screen);
  await expect.poll(() => q.open).toBe(true);
  q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
  await expect.poll(() => app.closes).toBe(1);
  expect(screen.shadowRoot!.querySelector("wt-dialog")!.open).toBe(false);
});
