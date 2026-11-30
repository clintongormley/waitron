import { afterEach, beforeEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { LitElement, html } from "lit";
import { LeaveController } from "@waitron/ui";
import type {
  AddressLookupProvider,
  AddressLookupResult,
} from "@waitron/ui/src/components/wt-address-lookup.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import {
  chooseInvoiceDelivery,
  invoiceBack,
  invoiceDeliveryShown,
} from "../../test/invoice-screen.js";
import { setLocale, t } from "../i18n/t.js";
import "./invoice-details-screen.js";
import type { InvoiceDeliveryOptions } from "../api/invoice-delivery-api.js";
import type { InvoiceRecipientDetail, TillInvoiceDetailsScreen } from "./invoice-details-screen.js";

class RecipientLeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  closes = 0;
  submitted: InvoiceRecipientDetail[] = [];
  override render() {
    return html`<till-invoice-details-screen
        .backLabel=${"Counter"}
        @invoice-recipient-cancel=${() => this.closes++}
        @invoice-recipient-confirm=${(event: CustomEvent<InvoiceRecipientDetail>) => this.submitted.push(event.detail)}
      ></till-invoice-details-screen
      >${this.leave.render({ heading: t("unsaved.heading"), message: t("unsaved.message"), keepLabel: t("unsaved.keep"), discardLabel: t("unsaved.discard") })}`;
  }
}
customElements.define("recipient-leave-test-app", RecipientLeaveApp);
beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);
async function mount() {
  const { el: app } = await mountWidget<RecipientLeaveApp>("recipient-leave-test-app", {});
  const form = app.shadowRoot!.querySelector("till-invoice-details-screen")!;
  await form.updateComplete;
  await form.shadowRoot!.querySelector("wt-dialog")!.updateComplete;
  return { app, form };
}
async function fill(form: TillInvoiceDetailsScreen, name: string, value: string) {
  const field = form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
    `:is(wt-input,wt-address-lookup)[name=${name}]`,
  )!;
  await field.updateComplete;
  const input = field.shadowRoot!.querySelector<HTMLInputElement>("input")!;
  await userEvent.fill(page.elementLocator(input), value);
  await form.updateComplete;
  return input;
}
async function question(app: RecipientLeaveApp) {
  await app.updateComplete;
  const q = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await q.updateComplete;
  await q.shadowRoot!.querySelector("wt-modal")!.updateComplete;
  return q;
}
function back(form: TillInvoiceDetailsScreen) {
  invoiceBack(form).click();
}
function unload() {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}
for (const action of ["Escape"]) {
  it(`recipient ${action} keeps the edited value and focus, then discards once`, async () => {
    const { app, form } = await mount();
    const input = await fill(form, "legalName", "Ana Garcia");
    await userEvent.keyboard("{Escape}");
    const q = await question(app);
    expect(q.open).toBe(true);
    expect(app.closes).toBe(0);
    expect(app.submitted).toEqual([]);
    q.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
    await expect.poll(() => q.open).toBe(false);
    expect(input.value).toBe("Ana Garcia");
    if (action === "Escape")
      expect(
        input.getRootNode() instanceof ShadowRoot &&
          (input.getRootNode() as ShadowRoot).activeElement,
      ).toBe(input);
    await userEvent.keyboard("{Escape}");
    await question(app);
    q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
    await expect.poll(() => app.closes).toBe(1);
    expect(form.shadowRoot!.querySelector("wt-dialog")!.open).toBe(false);
    expect(input.value).toBe("");
    expect(app.submitted).toEqual([]);
    expect(unload()).toBe(false);
  });
}
it("Back with a change asks the unsaved-changes question, keeps the edit, then discards once", async () => {
  const { app, form } = await mount();
  const input = await fill(form, "legalName", "Ana Garcia");
  back(form);
  const q = await question(app);
  await expect.poll(() => q.open).toBe(true);
  expect(app.closes).toBe(0);
  q.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
  await expect.poll(() => q.open).toBe(false);
  expect(input.value).toBe("Ana Garcia");
  back(form);
  await expect.poll(() => q.open).toBe(true);
  q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
  await expect.poll(() => app.closes).toBe(1);
  expect(form.shadowRoot!.querySelector("wt-dialog")!.open).toBe(false);
});
for (const name of ["taxId", "legalName", "address", "postalCode", "locality", "province"]) {
  it(`recipient ${name} retains invalid input and clears its warning on a normalized revert`, async () => {
    const { app, form } = await mount();
    await fill(form, name, "invalid");
    expect(unload()).toBe(true);
    await fill(form, name, "  ");
    expect(unload()).toBe(false);
    back(form);
    await expect.poll(() => app.closes).toBe(1);
    expect((await question(app)).open).toBe(false);
  });
}
it("a refusal rerender retains the recipient draft and pending decision", async () => {
  const { app, form } = await mount();
  const input = await fill(form, "taxId", "12345678A");
  await userEvent.keyboard("{Escape}");
  const q = await question(app);
  expect(q.open).toBe(true);
  form.refusal = "Check customer details";
  form.refusalField = "taxId";
  await form.updateComplete;
  expect(q.open).toBe(true);
  q.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
  await expect.poll(() => q.open).toBe(false);
  expect(input.value).toBe("12345678A");
  expect(unload()).toBe(true);
});
it("departed recipient controls cannot emit a submission or cancellation", async () => {
  const { app, form } = await mount();
  await fill(form, "legalName", "Ana");
  const oldBack = invoiceBack(form);
  form.remove();
  oldBack.click();
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  expect(app.closes).toBe(0);
  expect(unload()).toBe(false);
});

