import { LiveData } from "@waitron/dashboard-kit";
import { afterEach, expect, it, onTestFinished } from "vitest";
import { page, userEvent } from "vitest/browser";
import { LitElement, html } from "lit";
import { LeaveController, NavigationGuard } from "@waitron/ui";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import type { DashboardApi } from "../api/client.js";
import type { PurchaseInvoice } from "../api/reporting-api.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { cleanupWidgets, dialogClosed, mountWidget } from "../widgets/test-helpers.js";
import "./purchases-screen.js";

const invoice: PurchaseInvoice = {
  id: "pi-1",
  supplierTaxId: "B12345678",
  supplierName: "Supplier",
  supplierInvoiceNumber: "F-1",
  issuedOn: "2026-08-10",
  receivedOn: "2026-08-12",
  total: "121.00",
  regime: "general",
  deductibleProportion: "100.00",
  note: null,
  lines: [{ rate: "21.00", base: "100.00", tax: "21.00", kind: "ordinary" }],
};

class PurchasesLeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  api!: DashboardApi;
  override render() {
    return html`<dashboard-purchases-screen .api=${this.api}></dashboard-purchases-screen
      >${this.leave.render({
        heading: t("unsaved.heading"),
        message: t("unsaved.message"),
        keepLabel: t("unsaved.keep"),
        discardLabel: t("unsaved.discard"),
      })}`;
  }
}
customElements.define("purchases-leave-test-app", PurchasesLeaveApp);
afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
});
function unload() {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}
async function mount(
  write: (body: unknown) => Promise<unknown>,
  refresh: () => void = () => {},
  overrides: Partial<DashboardApi> = {},
) {
  let reads = 0;
  const api = {
    listPurchaseInvoices: async () => {
      if (reads++ > 0) refresh();
      return [invoice, { ...invoice, id: "pi-2", supplierName: "Other" }];
    },
    createPurchaseInvoice: write,
    updatePurchaseInvoice: async (_id: string, body: unknown) => write(body),
    ...overrides,
  } as unknown as DashboardApi;
  setLocale("en-GB");
  const { el: app } = await mountWidget<PurchasesLeaveApp>("purchases-leave-test-app", { api });
  const screen = app.shadowRoot!.querySelector("dashboard-purchases-screen")!;
  if (overrides.listPurchaseInvoices === undefined) await expect.poll(() => reads).toBe(1);
  await screen.updateComplete;
  return { app, screen };
}
async function editor(screen: HTMLElementTagNameMap["dashboard-purchases-screen"], add: boolean) {
  if (add) screen.shadowRoot!.querySelector<HTMLElement>("[data-test=add-purchase]")!.click();
  else
    screen.shadowRoot!.querySelector("dashboard-purchase-list")!.dispatchEvent(
      new CustomEvent("edit-purchase", {
        detail: { id: invoice.id },
        bubbles: true,
        composed: true,
      }),
    );
  await screen.updateComplete;
  const form = screen.shadowRoot!.querySelector("dashboard-purchase-form")!;
  await form.updateComplete;
  await form.shadowRoot!.querySelector("wt-dialog")!.updateComplete;
  if (add)
    for (const [name, value] of [
      ["supplier-tax-id", invoice.supplierTaxId],
      ["supplier-invoice-number", invoice.supplierInvoiceNumber],
      ["issued-on", invoice.issuedOn],
      ["received-on", invoice.receivedOn],
      ["total", invoice.total],
      ["line-rate-0", "21.00"],
      ["line-base-0", "100.00"],
      ["line-tax-0", "21.00"],
    ]) {
      form
        .shadowRoot!.querySelector(`[data-test=${name}]`)!
        .dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
    }
  const field = form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
    "[data-test=supplier-name]",
  )!;
  await field.updateComplete;
  await userEvent.fill(
    page.elementLocator(field.shadowRoot!.querySelector("input")!),
    "Changed supplier",
  );
  await form.updateComplete;
  return form;
}
for (const add of [false, true]) {
  it(`successful ${add ? "create" : "update"} purchase clears its warning before failed refresh`, async () => {
    let body: unknown;
    let warned: boolean | undefined;
    const { screen } = await mount(
      async (input) => {
        body = input;
      },
      () => {
        warned = unload();
        throw { code: "connection.failed" };
      },
    );
    const form = await editor(screen, add);
    expect(unload()).toBe(true);
    form.shadowRoot!.querySelector<HTMLElement>("[data-test=confirm]")!.click();
    await expect.poll(() => warned).toBe(false);
    await expect.poll(() => form.open).toBe(false);
    expect(body).toEqual({
      header: {
        supplierTaxId: invoice.supplierTaxId,
        supplierName: "Changed supplier",
        supplierInvoiceNumber: invoice.supplierInvoiceNumber,
        issuedOn: invoice.issuedOn,
        receivedOn: invoice.receivedOn,
        total: invoice.total,
        regime: invoice.regime,
        deductibleProportion: invoice.deductibleProportion,
        note: null,
      },
      lines: invoice.lines,
    });
    await expect
      .poll(() => screen.shadowRoot!.querySelector("[role=alert]")?.textContent?.trim())
      .toBe(readStateCopy(currentLocale()).unreachable);
    expect(unload()).toBe(false);
  });
  it(`refused ${add ? "create" : "update"} purchase retains edited values and Escape warning`, async () => {
    const { app, screen } = await mount(async () => {
      throw { code: "purchase.duplicate" };
    });
    const form = await editor(screen, add);
    form.shadowRoot!.querySelector<HTMLElement>("[data-test=confirm]")!.click();
    await expect.poll(() => form.busy).toBe(false);
    expect(form.open).toBe(true);
    expect(unload()).toBe(true);
    await userEvent.keyboard("{Escape}");
    await app.updateComplete;
    const q = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
    await expect.poll(() => q.open).toBe(true);
    expect(
      form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
        "[data-test=supplier-name]",
      )!.value,
    ).toBe("Changed supplier");
  });
}
it("a late successful purchase write preserves a replacement invoice editor", async () => {
  let finish!: () => void;
  const { screen } = await mount(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  const form = await editor(screen, false);
  form.shadowRoot!.querySelector<HTMLElement>("[data-test=confirm]")!.click();
  await expect.poll(() => form.busy).toBe(true);
  screen
    .shadowRoot!.querySelector("dashboard-purchase-list")!
    .dispatchEvent(
      new CustomEvent("edit-purchase", { detail: { id: "pi-2" }, bubbles: true, composed: true }),
    );
  await screen.updateComplete;
  await form.updateComplete;
  finish();
  await expect.poll(() => form.busy).toBe(false);
  expect(form.open).toBe(true);
  expect(form.invoice?.id).toBe("pi-2");
});

it("a departed invoice's refused write cannot mark the replacement form", async () => {
  let refuse!: (error: unknown) => void;
  const { screen } = await mount(
    () =>
      new Promise<void>((_resolve, reject) => {
        refuse = reject;
      }),
  );
  const form = await editor(screen, false);
  form.shadowRoot!.querySelector<HTMLElement>("[data-test=confirm]")!.click();
  await expect.poll(() => form.busy).toBe(true);
  screen
    .shadowRoot!.querySelector("dashboard-purchase-list")!
    .dispatchEvent(
      new CustomEvent("edit-purchase", { detail: { id: "pi-2" }, bubbles: true, composed: true }),
    );
  await screen.updateComplete;
  await form.updateComplete;
  refuse({ code: "purchase.duplicate" });
  await expect.poll(() => form.busy).toBe(false);
  expect(form.open).toBe(true);
  expect(form.invoice?.id).toBe("pi-2");
  expect(form.fieldErrors).toEqual({});
});

function guardNavigation(app: PurchasesLeaveApp): void {
  const coordinator = app.leave.coordinator;
  const guard = new NavigationGuard(window, {
    isDirty: () => coordinator.isDirty(),
    request: (proceed, signal) =>
      coordinator.request({ scopes: "all", reason: "navigation", proceed, signal }),
  });
  onTestFinished(() => guard.dispose());
}

it("keeps a dirty purchase on Back until Discard is chosen", async () => {
  history.replaceState(null, "", "/purchases");
  const { app, screen } = await mount(async () => {});
  guardNavigation(app);

  const form = await editor(screen, false);
  await expect.poll(() => location.pathname).toBe("/purchases/purchase/pi-1");
  const question = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  history.back();
  await expect.poll(() => question.open).toBe(true);
  await userEvent.click(question.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!);
  await expect.poll(() => question.open).toBe(false);
  expect(location.pathname).toBe("/purchases/purchase/pi-1");
  expect(form.open).toBe(true);
  expect(form.shadowRoot!.querySelector("[name=supplier-name]")).toHaveProperty(
    "value",
    "Changed supplier",
  );

  history.back();
  await expect.poll(() => question.open).toBe(true);
  await userEvent.click(question.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!);
  await expect.poll(() => location.pathname).toBe("/purchases");
  await expect.poll(() => form.open).toBe(false);
});

it("keeps the open purchase draft when a live refresh removes its invoice", async () => {
  history.replaceState(null, "", "/purchases/purchase/pi-1");
  const liveData = new LiveData();
  const other = { ...invoice, id: "pi-2", supplierName: "Other" };
  let invoices = [invoice, other];
  const { screen } = await mount(async () => {}, undefined, {
    liveData,
    listPurchaseInvoices: async () => invoices,
  });
  const form = screen.shadowRoot!.querySelector("dashboard-purchase-form")!;
  await expect.poll(() => form.open).toBe(true);
  const field = form.shadowRoot!.querySelector("[name=supplier-name]")!;
  await userEvent.fill(
    page.elementLocator(field.shadowRoot!.querySelector("input")!),
    "Changed supplier",
  );
  invoices = [other];
  liveData.invalidate([{ type: "purchase_invoices", id: invoice.id }]);
  await expect
    .poll(() => screen.shadowRoot!.querySelector("dashboard-purchase-list")?.invoices)
    .toEqual([other]);
  expect(form.open).toBe(true);
  expect(field).toHaveProperty("value", "Changed supplier");
  expect(location.pathname).toBe("/purchases/purchase/pi-1");
});

it("lets staff cancel from a dirty Add invoice form without filing it", async () => {
  history.replaceState(null, "", "/purchases");
  const { app, screen } = await mount(async () => {
    throw new Error("Cancel must not submit an invoice");
  });
  const form = await editor(screen, true);
  expect(unload()).toBe(true);
  const cancel = form.shadowRoot!.querySelector("[data-test=cancel]");
  expect(cancel).toBeTruthy();
  const closed = dialogClosed(form.shadowRoot!.querySelector("wt-dialog")!);
  await userEvent.click(cancel!);
  await closed;
  expect(form.open).toBe(false);
  expect(unload()).toBe(false);
  expect(app.shadowRoot!.querySelector("wt-unsaved-changes")?.open).toBe(false);
  expect(location.pathname).toBe("/purchases");
});

it("returns to the list when Save finishes while Back is asking about the draft", async () => {
  history.replaceState(null, "", "/purchases");
  let finish!: () => void;
  const writing = new Promise<void>((resolve) => (finish = resolve));
  const { app, screen } = await mount(() => writing);
  guardNavigation(app);

  const form = await editor(screen, false);
  await expect.poll(() => location.pathname).toBe("/purchases/purchase/pi-1");
  await userEvent.click(form.shadowRoot!.querySelector("[data-test=confirm]")!);
  await expect.poll(() => form.busy).toBe(true);
  const question = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  history.back();
  await expect.poll(() => question.open).toBe(true);
  finish();

  await expect.poll(() => location.pathname).toBe("/purchases");
  await expect.poll(() => form.open).toBe(false);
  expect(question.open).toBe(false);
});
