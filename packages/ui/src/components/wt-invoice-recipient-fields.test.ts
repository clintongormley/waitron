import { EMPTY_REQUIRED } from "@waitron/ui-core/field-styles";
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, mount as mountHost } from "../test-helpers.js";
import { englishRecipientLabels as labels } from "../../test/invoice-recipient-labels.js";
import type { WtCombobox } from "./wt-combobox.js";
import "./wt-invoice-recipient-fields.js";
import type { WtInvoiceRecipientFields } from "./wt-invoice-recipient-fields.js";

afterEach(cleanup);

/** The opener passes receipt paper's row with the printers. */
const printers = () => [
  { value: "office", label: "Office HP (A4)" },
  { value: "receipt", label: "Receipt printer" },
];

async function mount(props: Partial<WtInvoiceRecipientFields> = {}) {
  const host = await mountHost("<div></div>");
  const el = document.createElement("wt-invoice-recipient-fields");
  Object.assign(el, {
    labels,
    locale: "en",
    printers: printers(),
    emailOffered: true,
    offerSend: true,
    ...props,
  });
  host.appendChild(el);
  await el.updateComplete;
  return el;
}

async function edit(el: WtInvoiceRecipientFields, name: string, value: string) {
  const control = el.querySelector(`[name=${name}]`);
  expect(control, `rendered ${name}`).not.toBeNull();
  control!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
}

async function fill(el: WtInvoiceRecipientFields) {
  for (const [name, value] of [
    ["taxId", "b12345674"],
    ["legalName", "Customer"],
    ["address", "2 Main Street"],
    ["postalCode", "28013"],
    ["locality", "Madrid"],
    ["province", "Madrid"],
  ] as const)
    await edit(el, name, value);
}

function shownErrors(el: WtInvoiceRecipientFields) {
  return [...el.querySelectorAll<HTMLElement & { error: string }>("[name]")]
    .map((field) => field.error)
    .filter(Boolean);
}

it("marks no error until check() is called, then marks them, focuses the first and returns nothing", async () => {
  const el = await mount();
  expect(shownErrors(el)).toEqual([]);
  expect(el.check()).toBeUndefined();
  await el.updateComplete;
  expect(markedFields(el)).toEqual([
    "taxId",
    "legalName",
    "address",
    "postalCode",
    "locality",
    "province",
  ]);
  expect(shownErrors(el)).toEqual(Array(6).fill(EMPTY_REQUIRED));
  await vi.waitFor(() =>
    expect(el.querySelector(":focus-within")?.getAttribute("name")).toBe("taxId"),
  );
  expect(el.failed).toBe(true);
});

it.each([
  ["receipt", undefined],
  ["office", { by: "print", printer: "office" }],
  ["email", { by: "email", address: "ana@example.com" }],
] as const)("check() returns the recipient and the send choice for %s", async (choice, send) => {
  const el = await mount();
  await fill(el);
  await edit(el, choice === "email" ? "delivery" : "printer", choice);
  if (choice === "email") await edit(el, "email", "ana@example.com");
  expect(el.check()).toEqual({
    recipient: {
      taxId: "B12345674",
      legalName: "Customer",
      address: "2 Main Street, 28013 Madrid, Madrid",
      countryCode: "ES",
    },
    send,
    typedAddress: {
      address: "2 Main Street, 28013 Madrid, Madrid",
      fields: {
        streetAddress: "2 Main Street",
        postalCode: "28013",
        locality: "Madrid",
        province: "Madrid",
      },
    },
  });
});

it("neither checks nor returns an email once the send choice is no longer shown", async () => {
  const el = await mount();
  await fill(el);
  await edit(el, "delivery", "email");
  el.offerSend = false;
  await el.updateComplete;
  expect(el.querySelector("[name=email]")).toBeNull();
  const details = el.check();
  expect(details?.send).toBeUndefined();
  expect(el.failed).toBe(false);
});

it("counts a street marked by both the form and the box only once", async () => {
  const el = await mount();
  await fill(el);
  await edit(el, "address", "");
  expect(el.check()).toBeUndefined();
  el.refusal = "Check the street address.";
  el.refusalField = "address";
  await el.updateComplete;
  expect(shownErrors(el)).toEqual([EMPTY_REQUIRED]);
  expect(el.invalidFieldCount(el.refusal, el.refusalField)).toBe(1);
});

