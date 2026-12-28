import { afterEach, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { LitElement, html } from "lit";
import { LeaveController, applyTokens } from "@waitron/ui";
import { setLocale } from "@waitron/dashboard-kit";
import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import { BookingApi, type Booking, type PaymentDeliveryWays } from "./client.js";
import { paymentWays } from "./test-helpers.js";
import "./bookings-screen.js";

const acme: Booking = {
  id: "bk-acme",
  bookingDate: "2026-12-14",
  bookingTime: "21:00:00",
  partySize: 40,
  contactName: "Acme SL",
  contactPhone: null,
  notes: null,
  tableId: null,
  tableName: null,
  tabId: null,
  status: "booked",
  payments: [],
};

class PaymentLeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  api!: BookingApi;
  override render() {
    return html`<dashboard-bookings-screen .api=${this.api}></dashboard-bookings-screen>
      ${this.leave.render({ heading: "Unsaved changes", message: "Discard unsaved changes?", keepLabel: "Keep editing", discardLabel: "Discard changes" })}`;
  }
}
customElements.define("booking-payment-leave-test-app", PaymentLeaveApp);
let app: PaymentLeaveApp;
afterEach(() => app?.remove());

async function openDialog(ways: PaymentDeliveryWays = paymentWays()) {
  const writes: string[] = [];
  const api = new BookingApi(async <T>(path: string, method = "GET"): Promise<T> => {
    if (method !== "GET") {
      writes.push(path);
      return { saleId: "sale-1" } as T;
    }
    if (path.endsWith("/payment-delivery")) return ways as T;
    return (path.includes("bookings") ? [acme] : []) as T;
  });
  setLocale("en");
  app = document.createElement("booking-payment-leave-test-app") as PaymentLeaveApp;
  app.api = api;
  app.style.inlineSize = "1280px";
  app.style.display = "block";
  applyTokens(app);
  document.body.append(app);
  await app.updateComplete;
  const screen = app.shadowRoot!.querySelector("dashboard-bookings-screen")!;
  await expect.poll(() => screen.shadowRoot?.querySelector("[data-test=row]")).not.toBeNull();
  screen.shadowRoot!.querySelector<HTMLElement>("[data-test=record-payment-bk-acme]")!.click();
  await screen.updateComplete;
  const dialog = screen.shadowRoot!.querySelector("dashboard-booking-payment-dialog")!;
  await dialog.updateComplete;
  await expect
    .poll(() => dialog.shadowRoot!.querySelector("wt-invoice-recipient-fields"))
    .not.toBeNull();
  return { dialog, writes };
}

async function question() {
  await app.updateComplete;
  const q = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await q.updateComplete;
  return q;
}

async function cancel(dialog: HTMLElementTagNameMap["dashboard-booking-payment-dialog"]) {
  const button = dialog.shadowRoot!.querySelector<HTMLElement>("wt-button[slot=cancel]")!;
  button.click();
  await dialog.updateComplete;
}

it("closes at once when nothing was entered", async () => {
  const { dialog } = await openDialog();
  await cancel(dialog);
  await expect.poll(() => dialog.open).toBe(false);
  expect((await question()).open).not.toBe(true);
});

it("asks before Escape discards a chosen kind of payment", async () => {
  const { dialog, writes } = await openDialog();
  await chooseOption(
    dialog.shadowRoot!.querySelector("wt-segmented-control[name=purpose]")!,
    "advance",
  );
  await dialog.updateComplete;
  await userEvent.keyboard("{Escape}");
  const q = await question();
  await expect.poll(() => q.open).toBe(true);
  q.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
  await expect.poll(() => q.open).toBe(false);
  expect(dialog.open).toBe(true);
  expect(writes).toEqual([]);
});

it.each([
  ["a chosen way to send the receipt", "delivery", "email", paymentWays()],
  [
    "a typed address",
    "email",
    "ana@example.com",
    paymentWays({ receipt: { printers: [], startsOn: null } }),
  ],
])("asks before Escape discards %s", async (_, name, value, ways) => {
  const { dialog, writes } = await openDialog(ways);
  const fields = dialog.shadowRoot!.querySelector("wt-invoice-recipient-fields")!;
  fields
    .querySelector(`[name=${name}]`)!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { value }, bubbles: true }));
  await fields.updateComplete;
  await userEvent.keyboard("{Escape}");
  const q = await question();
  await expect.poll(() => q.open).toBe(true);
  expect(dialog.open).toBe(true);
  q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
  await expect.poll(() => dialog.open).toBe(false);
  expect(writes).toEqual([]);
});

