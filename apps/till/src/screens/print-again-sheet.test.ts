import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { LitElement } from "lit";
import { baseStyles } from "@waitron/ui";
import type { WtCombobox } from "@waitron/ui";
import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { setLocale } from "../i18n/t.js";
import { equipmentItem, roleOf } from "../../test/pay-equipment-fixtures.js";
import {
  PrintAgainSheet,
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
  static override styles = [baseStyles, printAgainSheetStyles];
  readonly sheet = new PrintAgainSheet(this);
  view!: PrintAgainView;
  override render() {
    return this.sheet.render(this.view);
  }
}
customElements.define("print-again-test-host", SheetHost);

beforeEach(() => setLocale("en-GB"));
afterEach(() => cleanupWidgets());

async function opened(props: Partial<PrintAgainView>) {
  const print = vi.fn<PrintAgain>().mockResolvedValue(undefined);
  const view: PrintAgainView = {
    hint: "Terrace",
    printers: [],
    languages: [],
    defaultLanguage: "",
    busy: false,
    print,
    opened: () => {},
    ...props,
  };
  const { el } = await mountWidget<SheetHost>("print-again-test-host", { view });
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