async function valid(form: TillInvoiceDetailsScreen) {
  for (const [name, value] of [
    ["taxId", "12345678Z"],
    ["legalName", "Ana Garcia"],
    ["address", "1 Main Street"],
    ["postalCode", "28013"],
    ["locality", "Madrid"],
    ["province", "Madrid"],
  ])
    await fill(form, name!, value!);
}
function submit(form: TillInvoiceDetailsScreen) {
  form.shadowRoot!.querySelector<HTMLElement>("[data-invoice-save]")!.click();
}
function completion(form: TillInvoiceDetailsScreen) {
  return form.writeCompletion();
}

it("a successful recipient choice commits normalized submitted fields and invalidates a pending Escape", async () => {
  const { app, form } = await mount();
  await valid(form);
  submit(form);
  expect(app.submitted).toEqual([
    {
      invoiceType: "F1",
      recipient: {
        taxId: "12345678Z",
        legalName: "Ana Garcia",
        address: "1 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
    },
  ]);
  const accepted = completion(form);
  await userEvent.keyboard("{Escape}");
  const q = await question(app);
  expect(q.open).toBe(true);
  expect(accepted()).toBe(true);
  await expect.poll(() => q.open).toBe(false);
  expect(unload()).toBe(false);
  expect(app.closes).toBe(0);
  expect(form.shadowRoot!.querySelector("wt-dialog")!.open).toBe(false);
});
it("an accepted recipient save commits only submitted fields; newer edits survive and revert canonically", async () => {
  const { app, form } = await mount();
  await valid(form);
  submit(form);
  const accepted = completion(form);
  const input = await fill(form, "legalName", "Newer name");
  expect(accepted()).toBe(false);
  expect(input.value).toBe("Newer name");
  expect(form.shadowRoot!.querySelector("wt-dialog")!.open).toBe(true);
  await fill(form, "taxId", " 12345678z ");
  await fill(form, "legalName", " Ana Garcia ");
  expect(unload()).toBe(false);
  back(form);
  await expect.poll(() => app.closes).toBe(1);
  expect((await question(app)).open).toBe(false);
});
it("a screen closed by its accepted save reports no cancel once its close lands", async () => {
  const { app, form } = await mount();
  await valid(form);
  submit(form);
  const closed = new Promise<void>((resolve) =>
    form.shadowRoot!.querySelector("wt-dialog")!.addEventListener("wt-close", () => resolve(), {
      once: true,
    }),
  );
  expect(completion(form)()).toBe(true);
  await closed;
  expect(app.closes).toBe(0);
});
async function offeringSimplified() {
  const { app, form } = await mount();
  form.offerSimplified = true;
  await form.updateComplete;
  return { app, form };
}
function chooseSimplified(form: TillInvoiceDetailsScreen) {
  form.shadowRoot!.querySelector<HTMLElement>("[data-invoice-simplified]")!.click();
}
it("an accepted Receipt instead closes without asking, even after an earlier full-invoice save and newer edits", async () => {
  const { app, form } = await offeringSimplified();
  await valid(form);
  submit(form);
  await fill(form, "legalName", "Newer name");
  let accepted!: () => boolean;
  form.addEventListener("invoice-recipient-simplified", () => (accepted = completion(form)));
  chooseSimplified(form);
  await fill(form, "legalName", "Newest name");
  expect(accepted()).toBe(true);
  await form.updateComplete;
  expect(form.shadowRoot!.querySelector("wt-dialog")!.open).toBe(false);
  expect((await question(app)).open).toBe(false);
  expect(unload()).toBe(false);
});
it("a departed form's Receipt instead sends nothing", async () => {
  const { form } = await offeringSimplified();
  let sent = 0;
  form.addEventListener("invoice-recipient-simplified", () => sent++);
  const oldSimplified = form.shadowRoot!.querySelector<HTMLElement>("[data-invoice-simplified]")!;
  form.remove();
  oldSimplified.click();
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  expect(sent).toBe(0);
});
it("a refused recipient choice remains dirty without a second submission on Keep", async () => {
  const { app, form } = await mount();
  await valid(form);
  submit(form);
  form.refusal = "Save refused";
  await form.updateComplete;
  await userEvent.keyboard("{Escape}");
  const q = await question(app);
  expect(q.open).toBe(true);
  q.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
  await expect.poll(() => q.open).toBe(false);
  expect(app.submitted).toHaveLength(1);
  expect(unload()).toBe(true);
});
it("reconnecting a retained recipient keeps its opening baseline and invalidates old completion", async () => {
  const { app, form } = await mount();
  await valid(form);
  submit(form);
  const accepted = completion(form);
  form.remove();
  expect(unload()).toBe(false);
  app.shadowRoot!.appendChild(form);
  await form.updateComplete;
  expect(unload()).toBe(true);
  expect(accepted()).toBe(false);
  await userEvent.keyboard("{Escape}");
  expect((await question(app)).open).toBe(true);
});
it("detached Save and Enter controls cannot submit an otherwise valid recipient", async () => {
  const { app, form } = await mount();
  await valid(form);
  const save = form.shadowRoot!.querySelector<HTMLElement>("[data-invoice-save]")!;
  const input = form
    .shadowRoot!.querySelector("wt-input[name=legalName]")!
    .shadowRoot!.querySelector("input")!;
  form.remove();
  save.click();
  input.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }),
  );
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  expect(app.submitted).toEqual([]);
});