it("asks before Escape discards a full invoice that is only opened", async () => {
  const { dialog } = await openDialog();
  dialog.shadowRoot!.querySelector<HTMLElement>("[data-test=swap-invoice-kind]")!.click();
  await dialog.updateComplete;
  await userEvent.keyboard("{Escape}");
  const q = await question();
  await expect.poll(() => q.open).toBe(true);
  expect(dialog.open).toBe(true);
});

it("asks before Escape discards an amount, keeps it on Keep editing, and Cancel discards it", async () => {
  const { dialog, writes } = await openDialog();
  dialog
    .shadowRoot!.querySelector("wt-price-input")!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "1000.00" } }));
  await dialog.updateComplete;
  await userEvent.keyboard("{Escape}");
  const q = await question();
  await expect.poll(() => q.open).toBe(true);
  q.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
  await expect.poll(() => q.open).toBe(false);
  expect(dialog.open).toBe(true);
  expect(dialog.shadowRoot!.querySelector("wt-price-input")!.value).toBe("1000.00");

  await cancel(dialog);
  await expect.poll(() => dialog.open).toBe(false);
  expect(q.open).toBe(false);
  expect(writes).toEqual([]);
});

it("forgets the draft once the payment is recorded", async () => {
  const { dialog, writes } = await openDialog();
  dialog
    .shadowRoot!.querySelector("wt-price-input")!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "1000.00" } }));
  await chooseOption(
    dialog.shadowRoot!.querySelector("wt-segmented-control[name=purpose]")!,
    "deposit",
  );
  await dialog.updateComplete;
  dialog.shadowRoot!.querySelector<HTMLElement>("[data-test=record-payment]")!.click();
  await expect.poll(() => dialog.open).toBe(false);
  expect(writes).toEqual(["/management-api/bookings/bk-acme/payments"]);
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(false);
});

it("asks before Escape discards a full invoice's company details, and Discard empties them again and closes", async () => {
  const { dialog, writes } = await openDialog();
  dialog.shadowRoot!.querySelector<HTMLElement>("[data-test=swap-invoice-kind]")!.click();
  await dialog.updateComplete;
  const fields = dialog.shadowRoot!.querySelector("wt-invoice-recipient-fields")!;
  const legalName = fields.querySelector<HTMLElement & { value: string }>(
    "wt-input[name=legalName]",
  )!;
  legalName.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "Acme SL" }, bubbles: true, composed: true }),
  );
  await fields.updateComplete;
  expect(legalName.value).toBe("Acme SL");
  expect(fields.changed).toBe(true);
  await userEvent.keyboard("{Escape}");
  const q = await question();
  await expect.poll(() => q.open).toBe(true);
  q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
  await expect.poll(() => dialog.open).toBe(false);
  await fields.updateComplete;
  expect(legalName.value).toBe("");
  expect(writes).toEqual([]);
});

it("refuses a close asked for in the moment the payment starts recording", async () => {
  const { dialog } = await openDialog();
  const modal = dialog.shadowRoot!.querySelector("wt-modal")!;
  dialog.busy = true;
  expect(await modal.requestClose("escape")).toBe(false);
  await dialog.updateComplete;
  expect(dialog.open).toBe(true);
  expect(modal.open).toBe(true);
});

it("asks before Escape discards the Cash choice alone", async () => {
  const { dialog } = await openDialog(paymentWays({ drawers: [{ id: "bar", name: "Bar" }] }));
  const method = dialog.shadowRoot!.querySelector("[name=place]");
  expect(method).not.toBeNull();
  method!.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "cash" } }));
  await dialog.updateComplete;
  await userEvent.keyboard("{Escape}");
  await expect.poll(async () => (await question()).open).toBe(true);
});

it("asks before Escape discards an Outside Waitron note alone", async () => {
  const { dialog } = await openDialog();
  const note = dialog.shadowRoot!.querySelector("[name=note]");
  expect(note).not.toBeNull();
  note!.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "Transfer" } }));
  await dialog.updateComplete;
  await userEvent.keyboard("{Escape}");
  await expect.poll(async () => (await question()).open).toBe(true);
});
