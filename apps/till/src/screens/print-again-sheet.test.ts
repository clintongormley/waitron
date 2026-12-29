import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { LitElement, nothing } from "lit";
import { baseStyles } from "@waitron/ui";
import { installedContentLanguagePresentation } from "@waitron/country-packs";
import { languageDisplayName } from "@waitron/shared";
import type { WtCombobox, WtRowActions } from "@waitron/ui";
import { actionSheetPart, chooseOption, slidIn } from "@waitron/ui/src/test-helpers.js";
import { printerDetailWords } from "@waitron/ui/src/i18n/printer-detail.js";
import {
  cleanupWidgets,
  mountWidget,
  shownGroups,
  sizeActionsAsTheTill,
} from "../widgets/test-helpers.js";
import { setLocale } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import { equipmentItem, roleOf } from "../../test/pay-equipment-fixtures.js";
import { firstReadNoticeStyles } from "../widgets/first-read-notice.js";
import type { RoleEquipment } from "../api/device-session-api.js";
import type { InvoiceDeliveryStatus } from "../api/invoice-delivery-api.js";
import {
  PrintAgainSheet,
  foundPrintAgainView,
  printAgainPrinters,
  printAgainSheetStyles,
  type FoundReceiptPrint,
  type PrintAgain,
  type PrintAgainView,
} from "./print-again-sheet.js";

/** The sheet's refusal: the shared row's own error line, above Print. */
const refusalLine = (root: ShadowRoot) =>
  root
    .querySelector("wt-form-actions")
    ?.shadowRoot?.querySelector<HTMLElement>('[role="alert"][data-error]') ?? null;
const bar = equipmentItem("bar", "Bar", { kind: "receipt" });
const patio = equipmentItem("patio", "Patio", { kind: "receipt" });
const terrace = equipmentItem("terrace", "Terrace", { kind: "receipt" });
const held = equipmentItem("belt", "Belt", {
  kind: "receipt",
  portable: true,
  heldBy: { deviceId: "other", deviceName: "Phone 2", personName: null },
});
const off = equipmentItem("off", "Kitchen", { kind: "receipt", available: false });

class SheetHost extends LitElement {
  static override styles = [baseStyles, firstReadNoticeStyles, printAgainSheetStyles];
  readonly sheet = new PrintAgainSheet(this);
  view!: PrintAgainView;
  override connectedCallback() {
    super.connectedCallback();
    sizeActionsAsTheTill(this);
  }
  override render() {
    return this.sheet.render(this.view);
  }
}
customElements.define("print-again-test-host", SheetHost);

beforeEach(() => setLocale("en-GB"));
afterEach(() => cleanupWidgets());

async function opened(props: Partial<PrintAgainView>, theme?: "light" | "dark") {
  const print = vi.fn<PrintAgain>().mockResolvedValue(undefined);
  const view: PrintAgainView = {
    hint: "Terrace",
    printers: [],
    languages: [],
    defaultLanguage: "",
    note: nothing,
    busy: false,
    print,
    opened: () => {},
    ...props,
  };
  const { el } = await mountWidget<SheetHost>("print-again-test-host", { view }, theme);
  const root = el.shadowRoot!;
  await userEvent.click(root.querySelector<HTMLElement>("[data-test=reprint]")!);
  await el.updateComplete;
  await slidIn(actionSheetPart(root.querySelector("wt-row-actions")!.shadowRoot!));
  const box = (name: string) => root.querySelector<WtCombobox>(`wt-combobox[name=${name}]`);
  const button = () => root.querySelector<HTMLElement>("[data-print-again]")!;
  const open = () => root.querySelector("wt-row-actions")!.hasAttribute("data-open");
  return { el, root, print: props.print ?? print, box, button, open };
}

it("lists the device's own receipt printer first, then the others it may use by name", () => {
  const role = roleOf("receipt", terrace, [terrace, patio, held, off, bar]);
  expect(printAgainPrinters(role, true, [])).toEqual([
    { id: "terrace", name: "Terrace", whole: false, own: true },
    { id: "bar", name: "Bar", whole: false },
    { id: "patio", name: "Patio", whole: false },
  ]);
});

it("lists no receipt printer when no receipt can print, and a full invoice's own printers after them", () => {
  const role = roleOf("receipt", terrace, [terrace, bar]);
  const office = { id: "office", name: "Office", kind: "a4" as const };
  expect(printAgainPrinters(role, false, [office])).toEqual([
    { id: "office", name: "Office", whole: true, a4: true },
  ]);
  expect(printAgainPrinters(role, true, [office, { ...terrace, kind: "receipt" }])).toEqual([
    { id: "terrace", name: "Terrace", whole: false, own: true },
    { id: "bar", name: "Bar", whole: false },
    { id: "office", name: "Office", whole: true, a4: true },
  ]);
});

