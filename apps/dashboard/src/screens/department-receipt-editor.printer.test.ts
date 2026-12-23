import type { WtCombobox } from "@waitron/ui/src/components/wt-combobox.js";
import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import { afterEach, beforeEach, expect, it } from "vitest";
import type { DepartmentReceiptModel } from "../api/department-receipts.js";
import { codeMessage } from "../i18n/codes.js";
import { setLocale } from "../i18n/t.js";
import {
  clickReceiptSave,
  editReceipt,
  mountReceiptEditor,
  receiptApi,
  receiptField,
  receiptModel,
  receiptRoot,
  receiptSave,
} from "../testing/department-receipt-editor-fixture.js";
import { cleanupWidgets } from "../widgets/test-helpers.js";

type Printers = DepartmentReceiptModel["receiptPrinter"];
type Editor = Awaited<ReturnType<typeof mountReceiptEditor>>["el"];

const { receipt, policy } = receiptModel;
const bar = { id: "p-bar", name: "Bar", active: true, paperWidth: "80mm" } as const;
const terrace = { id: "p-terrace", name: "Terrace", active: true, paperWidth: "58mm" } as const;
const off = { ...terrace, active: false };
const printers = (change: Partial<Printers> = {}): Printers => ({
  id: null,
  choices: [bar, terrace],
  venue: bar,
  ...change,
});
const model = (change?: Partial<Printers>) => ({
  ...receiptModel,
  receiptPrinter: printers(change),
});
const mount = (change?: Partial<Printers>) => mountReceiptEditor(receiptApi(model(change)));
const field = (el: Editor) => receiptRoot(el).querySelector<WtCombobox>("[name=receiptPrinterId]")!;
const closed = (el: Editor) =>
  field(el).shadowRoot!.querySelector("button")!.textContent!.replace(/\s+/g, " ").trim();
const rows = (el: Editor) =>
  field(el).options.map(({ value, label, trailing }) => [value, label, trailing]);

beforeEach(() => setLocale("en-GB"));
afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
});

it("is the tab's first field, described by the line under it", async () => {
  const { el } = await mount();
  expect(receiptRoot(el).querySelector("[name]")).toBe(field(el));
  const line = "For bills closed unpaid at day end or on a device with no printer.";
  expect(receiptRoot(el).querySelector(".printer-help")!.textContent).toBe(line);
  const button = field(el).shadowRoot!.querySelector("button")!;
  const described = button.getAttribute("aria-describedby")!.split(" ");
  expect(described.map((id) => field(el).shadowRoot!.getElementById(id)!.textContent)).toContain(
    line,
  );
});

it.each<[string, Partial<Printers>, string[], unknown[]]>([
  [
    "the venue's printer when it has none of its own",
    {},
    ["Bar", "80 mm"],
    [
      ["", "Inherit: Bar", "80 mm"],
      ["p-bar", "Bar", "80 mm"],
      ["p-terrace", "Terrace", "58 mm"],
    ],
  ],
  [
    "None when the venue has none either",
    { choices: [], venue: null },
    ["None"],
    [["", "Inherit: None", undefined]],
  ],
  [
    "a saved printer since switched off",
    { id: off.id, choices: [bar, off] },
    ["Terrace", "58 mm · switched off"],
    [
      ["", "Inherit: Bar", "80 mm"],
      ["p-bar", "Bar", "80 mm"],
      ["p-terrace", "Terrace", "58 mm · switched off"],
    ],
  ],
  [
    "a switched-off printer only where the venue uses it",
    { choices: [off], venue: off },
    ["Terrace", "58 mm · switched off"],
    [["", "Inherit: Terrace", "58 mm · switched off"]],
  ],
])("shows %s", async (_name, change, shown, listed) => {
  const { el } = await mount(change);
  await field(el).updateComplete;
  for (const text of shown) expect(closed(el)).toContain(text);
  expect(rows(el)).toEqual(listed);
});

