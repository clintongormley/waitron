import { getCountryPack } from "@waitron/country-packs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import {
  chooseInvoiceDelivery,
  invoiceDeliveryShown,
  invoiceMessage,
} from "../../test/invoice-screen.js";
import "./invoice-details-screen.js";
import type { InvoiceRecipientDetail, TillInvoiceDetailsScreen } from "./invoice-details-screen.js";

beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);

async function mountDialog() {
  const { el } = await mountWidget<TillInvoiceDetailsScreen>("till-invoice-details-screen", {});
  return el;
}

async function fill(el: TillInvoiceDetailsScreen, name: string, value: string) {
  const field = el.shadowRoot!.querySelector<HTMLElement>(
    `:is(wt-input,wt-address-lookup)[name=${name}]`,
  )!;
  const input = field.shadowRoot!.querySelector<HTMLInputElement>("input")!;
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await el.updateComplete;
}

describe("the full invoice's recipient fields, checked on Use full invoice", () => {
  it("identifies a missing province before sending a full invoice recipient", async () => {
    const el = await mountDialog();
    const saved: InvoiceRecipientDetail[] = [];
    el.addEventListener("invoice-recipient-confirm", (event) =>
      saved.push((event as CustomEvent<InvoiceRecipientDetail>).detail),
    );

    await fill(el, "taxId", "12345678Z");
    await fill(el, "legalName", "Ana García");
    await fill(el, "address", "1 Main Street");
    await fill(el, "postalCode", "28013");
    await fill(el, "locality", "Madrid");
    el.shadowRoot!.querySelector<HTMLElement>("[data-invoice-save]")!.click();
    await el.updateComplete;

    expect(saved).toEqual([]);
    expect(
      el.shadowRoot!.querySelector<HTMLElement & { error: string }>("wt-input[name=province]")!
        .error,
    ).not.toBe("");
    expect(invoiceMessage(el)).toBe(t("form.fix_fields"));

    await fill(el, "province", "Madrid");
    el.shadowRoot!.querySelector<HTMLElement>("[data-invoice-save]")!.click();
    expect(saved[0]?.recipient.address).toBe("1 Main Street, 28013 Madrid, Madrid");
  });

  it("marks an invalid Spanish tax ID and missing customer details, then saves corrected details", async () => {
    const el = await mountDialog();
    const saved: InvoiceRecipientDetail[] = [];
    el.addEventListener("invoice-recipient-confirm", (event) =>
      saved.push((event as CustomEvent<InvoiceRecipientDetail>).detail),
    );

    await fill(el, "taxId", "12345678A");
    el.shadowRoot!.querySelector<HTMLElement>("[data-invoice-save]")!.click();
    await el.updateComplete;

    expect(saved).toEqual([]);
    expect(
      el.shadowRoot!.querySelector<HTMLElement & { error: string }>("wt-input[name=taxId]")!.error,
    ).not.toBe("");
    expect(
      el.shadowRoot!.querySelector<HTMLElement & { error: string }>("wt-input[name=legalName]")!
        .error,
    ).not.toBe("");
    expect(
      el.shadowRoot!.querySelector<HTMLElement & { error: string }>(
        "wt-address-lookup[name=address]",
      )!.error,
    ).not.toBe("");
    expect(invoiceMessage(el)).toBe(t("form.fix_fields"));
    expect(
      el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>("[data-invoice-save]")!
        .disabled,
    ).toBe(true);

    await fill(el, "taxId", " 12345678z ");
    await fill(el, "legalName", "  Ana García ");
    await fill(el, "address", "  1 Main Street ");
    await fill(el, "postalCode", " 28013 ");
    await fill(el, "locality", " Madrid ");
    await fill(el, "province", " Madrid ");

    expect(invoiceMessage(el)).toBe("");
    el.shadowRoot!.querySelector<HTMLElement>("[data-invoice-save]")!.click();
    expect(saved).toEqual([
      {
        invoiceType: "F1",
        recipient: {
          taxId: "12345678Z",
          legalName: "Ana García",
          address: "1 Main Street, 28013 Madrid, Madrid",
          countryCode: "ES",
        },
      },
    ]);
  });
});

const officePrinter = { id: "pp-office", name: "Office HP" };