it("counts a delivery refusal only while its field is drawn", async () => {
  const el = await mount({ refusal: "Check the email address.", refusalField: "email" });
  expect(el.querySelector("[name=email]")).toBeNull();
  expect(el.invalidFieldCount(el.refusal, el.refusalField)).toBe(0);
  await edit(el, "delivery", "email");
  expect(shownErrors(el)).toEqual([el.refusal]);
  expect(el.invalidFieldCount(el.refusal, el.refusalField)).toBe(1);
});

it("sends nothing when checked", async () => {
  const el = await mount();
  await fill(el);
  const dispatch = vi.spyOn(el, "dispatchEvent");
  el.check();
  expect(dispatch).not.toHaveBeenCalled();
});

it("returns an unconfirmed saved choice as saved until another is chosen", async () => {
  const el = await mount({ unconfirmedLabel: "Saved choice: email", send: { by: "saved" } });
  await fill(el);
  expect(el.check()?.send).toEqual({ by: "saved" });
  await edit(el, "printer", "office");
  expect(el.check()?.send).toEqual({ by: "print", printer: "office" });
});

it("opens the printer list below the field, inside the scrolling form", async () => {
  const el = await mount();
  expect(el.querySelector("wt-combobox[name=printer]")?.hasAttribute("open-below")).toBe(true);
});

it("keeps the chosen send when given an equal but new printer list", async () => {
  const el = await mount({ send: { by: "print", printer: "office" } });
  await edit(el, "delivery", "email");
  await edit(el, "email", "ana@example.com");
  const changes = vi.fn();
  el.addEventListener("wt-invoice-recipient-change", changes);
  el.printers = printers();
  await el.updateComplete;
  expect(changes).not.toHaveBeenCalled();
  await fill(el);
  expect(el.check()?.send).toEqual({ by: "email", address: "ana@example.com" });
});

const printerField = (el: WtInvoiceRecipientFields) =>
  el.querySelector<WtCombobox>("[name=printer]")!;

it("shows each printer's grey paper, and redraws when only the paper changes", async () => {
  const el = await mount({
    send: { by: "print", printer: "office" },
    printers: [{ value: "office", label: "Office HP", trailing: "A4" }],
  });
  expect(printerField(el).options[0]).toMatchObject({ label: "Office HP", trailing: "A4" });
  el.printers = [{ value: "office", label: "Office HP", trailing: "receipt paper" }];
  await el.updateComplete;
  expect(printerField(el).options[0]).toMatchObject({
    label: "Office HP",
    trailing: "receipt paper",
  });
});

it("keeps the opener's printer order even when it differs from alphabetical order", async () => {
  const el = await mount({
    send: { by: "print", printer: "a4" },
    printers: [
      { value: "a4", label: "Office", group: "A4 printers", trailing: "A4" },
      { value: "annex", label: "Annex", group: "A4 printers", trailing: "A4" },
    ],
  });
  const field = printerField(el);
  await field.updateComplete;
  field.shadowRoot!.querySelector<HTMLButtonElement>(".trigger")!.click();
  await field.updateComplete;
  const rows = field.shadowRoot!.querySelectorAll('[role="option"] .option-label');
  expect([...rows].map((row) => row.textContent!.trim())).toEqual(["Office", "Annex"]);
});

it("refreshes a renamed printer without changing the selected printer", async () => {
  const el = await mount({ send: { by: "print", printer: "office" } });
  expect(printerField(el).options.map((row) => row.label)).toEqual([
    "Office HP (A4)",
    "Receipt printer",
  ]);

  el.printers = [
    { value: "office", label: "Upstairs HP (A4)" },
    { value: "receipt", label: "Receipt printer" },
  ];
  await el.updateComplete;
  expect(printerField(el).options.map((row) => row.label)).toEqual([
    "Upstairs HP (A4)",
    "Receipt printer",
  ]);
  expect(printerField(el).value).toBe("office");
});

it("refreshes the device caption when it is the only change to a receipt printer", async () => {
  const bar = {
    value: "bar",
    label: "Bar",
    group: "Receipt printers",
    trailing: "receipt paper",
  };
  const el = await mount({
    send: { by: "print", printer: "bar" },
    printers: [{ ...bar, description: "This device's receipt printer" }],
  });
  expect(printerField(el).options[0]?.description).toBe("This device's receipt printer");

  el.printers = [{ ...bar, description: "This device's invoice printer" }];
  await el.updateComplete;
  expect(printerField(el).options[0]?.description).toBe("This device's invoice printer");
  expect(printerField(el).value).toBe("bar");
});

