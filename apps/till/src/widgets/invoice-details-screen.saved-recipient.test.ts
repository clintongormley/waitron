import { afterEach, beforeEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { LitElement, html } from "lit";
import { LeaveController } from "@waitron/ui";
import { cleanupWidgets, mountWidget, panelBackButton } from "./test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import "./invoice-details-screen.js";
import type { InvoiceDeliveryOptions } from "../api/invoice-delivery-api.js";
import type { RememberedAddress } from "@waitron/ui/src/components/wt-invoice-recipient-fields.js";
import type { InvoiceRecipientDetail, TillInvoiceDetailsScreen } from "./invoice-details-screen.js";

const passport: InvoiceRecipientDetail["recipient"] = {
  taxId: "X1234567",
  identifierType: "passport",
  identifierCountryCode: "FR",
  legalName: "Ana Garcia",
  address: "Calle Mayor 1, 2º B, 28013 Madrid, Madrid",
  countryCode: "ES",
};
const a4 = { medium: "a4", pagePrinterId: "pp-office" } as const;

class SavedRecipientApp extends LitElement {
  readonly leave = new LeaveController(this);
  recipient?: InvoiceRecipientDetail["recipient"] | null = passport;
  saved?: InvoiceRecipientDetail["delivery"] = a4;
  staged = false;
  remembered?: RememberedAddress;
  confirmed: (RememberedAddress | undefined)[] = [];
  options: InvoiceDeliveryOptions = {
    printers: [{ id: "pp-office", name: "Office HP", kind: "a4", own: "invoice" }],
    emailAvailable: false,
    emailNeedsReceiptContact: false,
  };
  closes = 0;
  submitted: InvoiceRecipientDetail[] = [];
  override render() {
    return html`<till-invoice-details-screen
        .backLabel=${"Table 4"}
        .deliveryOptions=${this.options}
        .savedDelivery=${this.saved}
        .staged=${this.staged}
        .savedRecipient=${this.recipient}
        .rememberedAddress=${this.remembered}
        @invoice-recipient-cancel=${() => this.closes++}
        @invoice-recipient-confirm=${(event: CustomEvent<InvoiceRecipientDetail>) => {
          this.submitted.push(event.detail);
          this.confirmed.push((event.currentTarget as TillInvoiceDetailsScreen).confirmedAddress);
        }}
      ></till-invoice-details-screen
      >${this.leave.render({ heading: t("unsaved.heading"), message: t("unsaved.message"), keepLabel: t("unsaved.keep"), discardLabel: t("unsaved.discard") })}`;
  }
}
customElements.define("recipient-saved-test-app", SavedRecipientApp);
beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);

