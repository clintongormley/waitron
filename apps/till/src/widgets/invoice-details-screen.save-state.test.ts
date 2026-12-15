import { afterEach, beforeEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { invalidFieldsMessage, setLocale, t } from "../i18n/t.js";
import "./invoice-details-screen.js";
import type { InvoiceRecipientDetail, TillInvoiceDetailsScreen } from "./invoice-details-screen.js";

afterEach(cleanupWidgets);
beforeEach(() => setLocale("en"));

async function mount(props: Partial<TillInvoiceDetailsScreen> = {}) {
  const { el } = await mountWidget<TillInvoiceDetailsScreen>("till-invoice-details-screen", props);
  return el;
}
function saveButton(el: TillInvoiceDetailsScreen) {
  return el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-invoice-save]")!;
}
function field(el: TillInvoiceDetailsScreen, name: string) {
  return el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
    `:is(wt-input,wt-address-lookup)[name=${name}]`,
  )!;
}
function bottomMessage(el: TillInvoiceDetailsScreen) {
  return el.shadowRoot!.querySelector("wt-foot-button-bar [data-error]")?.textContent!.trim() ?? "";
}
async function saveState(el: TillInvoiceDetailsScreen) {
  await el.updateComplete;
  const save = saveButton(el);
  await save.updateComplete;
  return {
    variant: save.variant,
    disabled: save.disabled,
    innerDisabled: save.shadowRoot!.querySelector("button")!.disabled,
  };
}
const quiet = { variant: "secondary", disabled: true, innerDisabled: true };
const ready = { variant: "primary", disabled: false, innerDisabled: false };
async function type(el: TillInvoiceDetailsScreen, name: string, value: string) {
  const input = field(el, name);
  await input.updateComplete;
  await userEvent.fill(page.elementLocator(input.shadowRoot!.querySelector("input")!), value);
  await el.updateComplete;
}
function confirmations(el: TillInvoiceDetailsScreen) {
  const sent: InvoiceRecipientDetail[] = [];
  el.addEventListener("invoice-recipient-confirm", (event) =>
    sent.push((event as CustomEvent<InvoiceRecipientDetail>).detail),
  );
  return sent;
}
const fieldNames = ["taxId", "legalName", "address", "postalCode", "locality", "province"];

it("opens with Save quiet and disabled", async () => {
  const el = await mount();
  expect(await saveState(el)).toEqual(quiet);
});

it("typing into one field makes Save primary and enabled, and clearing it makes Save quiet again", async () => {
  const el = await mount();
  await type(el, "legalName", "Ana Garcia");
  expect(await saveState(el)).toEqual(ready);
  await type(el, "legalName", "");
  expect(await saveState(el)).toEqual(quiet);
});

it("a changed form that is still incomplete shows its field errors on the press, and keeps Save primary but disabled", async () => {
  const el = await mount();
  const sent = confirmations(el);
  await type(el, "legalName", "Ana Garcia");
  expect(field(el, "taxId").error).toBe("");
  expect(bottomMessage(el)).toBe("");
  saveButton(el).click();
  await el.updateComplete;
  expect(sent).toEqual([]);
  expect(field(el, "legalName").error).toBe("");
  expect(field(el, "taxId").error).toBe(t("invoice.identifier_required"));
  expect(field(el, "address").error).toBe(t("invoice.street_address_required"));
  expect(field(el, "province").error).toBe(t("invoice.province_required"));
  expect(bottomMessage(el)).toBe(invalidFieldsMessage(5));
  expect(await saveState(el)).toEqual({
    variant: "primary",
    disabled: true,
    innerDisabled: true,
  });
});

// A host `.click()` reaches Save's listener even while its inner button is disabled, so this
// presses the host: what it proves is that the handler itself sends nothing for an untouched form.
it("a press that reaches Save's handler on an untouched form sends nothing and marks no field", async () => {
  const el = await mount();
  const sent = confirmations(el);
  saveButton(el).click();
  await el.updateComplete;
  expect(sent).toEqual([]);
  for (const name of fieldNames) expect(field(el, name).error).toBe("");
  expect(bottomMessage(el)).toBe("");
});

it("Enter in a field on an untouched form sends nothing and marks no field", async () => {
  const el = await mount();
  const sent = confirmations(el);
  field(el, "taxId")
    .shadowRoot!.querySelector("input")!
    .dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }));
  await el.updateComplete;
  expect(sent).toEqual([]);
  for (const name of fieldNames) expect(field(el, name).error).toBe("");
});

it("opened with a server refusal but untouched, Save is quiet and the refusal still shows", async () => {
  const el = await mount({ refusal: "The server could not be reached", refusalField: "" });
  expect(await saveState(el)).toEqual(quiet);
  expect(bottomMessage(el)).toBe("The server could not be reached");
});

const addressLookup = (el: TillInvoiceDetailsScreen) =>
  el.shadowRoot!.querySelector("wt-address-lookup")!;

const credit = (el: TillInvoiceDetailsScreen) =>
  addressLookup(el).shadowRoot!.querySelector('[part="attribution"]')?.textContent;

async function chooseAddress(el: TillInvoiceDetailsScreen, street: string) {
  addressLookup(el).dispatchEvent(
    new CustomEvent("wt-address-chosen", {
      detail: {
        address: {
          lines: [street],
          locality: "Madrid",
          postalCode: "28013",
          countryCode: "ES",
          attribution: "Google Maps",
        },
      },
      bubbles: true,
      composed: true,
    }),
  );
  await el.updateComplete;
}

it("keeps the filled-address credit after a refused save and clears it after a manual edit", async () => {
  const el = await mount();
  const sent = confirmations(el);
  await type(el, "taxId", "12345678Z");
  await type(el, "legalName", "Test Customer");
  await chooseAddress(el, "Main Street 2");
  expect(credit(el)).toBe("Google Maps");
  saveButton(el).click();
  expect(sent).toHaveLength(1);
  el.refusal = "Try again";
  el.refusalField = "address";
  await el.updateComplete;
  expect(credit(el)).toBe("Google Maps");
  await type(el, "address", "Main Street 3");
  expect(credit(el)).toBeUndefined();
});

it.each([
  ["name", undefined],
  ["address", "Google Maps"],
] as const)(
  "after a save, keeps credit only for a new choice when the %s changed",
  async (field, expected) => {
    const el = await mount();
    const sent = confirmations(el);
    await type(el, "taxId", "12345678Z");
    await type(el, "legalName", "Test Customer");
    await chooseAddress(el, "Main Street 2");
    saveButton(el).click();
    expect(sent).toHaveLength(1);
    const finish = el.writeCompletion();
    if (field === "name") await type(el, "legalName", "Changed Customer");
    else await chooseAddress(el, "Main Street 12");
    expect(finish()).toBe(false);
    await el.updateComplete;
    expect(credit(el)).toBe(expected);
  },
);
