import { type WtButton, WtCombobox } from "@waitron/ui";
import { page, userEvent } from "vitest/browser";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import {
  cleanupWidgets,
  mountWidget,
  openDetailsEdit,
  saveDetailsEdit,
} from "../widgets/test-helpers.js";
import { chooseOptions, tableSearchInput } from "@waitron/ui/src/test-helpers.js";
import { codeMessage } from "../i18n/codes.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import type { DashboardApi } from "../api/client.js";
import type { Printer } from "../api/printing-api.js";
import { PrintersScreen } from "./printers-screen.js";
import { formatEquipmentCode } from "@waitron/shared";
import { decodeQrImage } from "../testing/decode-qr.js";
import {
  agents,
  printers,
  discovered,
  stubApi,
  flush,
  q,
  panelWords,
  retryIn,
  unreachable,
  printerRowLink,
  clickAndAwaitClose,
  type Dropdown,
  text,
  jobsRefusal,
  listRefusal,
  selectTab,
  openPrinterDetails,
  openPrinter,
  openDiscovery,
  typeField,
  bottomOf,
  footerOf,
  topAlertOf,
  isDisabled,
  toggleSwitch,
  chooseSegment,
  calibrationValue,
  chooseOption,
} from "../testing/printers-screen.js";

describe("guided printer calibration", () => {
  async function openCalibration(api: DashboardApi, id = "p1"): Promise<PrintersScreen> {
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await selectTab(el, "printers");
    printerRowLink(el, id).click();
    await flush(el);
    q(el, "[data-test=calibrate-printer-details]")!.click();
    await flush(el);
    return el;
  }

  it("opens on the width step and has three steps, the last one saving", async () => {
    const before = currentLocale();
    try {
      for (const locale of ["en", "es-ES"] as const) {
        setLocale(locale);
        const el = await openCalibration(stubApi());
        const title = q(el, "h1")!;
        expect(title).not.toBeNull();
        const size = (token: string) => {
          const probe = document.createElement("span");
          probe.style.fontSize = `var(${token})`;
          el.shadowRoot!.append(probe);
          const value = getComputedStyle(probe).fontSize;
          probe.remove();
          return value;
        };
        expect(getComputedStyle(title).fontSize).toBe(size("--wt-font-size-xl"));
        const progress = () => q(el, "[data-test=edit-printer-modal]")?.getAttribute("description");
        expect(q(el, "[data-test=calibration-step-1]")?.checkVisibility()).toBe(true);
        const heading = q(el, "[data-test=edit-printer-modal]")!.shadowRoot!.querySelector("h2")!;
        expect(getComputedStyle(heading).fontSize).toBe(size("--wt-font-size-lg"));
        expect(text(el, "[data-test=print-ruler-p1]")).toBe(t("printers.ruler_print"));
        expect(q(el, 'wt-combobox[name="printer-ruler-number"]')?.checkVisibility()).toBe(false);
        expect(progress()).toBe(
          locale === "en"
            ? "Step 1 of 3 · Paper and print size"
            : "Paso 1 de 3 · Papel y tamaño de impresión",
        );
        q(el, "[data-test=calibration-next]")!.click();
        await flush(el);
        expect(q(el, "[data-test=calibration-step-2]")?.checkVisibility()).toBe(true);
        const back = q(el, "[data-test=calibration-back]")!;
        expect(back.parentElement!.localName).toBe("wt-form-actions");
        expect(back.slot).toBe("cancel");
        expect(q(el, "[data-test=print-sample-receipt-p1]")?.checkVisibility()).toBe(true);
        expect(text(el, "[data-test=calibration-step-2]")).not.toMatch(/euro/i);
        q(el, "[data-test=calibration-next]")!.click();
        await flush(el);
        expect(q(el, "[data-test=calibration-step-3]")?.checkVisibility()).toBe(true);
        expect(progress()).toBe(
          locale === "en"
            ? "Step 3 of 3 · Portable or cash drawer"
            : "Paso 3 de 3 · Uso portátil o cajón portamonedas",
        );
        expect(q(el, "[data-test=calibration-next]")).toBeNull();
        expect(q(el, "[data-test=save-printer-p1]")).not.toBeNull();
        expect(q(el, "[data-test=calibration-step-4]")).toBeNull();
        cleanupWidgets();
      }
    } finally {
      setLocale(before);
    }
  });

  it("replaces the details window and restores its Calibrate button on return", async () => {
    const el = await openCalibration(stubApi());
    const details = () =>
      q(el, "[data-test=printer-details-modal]")!.shadowRoot!.querySelector("dialog")!;
    expect(details().open).toBe(false);
    await clickAndAwaitClose(el, "edit-printer-modal", "cancel-edit-printer");
    await expect.poll(() => details().open).toBe(true);
    await expect
      .poll(() => el.shadowRoot!.activeElement?.getAttribute("data-test"))
      .toBe("calibrate-printer-details");
    const row = printerRowLink(el, "p1");
    await clickAndAwaitClose(el, "printer-details-modal", "printer-details-close");
    await expect.poll(() => (row.getRootNode() as ShadowRoot).activeElement).toBe(row);
  });

  it("gives both paper settings a full row in the Spanish Edit form on a phone", async () => {
    const viewport = [innerWidth, innerHeight] as const;
    const locale = currentLocale();
    onTestFinished(async () => {
      setLocale(locale);
      await page.viewport(...viewport);
    });
    setLocale("es-ES");
    await page.viewport(390, 844);
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api: stubApi(),
    });
    await openPrinterDetails(el, "p1");
    openDetailsEdit(el);
    await flush(el);
    const paper = q(el, "[name=printer-paper-width]")!.getBoundingClientRect();
    const resolution = q(el, "[name=printer-resolution]")!.getBoundingClientRect();
    expect(paper.bottom).toBeLessThan(resolution.top);
    expect(paper.width).toBeCloseTo(resolution.width);
  });

  it("returns from a poor sample to the open measurement with the paper settings intact", async () => {
    const api = stubApi();
    const el = await openCalibration(api);
    const measurement = () =>
      q(el, "[data-test=calibration-measurement]") as HTMLElementTagNameMap["wt-disclosure"] | null;
    expect(measurement()?.open).toBe(false);
    await chooseOption(el, "printer-paper-width", "58mm");
    await chooseOption(el, "printer-resolution", "203dpi");
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);
    expect(api.testPrint).not.toHaveBeenCalled();
    q(el, "[data-test=print-sample-receipt-p1]")!.click();
    await flush(el);
    expect(api.sampleReceipt).toHaveBeenCalledExactlyOnceWith("p1", {
      paperWidth: "58mm",
      resolution: "203dpi",
    });
    const answer = q(el, "[data-test=calibration-sample-no]")!;
    expect(getComputedStyle(answer.closest("fieldset")!).borderTopWidth).toBe("0px");
    answer.click();
    await flush(el);
    expect(measurement()?.open).toBe(true);
    expect((q(el, "[name=printer-paper-width]") as Dropdown).value).toBe("58mm");
    expect((q(el, "[name=printer-resolution]") as Dropdown).value).toBe("203dpi");
  });

  it("hides the drawer when made portable and saves both changed settings", async () => {
    const api = stubApi({
      listPrinters: vi.fn().mockResolvedValue([{ ...printers[0]!, hasCashDrawer: true }]),
    });
    const el = await openStepThree(api);
    const choice = q(el, "wt-segmented-control[name=printer-portable]");
    expect(choice).not.toBeNull();
    choice!.shadowRoot!.querySelectorAll<HTMLButtonElement>('[role="radio"]')[0]!.click();
    await flush(el);
    expect(q(el, "[name=printer-cash-drawer]")).toBeNull();
    expect(q(el, "[name=printer-pickup-roles]")?.checkVisibility()).toBe(true);
    q(el, "[data-test=save-printer-p1]")!.click();
    await flush(el);
    expect(api.updatePrinter).toHaveBeenCalledExactlyOnceWith("p1", {
      hasCashDrawer: false,
      portable: true,
    });
  });

  it("starts at paper settings again after closing a later calibration step", async () => {
    const el = await openCalibration(stubApi());
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);
    expect(q(el, "[data-test=calibration-step-2]")!.checkVisibility()).toBe(true);
    await clickAndAwaitClose(el, "edit-printer-modal", "cancel-edit-printer");
    await vi.waitFor(() => expect(q(el, "[data-test=edit-printer-modal]")).toBeNull());
    q(el, "[data-test=calibrate-printer-details]")!.click();
    await flush(el);
    expect(q(el, "[data-test=calibration-step-1]")!.checkVisibility()).toBe(true);
  });

  it("keeps the printer's saved paper width and resolution when calibration is run again", async () => {
    const api = stubApi({
      listPrinters: vi
        .fn()
        .mockResolvedValue([{ ...printers[0]!, paperWidth: "58mm", resolution: "203dpi" }]),
    });
    const el = await openCalibration(api);
    expect(calibrationValue(el, "paper-width")).toBe("58mm");
    expect((q(el, 'wt-combobox[name="printer-qr-square"]') as Dropdown).value).toBe("203dpi");
    expect((q(el, 'wt-combobox[name="printer-ruler-number"]') as Dropdown).value).toBe("");
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);
    q(el, "[data-test=print-sample-receipt-p1]")!.click();
    await flush(el);
    expect(api.sampleReceipt).toHaveBeenCalledExactlyOnceWith("p1", {
      paperWidth: "58mm",
      resolution: "203dpi",
    });
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);
    expect(isDisabled(el, "[data-test=save-printer-p1]")).toBe(true);
    expect(api.updatePrinter).not.toHaveBeenCalled();
  });

  it("asks the width step's questions and shows its two results", async () => {
    const api = stubApi({
      listPrinters: vi
        .fn()
        .mockResolvedValue([{ ...printers[0]!, paperWidth: "58mm", resolution: "203dpi" }]),
    });
    const el = await openCalibration(api);
    type Combobox = HTMLElement & {
      options: { value: string; label: string }[];
      value: string;
      label: string;
      placeholder: string;
    };
    const ruler = q(el, 'wt-combobox[name="printer-ruler-number"]') as Combobox;
    const resolution = q(el, 'wt-combobox[name="printer-qr-square"]') as Combobox;
    expect(ruler.label).toBe(t("printers.ruler_last_number"));
    expect(ruler.placeholder).toBe(t("printers.test_answer_choose"));
    expect(ruler.options).toEqual([
      { value: "", label: t("printers.test_answer_choose") },
      { value: "360", label: "360" },
      { value: "384", label: "384" },
      { value: "512", label: "512" },
      { value: "576", label: "576" },
    ]);
    expect(ruler.value).toBe("");
    expect(resolution.label).toBe(t("printers.qr_square"));
    expect(resolution.options).toEqual([
      { value: "180dpi", label: t("printers.test_qr_45") },
      { value: "203dpi", label: t("printers.test_qr_40") },
    ]);
    expect(resolution.value).toBe("203dpi");
    expect(text(el, "[data-test=print-ruler-p1]")).toBe(t("printers.ruler_print"));
    expect(q(el, "[data-test=calibration-qr-question]")).toBeNull();
    expect(calibrationValue(el, "paper-width")).toBe("58mm");
    expect(calibrationValue(el, "resolution")).toBe("203dpi");
    expect(q(el, "[data-test=calibration-results]")).toBeNull();

    await chooseOption(el, "printer-ruler-number", "512");
    expect(calibrationValue(el, "paper-width")).toBe("80mm");
    expect(ruler.value).toBe("512");
    await chooseOption(el, "printer-qr-square", "180dpi");
    expect(resolution.value).toBe("180dpi");
    expect(calibrationValue(el, "paper-width")).toBe("80mm");
    expect(calibrationValue(el, "resolution")).toBe("180dpi");
    expect(text(el, "[data-test=calibration-results] strong")).toContain(
      t("printers.paper_width_80"),
    );
  });

  it.each([
    ["360", "180dpi", "58mm"],
    ["384", "203dpi", "58mm"],
    ["512", "180dpi", "80mm"],
    ["576", "203dpi", "80mm"],
  ])(
    "derives layout settings from the ruler and QR answers (%s)",
    async (rulerNumber, resolution, paperWidth) => {
      const api = stubApi();
      const el = await openCalibration(api);
      await chooseOption(el, "printer-ruler-number", rulerNumber!);
      await chooseOption(el, "printer-qr-square", resolution!);
      expect(calibrationValue(el, "paper-width")).toBe(paperWidth);
      expect(calibrationValue(el, "resolution")).toBe(resolution);
      expect(q(el, "[data-test=ruler-disagrees]")).toBeNull();
      q(el, "[data-test=calibration-next]")!.click();
      await flush(el);
      q(el, "[data-test=print-sample-receipt-p1]")!.click();
      await flush(el);
      expect(api.sampleReceipt).toHaveBeenCalledExactlyOnceWith("p1", { paperWidth, resolution });
    },
  );

  it("says when the ruler's number and the chosen paper width and resolution disagree, without stopping the save", async () => {
    const api = stubApi();
    const el = await openCalibration(api);
    expect(q(el, "[data-test=ruler-disagrees]")).toBeNull();
    // Saved 80 mm at 180 dpi draws 512 dots.
    await chooseOption(el, "printer-ruler-number", "576");
    const line = q(el, "[data-test=ruler-disagrees]")!;
    expect(line.getAttribute("role")).toBe("status");
    expect(line.textContent!.trim()).toBe(
      "La regla muestra 576 puntos, pero este ancho de papel y esta resolución imprimen 512 puntos.",
    );
    await chooseOption(el, "printer-qr-square", "203dpi");
    expect(q(el, "[data-test=ruler-disagrees]")).toBeNull();
    await chooseOption(el, "printer-ruler-number", "512");
    expect(text(el, "[data-test=ruler-disagrees]")).toBe(
      "La regla muestra 512 puntos, pero este ancho de papel y esta resolución imprimen 576 puntos.",
    );
    expect(isDisabled(el, "[data-test=calibration-next]")).toBe(false);
    for (let step = 1; step < 3; step++) {
      q(el, "[data-test=calibration-next]")!.click();
      await flush(el);
    }
    q(el, "[data-test=save-printer-p1]")!.click();
    await flush(el);
    expect(api.updatePrinter).toHaveBeenCalledExactlyOnceWith("p1", { resolution: "203dpi" });
  });

  it("leaves the paper width alone when the ruler's answer is set back to Choose", async () => {
    const el = await openCalibration(stubApi());
    await chooseOption(el, "printer-ruler-number", "360");
    await chooseOption(el, "printer-ruler-number", "");
    expect(calibrationValue(el, "paper-width")).toBe("58mm");
    expect(q(el, "[data-test=ruler-disagrees]")).toBeNull();
  });

  it("offers direct paper settings and fills them from the ruler", async () => {
    const el = await openCalibration(stubApi());
    const names = [
      ...q(el, "[data-test=calibration-step-1]")!.querySelectorAll<HTMLElement & { name: string }>(
        "wt-combobox",
      ),
    ].map((combobox) => combobox.name);
    expect(names).toEqual([
      "printer-paper-width",
      "printer-resolution",
      "printer-ruler-number",
      "printer-qr-square",
    ]);
    expect(calibrationValue(el, "paper-width")).toBe("80mm");
    await chooseOption(el, "printer-ruler-number", "360");
    expect(calibrationValue(el, "paper-width")).toBe("58mm");
  });

  it("does not continue or save when Enter is pressed on a wizard step that has no text field", async () => {
    const api = stubApi();
    const el = await openCalibration(api);
    q(el, 'wt-combobox[name="printer-ruler-number"]')!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }),
    );
    await flush(el);
    expect(q(el, "[data-test=calibration-step-1]")?.checkVisibility()).toBe(true);
    expect(api.updatePrinter).not.toHaveBeenCalled();
  });

  it("has no character set or printer table setting in the printer's dialog", async () => {
    const el = await openCalibration(stubApi());
    for (const name of [
      "printer-character-set",
      "printer-character-table",
      "printer-table-block",
      "printer-matching-code",
      "printer-width-line",
    ])
      expect(q(el, `[name="${name}"]`)).toBeNull();
    expect(q(el, "[data-test=advanced-character-settings]")).toBeNull();
    expect(q(el, "[data-test=print-character-tables-p1]")).toBeNull();
  });

  it("puts the width test above the ruler and QR answers, with confirmation below", async () => {
    const el = await openCalibration(stubApi());
    await chooseOption(el, "printer-ruler-number", "512");
    const box = (selector: string) => q(el, selector)!.getBoundingClientRect();
    expect(box("[data-test=print-ruler-p1]").bottom).toBeLessThan(
      box("[name=printer-ruler-number]").top,
    );
    expect(box("[name=printer-ruler-number]").bottom).toBeLessThan(
      box("[name=printer-qr-square]").top,
    );
    expect(box("[name=printer-qr-square]").bottom).toBeLessThan(
      box("[data-test=calibration-results]").top,
    );
  });

  it("gives the sample and drawer test secondary buttons and the segments 44 px tap targets", async () => {
    const locale = currentLocale();
    setLocale("es-ES");
    onTestFinished(() => setLocale(locale));
    const el = await openCalibration(stubApi());
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);
    const sample = q(
      el,
      "[data-test=print-sample-receipt-p1]",
    ) as HTMLElementTagNameMap["wt-button"];
    expect(sample.variant).toBe("secondary");
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);
    toggleSwitch(el, '[name="printer-cash-drawer"]', true);
    await flush(el);
    const drawer = q(el, "[data-test=test-printer-drawer]") as HTMLElementTagNameMap["wt-button"];
    expect(drawer.variant).toBe("secondary");
    const drawerQuestion = q(el, 'wt-segmented-control[name="printer-cash-drawer"]')!.shadowRoot!;
    const labelText = document.createRange();
    labelText.selectNodeContents(drawerQuestion.querySelector('[part="label"]')!);
    expect(labelText.getClientRects()).toHaveLength(1);
    const choices = [...drawerQuestion.querySelectorAll("[role=radio]")].map((choice) =>
      choice.getBoundingClientRect(),
    );
    expect(choices[0]!.height).toBeGreaterThanOrEqual(44);
    expect(Math.abs(choices[0]!.width - choices[1]!.width)).toBeLessThan(1);
  });

  it("keeps the width step's rows inside the dialog body on a Spanish phone screen", async () => {
    const width = window.innerWidth,
      height = window.innerHeight;
    const before = currentLocale();
    setLocale("es-ES");
    await page.viewport(390, 844);
    try {
      const el = await openCalibration(stubApi());
      await chooseOption(el, "printer-ruler-number", "512");
      const body = q(el, "[data-test=edit-printer-modal]")!
        .shadowRoot!.querySelector(".body")!
        .getBoundingClientRect();
      const rows = [
        q(el, "[data-test=print-ruler-p1]")!.parentElement!,
        q(el, 'wt-combobox[name="printer-ruler-number"]')!.parentElement!,
        q(el, "[data-test=calibration-results]")!,
      ];
      for (const row of rows) {
        const box = row.getBoundingClientRect();
        expect(box.width).toBeGreaterThan(0);
        expect(box.right).toBeLessThanOrEqual(body.right);
        expect(box.left).toBeGreaterThanOrEqual(body.left);
        for (const child of row.children) {
          expect(child.getBoundingClientRect().right).toBeLessThanOrEqual(body.right);
        }
      }
    } finally {
      setLocale(before);
      await page.viewport(width, height);
    }
  });

  async function openStepThree(api: DashboardApi): Promise<PrintersScreen> {
    const el = await openCalibration(api);
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);
    return el;
  }

  it("opens the drawer only on an explicit test and records the operator's observation", async () => {
    let complete!: () => void;
    const api = stubApi({
      testPrinterDrawer: vi
        .fn()
        .mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              complete = () => resolve({ jobId: "drawer-test" });
            }),
        )
        .mockResolvedValueOnce({ jobId: "drawer-retest" }),
    });
    const el = await openStepThree(api);
    expect(q(el, "[data-test=test-printer-drawer]")).toBeNull();
    toggleSwitch(el, '[name="printer-cash-drawer"]', true);
    await flush(el);
    expect(api.testPrinterDrawer).not.toHaveBeenCalled();
    q(el, "[data-test=calibration-back]")!.click();
    await flush(el);
    q(el, "[data-test=print-sample-receipt-p1]")!.click();
    await flush(el);
    expect(api.testPrinterDrawer).not.toHaveBeenCalled();
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);
    const button = q(el, "[data-test=test-printer-drawer]")!;
    button.click();
    button.click();
    expect(api.testPrinterDrawer).toHaveBeenCalledExactlyOnceWith("p1");
    expect(q(el, '[name="printer-drawer-result"]')).toBeNull();
    complete();
    await flush(el);
    chooseSegment(el, '[name="printer-drawer-result"]', "closed");
    await flush(el);
    expect(q(el, '[data-test="calibration-step-3"]')!.textContent).toContain(
      t("printers.drawer_check_cable"),
    );
    const instructions = q(el, ".calibration-checks > p")!;
    expect(instructions.querySelector("strong")?.textContent).toBe(t("printers.drawer_test"));
    expect(instructions.textContent?.trim().endsWith(":")).toBe(true);
    chooseSegment(el, '[name="printer-drawer-result"]', "opened");
    await flush(el);
    expect(q(el, '[data-test="calibration-step-3"]')!.textContent).not.toContain(
      t("printers.drawer_check_cable"),
    );
    chooseSegment(el, '[name="printer-drawer-result"]', "closed");
    await flush(el);
    toggleSwitch(el, '[name="printer-cash-drawer"]', false);
    await flush(el);
    toggleSwitch(el, '[name="printer-cash-drawer"]', true);
    await flush(el);
    expect(q(el, '[name="printer-drawer-result"], .calibration-checks')).toBeNull();
    q(el, "[data-test=test-printer-drawer]")!.click();
    await flush(el);
    chooseSegment(el, '[name="printer-drawer-result"]', "closed");
    await flush(el);
    q(el, "[data-test=calibration-back]")!.click();
    await flush(el);
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);
    expect((q(el, '[name="printer-cash-drawer"]') as Dropdown).value).toBe("yes");
    expect((q(el, '[name="printer-drawer-result"]') as Dropdown).value).toBe("closed");
    q(el, "[data-test=save-printer-p1]")!.click();
    await flush(el);
    expect(api.updatePrinter).toHaveBeenCalledExactlyOnceWith("p1", { hasCashDrawer: true });
  });

  it("shows a drawer test refusal and allows attachment to be turned off", async () => {
    const api = stubApi({
      listPrinters: vi.fn().mockResolvedValue([{ ...printers[0]!, hasCashDrawer: true }]),
      testPrinterDrawer: vi.fn().mockRejectedValue({ code: "printer.not_found" }),
    });
    const el = await openStepThree(api);
    expect((q(el, '[name="printer-cash-drawer"]') as Dropdown).value).toBe("yes");
    q(el, "[data-test=test-printer-drawer]")!.click();
    await flush(el);
    expect(await bottomOf(el, footerOf("edit-printer-modal"))).toBe(
      codeMessage("printer.not_found"),
    );
    expect(topAlertOf(el, "edit-printer-modal")).toBeNull();
    expect(q(el, '[name="printer-drawer-result"]')).toBeNull();
    toggleSwitch(el, '[name="printer-cash-drawer"]', false);
    await flush(el);
    expect(q(el, "[data-test=test-printer-drawer]")).toBeNull();
    q(el, "[data-test=save-printer-p1]")!.click();
    await flush(el);
    expect(api.updatePrinter).toHaveBeenCalledExactlyOnceWith("p1", { hasCashDrawer: false });
  });

  it.each(["resolve", "reject"] as const)(
    "ignores a drawer test that finishes after calibration closes (%s)",
    async (outcome) => {
      let resolve!: (value: { jobId: string }) => void;
      let reject!: (error: unknown) => void;
      const api = stubApi({
        listPrinters: vi.fn().mockResolvedValue([{ ...printers[0]!, hasCashDrawer: true }]),
        testPrinterDrawer: vi.fn().mockReturnValue(
          new Promise((done, fail) => {
            resolve = done;
            reject = fail;
          }),
        ),
      });
      const el = await openStepThree(api);
      q(el, "[data-test=test-printer-drawer]")!.click();
      await flush(el);
      await clickAndAwaitClose(el, "edit-printer-modal", "cancel-edit-printer");
      await vi.waitFor(() => expect(q(el, "[data-test=edit-printer-modal]")).toBeNull());
      await openPrinter(el);
      if (outcome === "resolve") resolve({ jobId: "late" });
      else reject({ code: "printer.not_found" });
      await flush(el);
      expect(q(el, '[name="printer-drawer-result"]')).toBeNull();
      expect(q(el, "[data-test=edit-printer-modal] [role=alert]")).toBeNull();
      expect(await bottomOf(el, footerOf("edit-printer-modal"))).toBe("");
    },
  );

  it("does not write unchanged calibration settings", async () => {
    const api = stubApi();
    const el = await openStepThree(api);
    expect(isDisabled(el, "[data-test=save-printer-p1]")).toBe(true);
    expect(api.updatePrinter).not.toHaveBeenCalled();
    await clickAndAwaitClose(el, "edit-printer-modal", "cancel-edit-printer");
    await vi.waitFor(() => expect(q(el, "[data-test=edit-printer-modal]")).toBeNull());
    expect(api.updatePrinter).not.toHaveBeenCalled();
  });

  it("turns off autocorrect, the capital first letter and spellcheck on a printer's host and probe address", async () => {
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api: stubApi(),
    });
    await flush(el);
    await selectTab(el, "printers");
    printerRowLink(el, "p1").click();
    await flush(el);
    openDetailsEdit(el);
    await flush(el);
    const host = q(el, '[name="printer-detail-host"]') as import("@waitron/ui").WtInput;
    await host.updateComplete;
    expect(
      ["autocapitalize", "autocorrect", "spellcheck"].map((name) =>
        host.shadowRoot!.querySelector("input")!.getAttribute(name),
      ),
    ).toEqual(["none", "off", "false"]);
    const { el: adding } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api: stubApi(),
    });
    await flush(adding);
    q(adding, "[data-test=open-add-printer]")!.click();
    await flush(adding);
    q(adding, "[data-test=probe-panel]")!.shadowRoot!.querySelector("button")!.click();
    await flush(adding);
    const probe = q(adding, "[data-test=probe-host]") as import("@waitron/ui").WtInput;
    await probe.updateComplete;
    expect(
      ["autocapitalize", "autocorrect", "spellcheck"].map((name) =>
        probe.shadowRoot!.querySelector("input")!.getAttribute(name),
      ),
    ).toEqual(["none", "off", "false"]);
  });

  it("does not resend detail edits when finishing calibration", async () => {
    let stored = { ...printers[0]! };
    const api = stubApi({
      listPrinters: vi.fn().mockImplementation(async () => [stored]),
      updatePrinter: vi.fn().mockImplementation(async (_id, patch) => {
        stored = { ...stored, ...patch };
      }),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await selectTab(el, "printers");
    printerRowLink(el, "p1").click();
    await flush(el);
    openDetailsEdit(el);
    await flush(el);
    typeField(el, '[name="printer-detail-name"]', "Updated kitchen");
    saveDetailsEdit(el);
    await vi.waitFor(() => expect(api.updatePrinter).toHaveBeenCalledTimes(1));
    await flush(el);
    openDetailsEdit(el);
    await flush(el);
    typeField(el, '[name="printer-detail-host"]', "10.0.0.88");
    typeField(el, '[name="printer-detail-port"]', "9101");
    saveDetailsEdit(el);
    await vi.waitFor(() => expect(api.updatePrinter).toHaveBeenCalledTimes(2));
    await flush(el);
    q(el, "[data-test=calibrate-printer-details]")!.click();
    await flush(el);
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);
    toggleSwitch(el, '[name="printer-portable"]', true);
    await flush(el);
    q(el, "[data-test=save-printer-p1]")!.click();
    await flush(el);
    expect(api.updatePrinter).toHaveBeenCalledTimes(3);
    expect(api.updatePrinter).toHaveBeenNthCalledWith(1, "p1", { name: "Updated kitchen" });
    expect(api.updatePrinter).toHaveBeenNthCalledWith(2, "p1", { host: "10.0.0.88", port: 9101 });
    expect(api.updatePrinter).toHaveBeenNthCalledWith(3, "p1", { portable: true });
    expect(stored).toMatchObject({
      name: "Updated kitchen",
      host: "10.0.0.88",
      port: 9101,
      active: true,
      portable: true,
    });
  });

  it.each(["https://agent.local:9110/", "http://192.168.10.81:9110/"])(
    "shows the agent host as text even with a reported setup page %s",
    async (setupUrl) => {
      const api = stubApi({
        listAgents: vi.fn().mockResolvedValue([{ ...agents[0]!, host: "Kitchen box", setupUrl }]),
      });
      const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
      await flush(el);
      expect(text(el, "[data-test=agent-location-a1]")).toBe("Kitchen box");
      expect(
        q(el, '[data-test="agents-table"]')!.shadowRoot!.querySelector('a[target="_blank"]'),
      ).toBeNull();
    },
  );

  it("renders unsupported agent URLs as plain host text", async () => {
    const api = stubApi({
      listAgents: vi
        .fn()
        .mockResolvedValue([
          { ...agents[0]!, host: "Kitchen box", setupUrl: "javascript:alert(1)" },
        ]),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    expect(
      q(el, '[data-test="agents-table"]')!.shadowRoot!.querySelector('a[target="_blank"]'),
    ).toBeNull();
    expect(q(el, '[data-test="agents-table"]')!.shadowRoot!.textContent).toContain("Kitchen box");
  });

  it("retries only the failed printer purpose and keeps the selected profile", async () => {
    const api = stubApi({
      listDiscoveredPrinters: vi.fn().mockResolvedValue(discovered),
      listDeviceProfiles: vi
        .fn()
        .mockResolvedValue([{ id: "till", name: "Till", formFactor: "pos" }]),
      listStations: vi
        .fn()
        .mockRejectedValueOnce({ code: "connection.failed" })
        .mockResolvedValue([{ id: "pass", name: "Pass" }]),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api,
      canManageStationPrinters: true,
    });
    await flush(el);
    await openDiscovery(el);
    q(el, "[data-test='register-a1:SN-1']")!.click();
    await flush(el);
    const panel = () => q(el, ".printer-purpose [data-first-read-failed]");
    expect(panel()).toBeNull();
    q(el, 'input[name="print-receipts"]')!.click();
    await flush(el);
    const profiles = () => q(el, 'wt-combobox[name="profileIds"]') as WtCombobox;
    await chooseOptions(profiles(), ["till"]);
    q(el, 'input[name="print-kitchen-tickets"]')!.click();
    await flush(el);
    expect(panelWords(panel())).toContain(unreachable());
    retryIn(panel())!.click();
    await vi.waitFor(() =>
      expect((q(el, 'wt-combobox[name="stationIds"]') as WtCombobox)?.options).toEqual([
        { value: "pass", label: "Pass" },
      ]),
    );
    expect(panel()).toBeNull();
    expect(profiles().values).toEqual(["till"]);
    expect(api.listDeviceProfiles).toHaveBeenCalledTimes(1);
    expect(api.createPrinter).not.toHaveBeenCalled();
  });

  it("opens calibration after adding, and saves the tested draft", async () => {
    await page.viewport(1280, 900);
    const api = stubApi({
      listDiscoveredPrinters: vi.fn().mockResolvedValue(discovered),
      createPrinter: vi.fn().mockResolvedValue({ id: "p9", outcome: "created" }),
      listDeviceProfiles: vi.fn().mockResolvedValue([
        { id: "till", name: "Till", formFactor: "pos" },
        { id: "kitchen", name: "Kitchen", formFactor: "kds" },
      ]),
      listStations: vi.fn().mockResolvedValue([{ id: "pass", name: "Pass" }]),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api,
      canManageStationPrinters: true,
    });
    await flush(el);
    await openDiscovery(el);
    const found = q(el, "[data-test=new-printer-modal]")!.shadowRoot!.querySelector("dialog")!;
    const width = found.getBoundingClientRect().width;
    q(el, "[data-test='register-a1:SN-1']")!.click();
    await flush(el);
    const setup = q(el, "[data-test=name-printer-modal]")!.shadowRoot!.querySelector("dialog")!;
    expect(found.open).toBe(false);
    expect(setup.getBoundingClientRect().width).toBeCloseTo(width);
    const nameField = q(el, "[data-test=name-printer-modal] wt-input[name=new-printer-name]")!;
    const choices = q(el, "[data-test=name-printer-modal] fieldset")!;
    expect(
      [...choices.querySelectorAll("label")].map((label) => label.textContent!.trim()),
    ).toEqual([t("printers.purpose_receipts"), t("printers.purpose_kitchen")]);
    expect(q(el, "[data-test=name-printer-modal]")!.textContent).not.toContain(
      "Next: calibrate it",
    );
    expect(nameField.getBoundingClientRect().right).toBeCloseTo(
      choices.getBoundingClientRect().right,
    );
    expect(api.createPrinter).not.toHaveBeenCalled();
    q(el, 'input[name="print-receipts"]')!.click();
    await flush(el);
    expect(isDisabled(el, "[data-test=confirm-add-printer]")).toBe(false);
    q(el, "[data-test=confirm-add-printer]")!.click();
    await flush(el);
    expect(api.createPrinter).not.toHaveBeenCalled();
    expect(isDisabled(el, "[data-test=confirm-add-printer]")).toBe(true);
    const profiles = q(el, 'wt-combobox[name="profileIds"]') as WtCombobox;
    expect(profiles.invalid).toBe(true);
    await expect.poll(() => profiles.matches(":focus-within")).toBe(true);
    expect(profiles.options).toEqual([{ value: "till", label: "Till" }]);
    await chooseOptions(profiles, ["till"]);
    q(el, 'input[name="print-kitchen-tickets"]')!.click();
    await flush(el);
    const stations = q(el, 'wt-combobox[name="stationIds"]') as WtCombobox;
    expect(stations.label).not.toMatch(/^printers\./);
    await chooseOptions(stations, ["pass"]);
    await flush(el);
    q(el, "[data-test=confirm-add-printer]")!.click();
    await vi.waitFor(() =>
      expect(api.createPrinter).toHaveBeenCalledExactlyOnceWith({
        name: "EPSON TM-T20",
        transport: "usb",
        localKey: "SN-1",
        profileIds: ["till"],
        stationIds: ["pass"],
      }),
    );
    await vi.waitFor(() =>
      expect(q(el, "[data-test=calibration-step-1]")?.checkVisibility()).toBe(true),
    );
    expect(q(el, "[data-test=new-printer-modal]")).toBeNull();
    q(el, "[data-test=print-ruler-p9]")!.click();
    await flush(el);
    expect(api.testPrint).toHaveBeenCalledExactlyOnceWith("p9");
    await chooseOption(el, "printer-ruler-number", "384");
    await chooseOption(el, "printer-qr-square", "203dpi");
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);
    expect(q(el, "[data-test=calibration-step-2]")?.checkVisibility()).toBe(true);
    q(el, "[data-test=print-sample-receipt-p9]")!.click();
    await flush(el);
    expect(api.sampleReceipt).toHaveBeenCalledWith("p9", {
      paperWidth: "58mm",
      resolution: "203dpi",
    });
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);
    toggleSwitch(el, '[name="printer-cash-drawer"]', true);
    await flush(el);
    expect(api.updatePrinter).not.toHaveBeenCalled();
    q(el, "[data-test=save-printer-p9]")!.click();
    await flush(el);
    expect(api.updatePrinter).toHaveBeenCalledWith("p9", {
      paperWidth: "58mm",
      resolution: "203dpi",
      hasCashDrawer: true,
    });
  });
});