async function mountWithPrinter(props: Partial<TillInvoiceDetailsScreen> = {}) {
  const { el } = await mountWidget<TillInvoiceDetailsScreen>("till-invoice-details-screen", {
    deliveryOptions: {
      invoicePrinter: officePrinter,
      emailAvailable: false,
      emailNeedsReceiptContact: false,
    },
    ...props,
  });
  return el;
}

function printerField(el: TillInvoiceDetailsScreen) {
  return el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
    "wt-combobox[name=printer]",
  );
}

function sendSwitch(el: TillInvoiceDetailsScreen) {
  return el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-segmented-control"]>(
    "wt-segmented-control[name=delivery]",
  );
}

async function fillValid(el: TillInvoiceDetailsScreen) {
  for (const [name, value] of [
    ["taxId", "12345678Z"],
    ["legalName", "Ana García"],
    ["address", "1 Main Street"],
    ["postalCode", "28013"],
    ["locality", "Madrid"],
    ["province", "Madrid"],
  ] as const)
    await fill(el, name, value);
}

function confirmations(el: TillInvoiceDetailsScreen) {
  const sent: InvoiceRecipientDetail[] = [];
  el.addEventListener("invoice-recipient-confirm", (event) =>
    sent.push((event as CustomEvent<InvoiceRecipientDetail>).detail),
  );
  return sent;
}

const anaGarcia = {
  taxId: "12345678Z",
  legalName: "Ana García",
  address: "1 Main Street, 28013 Madrid, Madrid",
  countryCode: "ES",
} as const;

describe("till-invoice-details-screen delivery choice", () => {
  it("offers no delivery choice and sends none when the device has no A4 invoice printer", async () => {
    const el = await mountDialog();
    const sent = confirmations(el);
    expect(el.shadowRoot!.querySelector("[data-send-heading]")).toBeNull();
    expect(printerField(el)).toBeNull();
    expect(sendSwitch(el)).toBeNull();
    await fillValid(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-invoice-save]")!.click();
    expect(sent).toEqual([{ invoiceType: "F1", recipient: anaGarcia }]);
  });

  it.each([
    ["en", "Receipt printer", "Office HP (A4)", "Printer", "Send the invoice"],
    ["es-ES", "Impresora de tickets", "Office HP (A4)", "Impresora", "Enviar la factura"],
  ])(
    "offers both printers with A4 selected under Send the invoice in %s",
    async (locale, receipt, a4, label, heading) => {
      setLocale(locale);
      const el = await mountWithPrinter();
      expect(el.shadowRoot!.querySelector("[data-send-heading]")!.textContent!.trim()).toBe(
        heading,
      );
      expect(sendSwitch(el)).toBeNull();
      const field = printerField(el)!;
      expect(field.label).toBe(label);
      expect(field.options.map((option) => [option.value, option.label])).toEqual([
        ["a4", a4],
        ["receipt", receipt],
      ]);
      expect(field.value).toBe("a4");
    },
  );

  it("sends A4 on the invoice printer by default and lets staff choose Receipt printer", async () => {
    const el = await mountWithPrinter();
    const sent = confirmations(el);
    await fillValid(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-invoice-save]")!.click();
    await chooseInvoiceDelivery(el, "receipt");
    el.shadowRoot!.querySelector<HTMLElement>("[data-invoice-save]")!.click();
    expect(sent).toEqual([
      {
        invoiceType: "F1",
        recipient: anaGarcia,
        delivery: { medium: "a4", pagePrinterId: "pp-office" },
      },
      { invoiceType: "F1", recipient: anaGarcia, delivery: { medium: "receipt" } },
    ]);
  });

  it("reopens on a saved A4 choice for the current invoice printer, with Save quiet", async () => {
    const el = await mountWithPrinter({
      savedDelivery: { medium: "a4", pagePrinterId: "pp-office" },
    });
    expect(invoiceDeliveryShown(el)).toBe("a4");
    const save =
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-invoice-save]")!;
    await save.updateComplete;
    expect(save.disabled).toBe(true);
  });

  it("opens a saved A4 for another printer on the current invoice printer, with Use full invoice active", async () => {
    const el = await mountWithPrinter({
      savedDelivery: { medium: "a4", pagePrinterId: "pp-retired" },
    });
    const sent = confirmations(el);
    expect(printerField(el)!.options.map((option) => option.value)).toEqual(["a4", "receipt"]);
    expect(invoiceDeliveryShown(el)).toBe("a4");
    const save =
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-invoice-save]")!;
    await save.updateComplete;
    expect([save.variant, save.disabled]).toEqual(["primary", false]);
    await fillValid(el);
    save.click();
    expect(sent[0]!.delivery).toEqual({ medium: "a4", pagePrinterId: "pp-office" });
  });

  it("opens a saved A4 on the receipt printer when the read found no invoice printer, with Use full invoice active", async () => {
    const { el } = await mountWidget<TillInvoiceDetailsScreen>("till-invoice-details-screen", {
      deliveryOptions: {
        invoicePrinter: null,
        emailAvailable: false,
        emailNeedsReceiptContact: false,
      },
      savedDelivery: { medium: "a4", pagePrinterId: "pp-retired" },
    });
    const sent = confirmations(el);
    expect(printerField(el)!.options.map((option) => [option.value, option.label])).toEqual([
      ["receipt", "Receipt printer"],
    ]);
    expect(invoiceDeliveryShown(el)).toBe("receipt");
    const save =
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-invoice-save]")!;
    await save.updateComplete;
    expect([save.variant, save.disabled]).toEqual(["primary", false]);
    await fillValid(el);
    save.click();
    expect(sent[0]!.delivery).toEqual({ medium: "receipt" });
  });

  it("keeps the A4 choice after a refused request, shows the refusal at the bottom and sends it again", async () => {
    const el = await mountWithPrinter();
    const sent = confirmations(el);
    await fillValid(el);
    await chooseInvoiceDelivery(el, "a4");
    el.shadowRoot!.querySelector<HTMLElement>("[data-invoice-save]")!.click();
    el.refusal = codeMessage("invoice_delivery.printer_invalid");
    el.refusalField = "";
    await el.updateComplete;

    expect(invoiceDeliveryShown(el)).toBe("a4");
    expect(invoiceMessage(el)).toBe(codeMessage("invoice_delivery.printer_invalid"));
    const save =
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-invoice-save]")!;
    await save.updateComplete;
    expect(save.disabled).toBe(false);
    save.click();
    expect(sent).toHaveLength(2);
    expect(sent[1]!.delivery).toEqual({ medium: "a4", pagePrinterId: "pp-office" });
  });
});

