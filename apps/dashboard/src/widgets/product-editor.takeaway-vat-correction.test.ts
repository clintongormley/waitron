import { pressOnBox } from "../testing/phone-press.js";
import { afterEach, expect, it, vi } from "vitest";
import type { WtBanner, WtButton, WtCombobox, WtInput } from "@waitron/ui";
import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import { codeMessage } from "../i18n/codes.js";
import { setLocale } from "../i18n/t.js";
import type { ProductEditor } from "./product-editor.js";
import type { ProductEditorDraft } from "./product-editor-model.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import "./product-editor.js";

afterEach(() => {
  vi.restoreAllMocks();
  cleanupWidgets();
  setLocale("en-GB");
});

const wine = {
  id: "wine",
  parentId: null,
  name: "Bottle of house red",
  customerName: null,
  description: null,
  kitchenName: null,
  image: null,
  unitId: null,
  unitPrice: "8.00",
  active: true,
  available: true,
  ordering: "public",
  takeawayVatRate: "10.00",
  takeawayVatRateWas: "10.00",
  takeawayVatChanges: [],
  variants: [],
  categoryId: null,
  color: null,
  modifiers: [],
  allergens: null,
  dietaryDeclarations: [],
  courseId: null,
} as ProductEditorDraft;

const RECORDED =
  "Recorded: 21% from 15 Sep 2026. The report for your accountant is also in the corrections workbook on the VAT return screen.";
const FILE = new Blob(["xlsx"]);

function fakeApi(overrides: Record<string, unknown> = {}) {
  return {
    imageLibraryRequest: vi.fn().mockResolvedValue({}),
    scheduleTakeawayVatRate: vi.fn(),
    correctTakeawayVatRate: vi.fn().mockResolvedValue({
      takeawayVatRate: "21.00",
      takeawayVatRateWas: "21.00",
      takeawayVatChanges: [],
      recordingId: "rec-1",
    }),
    downloadWrongVatRates: vi
      .fn()
      .mockResolvedValue({ blob: FILE, fileName: "wrong-vat-rates-2026-11-29.xlsx" }),
    ...overrides,
  };
}

async function mount(api = fakeApi(), props: Partial<ProductEditor> = {}, value = wine) {
  setLocale("en-GB");
  const { el } = await mountWidget<ProductEditor>("dashboard-product-editor", {
    open: true,
    value,
    locales: ["en"],
    takeawayVat: true,
    vatRates: ["4.00", "10.00", "21.00"],
    dineInVatRate: "10.00",
    takeawayVatToday: "2026-11-29",
    canExport: true,
    api: api as never,
    ...props,
  });
  const details = el.shadowRoot!.querySelector<
    HTMLElement & { open: boolean; updateComplete: Promise<unknown> }
  >('[data-section="details"]')!;
  await details.updateComplete;
  if (!details.open) {
    details.shadowRoot!.querySelector<HTMLElement>("button.header")!.click();
    await details.updateComplete;
    await el.updateComplete;
  }
  return { el, api };
}

const dialogOf = (el: ProductEditor) =>
  el.shadowRoot!.querySelector("dashboard-takeaway-vat-change-dialog")!;
const recordedLine = (el: ProductEditor) =>
  el.shadowRoot!.querySelector("[data-test=takeaway-vat-recorded-text]")?.textContent?.trim();
const downloadButton = (el: ProductEditor) =>
  el.shadowRoot!.querySelector<WtButton>("[data-test=takeaway-vat-download-report]");
const recordedError = (el: ProductEditor) =>
  el
    .shadowRoot!.querySelector(
      ".takeaway-vat-recorded > .form-message:has(+ [data-test=takeaway-vat-download-report])",
    )
    ?.textContent?.trim();

async function settled(el: ProductEditor) {
  for (let turn = 0; turn < 5; turn++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
    await dialogOf(el).updateComplete;
  }
}

async function choose(el: ProductEditor, rate: string, from: string) {
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=takeaway-vat-change-from]")!.click();
  await el.updateComplete;
  const dialog = dialogOf(el);
  await dialog.updateComplete;
  await chooseOption(
    dialog.shadowRoot!.querySelector<WtCombobox>("wt-combobox[name=takeawayVatRate]")!,
    rate,
  );
  dialog
    .shadowRoot!.querySelector<WtInput>("wt-input[name=takeawayVatFrom]")!
    .dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: from }, bubbles: true, composed: true }),
    );
  await dialog.updateComplete;
  return dialog;
}

async function record(el: ProductEditor) {
  const dialog = await choose(el, "21.00", "2026-09-15");
  const closed = new Promise((resolve) =>
    dialog.addEventListener("takeaway-vat-close", resolve, { once: true }),
  );
  dialog.shadowRoot!.querySelector<HTMLElement>("[data-test=takeaway-vat-save]")!.click();
  await settled(el);
  await closed;
  await settled(el);
}