it("groups the printers as a full invoice does: A4, then receipt with the device's own first", async () => {
  const { box } = await opened({
    printers: printAgainPrinters(roleOf("receipt", terrace, [terrace, bar, patio]), true, [
      { id: "upstairs", name: "Upstairs office", kind: "a4" },
      { id: "office", name: "Office", kind: "a4" },
      { id: "kitchen", name: "Kitchen", kind: "receipt" },
    ]),
  });
  expect(box("printerId")!.value).toBe("terrace");
  expect(await shownGroups(box("printerId")!)).toEqual([
    ["A4 printers", ["Office A4", "Upstairs office A4"]],
    [
      "Receipt printers",
      [
        "TerraceThis device's receipt printer receipt paper",
        "Bar receipt paper",
        "Kitchen receipt paper",
        "Patio receipt paper",
      ],
    ],
  ]);
});

it("opens on the device's printer and the receipt's language, naming each language alone", async () => {
  const { root, box, button } = await opened({
    printers: printAgainPrinters(roleOf("receipt", terrace, [terrace, bar]), true, []),
    languages: ["es-ES", "en-GB"],
    defaultLanguage: "en-GB",
  });
  expect(root.querySelector("[data-print-again-title]")!.textContent!.trim()).toBe("Print again");
  expect(box("printerId")!.value).toBe("terrace");
  expect(box("printerId")!.options.map((option) => option.label)).toEqual(["Terrace", "Bar"]);
  expect(box("language")!.value).toBe("en-GB");
  expect(box("language")!.options.map((option) => option.label)).toEqual(["Spanish", "English"]);
  expect(button().textContent!.trim()).toBe("Print on Terrace");
});

it.each(["en-GB", "es-ES"])(
  "opens a found receipt's copy in the guest's language, naming every language alone (till in %s)",
  async (tillLocale) => {
    setLocale(tillLocale);
    const view = foundPrintAgainView(
      {
        invoicePrintersEnabled: true,
        canPrintReceipt: true,
        receiptCopiesOnly: false,
        result: { invoiceType: "F2", locale: "en-GB" },
        receiptEquipment: roleOf("receipt", terrace, [terrace]),
        copyLanguages: ["es-ES", "en-GB"],
        invoiceLocale: "es-ES",
        deliveryBusy: false,
        originalReceiptBusy: false,
        invoicePrinterLoading: false,
        invoicePrinterReadFailed: false,
      },
      "duplicate",
      () => {},
    );
    const { box } = await opened(view);
    expect(box("language")!.value).toBe("en-GB");
    const name = (code: string) =>
      languageDisplayName(code, tillLocale, true, installedContentLanguagePresentation());
    expect(box("language")!.options.map((option) => option.label)).toEqual([
      name("es-ES"),
      name("en-GB"),
    ]);
  },
);

it("shows no Language when only one language is offered", async () => {
  const { box } = await opened({
    printers: printAgainPrinters(roleOf("receipt", terrace, [terrace]), true, []),
    languages: ["es-ES"],
    defaultLanguage: "es-ES",
  });
  expect(box("printerId")).not.toBeNull();
  expect(box("language")).toBeNull();
});

it("prints on the printer and in the language chosen, then closes", async () => {
  const { print, box, button, open } = await opened({
    printers: printAgainPrinters(roleOf("receipt", terrace, [terrace, bar]), true, []),
    languages: ["es-ES", "en-GB"],
    defaultLanguage: "en-GB",
  });
  await chooseOption(box("printerId")!, "bar");
  await chooseOption(box("language")!, "es-ES");
  expect(button().textContent!.trim()).toBe("Print on Bar");
  await userEvent.click(button());
  await vi.waitFor(() => expect(open()).toBe(false));
  expect(print).toHaveBeenCalledExactlyOnceWith({
    printerId: "bar",
    whole: false,
    language: "es-ES",
  });
});

it("names each printer plainly with its paper in grey, in Spanish too", async () => {
  setLocale("es-ES");
  const { box } = await opened({
    printers: printAgainPrinters(roleOf("receipt", terrace, [terrace, bar]), true, [
      { id: "office", name: "Office", kind: "a4" },
    ]),
    languages: ["es-ES"],
    defaultLanguage: "es-ES",
  });
  expect(box("printerId")!.options.map((option) => [option.label, option.trailing])).toEqual([
    ["Office", "A4"],
    ["Terrace", printerDetailWords("es-ES").receipt],
    ["Bar", printerDetailWords("es-ES").receipt],
  ]);
});

it("prints a full invoice on an A4 printer whole, with no language", async () => {
  const { print, box, button } = await opened({
    printers: printAgainPrinters(roleOf("receipt", terrace, [terrace]), true, [
      { id: "office", name: "Office", kind: "a4" },
    ]),
    languages: ["es-ES", "en-GB"],
    defaultLanguage: "en-GB",
  });
  expect(box("printerId")!.options.map((option) => [option.label, option.trailing])).toEqual([
    ["Office", "A4"],
    ["Terrace", "receipt paper"],
  ]);
  await chooseOption(box("printerId")!, "office");
  expect(box("language")).toBeNull();
  await userEvent.click(button());
  expect(print).toHaveBeenCalledExactlyOnceWith({ printerId: "office", whole: true });
});