it("departed input events cannot change the retained recipient on reconnection", async () => {
  const { app, form } = await mount();
  const input = await fill(form, "legalName", "Opening edit");
  form.remove();
  input.value = "Departed edit";
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  app.shadowRoot!.appendChild(form);
  await form.updateComplete;
  expect(
    form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=legalName]")!
      .value,
  ).toBe("Opening edit");
  expect(unload()).toBe(true);
});

it("a recipient left detached for a moment still asks before discarding once reattached", async () => {
  const { app, form } = await mount();
  await fill(form, "legalName", "Opening edit");
  form.remove();
  await form.updateComplete;
  app.shadowRoot!.appendChild(form);
  await form.updateComplete;
  expect(unload()).toBe(true);
  await userEvent.keyboard("{Escape}");
  expect((await question(app)).open).toBe(true);
});

class DeliveryLeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  saved?: InvoiceRecipientDetail["delivery"];
  options: InvoiceDeliveryOptions = {
    printers: [{ id: "pp-office", name: "Office HP", kind: "a4", own: "invoice" }],
    emailAvailable: false,
    emailNeedsReceiptContact: false,
  };
  closes = 0;
  submitted: InvoiceRecipientDetail[] = [];
  override render() {
    return html`<till-invoice-details-screen
        .backLabel=${"Counter"}
        .deliveryOptions=${this.options}
        .savedDelivery=${this.saved}
        @invoice-recipient-cancel=${() => this.closes++}
        @invoice-recipient-confirm=${(event: CustomEvent<InvoiceRecipientDetail>) => this.submitted.push(event.detail)}
      ></till-invoice-details-screen
      >${this.leave.render({ heading: t("unsaved.heading"), message: t("unsaved.message"), keepLabel: t("unsaved.keep"), discardLabel: t("unsaved.discard") })}`;
  }
}
customElements.define("recipient-delivery-leave-test-app", DeliveryLeaveApp);