it("shows a refusal on Printer only when the box names that field", async () => {
  const el = await mount({ refusalField: "legalName", refusal: "The customer name is missing." });
  expect(printerField(el).error).toBe("");
  el.refusalField = "printer";
  el.refusal = "The printer is unavailable.";
  await el.updateComplete;
  expect(printerField(el).error).toBe("The printer is unavailable.");
});

it("stays quiet when given a new empty printer list with nothing offered", async () => {
  const el = await mount({ printers: [], emailOffered: false, offerSend: false });
  const changes = vi.fn();
  el.addEventListener("wt-invoice-recipient-change", changes);
  el.printers = [];
  await el.updateComplete;
  expect(changes).not.toHaveBeenCalled();
});

it("does not draw again for an equal but new send", async () => {
  const el = await mount({ send: { by: "print", printer: "office" } });
  el.send = { by: "print", printer: "office" };
  expect(el.isUpdatePending).toBe(false);
});

it("sends its events across shadow roots", async () => {
  const el = await mount({ refusal: "Refused", refusalField: "legalName" });
  const sent: Record<string, { composed: boolean; bubbles: boolean; detail: unknown }> = {};
  for (const name of ["wt-invoice-recipient-change", "wt-invoice-recipient-edit"])
    el.addEventListener(name, (event) => {
      const { composed, bubbles, detail } = event as CustomEvent;
      sent[name] = { composed, bubbles, detail };
    });
  await edit(el, "legalName", "Customer");
  expect(sent).toEqual({
    "wt-invoice-recipient-change": { composed: true, bubbles: true, detail: {} },
    "wt-invoice-recipient-edit": { composed: true, bubbles: true, detail: { field: "legalName" } },
  });
});

it("focuses the tax number on request", async () => {
  const el = await mount();
  el.focusTaxId();
  expect(el.querySelector(":focus-within")?.getAttribute("name")).toBe("taxId");
});

it("puts the caret after the tax number it focuses, so a key pressed adds to the number", async () => {
  const el = await mount();
  await edit(el, "taxId", "B1234");
  el.focusTaxId();
  const input = el.querySelector("wt-input[name=taxId]")!.shadowRoot!.querySelector("input")!;
  expect([input.selectionStart, input.selectionEnd]).toEqual([5, 5]);
});

it("reads the identifier as typed, with the document's type and issuer only for a document", async () => {
  const el = await mount();
  await edit(el, "taxId", "b1234");
  expect(el.identifier).toEqual({ taxId: "b1234" });
  await edit(el, "identifierType", "passport");
  await edit(el, "identifierCountryCode", "FR");
  expect(el.identifier).toEqual({
    taxId: "b1234",
    identifierType: "passport",
    identifierCountryCode: "FR",
  });
});

/** The fields each `wt-invoice-recipient-edit` names from now on. */
function refusedEdits(el: WtInvoiceRecipientFields) {
  const fields: string[] = [];
  el.addEventListener("wt-invoice-recipient-edit", (event) =>
    fields.push((event as CustomEvent<{ field: string }>).detail.field),
  );
  return fields;
}

it("tells the opener when the refused field is edited, and only that field", async () => {
  const el = await mount({ refusal: "Refused", refusalField: "legalName" });
  const edits = refusedEdits(el);
  await edit(el, "taxId", "B12345674");
  await edit(el, "legalName", "Customer");
  expect(edits).toEqual(["legalName"]);
});

it("counts a change until commit() takes the checked values as the starting point", async () => {
  const el = await mount();
  expect(el.changed).toBe(false);
  await fill(el);
  expect(el.changed).toBe(true);
  el.check();
  const complete = el.commit();
  const changes = vi.fn(() => el.changed);
  el.addEventListener("wt-invoice-recipient-change", changes);
  expect(complete()).toBe(true);
  expect(el.changed).toBe(false);
  expect(changes).toHaveReturnedWith(false);
});

it("shows Spain in the selected language", async () => {
  const el = await mount();
  const country = el.querySelector<HTMLElement & { value: string }>(
    "wt-combobox[name=countryCode]",
  )!;
  expect(country.value).toBe("ES");
  expect(
    (country as HTMLElementTagNameMap["wt-combobox"]).options.find((o) => o.value === "ES")?.label,
  ).toBe("Spain");
});