it("shows a refusal inside the sheet and keeps it open", async () => {
  const { root, button, open } = await opened({
    printers: printAgainPrinters(roleOf("receipt", terrace, [terrace]), true, []),
    print: vi.fn().mockResolvedValue("That receipt printer is unavailable."),
  });
  await userEvent.click(button());
  await vi.waitFor(() =>
    expect(refusalLine(root)?.textContent?.trim()).toBe("That receipt printer is unavailable."),
  );
  expect(refusalLine(root)!.getAttribute("role")).toBe("alert");
  expect(root.querySelector("wt-form-actions")!.error).toBe("That receipt printer is unavailable.");
  expect(root.querySelector(".print-again-content [role=alert]")).toBeNull();
  expect(open()).toBe(true);
});

it("draws a refusal as the red line above Print, in both themes", async () => {
  for (const theme of ["light", "dark"] as const) {
    const { root, button } = await opened(
      {
        printers: printAgainPrinters(roleOf("receipt", terrace, [terrace]), true, []),
        print: vi.fn().mockResolvedValue("That receipt printer is unavailable."),
      },
      theme,
    );
    await userEvent.click(button());
    const refusal = await vi.waitFor(() => refusalLine(root)!);
    expect(refusal.getAttribute("role"), theme).toBe("alert");
    expect(refusal.textContent!.trim(), theme).toBe("That receipt printer is unavailable.");
    expect(refusal.checkVisibility(), theme).toBe(true);
    const print = root.querySelector("[data-print-again]")!.getBoundingClientRect();
    expect(refusal.getBoundingClientRect().bottom, theme).toBeLessThanOrEqual(print.top);
    cleanupWidgets();
  }
});

/** What `value`, a CSS value naming tokens, computes to as `property` beside `beside`. */
function resolved(beside: Element, property: "color" | "fontWeight", value: string): string {
  const probe = document.createElement("span");
  probe.style[property] = value;
  beside.after(probe);
  const computed = getComputedStyle(probe)[property];
  probe.remove();
  return computed;
}

it.each(["light", "dark"] as const)(
  "draws its title at the frame's line height and bold weight, and each dropdown 16px bold with a 16px arrow in the text colour, in the %s theme",
  async (theme) => {
    const { root } = await opened(
      {
        printers: printAgainPrinters(roleOf("receipt", terrace, [terrace, bar]), true, []),
        languages: ["es-ES", "en-GB"],
        defaultLanguage: "en-GB",
      },
      theme,
    );
    const heading = root.querySelector("[data-print-again-title]")!;
    const title = getComputedStyle(heading);
    expect(parseFloat(title.lineHeight) / parseFloat(title.fontSize)).toBeCloseTo(1.35, 2);
    const bold = resolved(heading, "fontWeight", "var(--wt-font-weight-bold)");
    expect(bold).toBe("600");
    expect(title.fontWeight).toBe(bold);
    const text = resolved(heading, "color", "var(--wt-color-text)");
    const boxes = [...root.querySelectorAll<WtCombobox>(".print-again-content wt-combobox")];
    expect(boxes).toHaveLength(2);
    for (const box of boxes) {
      const arrow = box.shadowRoot!.querySelector<HTMLElement>("[part=chevron]")!;
      expect(arrow.getBoundingClientRect().width, theme).toBe(16);
      expect(arrow.getBoundingClientRect().height, theme).toBe(16);
      expect(getComputedStyle(arrow).color, theme).toBe(text);
      const value = getComputedStyle(box.shadowRoot!.querySelector("[part=value]")!);
      expect(value.fontSize, theme).toBe("16px");
      expect(value.fontWeight, theme).toBe(bold);
    }
  },
);

it("keeps its two dropdowns 6px apart, and 24px under Print on a phone", async () => {
  const before = { width: window.innerWidth, height: window.innerHeight };
  try {
    await page.viewport(390, 844);
    const { el, root, box, button } = await opened({
      printers: printAgainPrinters(roleOf("receipt", terrace, [terrace, bar]), true, []),
      languages: ["es-ES", "en-GB"],
      defaultLanguage: "en-GB",
    });
    const step = root.querySelector("wt-row-actions")!.shadowRoot!.querySelector("wt-step-sheet")!;
    await vi.waitFor(() => expect(step.hasAttribute("data-sheet-panel")).toBe(false));
    await el.updateComplete;
    const sheet = step.shadowRoot!.querySelector(".sheet")!.getBoundingClientRect();
    const printer = box("printerId")!.getBoundingClientRect();
    const language = box("language")!.getBoundingClientRect();
    expect(language.top - printer.bottom).toBeCloseTo(6, 1);
    expect(sheet.bottom - button().getBoundingClientRect().bottom).toBeCloseTo(24, 1);
  } finally {
    await page.viewport(before.width, before.height);
  }
});

it.each(["light", "dark"] as const)(
  "paints the row under Print in the sheet's own surface, whatever surface the screen gives form rows, in the %s theme",
  async (theme) => {
    const { el, root } = await opened(
      { printers: printAgainPrinters(roleOf("receipt", terrace, [terrace]), true, []) },
      theme,
    );
    // The receipt screen's card gives its form rows the page background.
    el.style.setProperty("--wt-form-actions-surface", "var(--wt-color-bg)");
    const sheet = root
      .querySelector("wt-row-actions")!
      .shadowRoot!.querySelector("wt-step-sheet")!
      .shadowRoot!.querySelector(".sheet")!;
    expect(getComputedStyle(root.querySelector("wt-form-actions")!).backgroundColor).toBe(
      getComputedStyle(sheet).backgroundColor,
    );
  },
);