describe("till-invoice-details-screen keeps a saved delivery it does not offer", () => {
  const optionValues = (el: TillInvoiceDetailsScreen) =>
    printerField(el)!.options.map((option) => [option.value, option.label]);

  it("shows no field and sends a saved receipt printer choice back unchanged", async () => {
    const { el } = await mountWidget<TillInvoiceDetailsScreen>("till-invoice-details-screen", {
      savedDelivery: { medium: "receipt" },
    });
    const sent = confirmations(el);
    await fillValid(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-invoice-save]")!.click();
    expect(printerField(el)).toBeNull();
    expect(sent).toEqual([
      { invoiceType: "F1", recipient: anaGarcia, delivery: { medium: "receipt" } },
    ]);
  });

  it.each([
    ["en", "Saved choice: A4"],
    ["es-ES", "Opción guardada: A4"],
  ])(
    "keeps a saved A4 when no invoice printer could be read, and sends it back unchanged (%s)",
    async (locale, label) => {
      setLocale(locale);
      const { el } = await mountWidget<TillInvoiceDetailsScreen>("till-invoice-details-screen", {
        deliveryOptions: null,
        savedDelivery: { medium: "a4", pagePrinterId: "pp-office" },
      });
      const sent = confirmations(el);
      expect(optionValues(el)).toEqual([
        ["receipt", t("invoice.delivery_receipt")],
        ["saved", label],
      ]);
      expect(invoiceDeliveryShown(el)).toBe("saved");
      await fillValid(el);
      el.shadowRoot!.querySelector<HTMLElement>("[data-invoice-save]")!.click();
      expect(sent[0]!.delivery).toEqual({ medium: "a4", pagePrinterId: "pp-office" });
    },
  );

  it("keeps a saved email beside the offered choices until the delivery field changes", async () => {
    const el = await mountWithPrinter({
      savedDelivery: { medium: "email", recipient: "ana@example.com" },
    });
    const sent = confirmations(el);
    expect(optionValues(el)).toEqual([
      ["a4", "Office HP (A4)"],
      ["receipt", "Receipt printer"],
      ["saved", "Saved choice: email"],
    ]);
    expect(invoiceDeliveryShown(el)).toBe("saved");
    await fillValid(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-invoice-save]")!.click();
    await chooseInvoiceDelivery(el, "receipt");
    el.shadowRoot!.querySelector<HTMLElement>("[data-invoice-save]")!.click();
    expect(sent.map((detail) => detail.delivery)).toEqual([
      { medium: "email", recipient: "ana@example.com" },
      { medium: "receipt" },
    ]);
  });

  it("follows a re-read invoice printer, and falls back to what was saved (else the receipt printer) when the chosen one goes", async () => {
    const el = await mountWithPrinter();
    const sent = confirmations(el);
    await fillValid(el);
    await chooseInvoiceDelivery(el, "a4");
    el.deliveryOptions = {
      invoicePrinter: { id: "pp-new", name: "New HP" },
      emailAvailable: false,
      emailNeedsReceiptContact: false,
    };
    await el.updateComplete;
    expect(invoiceDeliveryShown(el)).toBe("a4");
    expect(optionValues(el)).toEqual([
      ["a4", "New HP (A4)"],
      ["receipt", "Receipt printer"],
    ]);
    el.shadowRoot!.querySelector<HTMLElement>("[data-invoice-save]")!.click();
    el.deliveryOptions = {
      invoicePrinter: null,
      emailAvailable: false,
      emailNeedsReceiptContact: false,
    };
    await el.updateComplete;
    expect(optionValues(el)).toEqual([["receipt", "Receipt printer"]]);
    expect(invoiceDeliveryShown(el)).toBe("receipt");
    el.shadowRoot!.querySelector<HTMLElement>("[data-invoice-save]")!.click();
    expect(sent.map((detail) => detail.delivery)).toEqual([
      { medium: "a4", pagePrinterId: "pp-new" },
      { medium: "receipt" },
    ]);
  });
});