it("saves a new choice, then null for Inherit, with Save quiet until something changes", async () => {
  const { el, api, app } = await mount();
  expect(receiptSave(el).disabled).toBe(true);
  await chooseOption(field(el), terrace.id);
  await el.updateComplete;
  expect(receiptSave(el).disabled).toBe(false);
  expect(app.leave.coordinator.isDirty()).toBe(true);
  await chooseOption(field(el), "");
  await el.updateComplete;
  expect(receiptSave(el).disabled).toBe(true);

  for (const [picked, sent] of [
    [terrace.id, terrace.id],
    ["", null],
  ] as const) {
    await chooseOption(field(el), picked);
    await el.updateComplete;
    await clickReceiptSave(el);
    await expect
      .poll(() => api.putDepartmentReceipt.mock.lastCall)
      .toEqual(["bar", { receipt, policy, receiptPrinterId: sent }]);
    await expect.poll(() => el.saving).toBe(false);
    await el.updateComplete;
    expect(receiptSave(el).disabled).toBe(true);
  }
});

it("leaves the printer out of the preview, of a save that did not change it and of a description save", async () => {
  const { el, api } = await mount();
  await chooseOption(field(el), terrace.id);
  await el.updateComplete;
  await clickReceiptSave(el);
  await expect.poll(() => el.saving).toBe(false);
  await el.saveOperationDescription("Terrace service");
  expect(api.putDepartmentReceipt.mock.lastCall![1]).not.toHaveProperty("receiptPrinterId");
  await editReceipt(el, "email", "bar@example.com");
  await clickReceiptSave(el);
  await expect.poll(() => api.putDepartmentReceipt.mock.calls.length).toBe(3);
  expect(api.putDepartmentReceipt.mock.lastCall![1]).not.toHaveProperty("receiptPrinterId");
  await expect
    .poll(() => api.previewReceiptDraft.mock.lastCall![0].receipt.email)
    .toBe("bar@example.com");
  for (const [body] of api.previewReceiptDraft.mock.calls)
    expect(body).not.toHaveProperty("receiptPrinterId");
});

it("follows a live read until its own choice is changed", async () => {
  const { el, api } = await mount();
  const read = async (change: Partial<Printers>) => {
    api.getDepartmentReceipt.mockResolvedValue(model(change));
    api.liveData.invalidate([{ type: "settings.department_printers" }]);
  };
  await read({ id: terrace.id });
  await expect.poll(() => field(el).value).toBe(terrace.id);
  expect(receiptSave(el).disabled).toBe(true);

  await editReceipt(el, "email", "bar@example.com");
  await read({ id: bar.id });
  await expect.poll(() => field(el).value).toBe(bar.id);
  expect(receiptField(el, "email").value).toBe("bar@example.com");

  await chooseOption(field(el), terrace.id);
  await read({ id: null, choices: [bar, off] });
  await expect.poll(() => rows(el).at(-1)).toEqual([off.id, "Terrace", "58 mm · switched off"]);
  expect(field(el).value).toBe(terrace.id);
});

it.each([
  [
    "switched off",
    { code: "management.request_invalid", params: { field: "receiptPrinterId" } },
    "This printer is switched off.",
    "1 field is not valid.",
  ],
  [
    "deleted",
    { code: "printer.not_found", params: { id: terrace.id } },
    "",
    codeMessage("printer.not_found"),
  ],
])("a save refused for a printer since %s keeps the choice", async (_name, error, mark, foot) => {
  const { el, api } = await mount();
  api.putDepartmentReceipt.mockRejectedValueOnce(error);
  await chooseOption(field(el), terrace.id);
  await el.updateComplete;
  await clickReceiptSave(el);
  await expect.poll(() => receiptRoot(el).querySelector("wt-form-actions")!.error).toBe(foot);
  expect(field(el).error).toBe(mark);
  expect(field(el).value).toBe(terrace.id);
  await chooseOption(field(el), bar.id);
  await el.updateComplete;
  expect(field(el).error).toBe("");
});