it("leaves out the device's own printer while it is switched off", () => {
  const terraceOff = { ...terrace, available: false };
  expect(printAgainPrinters(roleOf("receipt", terraceOff, [terraceOff, bar]), true, [])).toEqual([
    { id: "bar", name: "Bar", whole: false },
  ]);
  expect(printAgainPrinters(roleOf("receipt", terrace, []), true, [])).toEqual([
    { id: "terrace", name: "Terrace", whole: false, own: true },
  ]);
});

/** A receipt found from Find a bill, on its bill unless `ticket` says otherwise. */
function foundView(
  role: RoleEquipment | undefined,
  read: Partial<{ failed: boolean }> = {},
  designation: "original" | "duplicate" | null = "duplicate",
  ticket: Partial<{
    receiptCopiesOnly: boolean;
    result: { invoiceType: "F1" | "F2" | "R1" };
    deliveries: InvoiceDeliveryStatus;
    printAgain: FoundReceiptPrint;
  }> = {},
) {
  const opened = vi.fn();
  const view = foundPrintAgainView(
    {
      invoicePrintersEnabled: true,
      canPrintReceipt: true,
      receiptCopiesOnly: false,
      result: { invoiceType: "F2" },
      ...ticket,
      receiptEquipment: role,
      copyLanguages: [],
      invoiceLocale: "en-GB",
      deliveryBusy: false,
      originalReceiptBusy: false,
      invoicePrinterLoading: false,
      invoicePrinterReadFailed: read.failed ?? false,
    },
    designation,
    opened,
  );
  return { view, opened };
}

it("offers a copy the other receipt printers without a note when the device has none assigned, and says so when none is usable", async () => {
  const listed = await opened(foundView(roleOf("receipt", null, [bar])).view);
  expect(listed.box("printerId")!.options.map((option) => option.label)).toEqual(["Bar"]);
  expect(listed.button().hasAttribute("disabled")).toBe(false);
  expect(listed.root.querySelector(".print-again-content [data-test]")).toBeNull();
  cleanupWidgets();
  const none = await opened(foundView(roleOf("receipt", null, [held, off])).view);
  expect(none.box("printerId")).toBeNull();
  expect(none.button().hasAttribute("disabled")).toBe(true);
  expect(none.root.querySelector("[data-test=receipt-no-printer]")!.textContent!.trim()).toBe(
    "This device has no receipt printer assigned to print the copy.",
  );
});

it("offers a bill's original no other receipt printer when the device has none assigned, and says so", async () => {
  const { root, box, button } = await opened(
    foundView(roleOf("receipt", null, [bar]), {}, "original").view,
  );
  expect(box("printerId")).toBeNull();
  expect(button().hasAttribute("disabled")).toBe(true);
  expect(root.querySelector("[data-test=receipt-no-printer]")!.textContent!.trim()).toBe(
    "No receipt printer is assigned to this device.",
  );
});

const deliveryOf = (status: "queued" | "sending" | "failed") =>
  ({ current: { status }, actions: { print: null } }) as unknown as InvoiceDeliveryStatus;
const own = { receiptCopiesOnly: true };

it("offers a bill's original listed as not delivered every usable receipt printer, by the route that takes one", async () => {
  const printAgain = vi.fn(async () => undefined);
  const { view } = foundView(roleOf("receipt", null, [bar]), {}, "original", {
    deliveries: { ...deliveryOf("failed"), undelivered: true },
    printAgain,
  });
  const { root, box, button } = await opened(view);
  expect(box("printerId")!.options.map((option) => option.label)).toEqual(["Bar"]);
  expect(button().hasAttribute("disabled")).toBe(false);
  expect(root.querySelector("[data-test=receipt-no-printer]")).toBeNull();
  await view.print({ whole: false, printerId: bar.id });
  expect(printAgain).toHaveBeenCalledExactlyOnceWith({ whole: false, printerId: bar.id }, false);
});

it.each([
  ["a bill's receipt that is queued", {}, "queued"],
  ["a bill's receipt that is being sent", {}, "sending"],
  ["a guest's own receipt that prints nothing", own, "queued"],
] as const)("says %s is already waiting", async (_, ticket, status) => {
  const { view } = foundView(roleOf("receipt", bar, [bar]), {}, null, {
    ...ticket,
    deliveries: deliveryOf(status),
  });
  const { root, button } = await opened(view);
  expect(button().hasAttribute("disabled")).toBe(true);
  expect(root.querySelector(".print-again-content .note")!.textContent!.trim()).toBe(
    "This receipt is already waiting for delivery.",
  );
});

it.each([
  ["a bill's receipt that prints a copy", "duplicate", {}, "queued"],
  ["a bill's receipt whose delivery failed", null, {}, "failed"],
  ["a guest's own receipt that prints a copy", "duplicate", own, "queued"],
  ["a full invoice", null, { result: { invoiceType: "F1" } }, "queued"],
] as const)("does not say %s is already waiting", (_, designation, ticket, status) => {
  const { view } = foundView(roleOf("receipt", bar, [bar]), {}, designation, {
    ...ticket,
    deliveries: deliveryOf(status),
  });
  expect(view.note).toBe(nothing);
});