async function mountDelivery(props: Partial<DeliveryLeaveApp> = {}) {
  const { el: app } = await mountWidget<DeliveryLeaveApp>(
    "recipient-delivery-leave-test-app",
    props,
  );
  const form = app.shadowRoot!.querySelector("till-invoice-details-screen")!;
  await form.updateComplete;
  await form.shadowRoot!.querySelector("wt-dialog")!.updateComplete;
  return { app, form };
}

it("a changed delivery choice asks before discarding, Keep keeps it, and returning to the A4 default is clean", async () => {
  const { app, form } = await mountDelivery();
  expect(invoiceDeliveryShown(form)).toBe("a4");
  expect(unload()).toBe(false);
  await chooseInvoiceDelivery(form, "receipt");
  expect(unload()).toBe(true);
  await userEvent.keyboard("{Escape}");
  const q = await question(app);
  expect(q.open).toBe(true);
  q.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
  await expect.poll(() => q.open).toBe(false);
  expect(invoiceDeliveryShown(form)).toBe("receipt");
  expect(app.closes).toBe(0);
  await chooseInvoiceDelivery(form, "a4");
  expect(unload()).toBe(false);
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => app.closes).toBe(1);
});

it("discarding a changed delivery choice closes without sending it", async () => {
  const { app, form } = await mountDelivery();
  await chooseInvoiceDelivery(form, "receipt");
  back(form);
  const q = await question(app);
  q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
  await expect.poll(() => app.closes).toBe(1);
  expect(app.submitted).toEqual([]);
  expect(unload()).toBe(false);
});

it("a refused A4 choice stays dirty and keeps A4 chosen for the retry", async () => {
  const { app, form } = await mountDelivery();
  await valid(form);
  await chooseInvoiceDelivery(form, "a4");
  submit(form);
  form.refusal = "That invoice printer is unavailable";
  await form.updateComplete;
  expect(unload()).toBe(true);
  expect(invoiceDeliveryShown(form)).toBe("a4");
  submit(form);
  expect(app.submitted.map((detail) => detail.delivery)).toEqual([
    { medium: "a4", pagePrinterId: "pp-office" },
    { medium: "a4", pagePrinterId: "pp-office" },
  ]);
});

it("a saved choice the field does not offer opens clean, and choosing it again after a change is clean", async () => {
  const { form } = await mountDelivery({
    saved: { medium: "email", recipient: "ana@example.com" },
  });
  expect(invoiceDeliveryShown(form)).toBe("saved");
  expect(unload()).toBe(false);
  await chooseInvoiceDelivery(form, "receipt");
  expect(unload()).toBe(true);
  await chooseInvoiceDelivery(form, "saved");
  expect(unload()).toBe(false);
});

it("a saved A4 opened on the current printer instead counts as a change: Escape asks first", async () => {
  const { app, form } = await mountDelivery({
    saved: { medium: "a4", pagePrinterId: "pp-retired" },
  });
  expect(invoiceDeliveryShown(form)).toBe("a4");
  expect(unload()).toBe(true);
  await userEvent.keyboard("{Escape}");
  expect((await question(app)).open).toBe(true);
  expect(app.closes).toBe(0);
});

const emailOptions: InvoiceDeliveryOptions = {
  printers: [{ id: "pp-office", name: "Office HP", kind: "a4", own: "invoice" }],
  emailAvailable: true,
  emailNeedsReceiptContact: false,
};