describe("printer layout settings", () => {
  it("saves changed paper width and resolution through calibration alone", async () => {
    const api = stubApi();
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await openPrinter(el, "p1");
    expect(calibrationValue(el, "paper-width")).toBe("80mm");
    await chooseOption(el, "printer-ruler-number", "384");
    await chooseOption(el, "printer-qr-square", "203dpi");
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);
    q(el, "[data-test=save-printer-p1]")!.click();
    await flush(el);
    expect(api.updatePrinter).toHaveBeenCalledWith("p1", {
      paperWidth: "58mm",
      resolution: "203dpi",
    });
  });

  it("uses explicit width and resolution, and prints a sample from the calibration draft", async () => {
    const api = stubApi();
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await selectTab(el, "printers");
    printerRowLink(el, "p1").click();
    await flush(el);
    q(el, "[data-test=calibrate-printer-details]")!.click();
    await flush(el);
    expect(q(el, "[data-test=calibration-step-1]")!.checkVisibility()).toBe(true);
    await chooseOption(el, "printer-ruler-number", "384");
    await chooseOption(el, "printer-qr-square", "203dpi");
    q(el, "[data-test=print-ruler-p1]")!.click();
    await flush(el);
    expect(api.testPrint).toHaveBeenCalledExactlyOnceWith("p1");
    expect(q(el, '[name="printer-test-line-fits"]')).toBeNull();
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);
    q(el, "[data-test=print-sample-receipt-p1]")!.click();
    await flush(el);
    expect(api.sampleReceipt).toHaveBeenCalledWith("p1", {
      paperWidth: "58mm",
      resolution: "203dpi",
    });
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);
    q(el, "[data-test=save-printer-p1]")!.click();
    await flush(el);
    expect(api.updatePrinter).toHaveBeenCalledWith("p1", {
      paperWidth: "58mm",
      resolution: "203dpi",
    });
  });
});