it("offers an orderless corrective invoice's original, which goes by the route that takes a printer, every usable receipt printer", async () => {
  const { root, box, button } = await opened(
    foundView(roleOf("receipt", null, [bar]), {}, "original", {
      receiptCopiesOnly: true,
      result: { invoiceType: "R1" },
    }).view,
  );
  expect(box("printerId")!.options.map((option) => option.label)).toEqual(["Bar"]);
  expect(button().hasAttribute("disabled")).toBe(false);
  expect(root.querySelector(".print-again-content [data-test]")).toBeNull();
});

const barOff = { ...bar, available: false };
it.each([
  ["another printer when its own is off", roleOf("receipt", barOff, [barOff, patio]), {}, "Patio"],
  ["its own printer, off, when it lists none", roleOf("receipt", barOff, [barOff]), {}, "Bar"],
  ["the first listed when it has none of its own", roleOf("receipt", null, [patio]), {}, "Patio"],
  ["its own printer while it is on", roleOf("receipt", patio, [bar, patio]), {}, "Patio"],
  ["no printer when it has none to list", roleOf("receipt", null, []), {}, ""],
  [
    "the other printer when its own holds the original",
    roleOf("receipt", bar, [bar, patio]),
    { deliveries: { ...deliveryOf("queued"), stuckPrinterId: "bar" } },
    "Patio",
  ],
] as const)("names on the row %s, as the sheet opens on it", async (_, role, ticket, name) => {
  const { view } = foundView(role, {}, "duplicate", ticket);
  expect(view.hint).toBe(name);
  const { box } = await opened(view);
  if (view.printers.length > 0) expect(box("printerId")!.value).toBe(name.toLowerCase());
});

it.each(["original", "duplicate"] as const)(
  "names the office printer on the row of a full invoice whose %s prints only whole, as the sheet opens on it",
  async (designation) => {
    const print = { designation, printers: [{ id: "a4", name: "Office", kind: "a4" }] };
    const { view } = foundView(roleOf("receipt", bar, [bar]), {}, null, {
      result: { invoiceType: "F1" },
      deliveries: { current: null, actions: { print } } as unknown as InvoiceDeliveryStatus,
    });
    expect((await opened(view)).box("printerId")!.value).toBe("a4");
    expect(view.hint).toBe("Office");
  },
);

it("names no printer on the row of a receipt already waiting, though its own is off", () => {
  const { view } = foundView(roleOf("receipt", barOff, [barOff, patio]), {}, null, {
    deliveries: deliveryOf("queued"),
  });
  expect(view.hint).toBe("");
});

it.each([
  [
    "no receipt printer",
    roleOf("receipt", null, []),
    "No receipt printer is available to this device.",
  ],
  [
    "its own printer switched off",
    roleOf("receipt", { ...terrace, available: false }, []),
    "Terrace is switched off, and this device has no other receipt printer.",
  ],
])("says why it cannot print when the device has %s", async (_, role, words) => {
  const { root, button } = await opened(foundView(role).view);
  expect(root.querySelector("wt-combobox[name=printerId]")).toBeNull();
  expect(button().hasAttribute("disabled")).toBe(true);
  expect(root.querySelector(".print-again-content")!.textContent).toContain(words);
});

const stuckAtBar = { deliveries: { ...deliveryOf("queued"), stuckPrinterId: "bar" } };
it.each([
  ["a copy", "duplicate", {}],
  ["an original stuck at a printer", "original", stuckAtBar],
] as const)(
  "says for %s the printers could not be read, and Retry reads them again",
  async (_, designation, ticket) => {
    const { view, opened: read } = foundView(undefined, { failed: true }, designation, ticket);
    const { root } = await opened(view);
    const notice = root.querySelector("[data-test=receipt-printers-unread]")!;
    expect(notice.textContent).toContain("The receipt printers could not be loaded.");
    read.mockClear();
    await userEvent.click(notice.querySelector("wt-button")!);
    expect(read).toHaveBeenCalledOnce();
  },
);

it("draws Print as the filled primary button with its printer icon, in both themes", async () => {
  for (const theme of ["light", "dark"] as const) {
    const { el, button } = await opened(
      { printers: printAgainPrinters(roleOf("receipt", terrace, [terrace]), true, []) },
      theme,
    );
    const filled = document.createElement("wt-button");
    filled.variant = "primary";
    el.after(filled);
    await filled.updateComplete;
    const print = button() as HTMLElement & { updateComplete: Promise<unknown> };
    await print.updateComplete;
    const control = print.shadowRoot!.querySelector("button")!;
    expect(getComputedStyle(control).backgroundColor, theme).toBe(
      getComputedStyle(filled.shadowRoot!.querySelector("button")!).backgroundColor,
    );
    expect(control.querySelector("wt-icon[name=printer]"), theme).not.toBeNull();
    filled.remove();
    cleanupWidgets();
  }
});

/** Opens the sheet at `width` × `height` with the Print again row `row` px wide, `left` px in and
 * `top` px down, once its wide panel is placed. */
