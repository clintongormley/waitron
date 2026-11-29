import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import "./invoice-details-screen.js";
import type { TillInvoiceDetailsScreen } from "./invoice-details-screen.js";
import type { InvoiceRecipientDetail } from "./invoice-details-host.js";
import type { InvoiceDeliveryOptions } from "../api/invoice-delivery-api.js";

afterEach(cleanupWidgets);
beforeEach(() => setLocale("en"));

const office: InvoiceDeliveryOptions = {
  invoicePrinter: { id: "pp-1", name: "Office HP" },
  emailAvailable: false,
  emailNeedsReceiptContact: false,
};
const officeAndEmail: InvoiceDeliveryOptions = { ...office, emailAvailable: true };

async function mount(props: Partial<TillInvoiceDetailsScreen> = {}) {
  const { el } = await mountWidget<TillInvoiceDetailsScreen>("till-invoice-details-screen", {
    backLabel: "Table 4",
    billName: "Bill 1",
    ...props,
  });
  return el;
}

const root = (el: TillInvoiceDetailsScreen) => el.shadowRoot!;
const saveButton = (el: TillInvoiceDetailsScreen) =>
  root(el).querySelector<HTMLElementTagNameMap["wt-button"]>("[data-invoice-save]")!;
const named = <T extends Element = HTMLElement & { error: string; required: boolean }>(
  el: TillInvoiceDetailsScreen,
  name: string,
) => root(el).querySelector<T & HTMLElement>(`[name=${name}]`);
const bottomMessages = (el: TillInvoiceDetailsScreen) =>
  [...root(el).querySelectorAll("[data-error]")].map((node) => node.textContent!.trim());

async function type(el: TillInvoiceDetailsScreen, name: string, value: string) {
  const field = named<HTMLElementTagNameMap["wt-input"]>(el, name)!;
  await field.updateComplete;
  await userEvent.fill(page.elementLocator(field.shadowRoot!.querySelector("input")!), value);
  await el.updateComplete;
}

async function choose(el: TillInvoiceDetailsScreen, name: string, value: string) {
  named(el, name)!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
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
    await type(el, name, value);
}

async function saveState(el: TillInvoiceDetailsScreen) {
  await el.updateComplete;
  await saveButton(el).updateComplete;
  return { variant: saveButton(el).variant, disabled: saveButton(el).disabled };
}

function confirmations(el: TillInvoiceDetailsScreen) {
  const sent: InvoiceRecipientDetail[] = [];
  el.addEventListener("invoice-recipient-confirm", (event) =>
    sent.push((event as CustomEvent<InvoiceRecipientDetail>).detail),
  );
  return sent;
}

it("is a full-screen panel whose top bar names the screen before, the heading and the bill", async () => {
  const el = await mount();
  expect(root(el).querySelector("wt-dialog")!.fullScreen).toBe(true);
  const bar = root(el).querySelector<HTMLElementTagNameMap["wt-top-bar"]>("wt-top-bar")!;
  expect(bar.backLabel).toBe("Table 4");
  expect(bar.textContent!.trim()).toBe(t("invoice.full"));
  expect(bar.subtitle).toBe("Bill 1");
});

it("lists the tax number first, then the identifier type, name, country and address, and focuses the tax number", async () => {
  const el = await mount();
  const names = [
    ...root(el).querySelectorAll("till-invoice-details-fields [name]:not([name=delivery])"),
  ].map((field) => field.getAttribute("name"));
  expect(names).toEqual([
    "taxId",
    "identifierType",
    "legalName",
    "countryCode",
    "address",
    "postalCode",
    "locality",
    "province",
  ]);
  await vi.waitFor(() => expect(root(el).activeElement?.getAttribute("name")).toBe("taxId"));
  await choose(el, "identifierType", "passport");
  const afterType = [...root(el).querySelectorAll("till-invoice-details-fields [name]")].map(
    (field) => field.getAttribute("name"),
  );
  expect(afterType.slice(0, 3)).toEqual(["taxId", "identifierType", "identifierCountryCode"]);
});

it("marks every field a Spanish address needs as required", async () => {
  const el = await mount();
  for (const name of [
    "taxId",
    "identifierType",
    "legalName",
    "countryCode",
    "address",
    "postalCode",
    "locality",
    "province",
  ])
    expect(named(el, name)!.required, name).toBe(true);
});

it("shows no error until the first press, then each under its field and one message above the foot", async () => {
  const el = await mount();
  await type(el, "legalName", "Ana García");
  expect(named(el, "taxId")!.error).toBe("");
  expect(bottomMessages(el)).toEqual([]);
  saveButton(el).click();
  await el.updateComplete;
  expect(named(el, "taxId")!.error).toBe(t("invoice.identifier_required"));
  expect(named(el, "address")!.error).toBe(t("invoice.street_address_required"));
  expect(bottomMessages(el)).toEqual([t("form.fix_fields")]);
  expect(root(el).querySelector("wt-foot-button-bar [data-error]")).not.toBeNull();
});

