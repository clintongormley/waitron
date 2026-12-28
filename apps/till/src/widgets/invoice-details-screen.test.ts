import { EMPTY_REQUIRED } from "@waitron/ui";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanupWidgets, mountWidget, resetPage } from "./test-helpers.js";
import { invalidFieldsMessage, currentLocale, setLocale, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import { en, es } from "../i18n/strings.js";
import { printerDetailWords } from "@waitron/ui/src/i18n/printer-detail.js";
import "./invoice-details-screen.js";
import type { TillInvoiceDetailsScreen } from "./invoice-details-screen.js";
import type { InvoiceDeliveryOptions } from "../api/invoice-delivery-api.js";
import { confirmations, fill, mountDialog } from "../../test/invoice-screen-widget.js";

afterEach(cleanupWidgets);
beforeEach(() => setLocale("en"));

const office: InvoiceDeliveryOptions = {
  printers: [{ id: "pp-1", name: "Office HP", kind: "a4", own: "invoice" }],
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
    ["legalName", "Ana Garcia"],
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

it("is a full-screen panel whose top bar names the screen before, the heading and the bill", async () => {
  const el = await mount();
  expect(root(el).querySelector("wt-dialog")!.fullScreen).toBe(true);
  const bar = root(el).querySelector<HTMLElementTagNameMap["wt-top-bar"]>("wt-top-bar")!;
  expect(bar.backLabel).toBe("Table 4");
  expect(bar.heading).toBe(t("invoice.full"));
  expect(bar.subtitle).toBe("Bill 1");
});

it("draws Back, saying Back, when it is not told the screen before", async () => {
  const el = await mount({ backLabel: "" });
  const bar = root(el).querySelector<HTMLElementTagNameMap["wt-top-bar"]>("wt-top-bar")!;
  await bar.updateComplete;
  expect(bar.backLabel).toBe(t("action.back"));
  expect(bar.shadowRoot!.querySelector("wt-button")).not.toBeNull();
});

it("lists the tax number first, then the identifier type, name, country and address, and focuses the tax number", async () => {
  const el = await mount();
  const names = [
    ...root(el).querySelectorAll("wt-invoice-recipient-fields [name]:not([name=delivery])"),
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
  const afterType = [...root(el).querySelectorAll("wt-invoice-recipient-fields [name]")].map(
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

it("saves the invoice choice when Enter is pressed in the number field", async () => {
  const el = await mount();
  const sent = confirmations(el);
  await fillValid(el);
  const number = named<HTMLElementTagNameMap["wt-input"]>(el, "taxId")!;
  await userEvent.click(page.elementLocator(number.shadowRoot!.querySelector("input")!));
  await userEvent.keyboard("{Enter}");
  expect(sent).toEqual([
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
});

it("keeps Use full invoice quiet and disabled while unchanged and after a failed press until fixed, but not after a server refusal", async () => {
  const el = await mount();
  expect(await saveState(el)).toEqual({ variant: "secondary", disabled: true });
  await type(el, "legalName", "Ana Garcia");
  expect(await saveState(el)).toEqual({ variant: "primary", disabled: false });
  saveButton(el).click();
  expect(await saveState(el)).toEqual({ variant: "primary", disabled: true });
  await fillValid(el);
  expect(await saveState(el)).toEqual({ variant: "primary", disabled: false });
  el.refusal = "Could not reach the box";
  expect(await saveState(el)).toEqual({ variant: "primary", disabled: false });
  expect(bottomMessages(el)).toEqual(["Could not reach the box"]);
});

it("swaps the Printer dropdown for the customer's email when Email it is chosen", async () => {
  const el = await mount({ deliveryOptions: officeAndEmail });
  const sent = confirmations(el);
  const delivery = named<HTMLElementTagNameMap["wt-segmented-control"]>(el, "delivery")!;
  expect(delivery.tagName).toBe("WT-SEGMENTED-CONTROL");
  delivery.style.setProperty("--wt-font-size-md", "19px");
  await delivery.updateComplete;
  const selected = delivery.shadowRoot!.querySelector('[aria-checked="true"]')!;
  const unselected = delivery.shadowRoot!.querySelector('[aria-checked="false"]')!;
  const selectedStyle = getComputedStyle(selected);
  expect(selectedStyle.backgroundColor).toBe(getComputedStyle(unselected).color);
  expect(selectedStyle.fontSize).toBe("19px");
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
  el.deliveryOptions = { ...officeAndEmail, printers: [] };
  await el.updateComplete;
  await choose(el, "delivery", "print");
  const printer = named<HTMLElementTagNameMap["wt-combobox"]>(el, "printer")!;
  expect(printer.options.map((option) => option.value)).toEqual(["receipt"]);
  expect(printer.value).toBe("receipt");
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
  expect(bottomMessages(el)).toEqual([invalidFieldsMessage(1)]);
  await choose(el, "printer", "receipt");
  expect(edits).toEqual(["printer"]);
});

describe("till-invoice-details-screen's printer list", () => {
  // The server sends printers in name order; the device's own invoice printer goes first, so a
  // dropdown left sorting by name puts Annex before Office.
  const listed: InvoiceDeliveryOptions = {
    printers: [
      { id: "pp-annex", name: "Annex", kind: "a4", own: null },
      { id: "pp-cellar", name: "Cellar", kind: "a4", own: null },
      { id: "pp-office", name: "Office", kind: "a4", own: "invoice" },
    ],
    emailAvailable: false,
    emailNeedsReceiptContact: false,
  };
  const printerField = (el: TillInvoiceDetailsScreen) =>
    named<HTMLElementTagNameMap["wt-combobox"]>(el, "printer")!;
  const closedText = (el: TillInvoiceDetailsScreen) =>
    printerField(el).shadowRoot!.querySelector(".value")!.textContent!.trim();
  /** The closed field as drawn: the printer's name, then its paper in grey. */
  const closedLine = (el: TillInvoiceDetailsScreen) => [
    closedText(el),
    printerField(el).shadowRoot!.querySelector(".trigger .option-trailing")?.textContent!.trim(),
  ];

  /** Opens Printer and reads it as drawn: each heading with its rows' label and second line. */
  async function openList(el: TillInvoiceDetailsScreen) {
    const field = printerField(el);
    await field.updateComplete;
    await userEvent.click(field.shadowRoot!.querySelector<HTMLElement>(".trigger")!);
    await field.updateComplete;
    const rows = (scope: Element) =>
      [...scope.querySelectorAll('[role="option"]')].map((row) => {
        const description = row.querySelector(".option-description")?.textContent?.trim();
        const label = row.querySelector(".option-label")!.textContent!.trim();
        return description === undefined ? [label] : [label, description];
      });
    return [...field.shadowRoot!.querySelectorAll('[role="group"]')].map((group) => ({
      heading: group.querySelector(".group-heading")!.textContent!.trim(),
      rows: rows(group),
    }));
  }

  it("lists its own A4 invoice printer first with a second line, under the A4 heading", async () => {
    const el = await mount({ deliveryOptions: listed });
    expect(await openList(el)).toEqual([
      {
        heading: "A4 printers",
        rows: [["Office", "This device's invoice printer"], ["Annex"], ["Cellar"]],
      },
      { heading: "Receipt printers", rows: [["Receipt printer"]] },
    ]);
    expect(printerField(el).preserveOrder).toBe(true);
  });

  it("lists each group's own printers first, then the others by name", async () => {
    setLocale("es");
    const printer = (
      name: string,
      kind: "a4" | "receipt",
      own: "invoice" | "receipt" | null = null,
    ) => ({ id: `${kind}-${name}`, name, kind, own });
    const el = await mount({
      deliveryOptions: {
        ...listed,
        printers: [
          printer("Kitchen", "a4"),
          printer("Zeta", "a4", "invoice"),
          printer("beta", "a4"),
          printer("Alley", "a4"),
          printer("Kitchen", "receipt"),
          printer("Zeta", "receipt", "receipt"),
          printer("Yate", "receipt", "invoice"),
          printer("beta", "receipt"),
          printer("Alley", "receipt"),
        ],
      },
    });
    expect(await openList(el)).toEqual([
      {
        heading: t("invoice.printers_a4"),
        rows: [["Zeta", t("invoice.own_printer")], ["Alley"], ["beta"], ["Kitchen"]],
      },
      {
        heading: t("invoice.printers_receipt"),
        rows: [
          ["Yate", t("invoice.own_printer")],
          ["Zeta", t("invoice.own_receipt_printer")],
          ["Alley"],
          ["beta"],
          ["Kitchen"],
        ],
      },
    ]);
  });

  it.each([
    [390, 844],
    [1024, 768],
  ])(
    "opens the printer list whole, below its field and above the foot button, at %ipx by %ipx",
    async (width, height) => {
      await page.viewport(width, height);
      try {
        const el = await mount({ deliveryOptions: listed });
        const field = printerField(el);
        const trigger = field.shadowRoot!.querySelector<HTMLElement>(".trigger")!;
        await userEvent.click(trigger);
        await new Promise(requestAnimationFrame);
        const list = field.shadowRoot!.querySelector("[popover]")!.getBoundingClientRect();
        const rows = field.shadowRoot!.querySelector<HTMLElement>(".list")!;
        expect(list.top).toBeCloseTo(trigger.getBoundingClientRect().bottom, 0);
        expect(list.bottom).toBeLessThanOrEqual(saveButton(el).getBoundingClientRect().top);
        expect(rows.scrollHeight - rows.clientHeight).toBeLessThanOrEqual(1);
      } finally {
        await resetPage();
      }
    },
  );

  it("starts on its own A4 invoice printer and reads it closed as its name and its paper", async () => {
    const el = await mount({ deliveryOptions: listed });
    expect(printerField(el).value).toBe("a4");
    expect(closedLine(el)).toEqual(["Office", "A4"]);
  });

  it("starts on the receipt printer when its invoice printer is not an A4, still listing the profile's A4s", async () => {
    const el = await mount({
      deliveryOptions: { ...listed, printers: listed.printers.filter((p) => p.own === null) },
    });
    expect(printerField(el).value).toBe("receipt");
    expect(closedText(el)).toBe("Receipt printer");
    expect(await openList(el)).toEqual([
      { heading: "A4 printers", rows: [["Annex"], ["Cellar"]] },
      { heading: "Receipt printers", rows: [["Receipt printer"]] },
    ]);
  });

  it("sends the A4 printer chosen by its id", async () => {
    const el = await mount({ deliveryOptions: listed });
    const sent = confirmations(el);
    await fillValid(el);
    await choose(el, "printer", "pp-annex");
    expect(closedLine(el)).toEqual(["Annex", "A4"]);
    saveButton(el).click();
    await el.updateComplete;
    expect(sent.map((detail) => detail.delivery)).toEqual([
      { medium: "a4", pagePrinterId: "pp-annex" },
    ]);
  });

  it("reopens on a saved A4 printer it still lists, and on its starting choice for one it no longer lists", async () => {
    const kept = await mount({
      deliveryOptions: listed,
      staged: true,
      savedDelivery: { medium: "a4", pagePrinterId: "pp-cellar" },
    });
    expect(printerField(kept).value).toBe("pp-cellar");
    expect(closedLine(kept)).toEqual(["Cellar", "A4"]);
    cleanupWidgets();
    const gone = await mount({
      deliveryOptions: listed,
      staged: true,
      savedDelivery: { medium: "a4", pagePrinterId: "pp-gone" },
    });
    expect(printerField(gone).value).toBe("a4");
  });

  it("opens a printer another device saved on its own starting choice, and one saved here on it", async () => {
    const options = { ...listed, deviceId: "till" };
    const elsewhere = await mount({
      deliveryOptions: options,
      staged: true,
      savedDelivery: { medium: "a4", pagePrinterId: "pp-cellar", deviceId: "phone" },
    });
    expect(printerField(elsewhere).value).toBe("a4");
    expect(closedLine(elsewhere)).toEqual(["Office", "A4"]);
    cleanupWidgets();
    const here = await mount({
      deliveryOptions: options,
      staged: true,
      savedDelivery: { medium: "a4", pagePrinterId: "pp-cellar", deviceId: "till" },
    });
    expect(printerField(here).value).toBe("pp-cellar");
  });

  it.each([
    { own: "without", printers: listed.printers.filter((p) => p.own === null), start: "receipt" },
    { own: "with", printers: listed.printers, start: "a4" },
  ])(
    "returns Print it from a saved email to its starting choice, $own its own A4 invoice printer",
    async ({ printers, start }) => {
      const el = await mount({
        deliveryOptions: { ...listed, printers, emailAvailable: true },
        staged: true,
        savedDelivery: { medium: "email", recipient: "ana@example.com" },
      });
      const sent = confirmations(el);
      await fillValid(el);
      await choose(el, "delivery", "print");
      expect(printerField(el).value).toBe(start);
      await choose(el, "printer", "pp-annex");
      await choose(el, "delivery", "email");
      await choose(el, "delivery", "print");
      expect(printerField(el).value).toBe("pp-annex");
      await choose(el, "printer", start);
      saveButton(el).click();
      await el.updateComplete;
      expect(sent.map((detail) => detail.delivery)).toEqual([
        start === "a4" ? { medium: "a4", pagePrinterId: "pp-office" } : { medium: "receipt" },
      ]);
    },
  );

  it("falls back to its own A4 invoice printer when a refused A4 printer is no longer listed", async () => {
    const el = await mount({ deliveryOptions: listed });
    const sent = confirmations(el);
    await fillValid(el);
    await choose(el, "printer", "pp-annex");
    saveButton(el).click();
    el.refusal = t("invoice.delivery_printer_changed");
    el.refusalField = "printer";
    el.deliveryOptions = {
      ...listed,
      printers: listed.printers.filter((p) => p.id !== "pp-annex"),
    };
    await el.updateComplete;
    expect(printerField(el).value).toBe("a4");
    saveButton(el).click();
    await el.updateComplete;
    expect(sent.map((detail) => detail.delivery)).toEqual([
      { medium: "a4", pagePrinterId: "pp-annex" },
      { medium: "a4", pagePrinterId: "pp-office" },
    ]);
  });

  describe("receipt printers by name", () => {
    // The server's name order: Bar before Terrace, so own-first ordering is visible.
    const bar = { id: "p-bar", name: "Bar", kind: "receipt", own: null } as const;
    const terrace = { id: "p-terrace", name: "Terrace", kind: "receipt", own: "receipt" } as const;
    const all: InvoiceDeliveryOptions = {
      ...listed,
      printers: [...listed.printers, bar, terrace],
    };
    const receiptOnly: InvoiceDeliveryOptions = { ...listed, printers: [bar, terrace] };

    it.each([
      {
        locale: "en",
        invoice: "This device's invoice printer",
        receipt: "This device's receipt printer",
      },
      {
        locale: "es",
        invoice: es["invoice.own_printer"],
        receipt: es["invoice.own_receipt_printer"],
      },
    ] as const)(
      "lists its own receipt printer first under Receipt printers, then the others by name ($locale)",
      async ({ locale, invoice, receipt }) => {
        const previous = currentLocale();
        setLocale(locale);
        try {
          const el = await mount({ deliveryOptions: all });
          expect(await openList(el)).toEqual([
            {
              heading: t("invoice.printers_a4"),
              rows: [["Office", invoice], ["Annex"], ["Cellar"]],
            },
            { heading: t("invoice.printers_receipt"), rows: [["Terrace", receipt], ["Bar"]] },
          ]);
        } finally {
          setLocale(previous);
        }
      },
    );

    it("heads Receipt printers with its own invoice printer when that is a receipt printer, and starts on it", async () => {
      const el = await mount({
        deliveryOptions: { ...receiptOnly, printers: [{ ...bar, own: "invoice" }, terrace] },
      });
      expect(await openList(el)).toEqual([
        {
          heading: "Receipt printers",
          rows: [
            ["Bar", "This device's invoice printer"],
            ["Terrace", "This device's receipt printer"],
          ],
        },
      ]);
      expect(printerField(el).value).toBe("p-bar");
      expect(closedLine(el)).toEqual(["Bar", "receipt paper"]);
    });

    it("starts on its own receipt printer with no invoice printer of its own, closed as its name and its paper in Spanish", async () => {
      const previous = currentLocale();
      setLocale("es");
      try {
        const el = await mount({ deliveryOptions: receiptOnly });
        expect(printerField(el).value).toBe("p-terrace");
        expect(closedLine(el)).toEqual(["Terrace", printerDetailWords("es-ES").receipt]);
      } finally {
        setLocale(previous);
      }
    });

    it("sends the receipt printer chosen by its id, its own receipt printer's included", async () => {
      const el = await mount({ deliveryOptions: all });
      const sent = confirmations(el);
      await fillValid(el);
      await choose(el, "printer", "p-bar");
      expect(closedLine(el)).toEqual(["Bar", "receipt paper"]);
      saveButton(el).click();
      await el.updateComplete;
      await choose(el, "printer", "p-terrace");
      saveButton(el).click();
      await el.updateComplete;
      expect(sent.map((detail) => detail.delivery)).toEqual([
        { medium: "receipt", printerId: "p-bar" },
        { medium: "receipt", printerId: "p-terrace" },
      ]);
    });

    it("reopens on a receipt printer this device saved", async () => {
      const el = await mount({
        deliveryOptions: { ...all, deviceId: "phone" },
        staged: true,
        savedDelivery: { medium: "receipt", printerId: "p-bar", deviceId: "phone" },
      });
      expect(printerField(el).value).toBe("p-bar");
      expect(closedLine(el)).toEqual(["Bar", "receipt paper"]);
    });

    it.each([
      { why: "another device saved it", printerId: "p-bar", deviceId: "till" },
      { why: "it is no longer offered", printerId: "p-gone", deviceId: "phone" },
    ])("opens a saved receipt printer on its starting choice when $why", async (saved) => {
      const el = await mount({
        deliveryOptions: { ...receiptOnly, deviceId: "phone" },
        staged: true,
        savedDelivery: { medium: "receipt", ...saved },
      });
      expect(printerField(el).value).toBe("p-terrace");
    });

    it("offers the list on a receipt-only profile without email, but not with only its own receipt printer", async () => {
      const el = await mount({ deliveryOptions: receiptOnly });
      expect(printerField(el)).not.toBeNull();
      cleanupWidgets();
      const alone = await mount({ deliveryOptions: { ...listed, printers: [terrace] } });
      expect(named(alone, "printer")).toBeNull();
    });

    it("keeps a receipt printer this device saved when the options cannot be read, and sends it back unchanged", async () => {
      const saved = { medium: "receipt", printerId: "p-bar", deviceId: "phone" } as const;
      const el = await mount({ deliveryOptions: null, staged: true, savedDelivery: saved });
      const sent = confirmations(el);
      expect(printerField(el).value).toBe("saved");
      expect(closedText(el)).toBe("Saved choice: receipt printer");
      await fillValid(el);
      saveButton(el).click();
      await el.updateComplete;
      expect(sent.map((detail) => detail.delivery)).toEqual([saved]);
    });

    it("saves its own invoice printer, a receipt printer, when it is the only choice and no list is shown", async () => {
      const el = await mount({
        deliveryOptions: { ...listed, printers: [{ ...bar, own: "invoice" }] },
      });
      const sent = confirmations(el);
      expect(named(el, "printer")).toBeNull();
      await fillValid(el);
      saveButton(el).click();
      await el.updateComplete;
      expect(sent.map((detail) => detail.delivery)).toEqual([
        { medium: "receipt", printerId: "p-bar" },
      ]);
    });

    it("saves its own invoice printer in place of a saved receipt-paper choice when it is the only choice and no list is shown", async () => {
      const el = await mount({
        deliveryOptions: { ...listed, deviceId: "phone", printers: [{ ...bar, own: "invoice" }] },
        staged: true,
        savedDelivery: { medium: "receipt", deviceId: "phone" },
      });
      const sent = confirmations(el);
      expect(named(el, "printer")).toBeNull();
      await fillValid(el);
      saveButton(el).click();
      await el.updateComplete;
      expect(sent.map((detail) => detail.delivery)).toEqual([
        { medium: "receipt", printerId: "p-bar" },
      ]);
    });

    it.each([
      { medium: "receipt", printerId: "p-bar", deviceId: "phone" },
      { medium: "a4", pagePrinterId: "pp-cellar", deviceId: "phone" },
    ] as const)(
      "treats a printer another device saved as elsewhere when the options cannot be read but this device's id is known ($medium)",
      async (saved) => {
        const el = await mount({
          deliveryOptions: null,
          deviceId: "till",
          staged: true,
          savedDelivery: saved,
        });
        const sent = confirmations(el);
        expect(printerField(el).value).toBe("receipt");
        await fillValid(el);
        saveButton(el).click();
        await el.updateComplete;
        expect(sent.map((detail) => detail.delivery)).toEqual([{ medium: "receipt" }]);
      },
    );
  });

  it("says under Printer that this device can no longer print invoices on the printer", async () => {
    const previous = currentLocale();
    try {
      for (const [locale, words] of [
        ["en", "This device can no longer print invoices on that printer."],
        ["es", es["invoice.delivery_printer_changed"]],
      ] as const) {
        setLocale(locale);
        const el = await mount({ deliveryOptions: listed });
        el.refusal = t("invoice.delivery_printer_changed");
        el.refusalField = "printer";
        await el.updateComplete;
        expect(printerField(el).error).toBe(words);
        cleanupWidgets();
      }
    } finally {
      setLocale(previous);
    }
  });
});

describe("till-invoice-details-screen layout and refusals", () => {
  const innerDialog = (el: TillInvoiceDetailsScreen) =>
    el.shadowRoot!.querySelector("wt-dialog")!.shadowRoot!.querySelector("dialog")!;

  it.each([
    { width: 390, locale: "en", theme: "light" as const },
    { width: 1280, locale: "es", theme: "light" as const },
    { width: 390, locale: "es", theme: "dark" as const },
    { width: 1280, locale: "en", theme: "dark" as const },
  ])(
    "keeps its width when field errors appear and gives the name field room at $width px in $locale, $theme",
    async ({ width, locale, theme }) => {
      const previousLocale = currentLocale();
      await page.viewport(width, 900);
      try {
        setLocale(locale);
        const { el } = await mountWidget<TillInvoiceDetailsScreen>(
          "till-invoice-details-screen",
          {},
          theme,
        );
        const dialog = innerDialog(el);
        const before = dialog.getBoundingClientRect().width;

        await fill(el, "legalName", "Ana Garcia");
        el.shadowRoot!.querySelector<HTMLElement>("[data-invoice-save]")!.click();
        await el.updateComplete;
        await Promise.all(
          [
            ...el.shadowRoot!.querySelectorAll<HTMLElement & { updateComplete: Promise<boolean> }>(
              "wt-input, wt-address-lookup, wt-foot-button-bar",
            ),
          ].map((child) => child.updateComplete),
        );
        expect(
          el.shadowRoot!.querySelector<HTMLElement & { error: string }>("wt-input[name=taxId]")!
            .error,
        ).toBe(EMPTY_REQUIRED);

        const body = dialog.querySelector<HTMLElement>(".body")!;
        const name = el
          .shadowRoot!.querySelector("wt-input[name=legalName]")!
          .shadowRoot!.querySelector("input")!;
        expect(window.innerWidth).toBe(width);
        expect(dialog.getBoundingClientRect().width).toBe(before);
        expect(name.getBoundingClientRect().width).toBeGreaterThanOrEqual(
          width === 390 ? 300 : 560,
        );
        expect(body.scrollWidth).toBeLessThanOrEqual(body.clientWidth);
        expect(dialog.getBoundingClientRect().left).toBeGreaterThanOrEqual(0);
        expect(dialog.getBoundingClientRect().right).toBeLessThanOrEqual(width);
      } finally {
        setLocale(previousLocale);
        await resetPage();
      }
    },
  );

  it("sets its fields and its foot button 12 px in on a phone, and its fields 12 px under the top bar", async () => {
    await page.viewport(390, 900);
    try {
      const el = await mount({ deliveryOptions: officeAndEmail });
      const dialog = innerDialog(el).getBoundingClientRect();
      const topBar = root(el).querySelector("wt-top-bar")!.getBoundingClientRect();
      const fields = root(el).querySelector("wt-invoice-recipient-fields")!.getBoundingClientRect();
      const save = saveButton(el).getBoundingClientRect();

      expect(dialog.width).toBe(390);
      expect([fields.left - dialog.left, dialog.right - fields.right]).toEqual([12, 12]);
      expect(fields.top - topBar.bottom).toBe(12);
      expect([save.left - dialog.left, save.width]).toEqual([12, 366]);
    } finally {
      await resetPage();
    }
  });

  it("holds its fields to the form width on a wide display", async () => {
    await page.viewport(1280, 800);
    try {
      const el = await mount({ deliveryOptions: officeAndEmail });
      const probe = document.createElement("div");
      probe.style.width = "var(--wt-form-max-width)";
      root(el).append(probe);
      const formWidth = probe.getBoundingClientRect().width;
      probe.remove();
      const fields = root(el).querySelector("wt-invoice-recipient-fields")!;

      expect(formWidth).toBeGreaterThan(0);
      expect(fields.getBoundingClientRect().width).toBeLessThanOrEqual(formWidth);
    } finally {
      await resetPage();
    }
  });

  it.each([
    { width: 390, locale: "en", theme: "light" as const },
    { width: 1280, locale: "es", theme: "light" as const },
    { width: 390, locale: "es", theme: "dark" as const },
    { width: 1280, locale: "en", theme: "dark" as const },
  ])(
    "keeps its width and stays on screen when a long refusal appears at $width px in $locale, $theme",
    async ({ width, locale, theme }) => {
      const previousLocale = currentLocale();
      await page.viewport(width, 900);
      try {
        setLocale(locale);
        const { el } = await mountWidget<TillInvoiceDetailsScreen>(
          "till-invoice-details-screen",
          {},
          theme,
        );
        const wtDialog = el.shadowRoot!.querySelector("wt-dialog")!;
        const dialog = innerDialog(el);
        const before = dialog.getBoundingClientRect().width;

        el.refusal = codeMessage("invoice.choice_locked");
        await el.updateComplete;
        await wtDialog.updateComplete;
        expect(bottomMessages(el)).toEqual([codeMessage("invoice.choice_locked")]);

        expect(window.innerWidth).toBe(width);
        expect(dialog.getBoundingClientRect().width).toBe(before);
        expect(dialog.scrollWidth).toBeLessThanOrEqual(dialog.clientWidth);
        expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
        expect(dialog.getBoundingClientRect().left).toBeGreaterThanOrEqual(0);
        expect(dialog.getBoundingClientRect().right).toBeLessThanOrEqual(width);
      } finally {
        setLocale(previousLocale);
        await resetPage();
      }
    },
  );

  it.each(["en", "es-ES"])(
    "puts a server field refusal under its field with a generic bottom message in %s",
    async (locale) => {
      setLocale(locale);
      const el = await mountDialog();
      await fill(el, "taxId", "12345678Z");
      await fill(el, "legalName", "Ana Garcia");
      await fill(el, "address", "1 Main Street");
      await fill(el, "postalCode", "28013");
      await fill(el, "locality", "Madrid");
      await fill(el, "province", "Madrid");
      el.refusal = "Check the customer name";
      el.refusalField = "legalName";
      await el.updateComplete;

      expect(
        el.shadowRoot!.querySelector<HTMLElement & { error: string }>("wt-input[name=legalName]")!
          .error,
      ).toBe("Check the customer name");
      expect(bottomMessages(el).join(" ")).toBe(invalidFieldsMessage(1));
      expect(
        el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>("[data-invoice-save]")!
          .disabled,
      ).toBe(false);

      el.refusalField = "";
      await el.updateComplete;
      expect(bottomMessages(el).join(" ")).toBe("Check the customer name");
    },
  );

  it("keeps the foot's buttons in the panel's footer while the longer address form scrolls", async () => {
    const el = await mountDialog();
    expect(
      el
        .shadowRoot!.querySelector("wt-foot-button-bar [data-invoice-save]")!
        .closest("[slot=footer]"),
    ).not.toBeNull();
  });

  it("retains an unscoped server refusal alongside local field errors", async () => {
    const el = await mountDialog();
    el.refusal = "The server could not be reached";
    el.refusalField = "";
    await el.updateComplete;
    await fill(el, "legalName", "Ana Garcia");
    el.shadowRoot!.querySelector<HTMLElement>("[data-invoice-save]")!.click();
    await el.updateComplete;

    expect(bottomMessages(el).join(" ")).toBe(
      `${invalidFieldsMessage(5)} The server could not be reached`,
    );
  });
});

describe("till-invoice-details-screen going back to a receipt", () => {
  it("offers no way back unless it is told the bill is already a full invoice", async () => {
    const el = await mountDialog();
    expect(el.shadowRoot!.querySelector("[data-invoice-simplified]")).toBeNull();
  });

  it.each([
    ["en", en["invoice.choose_receipt"]],
    ["es-ES", es["invoice.choose_receipt"]],
  ])("asks for a simplified invoice from the foot's link in %s", async (locale, label) => {
    setLocale(locale);
    const { el } = await mountWidget<TillInvoiceDetailsScreen>("till-invoice-details-screen", {
      offerSimplified: true,
    });
    const asked: Event[] = [];
    el.addEventListener("invoice-recipient-simplified", (event) => asked.push(event));
    const action = el.shadowRoot!.querySelector<HTMLElement>(
      "wt-foot-button-bar > [data-invoice-simplified]",
    )!;
    expect(action.getAttribute("slot")).toBe("link");
    expect(action.getAttribute("variant")).toBe("ghost");
    expect(action.textContent!.trim()).toBe(label);

    action.click();

    expect(asked).toHaveLength(1);
    expect([asked[0]!.bubbles, asked[0]!.composed]).toEqual([true, true]);
  });
});

describe("till-invoice-details-screen's saved email and a different customer", () => {
  const opened = {
    taxId: "12345678Z",
    legalName: "Ana Garcia",
    address: "1 Main Street, 28013 Madrid, Madrid",
    countryCode: "ES",
  };
  const savedEmail = { medium: "email", recipient: "ana@example.com" } as const;
  const emailValue = (el: TillInvoiceDetailsScreen) =>
    named<HTMLElementTagNameMap["wt-input"]>(el, "email")!.value;

  it("empties the opened customer's email once the tax number names someone else, and gives it back for the opened customer", async () => {
    const el = await mount({
      deliveryOptions: officeAndEmail,
      staged: true,
      savedRecipient: opened,
      savedDelivery: savedEmail,
    });
    const sent = confirmations(el);
    expect(emailValue(el)).toBe("ana@example.com");

    await type(el, "taxId", "87654321X");
    expect(emailValue(el)).toBe("");
    saveButton(el).click();
    await el.updateComplete;
    expect(sent).toEqual([]);

    await type(el, "taxId", "12345678Z");
    expect(emailValue(el)).toBe("ana@example.com");

    await choose(el, "identifierType", "passport");
    await choose(el, "identifierCountryCode", "FR");
    expect(emailValue(el)).toBe("");
    await type(el, "email", "billing@example.org");
    saveButton(el).click();
    await el.updateComplete;
    expect(sent.map((detail) => detail.delivery)).toEqual([
      { medium: "email", recipient: "billing@example.org" },
    ]);
  });

  it("keeps an email typed on this visit when the customer changes", async () => {
    const el = await mount({
      deliveryOptions: officeAndEmail,
      staged: true,
      savedRecipient: opened,
      savedDelivery: savedEmail,
    });
    const sent = confirmations(el);
    await type(el, "email", "accounts@example.org");
    await type(el, "taxId", "87654321X");
    expect(emailValue(el)).toBe("accounts@example.org");
    saveButton(el).click();
    await el.updateComplete;
    expect(sent.map((detail) => detail.delivery)).toEqual([
      { medium: "email", recipient: "accounts@example.org" },
    ]);
  });

  it("sends a saved email it cannot offer only to the opened customer: another one starts where an unsaved invoice would", async () => {
    const el = await mount({
      deliveryOptions: office,
      staged: true,
      savedRecipient: opened,
      savedDelivery: savedEmail,
    });
    const sent = confirmations(el);
    const printer = () => named<HTMLElementTagNameMap["wt-combobox"]>(el, "printer")!;
    expect(printer().value).toBe("saved");

    await type(el, "taxId", "87654321X");
    expect(printer().value).toBe("a4");
    saveButton(el).click();
    await el.updateComplete;
    expect(sent.map((detail) => detail.delivery)).toEqual([
      { medium: "a4", pagePrinterId: "pp-1" },
    ]);

    await type(el, "taxId", "12345678Z");
    expect(printer().value).toBe("saved");
  });
});