async function openedWide(
  [width, height]: readonly [number, number],
  { row, left, top = 0 }: { row: number; left: number; top?: number },
  props: Partial<PrintAgainView> = {},
) {
  await page.viewport(width, height);
  const { el } = await mountWidget<SheetHost>("print-again-test-host", {
    view: {
      hint: "Terrace",
      printers: printAgainPrinters(roleOf("receipt", terrace, [terrace, bar]), true, []),
      languages: ["es-ES", "en-GB"],
      defaultLanguage: "en-GB",
      note: nothing,
      busy: false,
      print: vi.fn<PrintAgain>(),
      opened: () => {},
      ...props,
    },
  });
  Object.assign(el.style, {
    display: "block",
    width: `${row}px`,
    marginLeft: `${left}px`,
    marginTop: `${top}px`,
  });
  const opener = el.shadowRoot!.querySelector<HTMLElement>("[data-test=reprint]")!;
  await userEvent.click(opener);
  const step = el
    .shadowRoot!.querySelector("wt-row-actions")!
    .shadowRoot!.querySelector("wt-step-sheet")!;
  await vi.waitFor(() => {
    expect(step.hasAttribute("data-sheet-panel")).toBe(true);
    expect(step.hasAttribute("data-placing")).toBe(false);
  });
  await slidIn(step.shadowRoot!.querySelector(".sheet")!);
  return {
    el,
    tile: () => opener.getBoundingClientRect(),
    panel: () => step.shadowRoot!.querySelector(".sheet")!.getBoundingClientRect(),
    rows: () => step.shadowRoot!.querySelector<HTMLElement>(".rows")!,
  };
}

const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));

/** Sends a print the sheet refuses, and waits for the refusal to show and the panel, grown by it,
 * to be placed again: the step sheet places it in the frame after its resize is reported. */
async function refused(el: SheetHost) {
  await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-print-again]")!);
  await vi.waitFor(() => expect(refusalLine(el.shadowRoot!)).not.toBeNull());
  for (let count = 0; count < 3; count++) await frame();
}

const refusing = (): Partial<PrintAgainView> => ({
  print: vi.fn<PrintAgain>().mockResolvedValue("That receipt printer is unavailable."),
});

it("draws its wide panel as wide as the Print again row and lined up with it", async () => {
  const before = { width: window.innerWidth, height: window.innerHeight };
  try {
    for (const [width, height, row, left] of [
      [800, 1280, 360, 220],
      [600, 800, 576, 12],
    ] as const) {
      const { tile, panel } = await openedWide([width, height], { row, left });
      expect(panel().width, `${width}x${height}`).toBeCloseTo(tile().width, 0);
      expect(panel().left, `${width}x${height}`).toBeCloseTo(tile().left, 0);
      cleanupWidgets();
    }
  } finally {
    await page.viewport(before.width, before.height);
  }
});

it.each([
  ["two fields", () => ({}), false],
  ["one field", () => ({ languages: ["es-ES"], defaultLanguage: "es-ES" }), false],
  ["a refusal", refusing, true],
] as const)(
  "starts its panel on a sideways phone at the Print again row's top, with %s",
  async (_, props, refuse) => {
    const before = { width: window.innerWidth, height: window.innerHeight };
    try {
      const { el, tile, panel } = await openedWide(
        [844, 390],
        { row: 360, left: 460, top: 90 },
        props(),
      );
      if (refuse) await refused(el);
      expect(panel().top).toBeCloseTo(tile().top, 0);
      expect(panel().top).toBeGreaterThanOrEqual(tile().top - 0.5);
      expect(panel().bottom).toBeLessThanOrEqual(innerHeight);
      expect(panel().left).toBeCloseTo(tile().left, 0);
      const print = el.shadowRoot!.querySelector<HTMLElement>("[data-print-again]")!;
      print.scrollIntoView({ block: "nearest" });
      // Scrolled into view, the button may sit a fraction of a pixel past the scroller's edge.
      expect(print.getBoundingClientRect().bottom).toBeLessThanOrEqual(panel().bottom + 0.5);
      expect(print.getBoundingClientRect().top).toBeGreaterThanOrEqual(panel().top);
    } finally {
      await page.viewport(before.width, before.height);
    }
  },
);

it("fits a refusal's Print button and the space under it in its panel on a sideways phone, unscrolled", async () => {
  const before = { width: window.innerWidth, height: window.innerHeight };
  try {
    const { el, tile, panel, rows } = await openedWide(
      [844, 390],
      { row: 360, left: 460, top: 90 },
      refusing(),
    );
    await refused(el);
    expect(panel().top).toBeCloseTo(tile().top, 0);
    expect(panel().bottom).toBeLessThanOrEqual(innerHeight);
    expect(rows().scrollTop).toBe(0);
    const print = el.shadowRoot!.querySelector<HTMLElement>("[data-print-again]")!;
    expect(panel().bottom - print.getBoundingClientRect().bottom).toBeCloseTo(24, 0);
  } finally {
    await page.viewport(before.width, before.height);
  }
});

