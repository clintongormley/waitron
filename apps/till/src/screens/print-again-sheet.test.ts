import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { LitElement, nothing } from "lit";
import { baseStyles } from "@waitron/ui";
import type { WtCombobox, WtRowActions } from "@waitron/ui";
import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { setLocale } from "../i18n/t.js";
import { equipmentItem, roleOf } from "../../test/pay-equipment-fixtures.js";
import { firstReadNoticeStyles } from "../widgets/first-read-notice.js";
import type { RoleEquipment } from "../api/device-session-api.js";
import {
  PrintAgainSheet,
  foundPrintAgainView,
  printAgainPrinters,
  printAgainSheetStyles,
  type PrintAgain,
  type PrintAgainView,
} from "./print-again-sheet.js";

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
  const box = (name: string) => root.querySelector<WtCombobox>(`wt-combobox[name=${name}]`);
  const button = () => root.querySelector<HTMLElement>("[data-print-again]")!;
  const open = () => root.querySelector("wt-row-actions")!.hasAttribute("data-open");
  return { el, root, print: props.print ?? print, box, button, open };
}

it("lists the device's own receipt printer first, then the others it may use by name", () => {
  const role = roleOf("receipt", terrace, [terrace, patio, held, off, bar]);
  expect(printAgainPrinters(role, true, [])).toEqual([
    { id: "terrace", name: "Terrace", whole: false },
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
    { id: "terrace", name: "Terrace", whole: false },
    { id: "bar", name: "Bar", whole: false },
    { id: "office", name: "Office", whole: true, a4: true },
  ]);
});

it("opens on the device's printer and today's language, marking the guest's", async () => {
  const { root, box, button } = await opened({
    printers: printAgainPrinters(roleOf("receipt", terrace, [terrace, bar]), true, []),
    languages: ["es-ES", "en-GB"],
    defaultLanguage: "en-GB",
    guestLanguage: "en-GB",
  });
  expect(root.querySelector("[data-print-again-title]")!.textContent!.trim()).toBe("Print again");
  expect(box("printerId")!.value).toBe("terrace");
  expect(box("printerId")!.options.map((option) => option.label)).toEqual(["Terrace", "Bar"]);
  expect(box("language")!.value).toBe("en-GB");
  expect(box("language")!.options.map((option) => option.label)).toEqual([
    "Spanish",
    "English · the guest's",
  ]);
  expect(button().textContent!.trim()).toBe("Print on Terrace");
});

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