describe("printer setup refinements", () => {
  it("filters the printer list by status and agent and hides redundant tab headings", async () => {
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api: stubApi({ listPrinters: vi.fn().mockResolvedValue([]) }),
    });
    await flush(el);
    const filterKeys = (name: string) =>
      (
        q(el, `[data-test="${name}"]`) as HTMLElement & {
          columns: { key: string; filter?: unknown }[];
        }
      ).columns
        .filter((column) => column.filter !== undefined)
        .map((column) => column.key);
    expect(filterKeys("printers-table")).toEqual(["printerStatus", "paper", "agent"]);
    expect(filterKeys("agents-table")).toEqual([]);
    expect(el.shadowRoot!.querySelectorAll("wt-tabs h2").length).toBe(0);
  });

  it("puts the Main badge in Runs on and removes row test printing", async () => {
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api: stubApi({
        listAgents: vi.fn().mockResolvedValue(agents.map((agent) => ({ ...agent, active: true }))),
      }),
    });
    await flush(el);

    const marker = q(el, '[data-test="agent-main-a2"]')!;
    const cell = marker.closest("td")!;
    expect(cell.cellIndex).toBe(1);
    expect(q(el, '[data-test="test-print-p1"]')).toBeNull();
  });

  it("offers a prefilled name and validates it before adding", async () => {
    const api = stubApi({ listDiscoveredPrinters: vi.fn().mockResolvedValue(discovered) });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await openDiscovery(el);
    q(el, '[data-test="register-a1:SN-1"]')!.click();
    await flush(el);
    expect(api.createPrinter).not.toHaveBeenCalled();
    expect(q(el, '[data-test="name-printer-modal"]')).not.toBeNull();
    const field = q(el, '[data-test="discovered-name-SN-1"]') as import("@waitron/ui").WtInput;
    expect(field.value).toBe("EPSON TM-T20");
    typeField(el, '[data-test="discovered-name-SN-1"]', "");
    q(el, '[data-test="confirm-add-printer"]')?.click();
    await flush(el);
    expect(api.createPrinter).not.toHaveBeenCalled();
    expect(field.invalid).toBe(true);
    typeField(el, '[data-test="discovered-name-SN-1"]', "  Kitchen  ");
    q(el, '[data-test="confirm-add-printer"]')?.click();
    await flush(el);
    expect(api.createPrinter).toHaveBeenCalledWith({
      name: "Kitchen",
      transport: "usb",
      localKey: "SN-1",
    });
  });

  it("keeps device identity read-only and omits it from updates", async () => {
    const api = stubApi();
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await openPrinterDetails(el, "p3");
    expect(text(el, "[data-test=printer-transport-p3]")).toBe("USB · SN-2");
    expect(q(el, '[name="printer-detail-local-key"]')).toBeNull();
    openDetailsEdit(el);
    await flush(el);
    typeField(el, '[name="printer-detail-name"]', "Bar USB 2");
    saveDetailsEdit(el);
    await flush(el);
    expect(api.updatePrinter).toHaveBeenCalledWith("p3", { name: "Bar USB 2" });
    expect(vi.mocked(api.updatePrinter).mock.calls[0]![1]).not.toHaveProperty("localKey");
  });

  it("cancels calibration without saving its draft", async () => {
    const api = stubApi();
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await selectTab(el, "printers");
    printerRowLink(el, "p1").click();
    await flush(el);
    q(el, "[data-test=calibrate-printer-details]")!.click();
    await flush(el);
    await chooseOption(el, "printer-ruler-number", "360");
    expect(calibrationValue(el, "paper-width")).toBe("58mm");
    await clickAndAwaitClose(el, "edit-printer-modal", "cancel-edit-printer");
    await flush(el);
    expect(api.updatePrinter).not.toHaveBeenCalled();
    q(el, "[data-test=calibrate-printer-details]")!.click();
    await flush(el);
    expect(calibrationValue(el, "paper-width")).toBe("80mm");
  });
});