it.each([
  [
    "a wrapped Spanish refusal",
    844,
    390,
    460,
    "es-ES",
    codeMessage("receipt.no_printer", "es"),
    true,
  ],
  [
    "a short refusal on a shorter phone",
    740,
    360,
    370,
    "en-GB",
    "That receipt printer is unavailable.",
    true,
  ],
] as const)(
  "shows %s, its Print button and the space under it in its panel on a sideways phone",
  async (_, width, height, left, locale, refusal, scrolls) => {
    const before = { width: window.innerWidth, height: window.innerHeight };
    setLocale(locale);
    try {
      const { el, tile, panel, rows } = await openedWide(
        [width, height],
        { row: 360, left, top: 90 },
        { print: vi.fn<PrintAgain>().mockResolvedValue(refusal) },
      );
      const printButton = () => el.shadowRoot!.querySelector<HTMLElement>("[data-print-again]")!;
      // The shared row's own padding above the panel's line, and the strip it paints over the rows' padding under it
      // while the fields scroll.
      const under = () => {
        const across = rows().getBoundingClientRect();
        return [panel().bottom - 2, printButton().getBoundingClientRect().bottom + 1].map(
          (y) => el.shadowRoot!.elementFromPoint(across.left + across.width / 2, y)?.localName,
        );
      };
      await refused(el);
      expect(rows().scrollHeight > rows().clientHeight, "the fields above scroll").toBe(scrolls);
      expect(panel().top).toBeCloseTo(tile().top, 0);
      expect(panel().bottom).toBeLessThanOrEqual(innerHeight);
      const seen = rows().getBoundingClientRect();
      const shown = refusalLine(el.shadowRoot!)!;
      expect(shown.textContent!.trim()).toBe(refusal);
      expect(shown.getBoundingClientRect().top).toBeGreaterThanOrEqual(seen.top);
      const print = el.shadowRoot!.querySelector<HTMLElement>("[data-print-again]")!;
      expect(print.getBoundingClientRect().top).toBeGreaterThanOrEqual(
        shown.getBoundingClientRect().bottom,
      );
      const foot = panel().bottom - print.getBoundingClientRect().bottom;
      expect(foot).toBeCloseTo(24, 0);
      // While nothing scrolls, the panel's own padding ends it under the row.
      expect(under(), "the space under Print").toEqual([
        scrolls ? "wt-form-actions" : "wt-row-actions",
        "wt-form-actions",
      ]);
    } finally {
      setLocale("en-GB");
      await page.viewport(before.width, before.height);
    }
  },
);

it("draws the shared row's line along the top of the refusal and Print on a sideways phone only while the fields scroll under them", async () => {
  const before = { width: window.innerWidth, height: window.innerHeight };
  const bar = (el: SheetHost) =>
    el.shadowRoot!.querySelector("wt-form-actions")!.shadowRoot!.querySelector("[data-bar]")!;
  /** The row's painted line: the bar's top border, or, above a refusal, the bar's `::before`. */
  const divider = (el: SheetHost) =>
    getComputedStyle(bar(el), bar(el).querySelector(":scope > .form-message") ? "::before" : null);
  const line = (el: SheetHost) => divider(el).borderTopColor;
  const transparent = "rgba(0, 0, 0, 0)";
  try {
    const plain = await openedWide([844, 390], { row: 360, left: 460, top: 90 });
    expect(plain.rows().scrollHeight, "two fields and Print fit").toBe(plain.rows().clientHeight);
    expect(line(plain.el), "nothing scrolls, with no refusal").toBe(transparent);
    cleanupWidgets();

    const { el, rows } = await openedWide([740, 360], { row: 360, left: 370, top: 90 }, refusing());
    await refused(el);
    expect(rows().scrollHeight).toBeGreaterThan(rows().clientHeight);
    const drawn = resolved(el.shadowRoot!.querySelector("h2")!, "color", "var(--wt-color-border)");
    expect(line(el), "the fields scroll under them").toBe(drawn);
    expect(divider(el).borderTopWidth).toBe("1px");
    expect(getComputedStyle(bar(el), "::before").display, "the line is painted").not.toBe("none");
    const row = el.shadowRoot!.querySelector("wt-form-actions")!.getBoundingClientRect();
    expect(row.left).toBeCloseTo(rows().getBoundingClientRect().left, 0);
    expect(row.right).toBeCloseTo(rows().getBoundingClientRect().right, 0);
    rows().scrollTop = rows().scrollHeight - rows().clientHeight - 1;
    await frame();
    await frame();
    expect(line(el), "a pixel short of the end").toBe(drawn);
    rows().scrollTop = rows().scrollHeight;
    await frame();
    await frame();
    expect(rows().scrollTop).toBeGreaterThan(0);
    expect(line(el), "scrolled to the end").toBe(transparent);
  } finally {
    await page.viewport(before.width, before.height);
  }
});