it("with today 29 Nov, records 15 Sep as a correction, closes the window and offers the report", async () => {
  const { el, api } = await mount();
  const dialog = await choose(el, "21.00", "2026-09-15");
  expect(dialog.today).toBe("2026-11-29");
  expect(
    dialog.shadowRoot!.querySelector<WtBanner>("wt-banner[data-test=takeaway-vat-past-note]")!
      .message,
  ).toBe(
    "15 Sep 2026 is before today. Sales from today take 21%. Receipts already issued stay as they are and nothing is sent to AEAT: the takeaway sales charged another rate since 15 Sep go on a report for your accountant.",
  );
  const closed = new Promise((resolve) =>
    dialog.addEventListener("takeaway-vat-close", resolve, { once: true }),
  );
  dialog.shadowRoot!.querySelector<HTMLElement>("[data-test=takeaway-vat-save]")!.click();
  await settled(el);
  expect(api.correctTakeawayVatRate).toHaveBeenCalledExactlyOnceWith("wine", "21.00", "2026-09-15");
  expect(api.scheduleTakeawayVatRate).not.toHaveBeenCalled();
  await closed;
  await settled(el);
  expect(dialog.open).toBe(false);
  expect(recordedLine(el)).toBe(RECORDED);
  expect(downloadButton(el)!.textContent!.trim()).toBe("Download the report");
  expect(downloadButton(el)!.variant).toBe("secondary");
});

function captureDownloads() {
  const names: string[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    names.push(this.download);
  });
  return names;
}

it("downloads the report of the recording the answer named", async () => {
  const { el, api } = await mount();
  await record(el);
  const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:report");
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  const names = captureDownloads();
  pressOnBox(downloadButton(el)!, "/vat-return");
  expect(api.downloadWrongVatRates).not.toHaveBeenCalled();
  downloadButton(el)!.click();
  await settled(el);
  expect(api.downloadWrongVatRates).toHaveBeenCalledExactlyOnceWith("rec-1");
  expect(createObjectURL).toHaveBeenCalledWith(FILE);
  expect(names).toEqual(["wrong-vat-rates-2026-11-29.xlsx"]);
  expect(recordedLine(el)).toBe(RECORDED);
});

it("saves a requested report even after the product closes", async () => {
  let finish!: () => void;
  const report = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const api = fakeApi({
    downloadWrongVatRates: vi.fn(async () => {
      await report;
      return { blob: FILE, fileName: "correction.xlsx" };
    }),
  });
  const { el } = await mount(api);
  await record(el);
  const names = captureDownloads();
  downloadButton(el)!.click();
  el.open = false;
  el.value = null;
  await el.updateComplete;
  expect(api.downloadWrongVatRates).toHaveBeenCalledExactlyOnceWith("rec-1");
  finish();
  await expect.poll(() => names).toEqual(["correction.xlsx"]);
});

it("announces the recorded line and names a report the answer leaves unnamed without a day", async () => {
  const { el } = await mount(
    fakeApi({ downloadWrongVatRates: vi.fn().mockResolvedValue({ blob: FILE, fileName: null }) }),
  );
  await record(el);
  expect(
    el.shadowRoot!.querySelector("[data-test=takeaway-vat-recorded-text]")!.getAttribute("role"),
  ).toBe("status");
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:report");
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  const names = captureDownloads();
  downloadButton(el)!.click();
  await settled(el);
  expect(names).toEqual(["wrong-vat-rates.xlsx"]);
});

it("shows the button busy while the report downloads and sends no second request", async () => {
  const api = fakeApi({ downloadWrongVatRates: vi.fn(() => new Promise(() => {})) });
  const { el } = await mount(api);
  await record(el);
  downloadButton(el)!.click();
  await settled(el);
  expect(downloadButton(el)!.loading).toBe(true);
  downloadButton(el)!.click();
  await settled(el);
  expect(api.downloadWrongVatRates).toHaveBeenCalledOnce();
});

it("puts a refused download on the line in its code's words", async () => {
  const refusal = { code: "authorization.not_permitted" };
  const api = fakeApi({ downloadWrongVatRates: vi.fn().mockRejectedValue(refusal) });
  const { el } = await mount(api);
  await record(el);
  downloadButton(el)!.click();
  await settled(el);
  const message = downloadButton(el)!.previousElementSibling!;
  const bounds = message.getBoundingClientRect();
  expect(bounds.top - message.previousElementSibling!.getBoundingClientRect().bottom).toBeCloseTo(
    16,
  );
  expect(downloadButton(el)!.getBoundingClientRect().top - bounds.bottom).toBeCloseTo(12);
  expect(recordedError(el)).toBe(codeMessage("authorization.not_permitted"));
  expect(downloadButton(el)!.loading).toBe(false);
  expect(recordedLine(el)).toBe(RECORDED);
});

