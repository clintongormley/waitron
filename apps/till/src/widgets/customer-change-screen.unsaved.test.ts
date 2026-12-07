import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LitElement, html } from "lit";
import { LeaveController } from "@waitron/ui";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { invoiceBack, invoiceMessage } from "../../test/invoice-screen.js";
import { changeView, confirmButton, fill, screenProps } from "../../test/customer-change-screen.js";
import { setLocale, t } from "../i18n/t.js";
import "./customer-change-screen.js";
import type { TillCustomerChangeScreen } from "./customer-change-screen.js";

const WAYS = changeView({
  delivery: {
    default: { medium: "a4", printerId: "pp-1", printerName: "Office" },
    printers: [
      { id: "pp-1", name: "Office", kind: "a4" },
      { id: "pp-2", name: "Bar", kind: "a4" },
    ],
    emailAvailable: false,
    emailNeedsReceiptContact: false,
  },
});
let view = changeView();

class CustomerChangeLeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  readonly props = screenProps(view);
  closes = 0;
  done = 0;
  override render() {
    return html`<till-customer-change-screen
        .change=${this.props.change}
        .api=${this.props.api}
        .backLabel=${"F/7"}
        @customer-change-cancel=${() => this.closes++}
        @customer-change-done=${() => this.done++}
      ></till-customer-change-screen
      >${this.leave.render({ heading: t("unsaved.heading"), message: t("unsaved.message"), keepLabel: t("unsaved.keep"), discardLabel: t("unsaved.discard") })}`;
  }
}
customElements.define("customer-change-leave-test-app", CustomerChangeLeaveApp);
beforeEach(() => {
  setLocale("en");
  view = changeView();
});
afterEach(cleanupWidgets);

async function mount() {
  const { el: app } = await mountWidget<CustomerChangeLeaveApp>(
    "customer-change-leave-test-app",
    {},
  );
  const screen = app.shadowRoot!.querySelector<TillCustomerChangeScreen>(
    "till-customer-change-screen",
  )!;
  await screen.updateComplete;
  await screen.shadowRoot!.querySelector("wt-dialog")!.updateComplete;
  return { app, screen };
}

async function question(app: CustomerChangeLeaveApp) {
  await app.updateComplete;
  const q = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await q.updateComplete;
  await q.shadowRoot!.querySelector("wt-modal")!.updateComplete;
  return q;
}

it("Back with a change asks, keeps the edit, then discards once", async () => {
  const { app, screen } = await mount();
  const input = await fill(screen, "legalName", "Acme Catering SL");
  invoiceBack(screen).click();
  const q = await question(app);
  await expect.poll(() => q.open).toBe(true);
  expect(app.closes).toBe(0);
  q.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
  await expect.poll(() => q.open).toBe(false);
  expect(input.value).toBe("Acme Catering SL");
  invoiceBack(screen).click();
  await expect.poll(() => q.open).toBe(true);
  q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
  await expect.poll(() => app.closes).toBe(1);
  expect(screen.shadowRoot!.querySelector("wt-dialog")!.open).toBe(false);
});

it("Back without a change leaves without asking", async () => {
  const { app, screen } = await mount();
  invoiceBack(screen).click();
  await expect.poll(() => app.closes).toBe(1);
  expect((await question(app)).open).toBe(false);
});

it("Back does not leave while a press is with the box, and its answer still finishes the change", async () => {
  const { app, screen } = await mount();
  let answer!: (outcome: unknown) => void;
  app.props.api.changeCustomer.mockReturnValue(
    new Promise((resolve) => (answer = resolve)) as never,
  );
  await fill(screen, "legalName", "Acme Catering SL");
  confirmButton(screen).click();
  await vi.waitFor(() => expect(app.props.api.changeCustomer).toHaveBeenCalledOnce());
  invoiceBack(screen).click();
  const q = await question(app);
  await new Promise((resolve) => setTimeout(resolve, 200));
  const asked = q.open;
  if (q.open) q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(asked).toBe(false);
  expect(app.closes).toBe(0);
  answer({
    kind: "details",
    corrective: { number: "R/1", customer: "Acme Catering SL", sent: null },
  });
  await vi.waitFor(() => expect(app.done).toBe(1));
  expect(app.closes).toBe(0);
});

const unload = () => {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};

async function choose(screen: TillCustomerChangeScreen, printerId: string) {
  const line = screen.shadowRoot!.querySelector("till-corrective-choice")!;
  const delivery = { medium: "print", printerId };
  line.dispatchEvent(new CustomEvent("corrective-choice", { detail: { delivery } }));
  await screen.updateComplete;
}

const wayShown = (screen: TillCustomerChangeScreen) =>
  screen.shadowRoot!.querySelector("till-corrective-choice")!.chosen;

it("a changed way asks before Back discards it, Keep keeps it, and the default again is clean", async () => {
  view = WAYS;
  const { app, screen } = await mount();
  expect(unload()).toBe(false);
  await choose(screen, "pp-2");
  expect(unload()).toBe(true);
  invoiceBack(screen).click();
  const q = await question(app);
  await expect.poll(() => q.open).toBe(true);
  q.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
  await expect.poll(() => q.open).toBe(false);
  expect(wayShown(screen)).toEqual({ medium: "print", printerId: "pp-2" });
  expect(app.closes).toBe(0);
  await choose(screen, "pp-1");
  expect(unload()).toBe(false);
  invoiceBack(screen).click();
  await expect.poll(() => app.closes).toBe(1);
  expect(q.open).toBe(false);
});

it("a refusal redraws the screen with the typed details and the chosen way still unsaved", async () => {
  view = WAYS;
  const { app, screen } = await mount();
  app.props.api.changeCustomer.mockRejectedValue(
    Object.assign(new Error("refused"), { code: "sale.customer_unchanged", status: 409 }),
  );
  const input = await fill(screen, "legalName", "Acme Catering SL");
  await choose(screen, "pp-2");
  confirmButton(screen).click();
  await vi.waitFor(() =>
    expect(invoiceMessage(screen)).toBe("These details match the invoice, so nothing was issued."),
  );
  expect(input.value).toBe("Acme Catering SL");
  expect(wayShown(screen)).toEqual({ medium: "print", printerId: "pp-2" });
  expect(unload()).toBe(true);
  invoiceBack(screen).click();
  const q = await question(app);
  await expect.poll(() => q.open).toBe(true);
  q.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
  await expect.poll(() => q.open).toBe(false);
  expect(input.value).toBe("Acme Catering SL");
  expect(wayShown(screen)).toEqual({ medium: "print", printerId: "pp-2" });
  expect(app.closes).toBe(0);
});