it("prints a full invoice on an A4 printer whole, with no language", async () => {
  const { print, box, button } = await opened({
    printers: printAgainPrinters(roleOf("receipt", terrace, [terrace]), true, [
      { id: "office", name: "Office", kind: "a4" },
    ]),
    languages: ["es-ES", "en-GB"],
    defaultLanguage: "en-GB",
  });
  expect(box("printerId")!.options.map((option) => option.label)).toEqual([
    "Terrace",
    "Office · A4",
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
    expect(root.querySelector("[data-print-again-refusal]")?.textContent?.trim()).toBe(
      "That receipt printer is unavailable.",
    ),
  );
  expect(root.querySelector("[data-print-again-refusal]")!.getAttribute("role")).toBe("alert");
  expect(open()).toBe(true);
});

it("draws a refusal as plain text in the danger colour, with no stripe, in both themes", async () => {
  for (const theme of ["light", "dark"] as const) {
    const { root, button } = await opened(
      {
        printers: printAgainPrinters(roleOf("receipt", terrace, [terrace]), true, []),
        print: vi.fn().mockResolvedValue("That receipt printer is unavailable."),
      },
      theme,
    );
    await userEvent.click(button());
    const refusal = await vi.waitFor(() => root.querySelector("[data-print-again-refusal]")!);
    const danger = document.createElement("span");
    danger.style.color = "var(--wt-color-danger)";
    refusal.after(danger);
    const drawn = getComputedStyle(refusal);
    expect(drawn.color, theme).toBe(getComputedStyle(danger).color);
    expect(drawn.borderInlineStartWidth, theme).toBe("0px");
    expect(drawn.paddingInlineStart, theme).toBe("0px");
    cleanupWidgets();
  }
});

it("draws its title at the frame's line height and each dropdown arrow 16px in the text colour", async () => {
  const { root } = await opened({
    printers: printAgainPrinters(roleOf("receipt", terrace, [terrace, bar]), true, []),
    languages: ["es-ES", "en-GB"],
    defaultLanguage: "en-GB",
  });
  const title = getComputedStyle(root.querySelector("[data-print-again-title]")!);
  expect(parseFloat(title.lineHeight) / parseFloat(title.fontSize)).toBeCloseTo(1.35, 2);
  const text = getComputedStyle(root.querySelector(".print-again-content")!).color;
  const boxes = [...root.querySelectorAll<WtCombobox>(".print-again-content wt-combobox")];
  expect(boxes).toHaveLength(2);
  for (const box of boxes) {
    const arrow = box.shadowRoot!.querySelector<HTMLElement>("[part=chevron]")!;
    expect(arrow.getBoundingClientRect().width).toBe(16);
    expect(arrow.getBoundingClientRect().height).toBe(16);
    expect(getComputedStyle(arrow).color).toBe(text);
  }
});

it("leaves out the device's own printer while it is switched off", () => {
  const terraceOff = { ...terrace, available: false };
  expect(printAgainPrinters(roleOf("receipt", terraceOff, [terraceOff, bar]), true, [])).toEqual([
    { id: "bar", name: "Bar", whole: false },
  ]);
  expect(printAgainPrinters(roleOf("receipt", terrace, []), true, [])).toEqual([
    { id: "terrace", name: "Terrace", whole: false },
  ]);
});

/** A receipt found from Find a bill, on its bill unless `ticket` says otherwise. */
function foundView(
  role: RoleEquipment | undefined,
  read: Partial<{ failed: boolean }> = {},
  designation: "original" | "duplicate" = "duplicate",
  ticket: Partial<{ receiptCopiesOnly: boolean; result: { invoiceType: "F2" | "R1" } }> = {},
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

it("says the printers could not be read, and Retry reads them again", async () => {
  const { view, opened: read } = foundView(undefined, { failed: true });
  const { root } = await opened(view);
  const notice = root.querySelector("[data-test=receipt-printers-unread]")!;
  expect(notice.textContent).toContain("Could not read the receipt printers.");
  read.mockClear();
  await userEvent.click(notice.querySelector("wt-button")!);
  expect(read).toHaveBeenCalledOnce();
});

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

it("draws its wide panel as wide as the Print again row and lined up with it", async () => {
  const before = { width: window.innerWidth, height: window.innerHeight };
  try {
    for (const [width, height, row, left] of [
      [800, 1280, 360, 220],
      [600, 800, 576, 12],
    ] as const) {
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
        },
      });
      Object.assign(el.style, { display: "block", width: `${row}px`, marginLeft: `${left}px` });
      const opener = el.shadowRoot!.querySelector<HTMLElement>("[data-test=reprint]")!;
      await userEvent.click(opener);
      const step = el
        .shadowRoot!.querySelector("wt-row-actions")!
        .shadowRoot!.querySelector("wt-step-sheet")!;
      await vi.waitFor(() => {
        expect(step.hasAttribute("data-sheet-panel")).toBe(true);
        expect(step.hasAttribute("data-placing")).toBe(false);
      });
      const panel = step.shadowRoot!.querySelector(".sheet")!.getBoundingClientRect();
      const tile = opener.getBoundingClientRect();
      expect(panel.width, `${width}x${height}`).toBeCloseTo(tile.width, 0);
      expect(panel.left, `${width}x${height}`).toBeCloseTo(tile.left, 0);
      cleanupWidgets();
    }
  } finally {
    await page.viewport(before.width, before.height);
  }
});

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
    expect(button().hasAttribute("loading")).toBe(true);
    await userEvent.click(button(), { force: true });
    expect(print).toHaveBeenCalledOnce();
    const focused = root.activeElement;
    settle(answer);
    await vi.waitFor(() => expect(button().hasAttribute("loading")).toBe(false));
    expect(open()).toBe(true);
    expect(root.querySelector("[data-print-again-refusal]")).toBeNull();
    expect(root.activeElement).toBe(focused);
  },
);