describe("till-invoice-details-screen after an unknown read", () => {
  it("replaces a kept saved A4 with the current printer once a read succeeds", async () => {
    const { el } = await mountWidget<TillInvoiceDetailsScreen>("till-invoice-details-screen", {
      deliveryOptions: null,
      savedDelivery: { medium: "a4", pagePrinterId: "pp-retired" },
    });
    expect(invoiceDeliveryShown(el)).toBe("saved");
    el.deliveryOptions = {
      invoicePrinter: officePrinter,
      emailAvailable: false,
      emailNeedsReceiptContact: false,
    };
    await el.updateComplete;
    expect(printerField(el)!.options.map((option) => option.value)).toEqual(["a4", "receipt"]);
    expect(invoiceDeliveryShown(el)).toBe("a4");
  });

  it("keeps a saved email as saved when the read failed or found email unavailable", async () => {
    for (const deliveryOptions of [
      null,
      { invoicePrinter: null, emailAvailable: false, emailNeedsReceiptContact: false },
    ]) {
      const { el } = await mountWidget<TillInvoiceDetailsScreen>("till-invoice-details-screen", {
        deliveryOptions,
        savedDelivery: { medium: "email", recipient: "ana@example.com" },
      });
      expect(invoiceDeliveryShown(el)).toBe("saved");
      cleanupWidgets();
    }
  });
});

const withEmail = {
  invoicePrinter: officePrinter,
  emailAvailable: true,
  emailNeedsReceiptContact: false,
};

function emailField(el: TillInvoiceDetailsScreen) {
  return el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=email]");
}

function save(el: TillInvoiceDetailsScreen) {
  el.shadowRoot!.querySelector<HTMLElement>("[data-invoice-save]")!.click();
}