it("turns off autocorrect, the capital first letter and spellcheck on the tax number", async () => {
  const el = await mount();
  const field = el.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=taxId]")!;
  await field.updateComplete;
  const input = field.shadowRoot!.querySelector("input")!;
  expect(
    ["autocapitalize", "autocorrect", "spellcheck"].map((name) => input.getAttribute(name)),
  ).toEqual(["none", "off", "false"]);
});

/** The names of the fields showing an error, in the order drawn. */
const markedFields = (el: WtInvoiceRecipientFields) =>
  [...el.querySelectorAll<HTMLElement & { error: string }>("[name]")]
    .filter((field) => field.error)
    .map((field) => field.getAttribute("name"));

const shownValue = (el: WtInvoiceRecipientFields, name: string) =>
  el.querySelector<HTMLElement & { value: string }>(`[name=${name}]`)?.value;

it.each<[string, Record<string, string>, Record<string, string>]>([
  ["spaces for a tax number", { taxId: "   " }, { taxId: EMPTY_REQUIRED }],
  [
    "a blank passport number",
    { identifierType: "passport", identifierCountryCode: "FR", taxId: " " },
    { taxId: EMPTY_REQUIRED },
  ],
  ["an unknown address country", { countryCode: "ZZ" }, { countryCode: labels.countryRequired }],
  ["a wrong Spanish postcode", { postalCode: "123" }, { postalCode: labels.postalCodeInvalid }],
  ["a blank country", { countryCode: "" }, { countryCode: EMPTY_REQUIRED }],
  ["a wrong tax number", { taxId: "B123" }, { taxId: labels.taxIdInvalid }],
  ["spaces for a name", { legalName: "   " }, { legalName: EMPTY_REQUIRED }],
  [
    "a document type its country does not issue",
    { identifierType: "vat-number", identifierCountryCode: "ES" },
    { identifierType: labels.documentTypeInvalid },
  ],
  [
    "a document with no issuing country",
    { identifierType: "passport" },
    { identifierCountryCode: EMPTY_REQUIRED },
  ],
  [
    "a document from a country not on the list",
    { identifierType: "passport", identifierCountryCode: "ZZ" },
    { identifierCountryCode: labels.documentCountryRequired },
  ],
  [
    "a document number that is too long",
    { identifierType: "passport", identifierCountryCode: "FR", taxId: "X".repeat(21) },
    { taxId: labels.documentNumberInvalid },
  ],
])("refuses %s and marks that field alone", async (_, edits, expected) => {
  const el = await mount();
  await fill(el);
  for (const [name, text] of Object.entries(edits)) await edit(el, name, text);
  expect(el.check()).toBeUndefined();
  await el.updateComplete;
  expect(markedFields(el)).toEqual(Object.keys(expected));
  expect(shownErrors(el)).toEqual(Object.values(expected));
});

it("asks for a document number once a document type is chosen, and a tax number again after", async () => {
  const el = await mount();
  const numberLabel = () =>
    el.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=taxId]")!.label;
  expect(numberLabel()).toBe(labels.taxId);
  await edit(el, "identifierType", "passport");
  expect(numberLabel()).toBe(labels.documentNumber);
  await edit(el, "identifierType", "tax-number");
  expect(numberLabel()).toBe(labels.taxId);
});

it("requires a postcode and a province for an address in Spain only", async () => {
  const el = await mount();
  const required = () =>
    ["postalCode", "province"].map(
      (name) => el.querySelector<HTMLElementTagNameMap["wt-input"]>(`[name=${name}]`)!.required,
    );
  await fill(el);
  await edit(el, "postalCode", "");
  await edit(el, "province", "");
  expect(required()).toEqual([true, true]);
  expect(el.check()).toBeUndefined();
  await el.updateComplete;
  expect(markedFields(el)).toEqual(["postalCode", "province"]);

  await edit(el, "countryCode", "FR");
  expect(required()).toEqual([false, false]);
  expect(el.check()?.recipient).toMatchObject({
    address: "2 Main Street, Madrid",
    countryCode: "FR",
  });
});

it.each<[string, string, string, Partial<WtInvoiceRecipientFields>]>([
  ["address", "address", "3 Main Street", {}],
  ["countryCode", "countryCode", "FR", {}],
  ["printer", "printer", "office", {}],
  ["printer", "delivery", "email", {}],
  ["email", "delivery", "print", { send: { by: "email", address: "ana@example.com" } }],
])(
  "shows a refusal under %s, and tells the opener when %s is changed",
  async (refusalField, changed, text, props) => {
    const el = await mount({ refusal: "Refused.", refusalField, ...props });
    const edits = refusedEdits(el);
    expect(markedFields(el)).toEqual([refusalField]);
    expect(shownErrors(el)).toEqual(["Refused."]);
    await edit(el, "legalName", "Customer");
    expect(edits).toEqual([]);
    await edit(el, changed, text);
    expect(edits).toEqual([refusalField]);
  },
);