async function mount(props: Partial<SavedRecipientApp> = {}) {
  const { el: app } = await mountWidget<SavedRecipientApp>("recipient-saved-test-app", props);
  const form = app.shadowRoot!.querySelector("till-invoice-details-screen")!;
  await form.updateComplete;
  await form.shadowRoot!.querySelector("wt-dialog")!.updateComplete;
  return { app, form };
}
function control(form: TillInvoiceDetailsScreen, name: string) {
  return form.shadowRoot!.querySelector<
    HTMLElementTagNameMap["wt-input"] | HTMLElementTagNameMap["wt-combobox"]
  >(`[name=${name}]`)!;
}
function values(form: TillInvoiceDetailsScreen) {
  return Object.fromEntries(
    [
      "identifierType",
      "identifierCountryCode",
      "taxId",
      "legalName",
      "address",
      "postalCode",
      "locality",
      "province",
      "countryCode",
      "printer",
    ].map((name) => [name, control(form, name)?.value]),
  );
}
function saveButton(form: TillInvoiceDetailsScreen) {
  return form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-invoice-save]")!;
}
async function saveState(form: TillInvoiceDetailsScreen) {
  await form.updateComplete;
  const save = saveButton(form);
  await save.updateComplete;
  return { variant: save.variant, disabled: save.disabled };
}
async function fill(form: TillInvoiceDetailsScreen, name: string, value: string) {
  const field = control(form, name) as HTMLElementTagNameMap["wt-input"];
  await field.updateComplete;
  const input = field.shadowRoot!.querySelector<HTMLInputElement>("input")!;
  await userEvent.fill(page.elementLocator(input), value);
  await form.updateComplete;
}
function unload() {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

it("opens with every field of the saved recipient and its delivery filled in", async () => {
  const { form } = await mount();
  expect(values(form)).toEqual({
    identifierType: "passport",
    identifierCountryCode: "FR",
    taxId: "X1234567",
    legalName: "Ana Garcia",
    address: "Calle Mayor 1, 2º B",
    postalCode: "28013",
    locality: "Madrid",
    province: "Madrid",
    countryCode: "ES",
    printer: "a4",
  });
});

it("reads a saved recipient without an identifier type as a tax number", async () => {
  const { form } = await mount({
    recipient: {
      taxId: "B12345674",
      legalName: "Acme SL",
      address: "Calle Mayor 1, 28013 Madrid, Madrid",
      countryCode: "ES",
    },
  });
  expect(values(form)).toMatchObject({
    identifierType: "tax-number",
    taxId: "B12345674",
    legalName: "Acme SL",
    address: "Calle Mayor 1",
  });
});

const savedFields = {
  identifierType: "passport",
  identifierCountryCode: "FR",
  taxId: "X1234567",
  legalName: "Ana Garcia",
  address: "Calle Mayor 1, 2º B",
  postalCode: "28013",
  locality: "Madrid",
  province: "Madrid",
  countryCode: "ES",
};

it("opens a staged invoice with a saved recipient and no saved delivery on receipt paper, quiet", async () => {
  const { form } = await mount({ staged: true, saved: undefined });
  expect(values(form)).toEqual({ ...savedFields, printer: "receipt" });
  expect(await saveState(form)).toEqual({ variant: "secondary", disabled: true });
});

it("opens an unstaged invoice with a saved recipient and no saved delivery on A4, quiet", async () => {
  const { form } = await mount({ staged: false, saved: undefined });
  expect(values(form)).toEqual({ ...savedFields, printer: "a4" });
  expect(await saveState(form)).toEqual({ variant: "secondary", disabled: true });
});

it("keeps Use full invoice quiet and disabled until a field changes", async () => {
  const { form } = await mount();
  expect(await saveState(form)).toEqual({ variant: "secondary", disabled: true });
  await fill(form, "legalName", "Ana Garcia Lopez");
  expect(await saveState(form)).toEqual({ variant: "primary", disabled: false });
});

it("sends the edited recipient, with the rest of the saved one unchanged, on Use full invoice", async () => {
  const { app, form } = await mount();
  await fill(form, "legalName", "Ana Garcia Lopez");
  saveButton(form).click();
  await form.updateComplete;
  expect(app.submitted).toEqual([
    {
      invoiceType: "F1",
      recipient: { ...passport, legalName: "Ana Garcia Lopez" },
      delivery: a4,
    },
  ]);
});

it("closes on Back without asking about unsaved changes when nothing changed", async () => {
  const { app, form } = await mount();
  expect(unload()).toBe(false);
  panelBackButton(form.shadowRoot!.querySelector<HTMLElement>("wt-top-bar")!).click();
  await expect.poll(() => app.closes).toBe(1);
  expect(app.submitted).toEqual([]);
  await app.updateComplete;
  expect(app.shadowRoot!.querySelector("wt-unsaved-changes")?.open ?? false).toBe(false);
});

it("opens blank without a saved recipient", async () => {
  const { form } = await mount({ recipient: null, saved: undefined });
  expect(values(form)).toMatchObject({ taxId: "", legalName: "", address: "", countryCode: "ES" });
});

const french: InvoiceRecipientDetail["recipient"] = {
  taxId: "FR40303265045",
  identifierType: "vat-number",
  identifierCountryCode: "FR",
  legalName: "Port SARL",
  address: "2 Rue du Port, Bâtiment B, Paris",
  countryCode: "FR",
};
const frenchFields = {
  streetAddress: "2 Rue du Port, Bâtiment B",
  postalCode: "",
  locality: "Paris",
  province: "",
};

it("fills the address with the remembered fields that composed the saved address", async () => {
  const { form } = await mount({
    recipient: french,
    remembered: { address: french.address, fields: frenchFields },
  });
  expect(values(form)).toMatchObject({
    address: "2 Rue du Port, Bâtiment B",
    postalCode: "",
    locality: "Paris",
    province: "",
  });
});

it("splits the saved address when the remembered fields composed a different one", async () => {
  const { form } = await mount({
    recipient: french,
    remembered: { address: "2 Rue du Port, Paris", fields: frenchFields },
  });
  expect(values(form)).toMatchObject({
    address: "2 Rue du Port",
    locality: "Bâtiment B",
    province: "Paris",
  });
});

it("reports the address fields it confirmed with the address they sent", async () => {
  const { app, form } = await mount({ recipient: null, saved: undefined });
  await fill(form, "taxId", "12345678Z");
  await fill(form, "legalName", "Ana Garcia");
  await fill(form, "address", "Calle Mayor 1, 2º B");
  await fill(form, "postalCode", "28013");
  await fill(form, "locality", "Madrid");
  await fill(form, "province", "Madrid");
  saveButton(form).click();
  await form.updateComplete;
  expect(app.submitted[0]!.recipient.address).toBe("Calle Mayor 1, 2º B, 28013 Madrid, Madrid");
  expect(app.confirmed).toEqual([
    {
      address: "Calle Mayor 1, 2º B, 28013 Madrid, Madrid",
      fields: {
        streetAddress: "Calle Mayor 1, 2º B",
        postalCode: "28013",
        locality: "Madrid",
        province: "Madrid",
      },
    },
  ]);
});

it("sends a saved address with a postcode of repeated spaces unchanged when only the name changes", async () => {
  const recipient = {
    ...passport,
    address: "10 Downing Street, SW1A   2AA London",
    countryCode: "GB",
  };
  const { app, form } = await mount({ recipient });
  await fill(form, "legalName", "Ana Garcia Lopez");
  saveButton(form).click();
  await form.updateComplete;
  expect(app.submitted[0]!.recipient).toEqual({ ...recipient, legalName: "Ana Garcia Lopez" });
});

it("sends a saved Spanish address with a space before a comma in its street unchanged when only the name changes", async () => {
  const recipient = { ...passport, address: "Calle Mayor 1 , 2º B, 28013 Madrid, Madrid" };
  const { app, form } = await mount({ recipient });
  await fill(form, "legalName", "Ana Garcia Lopez");
  saveButton(form).click();
  await form.updateComplete;
  expect(app.submitted[0]!.recipient).toEqual({ ...recipient, legalName: "Ana Garcia Lopez" });
});

it("composes the address again once an address field changes", async () => {
  const recipient = {
    ...passport,
    address: "10 Downing Street, SW1A   2AA London",
    countryCode: "GB",
  };
  const { app, form } = await mount({ recipient });
  await fill(form, "address", "11 Downing Street");
  saveButton(form).click();
  await form.updateComplete;
  expect(app.submitted[0]!.recipient.address).toBe("11 Downing Street, SW1A   2AA London");
});