describe("till-invoice-details-screen email delivery", () => {
  it.each([
    ["en", "Email it", "Customer email"],
    ["es-ES", "Enviarla por correo", "Correo electrónico del cliente"],
  ])(
    "offers Email it when invoice email is available, and asks for the address once it is chosen (%s)",
    async (locale, option, label) => {
      setLocale(locale);
      const el = await mountWithPrinter({ deliveryOptions: withEmail });
      expect(sendSwitch(el)!.options.map((entry) => [entry.value, entry.label])).toEqual([
        ["print", t("invoice.send_print")],
        ["email", option],
      ]);
      expect(printerField(el)!.options.map((entry) => [entry.value, entry.label])).toEqual([
        ["a4", t("invoice.printer_a4").replace("{printer}", "Office HP")],
        ["receipt", t("invoice.delivery_receipt")],
      ]);
      expect(emailField(el)).toBeNull();
      await chooseInvoiceDelivery(el, "email");
      const field = emailField(el)!;
      expect([field.label, field.required, field.type, field.value]).toEqual([
        label,
        true,
        "email",
        "",
      ]);
    },
  );

  it("lets the browser offer no earlier customer's details in any customer field", async () => {
    const el = await mountWithPrinter({ deliveryOptions: withEmail });
    await chooseInvoiceDelivery(el, "email");
    const names = ["taxId", "legalName", "address", "postalCode", "locality", "province", "email"];
    const autocomplete: Record<string, string | null> = {};
    for (const name of names) {
      const field = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
        `:is(wt-input,wt-address-lookup)[name=${name}]`,
      )!;
      await field.updateComplete;
      autocomplete[name] = field.shadowRoot!.querySelector("input")!.getAttribute("autocomplete");
    }
    expect(autocomplete).toEqual(Object.fromEntries(names.map((name) => [name, "off"])));
  });

  it.each([
    [
      "en",
      "Email isn't offered: this bill's receipt has no contact email. Add one on the department's Receipts tab in Departments and zones, in the dashboard.",
    ],
    [
      "es-ES",
      "No se ofrece el correo: el ticket de esta cuenta no tiene correo de contacto. Añádelo en la pestaña Recibos del departamento en Departamentos y zonas, en el panel.",
    ],
  ])(
    "says why Email is missing when mail is set up but the receipt has no contact email, with or without an invoice printer (%s)",
    async (locale, words) => {
      setLocale(locale);
      for (const invoicePrinter of [officePrinter, null]) {
        const el = await mountWithPrinter({
          deliveryOptions: {
            invoicePrinter,
            emailAvailable: false,
            emailNeedsReceiptContact: true,
          },
        });
        const note = el.shadowRoot!.querySelector<HTMLElement>("[data-email-note]");
        expect(note?.textContent!.trim()).toBe(words);
        expect(note!.checkVisibility()).toBe(true);
        expect(sendSwitch(el)).toBeNull();
        cleanupWidgets();
      }
    },
  );

  it("adds no note about email when the receipt's contact is not what is missing", async () => {
    for (const deliveryOptions of [
      { invoicePrinter: officePrinter, emailAvailable: false, emailNeedsReceiptContact: false },
      { invoicePrinter: null, emailAvailable: false, emailNeedsReceiptContact: false },
      { invoicePrinter: null, emailAvailable: true, emailNeedsReceiptContact: false },
      null,
    ]) {
      const el = await mountWithPrinter({ deliveryOptions });
      expect(el.shadowRoot!.querySelector("[data-email-note]")).toBeNull();
      cleanupWidgets();
    }
  });

  it("offers Email without an invoice printer, and nothing but paper when email is unavailable", async () => {
    const el = await mountWithPrinter({
      deliveryOptions: {
        invoicePrinter: null,
        emailAvailable: true,
        emailNeedsReceiptContact: false,
      },
    });
    expect(sendSwitch(el)!.options.map((entry) => entry.value)).toEqual(["print", "email"]);
    expect(printerField(el)!.options.map((entry) => entry.value)).toEqual(["receipt"]);
    cleanupWidgets();
    const none = await mountWithPrinter({
      deliveryOptions: {
        invoicePrinter: null,
        emailAvailable: false,
        emailNeedsReceiptContact: false,
      },
    });
    expect(sendSwitch(none)).toBeNull();
    expect(printerField(none)).toBeNull();
  });

  it("sends the address, without the spaces typed around it, with an Email choice", async () => {
    const el = await mountWithPrinter({ deliveryOptions: withEmail });
    const sent = confirmations(el);
    await fillValid(el);
    await chooseInvoiceDelivery(el, "email");
    await fill(el, "email", "  ana@example.com ");
    save(el);
    expect(sent).toEqual([
      {
        invoiceType: "F1",
        recipient: anaGarcia,
        delivery: { medium: "email", recipient: "ana@example.com" },
      },
    ]);
  });

  it.each([
    ["en", ""],
    ["en", "ana@example"],
    ["es-ES", "ana example.com"],
  ])(
    "marks a missing or malformed address beside the field and once at the bottom (%s, %j)",
    async (locale, address) => {
      setLocale(locale);
      const el = await mountWithPrinter({ deliveryOptions: withEmail });
      const sent = confirmations(el);
      await fillValid(el);
      await chooseInvoiceDelivery(el, "email");
      if (address !== "") await fill(el, "email", address);
      save(el);
      await el.updateComplete;
      expect(sent).toEqual([]);
      expect(emailField(el)!.error).toBe(t("invoice.email_invalid"));
      expect(invoiceMessage(el)).toBe(t("form.fix_fields"));
      await fill(el, "email", "ana@example.com");
      expect(emailField(el)!.error).toBe("");
      expect(invoiceMessage(el)).toBe("");
      save(el);
      expect(sent[0]!.delivery).toEqual({ medium: "email", recipient: "ana@example.com" });
    },
  );

  it("ignores an unfinished address once another delivery is chosen", async () => {
    const el = await mountWithPrinter({ deliveryOptions: withEmail });
    const sent = confirmations(el);
    await fillValid(el);
    await chooseInvoiceDelivery(el, "email");
    await fill(el, "email", "ana@");
    await chooseInvoiceDelivery(el, "a4");
    expect(emailField(el)).toBeNull();
    save(el);
    expect(sent.map((detail) => detail.delivery)).toEqual([
      { medium: "a4", pagePrinterId: "pp-office" },
    ]);
  });

  it("opens a saved email on Email with its address, and sends it back unchanged", async () => {
    const el = await mountWithPrinter({
      deliveryOptions: withEmail,
      savedDelivery: { medium: "email", recipient: "ana@example.com" },
    });
    const sent = confirmations(el);
    expect(sendSwitch(el)!.options.map((entry) => entry.value)).toEqual(["print", "email"]);
    expect(printerField(el)).toBeNull();
    expect(invoiceDeliveryShown(el)).toBe("email");
    expect(emailField(el)!.value).toBe("ana@example.com");
    await fillValid(el);
    save(el);
    expect(sent[0]!.delivery).toEqual({ medium: "email", recipient: "ana@example.com" });
  });

  it("puts a refused address under the email field, and an unavailable email at the bottom", async () => {
    const el = await mountWithPrinter({ deliveryOptions: withEmail });
    const sent = confirmations(el);
    const edits: string[] = [];
    el.addEventListener("invoice-recipient-edit", (event) =>
      edits.push((event as CustomEvent<{ field: string }>).detail.field),
    );
    await fillValid(el);
    await chooseInvoiceDelivery(el, "email");
    await fill(el, "email", "ana@example.com");
    save(el);
    el.refusal = t("invoice.email_invalid");
    el.refusalField = "email";
    await el.updateComplete;
    expect(emailField(el)!.error).toBe(t("invoice.email_invalid"));
    expect(invoiceMessage(el)).toBe(t("form.fix_fields"));
    await fill(el, "email", "ana@example.org");
    expect(edits).toEqual(["email"]);

    el.refusal = codeMessage("invoice_delivery.email_unavailable");
    el.refusalField = "";
    await el.updateComplete;
    expect(emailField(el)!.error).toBe("");
    expect(invoiceMessage(el)).toBe(codeMessage("invoice_delivery.email_unavailable"));
    expect(invoiceDeliveryShown(el)).toBe("email");
    save(el);
    expect(sent.map((detail) => detail.delivery)).toEqual([
      { medium: "email", recipient: "ana@example.com" },
      { medium: "email", recipient: "ana@example.org" },
    ]);
  });

  it("falls back to the receipt printer when a re-read says email is no longer available", async () => {
    const el = await mountWithPrinter({ deliveryOptions: withEmail });
    const sent = confirmations(el);
    await fillValid(el);
    await chooseInvoiceDelivery(el, "email");
    await fill(el, "email", "ana@example.com");
    el.deliveryOptions = {
      invoicePrinter: officePrinter,
      emailAvailable: false,
      emailNeedsReceiptContact: false,
    };
    await el.updateComplete;
    expect(invoiceDeliveryShown(el)).toBe("receipt");
    expect(emailField(el)).toBeNull();
    save(el);
    expect(sent[0]!.delivery).toEqual({ medium: "receipt" });
  });
});