it("without report.export names the workbook and draws no button", async () => {
  const { el } = await mount(fakeApi(), { canExport: false });
  await record(el);
  expect(recordedLine(el)).toBe(RECORDED);
  expect(downloadButton(el)).toBeNull();
});

it("keeps the line until the editor is opened again", async () => {
  const { el } = await mount();
  await record(el);
  expect(recordedLine(el)).toBe(RECORDED);
  el.value = {
    ...wine,
    takeawayVatRate: "21.00",
    takeawayVatRateWas: "21.00",
  } as ProductEditorDraft;
  await settled(el);
  expect(recordedLine(el)).toBeUndefined();
});

it("still refuses today in the editor and sends nothing", async () => {
  const { el, api } = await mount();
  const dialog = await choose(el, "21.00", "2026-11-29");
  dialog.shadowRoot!.querySelector<HTMLElement>("[data-test=takeaway-vat-save]")!.click();
  await settled(el);
  expect(api.correctTakeawayVatRate).not.toHaveBeenCalled();
  expect(api.scheduleTakeawayVatRate).not.toHaveBeenCalled();
  expect(dialog.open).toBe(true);
  expect(dialog.shadowRoot!.querySelector<WtInput>("wt-input[name=takeawayVatFrom]")!.error).toBe(
    "A scheduled change can't start today.",
  );
});

it("with a change already set for 1 Jan, the note reads until 1 Jan 2027", async () => {
  const { el } = await mount(fakeApi(), {}, {
    ...wine,
    takeawayVatChanges: [{ from: "2027-01-01", rate: "4.00" }],
  } as ProductEditorDraft);
  const dialog = await choose(el, "21.00", "2026-09-15");
  expect(
    dialog.shadowRoot!.querySelector<WtBanner>("wt-banner[data-test=takeaway-vat-past-note]")!
      .message,
  ).toContain("Sales from today take 21% until 1 Jan 2027.");
});

it("sends nothing when the venue's day moves past the later day chosen while the window was open", async () => {
  const { el, api } = await mount();
  const dialog = await choose(el, "21.00", "2026-11-30");
  el.takeawayVatToday = "2026-12-01";
  await settled(el);
  expect(dialog.today).toBe("2026-12-01");
  dialog.shadowRoot!.querySelector<HTMLElement>("[data-test=takeaway-vat-save]")!.click();
  await settled(el);
  expect(api.correctTakeawayVatRate).not.toHaveBeenCalled();
  expect(api.scheduleTakeawayVatRate).not.toHaveBeenCalled();
  expect(dialog.open).toBe(true);
  expect(dialog.shadowRoot!.querySelector<WtInput>("wt-input[name=takeawayVatFrom]")!.error).toBe(
    "Today's date changed while this window was open.",
  );
});

it("keeps a held download's refusal with its own recording, off a later recording's line", async () => {
  let refuse!: (error: unknown) => void;
  const api = fakeApi({
    downloadWrongVatRates: vi.fn(
      () =>
        new Promise((_, reject) => {
          refuse = reject;
        }),
    ),
  });
  api.correctTakeawayVatRate.mockResolvedValueOnce({
    takeawayVatRate: "21.00",
    takeawayVatRateWas: "21.00",
    takeawayVatChanges: [],
    recordingId: "rec-1",
  });
  api.correctTakeawayVatRate.mockResolvedValueOnce({
    takeawayVatRate: "4.00",
    takeawayVatRateWas: "4.00",
    takeawayVatChanges: [],
    recordingId: "rec-2",
  });
  const { el } = await mount(api);
  await record(el);
  downloadButton(el)!.click();
  await settled(el);
  expect(api.downloadWrongVatRates).toHaveBeenCalledExactlyOnceWith("rec-1");
  const dialog = await choose(el, "4.00", "2026-10-01");
  const closed = new Promise((resolve) =>
    dialog.addEventListener("takeaway-vat-close", resolve, { once: true }),
  );
  dialog.shadowRoot!.querySelector<HTMLElement>("[data-test=takeaway-vat-save]")!.click();
  await settled(el);
  await closed;
  await settled(el);
  expect(recordedLine(el)).toBe(
    "Recorded: 4% from 1 Oct 2026. The report for your accountant is also in the corrections workbook on the VAT return screen.",
  );
  expect(downloadButton(el)!.loading).toBe(false);
  refuse({ code: "authorization.not_permitted" });
  await settled(el);
  expect(recordedError(el)).toBeUndefined();
  expect(downloadButton(el)!.loading).toBe(false);
});