it("tells the opener a refused issuing country is gone when a tax number replaces the document, not when another document does", async () => {
  const el = await mount({ refusal: "Refused.", refusalField: "identifierCountryCode" });
  await edit(el, "identifierType", "passport");
  const edits = refusedEdits(el);
  await edit(el, "legalName", "Customer");
  await edit(el, "identifierType", "other-document");
  expect(edits).toEqual([]);
  await edit(el, "identifierType", "tax-number");
  expect(edits).toEqual(["identifierCountryCode"]);
  await edit(el, "legalName", "Another customer");
  expect(edits).toEqual(["identifierCountryCode"]);
});

it("counts a refused field beside the fields the form itself marks", async () => {
  const el = await mount();
  await fill(el);
  await edit(el, "legalName", "");
  el.check();
  expect(el.invalidFieldCount("", "")).toBe(1);
  expect(el.invalidFieldCount("Refused.", "address")).toBe(2);
});

it("does not count an empty printer among the marked fields when none is required", async () => {
  const el = await mount({ send: { by: "print", printer: "" } });
  await fill(el);
  await edit(el, "legalName", "");
  el.check();
  expect(el.invalidFieldCount("", "")).toBe(1);
});

it("tells the opener of a new printer or a new way of sending, and keeps the fields' own events", async () => {
  const el = await mount();
  const changes = vi.fn();
  const leaked = vi.fn();
  el.addEventListener("wt-invoice-recipient-change", changes);
  el.addEventListener("wt-change", leaked);
  await edit(el, "printer", "office");
  expect(changes).toHaveBeenCalledTimes(1);
  await edit(el, "delivery", "email");
  expect(changes).toHaveBeenCalledTimes(2);
  await edit(el, "email", "ana@example.com");
  expect(changes).toHaveBeenCalledTimes(3);
  expect(leaked).not.toHaveBeenCalled();
});

it("does not draw again for an equal but new printer list", async () => {
  const el = await mount();
  el.printers = printers();
  expect(el.isUpdatePending).toBe(false);
});

it.each([{ value: "bar-2" }, { group: "A4 printers" }, { valueLabel: "Bar (A4)" }])(
  "redraws the printer list when a printer changes only by %j",
  async (change) => {
    const bar = { value: "bar", label: "Bar", group: "Receipt printers", valueLabel: "Bar" };
    const el = await mount({ printers: [bar] });
    el.printers = [{ ...bar, ...change }];
    await el.updateComplete;
    expect(printerField(el).options).toEqual([{ ...bar, ...change }]);
  },
);

it.each<[WtInvoiceRecipientFields["send"]]>([
  [undefined],
  [{ by: "email", address: "ana@example.com" }],
  [{ by: "saved" }],
])("does not draw again when handed the send choice %j a second time", async (send) => {
  const el = await mount({ send, unconfirmedLabel: "Saved choice" });
  el.send = send && { ...send };
  expect(el.isUpdatePending).toBe(false);
});

it.each<[string, Partial<WtInvoiceRecipientFields>]>([
  ["nothing about sending", {}],
  ["only that email works", { emailOffered: true }],
  ["only that sending may be offered", { offerSend: true }],
])("draws an empty company form and no send choice when told %s", async (_, props) => {
  const host = await mountHost("<div></div>");
  const el = document.createElement("wt-invoice-recipient-fields");
  Object.assign(el, { labels, ...props });
  host.appendChild(el);
  await el.updateComplete;
  const drawn = [...el.querySelectorAll("[name]")].map((field) => field.getAttribute("name")!);
  expect(drawn.map((name) => [name, shownValue(el, name)])).toEqual([
    ["taxId", ""],
    ["identifierType", "tax-number"],
    ["legalName", ""],
    ["countryCode", "ES"],
    ["address", ""],
    ["postalCode", ""],
    ["locality", ""],
    ["province", ""],
  ]);
  expect(el.querySelector("[data-send-heading]")).toBeNull();
  expect(el.querySelector("[data-email-note]")).toBeNull();
});

it("opens Email it with no address when the opener knows none", async () => {
  const el = await mount();
  await edit(el, "delivery", "email");
  expect(shownValue(el, "email")).toBe("");
});