it("keeps Use full invoice quiet and disabled while unchanged and after a failed press until fixed, but not after a server refusal", async () => {
  const el = await mount();
  expect(await saveState(el)).toEqual({ variant: "secondary", disabled: true });
  await type(el, "legalName", "Ana García");
  expect(await saveState(el)).toEqual({ variant: "primary", disabled: false });
  saveButton(el).click();
  expect(await saveState(el)).toEqual({ variant: "primary", disabled: true });
  await fillValid(el);
  expect(await saveState(el)).toEqual({ variant: "primary", disabled: false });
  el.refusal = "Could not reach the box";
  expect(await saveState(el)).toEqual({ variant: "primary", disabled: false });
  expect(bottomMessages(el)).toEqual(["Could not reach the box"]);
});

it("sends the recipient with the A4 printer on Use full invoice, as the window does", async () => {
  const el = await mount({ deliveryOptions: office });
  const sent = confirmations(el);
  await fillValid(el);
  saveButton(el).click();
  expect(sent).toEqual([
    {
      invoiceType: "F1",
      recipient: {
        taxId: "12345678Z",
        legalName: "Ana García",
        address: "1 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
      delivery: { medium: "a4", pagePrinterId: "pp-1" },
    },
  ]);
});

it("offers the A4 printer as '{printer} (A4)' and the receipt printer under Send the invoice", async () => {
  const el = await mount({ deliveryOptions: office });
  expect(root(el).querySelector("[data-send-heading]")!.textContent!.trim()).toBe(
    t("invoice.send_heading"),
  );
  const printer = named<HTMLElementTagNameMap["wt-combobox"]>(el, "printer")!;
  expect(printer.label).toBe(t("invoice.printer"));
  expect(printer.options.map((option) => option.label)).toEqual([
    t("invoice.printer_a4").replace("{printer}", "Office HP"),
    t("invoice.delivery_receipt"),
  ]);
  expect(printer.value).toBe("a4");
  expect(named(el, "delivery")).toBeNull();
});

it("swaps the Printer dropdown for the customer's email when Email it is chosen", async () => {
  const el = await mount({ deliveryOptions: officeAndEmail });
  const sent = confirmations(el);
  const delivery = named<HTMLElementTagNameMap["wt-segmented-control"]>(el, "delivery")!;
  expect(delivery.tagName).toBe("WT-SEGMENTED-CONTROL");
  expect(delivery.variant).toBe("dark");
  expect(delivery.equalWidth).toBe(true);
  expect(delivery.hideLabel).toBe(true);
  expect(delivery.options.map((option) => option.label)).toEqual([
    t("invoice.send_print"),
    t("invoice.send_email"),
  ]);
  expect(delivery.value).toBe("print");
  await choose(el, "delivery", "email");
  expect(named(el, "printer")).toBeNull();
  expect(named(el, "email")!.required).toBe(true);
  await fillValid(el);
  await type(el, "email", "ana@example.com");
  saveButton(el).click();
  expect(sent[0]!.delivery).toEqual({ medium: "email", recipient: "ana@example.com" });
  await choose(el, "delivery", "print");
  expect(named<HTMLElementTagNameMap["wt-combobox"]>(el, "printer")!.value).toBe("a4");
  expect(named(el, "email")).toBeNull();
});

it("returns Print it to the receipt printer once the A4 printer it was on is withdrawn", async () => {
  const el = await mount({ deliveryOptions: officeAndEmail });
  await choose(el, "delivery", "email");
  el.deliveryOptions = { ...officeAndEmail, invoicePrinter: null };
  await el.updateComplete;
  await choose(el, "delivery", "print");
  const printer = named<HTMLElementTagNameMap["wt-combobox"]>(el, "printer")!;
  expect(printer.options.map((option) => option.value)).toEqual(["receipt"]);
  expect(printer.value).toBe("receipt");
});

it("draws no Send the invoice section with no A4 printer and no Email, and sends no delivery", async () => {
  const el = await mount();
  const sent = confirmations(el);
  expect(root(el).querySelector("[data-send-heading]")).toBeNull();
  expect(named(el, "printer")).toBeNull();
  expect(named(el, "delivery")).toBeNull();
  await fillValid(el);
  saveButton(el).click();
  expect(sent[0]).not.toHaveProperty("delivery");
});

it("shows the changed-printer refusal under Printer and clears it when another printer is chosen", async () => {
  const el = await mount({ deliveryOptions: office });
  const edits: string[] = [];
  el.addEventListener("invoice-recipient-edit", (event) =>
    edits.push((event as CustomEvent<{ field: string }>).detail.field),
  );
  el.refusal = t("invoice.delivery_printer_changed");
  el.refusalField = "printer";
  await el.updateComplete;
  expect(named(el, "printer")!.error).toBe(t("invoice.delivery_printer_changed"));
  expect(bottomMessages(el)).toEqual([t("form.fix_fields")]);
  await choose(el, "printer", "receipt");
  expect(edits).toEqual(["printer"]);
});

it("offers Receipt instead as the foot's link only when the opener asks", async () => {
  const el = await mount();
  expect(root(el).querySelector("[data-invoice-simplified]")).toBeNull();
  el.offerSimplified = true;
  await el.updateComplete;
  const link = root(el).querySelector<HTMLElement>("wt-foot-button-bar [data-invoice-simplified]")!;
  expect(link.getAttribute("slot")).toBe("link");
  expect(link.textContent!.trim()).toBe(t("invoice.choose_receipt"));
  const chosen = vi.fn();
  el.addEventListener("invoice-recipient-simplified", chosen);
  link.click();
  expect(chosen).toHaveBeenCalledOnce();
});