describe("country-free recipient input", () => {
  it.each(["en-GB", "es-ES", "es"])(
    "keeps country separate from the address in %s",
    async (locale) => {
      setLocale(locale);
      const el = await mountDialog();
      const sent = confirmations(el);
      await fillValid(el);
      await fill(el, "address", " Main Street, 2 ");
      el.shadowRoot!.querySelector<HTMLElement>("[data-invoice-save]")!.click();
      expect(sent[0]?.recipient).toEqual({
        taxId: "12345678Z",
        legalName: anaGarcia.legalName,
        address: "Main Street, 2, 28013 Madrid, Madrid",
        countryCode: "ES",
      });
      const country = el.shadowRoot!.querySelector<
        HTMLElement & { value: string; disabled: boolean }
      >("wt-combobox[name=countryCode]")!;
      expect(country.value).toBe("ES");
      expect(
        (country as HTMLElementTagNameMap["wt-combobox"]).options.find((o) => o.value === "ES")
          ?.label,
      ).toBe(getCountryPack("ES")!.countryNames![locale === "es" ? "es-ES" : locale]);
      expect(country.disabled).toBe(false);
    },
  );
  it.each(["00000", "99999"])(
    "uses the pack's postcode rule for %s and recovers inline",
    async (postalCode) => {
      const el = await mountDialog();
      const sent = confirmations(el);
      await fillValid(el);
      await fill(el, "postalCode", postalCode);
      el.shadowRoot!.querySelector<HTMLElement>("[data-invoice-save]")!.click();
      await el.updateComplete;
      expect(sent).toEqual([]);
      expect(
        el.shadowRoot!.querySelector<HTMLElement & { error: string }>("wt-input[name=postalCode]")!
          .error,
      ).toBe(t("invoice.postal_code_invalid"));
      expect(invoiceMessage(el)).toBe(t("form.fix_fields"));
      expect(
        el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>("[data-invoice-save]")!
          .disabled,
      ).toBe(true);
      await fill(el, "postalCode", "28013");
      el.shadowRoot!.querySelector<HTMLElement>("[data-invoice-save]")!.click();
      expect(sent).toHaveLength(1);
    },
  );
});