it("a typed email address asks before discarding, and stops counting once another delivery is chosen", async () => {
  const { app, form } = await mountDelivery({ options: emailOptions });
  expect(unload()).toBe(false);
  await chooseInvoiceDelivery(form, "email");
  await fill(form, "email", "ana@example.com");
  expect(unload()).toBe(true);
  await chooseInvoiceDelivery(form, "a4");
  expect(unload()).toBe(false);
  await chooseInvoiceDelivery(form, "email");
  expect(unload()).toBe(true);
  await userEvent.keyboard("{Escape}");
  const q = await question(app);
  expect(q.open).toBe(true);
  q.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
  await expect.poll(() => q.open).toBe(false);
  expect(
    form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=email]")!
      .value,
  ).toBe("ana@example.com");
  expect(app.closes).toBe(0);
});

it("a saved email opens clean on Email, and a changed address asks before discarding", async () => {
  const { app, form } = await mountDelivery({
    options: emailOptions,
    saved: { medium: "email", recipient: "ana@example.com" },
  });
  expect(invoiceDeliveryShown(form)).toBe("email");
  expect(unload()).toBe(false);
  await fill(form, "email", "ana@example.org");
  expect(unload()).toBe(true);
  await fill(form, "email", " ana@example.com ");
  expect(unload()).toBe(false);
  await fill(form, "email", "ana@example.org");
  back(form);
  const q = await question(app);
  q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
  await expect.poll(() => app.closes).toBe(1);
  expect(app.submitted).toEqual([]);
});

for (const [field, value] of [
  ["countryCode", "FR"],
  ["identifierType", "passport"],
]) {
  it(`recipient ${field} alone asks before discarding and restores the starting choice`, async () => {
    const { app, form } = await mount();
    form
      .shadowRoot!.querySelector(`[name=${field}]`)!
      .dispatchEvent(
        new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
      );
    await form.updateComplete;
    expect(unload()).toBe(true);
    await userEvent.keyboard("{Escape}");
    const q = await question(app);
    expect(q.open).toBe(true);
    q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
    await expect.poll(() => app.closes).toBe(1);
    expect(
      form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(`[name=${field}]`)!
        .value,
    ).toBe(field === "countryCode" ? "ES" : "tax-number");
    expect(unload()).toBe(false);
  });
}

const MADRID: AddressLookupResult = {
  lines: ["Calle Mayor 1"],
  locality: "Madrid",
  administrativeAreaCode: "28",
  postalCode: "28013",
  countryCode: "ES",
};
const addressProvider: AddressLookupProvider = {
  suggest: async () => [{ id: "s1", label: "Calle Mayor 1", secondaryLabel: "28013 Madrid" }],
  resolve: async () => MADRID,
};
function addressFields(form: TillInvoiceDetailsScreen) {
  return ["address", "postalCode", "locality", "province"].map(
    (name) =>
      form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
        `:is(wt-input,wt-address-lookup)[name=${name}]`,
      )!.value,
  );
}

it("a chosen address asks before discarding, Keep keeps what it filled and Discard restores the starting fields", async () => {
  const { app, form } = await mount();
  form.addressProvider = addressProvider;
  await form.updateComplete;
  expect(unload()).toBe(false);
  form.shadowRoot!.querySelector("wt-address-lookup")!.dispatchEvent(
    new CustomEvent("wt-address-chosen", {
      detail: { address: MADRID },
      bubbles: true,
      composed: true,
    }),
  );
  await form.updateComplete;
  expect(unload()).toBe(true);
  await userEvent.keyboard("{Escape}");
  const q = await question(app);
  expect(q.open).toBe(true);
  expect(app.closes).toBe(0);
  q.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
  await expect.poll(() => q.open).toBe(false);
  expect(addressFields(form)).toEqual(["Calle Mayor 1", "28013", "Madrid", "Madrid"]);
  await userEvent.keyboard("{Escape}");
  await question(app);
  q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
  await expect.poll(() => app.closes).toBe(1);
  expect(form.shadowRoot!.querySelector("wt-dialog")!.open).toBe(false);
  await form.updateComplete;
  expect(addressFields(form)).toEqual(["", "", "", ""]);
  expect(app.submitted).toEqual([]);
  expect(unload()).toBe(false);
});