it.each([
  ["an upright phone", 390, 844, 0],
  ["a sideways phone", 844, 390, 460],
  ["a shorter sideways phone", 740, 360, 370],
] as const)(
  "lines a refusal and Print up with the fields on %s",
  async (_, width, height, left) => {
    const before = { width: window.innerWidth, height: window.innerHeight };
    try {
      let el: SheetHost;
      if (left === 0) {
        await page.viewport(width, height);
        ({ el } = await opened({
          printers: printAgainPrinters(roleOf("receipt", terrace, [terrace, bar]), true, []),
          languages: ["es-ES", "en-GB"],
          defaultLanguage: "en-GB",
          ...refusing(),
        }));
      } else {
        ({ el } = await openedWide([width, height], { row: 360, left, top: 90 }, refusing()));
      }
      await refused(el);
      const root = el.shadowRoot!;
      const field = root.querySelector("wt-combobox[name=printerId]")!.getBoundingClientRect();
      const refusal = refusalLine(root)!.getBoundingClientRect();
      const print = root.querySelector("[data-print-again]")!.getBoundingClientRect();
      expect(Math.abs(refusal.left - field.left), "the refusal's left edge").toBeLessThanOrEqual(1);
      expect(Math.abs(print.left - field.left), "Print's left edge").toBeLessThanOrEqual(1);
      expect(Math.abs(print.right - field.right), "Print's right edge").toBeLessThanOrEqual(1);
    } finally {
      await page.viewport(before.width, before.height);
    }
  },
);

it("keeps a sideways phone's spacing when a refusal shows", async () => {
  const before = { width: window.innerWidth, height: window.innerHeight };
  /** With a refusal, the gaps either side of its line: the fields scroll behind the row and its
   * line, so they are measured with the fields scrolled to their end. */
  const spacing = (el: SheetHost, rows: HTMLElement) => {
    const root = el.shadowRoot!;
    const field = root.querySelector("wt-combobox[name=language]")!.getBoundingClientRect();
    const print = root.querySelector("[data-print-again]")!.getBoundingClientRect();
    const line = refusalLine(root)?.getBoundingClientRect();
    return {
      ...(line
        ? {
            fieldsToLine: Math.round(line.top - field.bottom),
            lineToPrint: Math.round(print.top - line.bottom),
          }
        : { underFields: Math.round(print.top - field.bottom) }),
      print: Math.round(print.height),
      title: getComputedStyle(root.querySelector("h2")!).paddingBlockStart,
      rows: getComputedStyle(rows).paddingBlockStart,
    };
  };
  try {
    const plain = await openedWide([844, 390], { row: 360, left: 460, top: 90 });
    expect(spacing(plain.el, plain.rows())).toEqual({
      underFields: 18,
      print: 52,
      title: "4px",
      rows: "16px",
    });
    cleanupWidgets();
    const refusedOne = await openedWide([844, 390], { row: 360, left: 460, top: 90 }, refusing());
    await refused(refusedOne.el);
    const rows = refusedOne.rows();
    rows.scrollTop = rows.scrollHeight;
    await frame();
    expect(rows.scrollTop, "the fields scroll behind the row").toBeGreaterThan(0);
    expect(spacing(refusedOne.el, rows)).toEqual({
      fieldsToLine: 22,
      lineToPrint: 12,
      print: 52,
      title: "4px",
      rows: "16px",
    });
  } finally {
    await page.viewport(before.width, before.height);
  }
});

// The row sits low enough that the panel, with a refusal wrapped to two lines in CI's wider font,
// still fits above it.
it.each([
  [1280, 800, 360, 460, 440],
  [800, 1280, 360, 220, 820],
] as const)(
  "keeps a refusal's panel above the Print again row at %i x %i, lined up with it and on the page",
  async (width, height, row, left, top) => {
    const before = { width: window.innerWidth, height: window.innerHeight };
    try {
      const { el, tile, panel } = await openedWide([width, height], { row, left, top }, refusing());
      await refused(el);
      expect(panel().bottom).toBeLessThanOrEqual(tile().top);
      expect(panel().top).toBeGreaterThan(0);
      expect(panel().left).toBeCloseTo(tile().left, 0);
      expect(panel().width).toBeCloseTo(tile().width, 0);
    } finally {
      await page.viewport(before.width, before.height);
    }
  },
);

it.each([
  ["prints", undefined],
  ["is refused", "That receipt printer is unavailable."],
] as const)(
  "a print sent from an earlier opening that %s leaves a later opening as it is",
  async (_, answer) => {
    let settle!: (refusal: string | undefined) => void;
    const print = vi.fn<PrintAgain>(
      () =>
        new Promise((resolve) => {
          settle = resolve;
        }),
    );
    const { root, button, open } = await opened({
      printers: printAgainPrinters(roleOf("receipt", terrace, [terrace]), true, []),
      print,
    });
    const sheet = root.querySelector<WtRowActions>("wt-row-actions")!;
    await userEvent.click(button());
    sheet.hide();
    await vi.waitFor(() => expect(open()).toBe(false));
    sheet.show();
    await vi.waitFor(() => expect(open()).toBe(true));
    await slidIn(actionSheetPart(sheet.shadowRoot!));
    expect(button().hasAttribute("loading")).toBe(true);
    await userEvent.click(button(), { force: true });
    expect(print).toHaveBeenCalledOnce();
    const focused = root.activeElement;
    settle(answer);
    await vi.waitFor(() => expect(button().hasAttribute("loading")).toBe(false));
    expect(open()).toBe(true);
    expect(refusalLine(root)).toBeNull();
    expect(root.activeElement).toBe(focused);
  },
);