describe("till-invoice-details-screen Spanish locality and province commas", () => {
  it.each([
    ["en", "locality", "Centro, Madrid", "invoice.locality_comma"],
    ["en", "province", "Balears, Illes", "invoice.province_comma"],
    ["es-ES", "locality", "Centro, Madrid", "invoice.locality_comma"],
    ["es-ES", "province", "Balears, Illes", "invoice.province_comma"],
  ] as const)(
    "marks a %s %s comma the server refuses under its field and recovers inline",
    async (locale, field, value, key) => {
      setLocale(locale);
      const el = await mountDialog();
      const sent = confirmations(el);
      await fillValid(el);
      await fill(el, field, value);
      save(el);
      await el.updateComplete;

      expect(sent).toEqual([]);
      const errors = Object.fromEntries(
        ["address", "postalCode", "locality", "province"].map((name) => [
          name,
          el.shadowRoot!.querySelector<HTMLElement & { error: string }>(
            `:is(wt-input,wt-address-lookup)[name=${name}]`,
          )!.error,
        ]),
      );
      expect(errors).toEqual({
        address: "",
        postalCode: "",
        locality: "",
        province: "",
        [field]: t(key),
      });
      if (locale === "es-ES")
        expect(errors[field]).toBe(
          field === "locality" ? "Quita la coma de la ciudad." : "Quita la coma de la provincia.",
        );
      expect(invoiceMessage(el)).toBe(t("form.fix_fields"));
      expect(
        el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>("[data-invoice-save]")!
          .disabled,
      ).toBe(true);
      await fill(el, field, value.replace(",", ""));
      save(el);
      expect(sent).toHaveLength(1);
    },
  );
});

describe("till-invoice-details-screen Enter in an address or email field", () => {
  it.each(["address", "postalCode", "locality", "email"])(
    "saves the recipient when Enter is pressed in %s",
    async (name) => {
      const el = await mountWithPrinter({ deliveryOptions: withEmail });
      const sent = confirmations(el);
      await fillValid(el);
      await chooseInvoiceDelivery(el, "email");
      await fill(el, "email", "ana@example.com");
      const field = el.shadowRoot!.querySelector<HTMLElement>(
        `:is(wt-input,wt-address-lookup)[name=${name}]`,
      )!;
      field.shadowRoot!.querySelector<HTMLInputElement>("input")!.focus();
      await userEvent.keyboard("{Enter}");
      expect(sent).toEqual([
        {
          invoiceType: "F1",
          recipient: anaGarcia,
          delivery: { medium: "email", recipient: "ana@example.com" },
        },
      ]);
    },
  );
});