it("keeps a reopened calibration independent of a pending earlier print", async () => {
  let rejectOld!: (reason: unknown) => void;
  const api = stubApi({
    testPrint: vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise((_, reject) => {
            rejectOld = reject;
          }),
      )
      .mockResolvedValue({ jobId: "j-new", calibrationLocale: "es-ES" }),
  });
  const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
  await flush(el);
  await openPrinter(el);
  q(el, '[data-test="print-ruler-p1"]')!.click();
  await flush(el);
  q(el, '[data-test="print-ruler-p1"]')!.click();
  expect(api.testPrint).toHaveBeenCalledOnce();
  await clickAndAwaitClose(el, "edit-printer-modal", "cancel-edit-printer");
  await flush(el);
  await openPrinter(el);
  q(el, '[data-test="print-ruler-p1"]')!.click();
  await flush(el);
  expect(api.testPrint).toHaveBeenCalledTimes(2);
  rejectOld({ code: "printer.not_found" });
  await flush(el);
  expect(q(el, '[data-test="edit-printer-modal"]')!.textContent).not.toContain(
    codeMessage("printer.not_found"),
  );
});

describe("Print test page in a printer's row menu", () => {
  const sel = (test: string) => `[data-test="${test}"]`;
  const isDisabled = (el: PrintersScreen, test: string) =>
    q(el, sel(test))!.hasAttribute("disabled");

  async function mounted(overrides: Partial<DashboardApi> = {}) {
    const api = stubApi(overrides);
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await selectTab(el, "printers");
    return { api, el };
  }

  it("sits after Edit and prints the page for that printer at once", async () => {
    const { api, el } = await mounted({
      printTestPage: vi.fn().mockResolvedValue({ jobId: "page-1" }),
    });
    const menu = q(el, sel("print-test-page-p1"))!.closest("dashboard-row-actions")!;
    expect(
      [...menu.querySelectorAll<HTMLElement>("a[href], wt-button")].map(
        (action) => action.dataset.test,
      ),
    ).toEqual(["edit-printer-p1", "print-test-page-p1", "delete-printer-p1"]);
    expect(text(el, sel("print-test-page-p1"))).toBe(t("printers.print_test_page"));
    expect(isDisabled(el, "print-test-page-p1")).toBe(false);

    q(el, sel("print-test-page-p1"))!.click();
    await flush(el);
    expect(api.printTestPage).toHaveBeenCalledExactlyOnceWith("p1");
    expect(q(el, "wt-modal[open], wt-dialog[open]")).toBeNull();
  });

  it.each(printers.map(({ id }) => id))(
    "can be pressed on every listed printer: %s",
    async (id) => {
      const { api, el } = await mounted({
        printTestPage: vi.fn().mockResolvedValue({ jobId: "page-1" }),
      });
      expect(isDisabled(el, `print-test-page-${id}`)).toBe(false);
      q(el, sel(`print-test-page-${id}`))!.click();
      await flush(el);
      expect(api.printTestPage).toHaveBeenCalledExactlyOnceWith(id);
    },
  );

  it("cannot be pressed a second time while the first request is on its way", async () => {
    let answer!: (value: { jobId: string }) => void;
    const { api, el } = await mounted({
      printTestPage: vi.fn().mockReturnValue(
        new Promise<{ jobId: string }>((resolve) => {
          answer = resolve;
        }),
      ),
    });
    q(el, sel("print-test-page-p1"))!.click();
    await flush(el);
    expect(q(el, sel("print-test-page-p1"))!.hasAttribute("loading")).toBe(true);
    q(el, sel("print-test-page-p1"))!.click();
    await flush(el);
    expect(api.printTestPage).toHaveBeenCalledOnce();

    answer({ jobId: "page-1" });
    await flush(el);
    expect(q(el, sel("print-test-page-p1"))!.hasAttribute("loading")).toBe(false);
    expect(isDisabled(el, "print-test-page-p1")).toBe(false);
  });

  it("says the page was sent to the printer in a notice that fades", async () => {
    const { el } = await mounted({
      printTestPage: vi.fn().mockResolvedValue({ jobId: "page-1" }),
    });
    expect(q(el, sel("print-test-page-notice"))).toBeNull();
    q(el, sel("print-test-page-p1"))!.click();
    await flush(el);

    const notice = q(el, sel("print-test-page-notice")) as HTMLElement & { duration: number };
    expect(notice.localName).toBe("wt-notice");
    expect(notice.textContent!.trim()).toBe(
      t("printers.test_page_sent").replace("{name}", "Kitchen"),
    );
    expect(notice.duration).toBeGreaterThan(0);
    expect(q(el, "[role=alert]")).toBeNull();

    notice.dispatchEvent(
      new CustomEvent("wt-notice-gone", { bubbles: true, composed: true, detail: {} }),
    );
    await flush(el);
    expect(q(el, sel("print-test-page-notice"))).toBeNull();
  });

  it("gives a second success a notice of its own, which counts its time afresh", async () => {
    const { el } = await mounted({
      printTestPage: vi.fn().mockResolvedValue({ jobId: "page-1" }),
    });
    q(el, sel("print-test-page-p1"))!.click();
    await flush(el);
    const first = q(el, sel("print-test-page-notice"));
    q(el, sel("print-test-page-p1"))!.click();
    await flush(el);
    const second = q(el, sel("print-test-page-notice"));
    expect(second).not.toBeNull();
    expect(second).not.toBe(first);
  });

  it("shows a test page refusal on the first tab when the agent read fails", async () => {
    const api = stubApi({
      listAgents: vi.fn().mockRejectedValue({ code: "server.internal" }),
      printTestPage: vi.fn().mockRejectedValue({ code: "printer.not_found" }),
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    q(el, sel("print-test-page-p1"))!.click();
    await flush(el);
    expect(listRefusal(el)?.message).toBe(codeMessage("printer.not_found"));
  });

  it("shows a refusal's own message as an alert, not as a notice that fades", async () => {
    const { el } = await mounted({
      printTestPage: vi.fn().mockRejectedValue({ code: "printer.not_found" }),
    });
    q(el, sel("print-test-page-p1"))!.click();
    await flush(el);
    expect(listRefusal(el)?.getAttribute("role")).toBe("alert");
    expect(listRefusal(el)?.message).toBe(codeMessage("printer.not_found", currentLocale()));
    expect(q(el, sel("print-test-page-notice"))).toBeNull();
    expect(isDisabled(el, "print-test-page-p1")).toBe(false);
  });

  it("shows a row-menu test page refusal that arrives after switching to Jobs", async () => {
    let reject!: (error: unknown) => void;
    const { el } = await mounted({
      printTestPage: vi.fn().mockReturnValue(new Promise((_, fail) => (reject = fail))),
    });
    q(el, sel("print-test-page-p1"))!.click();
    await selectTab(el, "queue");
    reject({ code: "printer.not_found" });
    await flush(el);
    expect(jobsRefusal(el)?.message).toBe(codeMessage("printer.not_found"));
    const jobsTable = q(el, "[data-test=jobs-table]")!;
    await userEvent.fill(tableSearchInput(jobsTable.shadowRoot!), "Kitchen");
    expect(jobsRefusal(el)?.message).toBe(codeMessage("printer.not_found"));

    await selectTab(el, "printers");
    expect(listRefusal(el)?.message).toBe(codeMessage("printer.not_found"));
    expect(listRefusal(el)?.getAttribute("role")).toBe("group");
    expect(jobsRefusal(el)?.message).toBeUndefined();
  });

  it.each(["en-GB", "es-ES"] as const)(
    "is named differently from the calibration wizard's ruler button (%s)",
    (locale) => {
      const before = currentLocale();
      try {
        setLocale(locale);
        expect(t("printers.print_test_page")).not.toBe(t("printers.ruler_print"));
      } finally {
        setLocale(before);
      }
    },
  );
});

describe("portable printers, their QR label and their NFC sticker", () => {
  const PORTABLE_ID = "0b3f6c1e-2a4d-4e8f-9a1b-7c6d5e4f3a2b";
  const portable: Printer = {
    ...printers[0]!,
    id: PORTABLE_ID,
    name: "Floor handheld",
    portable: true,
    holder: { deviceId: "d7", deviceName: "Mobile 2", personName: "Ana" },
  };

  async function openDetails(api: DashboardApi, id: string): Promise<PrintersScreen> {
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await openPrinterDetails(el, id);
    return el;
  }

  it("the portable switch saves", async () => {
    const api = stubApi();
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await openPrinter(el, "p1");
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);
    toggleSwitch(el, '[name="printer-portable"]', true);
    await flush(el);
    q(el, "[data-test=save-printer-p1]")!.click();
    await flush(el);
    expect(api.updatePrinter).toHaveBeenCalledWith("p1", { portable: true });
  });

  async function openLastStep(api: DashboardApi): Promise<PrintersScreen> {
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    await openPrinter(el, "p1");
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);
    return el;
  }

  it("asks about portability first, without a hint", async () => {
    const el = await openLastStep(stubApi());
    const portable = q(
      el,
      "wt-segmented-control[name=printer-portable]",
    ) as HTMLElementTagNameMap["wt-segmented-control"];
    expect(portable.label).toBe(t("printers.portable_question"));
    expect(portable.hint).toBe("");
    expect(portable.value).toBe("no");
    const drawer = q(el, "wt-segmented-control[name=printer-cash-drawer]")!;
    expect(
      portable.compareDocumentPosition(drawer) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    toggleSwitch(el, '[name="printer-cash-drawer"]', true);
    await flush(el);
    expect(q(el, "[data-test=test-printer-drawer]")?.checkVisibility()).toBe(true);
  });

  it("shows Portable on the printer's details", async () => {
    const api = stubApi({ listPrinters: vi.fn().mockResolvedValue([portable, printers[1]]) });
    const el = await openDetails(api, PORTABLE_ID);
    const label = q(el, "[data-test=printer-portable]")!.previousElementSibling!;
    expect(label.textContent!.trim()).toBe(t("printers.details_portable"));
  });

  it("the detail says a printer is carried by one device at a time, and which device has it", async () => {
    const api = stubApi({ listPrinters: vi.fn().mockResolvedValue([portable, printers[1]]) });
    const el = await openDetails(api, PORTABLE_ID);
    expect(text(el, "[data-test=printer-portable]")).toBe(t("printers.yes"));
    expect(text(el, "[data-test=printer-holder]")).toBe(
      t("equipment.holder_with_person").replace("{device}", "Mobile 2").replace("{person}", "Ana"),
    );
  });

  it("a portable printer nobody carries says so, and the details of neither kind offer a label", async () => {
    const free = { ...portable, holder: null };
    const api = stubApi({ listPrinters: vi.fn().mockResolvedValue([free, printers[1]]) });
    const el = await openDetails(api, PORTABLE_ID);
    expect(text(el, "[data-test=printer-holder]")).toBe(t("equipment.holder_none"));
    expect(q(el, "[data-test=printer-status]")!.querySelector("[data-test*=label]")).toBeNull();
    const fixed = await openDetails(stubApi(), "p1");
    expect(text(fixed, "[data-test=printer-portable]")).toBe(t("printers.no"));
    expect(q(fixed, "[data-test=printer-holder]")).toBeNull();
  });

  const menuOf = (el: PrintersScreen, id: string) =>
    [
      ...q(el, `[data-test="print-test-page-${id}"]`)!
        .closest("dashboard-row-actions")!
        .querySelectorAll<HTMLElement>("a[href], wt-button"),
    ].map((action) => action.dataset["test"]!.replace(`-${id}`, ""));
  async function mountPrinters(rows: Printer[]): Promise<PrintersScreen> {
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
      api: stubApi({ listPrinters: vi.fn().mockResolvedValue(rows) }),
    });
    await flush(el);
    await selectTab(el, "printers");
    return el;
  }
  async function pressMenu(el: PrintersScreen, key: string): Promise<HTMLButtonElement> {
    const action = q(el, `[data-test="${key}-${PORTABLE_ID}"]`)!;
    const opener = action
      .closest("dashboard-row-actions")!
      .shadowRoot!.querySelector<HTMLButtonElement>("button")!;
    await userEvent.click(page.elementLocator(opener));
    await userEvent.click(page.elementLocator(action.shadowRoot!.querySelector("button")!));
    await flush(el);
    return opener;
  }
  async function closedBackTo(el: PrintersScreen, close: string, opener: Element) {
    q(el, `[data-test=${close}]`)!.click();
    await vi.waitFor(() => expect(q(el, `[data-test=${close}]`)).toBeNull());
    await vi.waitFor(() => {
      let focused = document.activeElement;
      while (focused?.shadowRoot?.activeElement) focused = focused.shadowRoot.activeElement;
      expect(focused).toBe(opener);
    });
  }

  it("the menu offers a portable printer its QR label, and an NFC sticker where the browser can write one", async () => {
    vi.stubGlobal("NDEFReader", undefined);
    try {
      let el = await mountPrinters([portable, printers[1]!]);
      expect(menuOf(el, PORTABLE_ID)).toEqual([
        "edit-printer",
        "print-test-page",
        "qr-label",
        "delete-printer",
      ]);
      expect(menuOf(el, printers[1]!.id)).toEqual([
        "edit-printer",
        "print-test-page",
        "delete-printer",
      ]);
      vi.stubGlobal("NDEFReader", class {});
      el = await mountPrinters([portable, printers[1]!]);
      expect(menuOf(el, PORTABLE_ID)).toEqual([
        "edit-printer",
        "print-test-page",
        "qr-label",
        "nfc-sticker",
        "delete-printer",
      ]);
      expect(text(el, `[data-test="qr-label-${PORTABLE_ID}"]`)).toBe(
        t("equipment.qr_label_dialog"),
      );
      expect(text(el, `[data-test="nfc-sticker-${PORTABLE_ID}"]`)).toBe(
        t("equipment.nfc_sticker_dialog"),
      );
      expect((q(el, `[data-test="qr-label-${PORTABLE_ID}"]`) as WtButton).icon).toBe(
        "menu-equipment-label",
      );
      expect((q(el, `[data-test="nfc-sticker-${PORTABLE_ID}"]`) as WtButton).icon).toBe(
        "menu-nfc-sticker",
      );
      expect(menuOf(el, printers[1]!.id)).toEqual([
        "edit-printer",
        "print-test-page",
        "delete-printer",
      ]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("the label modal shows the exact code text formatEquipmentCode gives for this printer, and its QR image decodes to that text", async () => {
    const el = await mountPrinters([portable, printers[1]!]);
    const opener = await pressMenu(el, "qr-label");
    await vi.waitFor(() => expect(q(el, "[data-test=equipment-label-qr]")).not.toBeNull());
    q(el, "[data-test=show-equipment-code]")!.click();
    await flush(el);
    const code = formatEquipmentCode("printer", PORTABLE_ID);
    expect(text(el, "[data-test=equipment-label-code]")).toBe(code);
    expect(text(el, "[data-test=equipment-label-name]")).toBe("Floor handheld");
    const qr = q(el, "[data-test=equipment-label-qr]") as HTMLImageElement;
    expect(await decodeQrImage(qr.src)).toBe(code);
    expect(q(el, "dashboard-equipment-nfc-sticker")).toBeNull();
    await closedBackTo(el, "close-equipment-label", opener);
  });

  it("prints the label: its QR, its code and the printer's name", async () => {
    const el = await mountPrinters([portable, printers[1]!]);
    await pressMenu(el, "qr-label");
    await vi.waitFor(() => expect(q(el, "[data-test=equipment-label-qr]")).not.toBeNull());
    await vi.waitFor(() =>
      expect(q(el, "[data-test=print-label-on-this-computer]")).not.toBeNull(),
    );
    const label = q(el, "dashboard-equipment-qr-label") as HTMLElement & {
      print: (label: { qr: string; code: string; name: string }) => void;
    };
    const print = vi.fn();
    label.print = print;
    q(el, "[data-test=print-label-on-this-computer]")!.click();
    expect(print).toHaveBeenCalledExactlyOnceWith({
      qr: (q(el, "[data-test=equipment-label-qr]") as HTMLImageElement).src,
      code: formatEquipmentCode("printer", PORTABLE_ID),
      name: "Floor handheld",
    });
  });

  it("NFC sticker writes at once, while the menu press still counts as the person's own act", async () => {
    const writes: { data: string; active: boolean }[] = [];
    vi.stubGlobal(
      "NDEFReader",
      class {
        scan = () => Promise.resolve();
        write(message: { records: { data: string }[] }) {
          writes.push({
            data: message.records[0]!.data,
            active: navigator.userActivation.isActive,
          });
          return new Promise<void>(() => {});
        }
      },
    );
    try {
      const el = await mountPrinters([portable, printers[1]!]);
      const opener = await pressMenu(el, "nfc-sticker");
      expect(writes).toEqual([{ data: formatEquipmentCode("printer", PORTABLE_ID), active: true }]);
      expect(text(el, "[data-test=equipment-nfc-message]")).toBe(t("equipment.nfc_ready"));
      expect(q(el, "dashboard-equipment-qr-label")).toBeNull();
      await closedBackTo(el, "close-equipment-nfc", opener);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe.each(["en", "es-ES"] as const)("printer page actions (%s)", (locale) => {
  it.each([
    [390, 310],
    [641, 561],
    [800, 420],
    [1280, 900],
  ])("keeps the actions clear of the tabs at %i px", async (viewport, width) => {
    const before = currentLocale();
    await page.viewport(viewport, 900);
    setLocale(locale);
    try {
      const { el, host } = await mountWidget<PrintersScreen>("dashboard-printers-screen", {
        api: stubApi(),
      });
      host.style.width = `${width}px`;
      await flush(el);
      const tabs = q(el, "wt-tabs")!.shadowRoot!;
      const strip = tabs.querySelector("[role=tablist]")!.getBoundingClientRect();
      const add = q(el, "[data-test=open-add-printer]")!;
      const bounds = add.getBoundingClientRect();
      const title = q(el, "h1")!.getBoundingClientRect();
      expect(bounds.left).toBeGreaterThanOrEqual(title.right);
      expect(bounds.right).toBeLessThanOrEqual(host.getBoundingClientRect().right);
      expect(bounds.bottom).toBeLessThanOrEqual(strip.top);
      await selectTab(el, "agents");
      const agent = q(el, "[data-test=open-add-agent]")!;
      expect(agent.getBoundingClientRect().top).toBeGreaterThanOrEqual(strip.bottom);
      expect(agent.getBoundingClientRect().right).toBeLessThanOrEqual(
        host.getBoundingClientRect().right,
      );
      await selectTab(el, "queue");
      expect(agent.checkVisibility()).toBe(false);
      expect(add.checkVisibility()).toBe(true);
    } finally {
      setLocale(before);
      await page.viewport(1280, 900);
    }
  });
});
