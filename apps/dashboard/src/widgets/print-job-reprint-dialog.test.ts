import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import type { WtButton, WtCombobox } from "@waitron/ui";
import { cleanupWidgets, dialogMessageOf, mountWidget } from "./test-helpers.js";
import { codeMessage } from "../i18n/codes.js";
import { fill, setLocale, t } from "../i18n/t.js";
import type { DashboardApi } from "../api/client.js";
import type { PrintJobRow, Printer } from "../api/printing-api.js";
import "./print-job-reprint-dialog.js";
import type { PrintJobReprintDialog } from "./print-job-reprint-dialog.js";

const printer = (
  id: string,
  name: string,
  active: boolean,
  paperWidth: Printer["paperWidth"] = "80mm",
  resolution: Printer["resolution"] = "180dpi",
): Printer => ({
  id,
  name,
  active,
  transport: "network_tcp",
  host: "10.0.0.9",
  port: 9100,
  localKey: null,
  pollId: null,
  paperWidth,
  resolution,
  hasCashDrawer: false,
  portable: false,
  pickupRoles: ["receipt"],
  holder: null,
  pendingJobs: 0,
  lastPrintAt: null,
  lastDeliveryFailure: null,
  lastDeliveryFailureAt: null,
  lastPrintAgentId: null,
});

const printers: Printer[] = [
  printer("p1", "Kitchen", true),
  printer("p2", "Terrace", true, "58mm", "203dpi"),
  printer("p3", "Bar", true),
  printer("p4", "Old counter", false),
];

const job = (overrides: Partial<PrintJobRow> = {}): PrintJobRow => ({
  id: "j1",
  printerId: "p1",
  printerName: "Kitchen",
  status: "done",
  canResend: true,
  attempts: 1,
  lastError: null,
  createdAt: "2026-11-09T12:00:00.000Z",
  deliveredAt: "2026-11-09T12:00:05.000Z",
  reprintRule: "any",
  reprintPrinterIds: ["p2", "p3"],
  stuck: false,
  ...overrides,
});

beforeEach(() => setLocale("en-GB"));
afterEach(() => {
  cleanupWidgets();
  setLocale("es-ES");
});

async function mount(row: PrintJobRow, api: Partial<DashboardApi> = {}) {
  const resendPrintJob = vi.fn().mockResolvedValue({ jobId: "resent" });
  const stub = { resendPrintJob, ...api } as DashboardApi;
  const { el } = await mountWidget<PrintJobReprintDialog>("dashboard-print-job-reprint-dialog", {
    api: stub,
    job: row,
    printers,
  });
  return { el, api: stub };
}

const combobox = (el: PrintJobReprintDialog) =>
  el.shadowRoot!.querySelector<WtCombobox>("wt-combobox[name=printerId]");
const reprint = (el: PrintJobReprintDialog) =>
  el.shadowRoot!.querySelector<WtButton>("[data-test=reprint-send]")!;
const offered = (el: PrintJobReprintDialog) => combobox(el)!.options.map((o) => o.label);
const explanation = (el: PrintJobReprintDialog) =>
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=reprint-rule]");

it("offers the original chosen, then every other receipt printer by name, whatever its width, with no hint", async () => {
  const { el } = await mount(job());
  expect(combobox(el)!.label).toBe(t("printers.reprint_printer"));
  expect(offered(el)).toEqual(["Kitchen", "Bar", "Terrace"]);
  expect(combobox(el)!.value).toBe("p1");
  expect(combobox(el)!.hint).toBe("");
  expect(explanation(el)).toBeNull();
  expect(reprint(el).disabled).toBe(false);
  expect(reprint(el).variant).toBe("primary");
});

it.each([
  ["en-GB", "busy"],
  ["es-ES", "ocupada"],
] as const)(
  "names each printer plainly with its paper, and busy when a device holds it, in grey, in %s",
  async (locale, busy) => {
    setLocale(locale);
    const held: Printer = {
      ...printer("p3", "Bar", true),
      portable: true,
      holder: { deviceId: "d1", deviceName: "Terrace tablet", personName: null },
    };
    const { el } = await mountWidget<PrintJobReprintDialog>("dashboard-print-job-reprint-dialog", {
      api: { resendPrintJob: vi.fn() } as unknown as DashboardApi,
      job: job({ kind: "a4", pageDocument: "invoice", reprintPrinterIds: ["p2", "p3", "pg1"] }),
      printers: [
        printers[0]!,
        printers[1]!,
        held,
        { id: "pg1", name: "Office", active: true, paperWidth: "letter" as const },
      ],
    });
    expect(
      combobox(el)!.options.map(({ value, label, trailing }) => [value, label, trailing]),
    ).toEqual([
      ["p1", "Kitchen", "80 mm"],
      ["p3", "Bar", `80 mm · ${busy}`],
      ["pg1", "Office", locale === "en-GB" ? "Letter" : "Carta"],
      ["p2", "Terrace", "58 mm"],
    ]);
    const root = combobox(el)!.shadowRoot!;
    const rows = [...root.querySelectorAll<HTMLElement>('[role="option"]')].map((row) => [
      row.querySelector(".option-label")!.textContent!.trim(),
      row.querySelector(".option-trailing")?.textContent!.trim(),
    ]);
    expect(rows).toContainEqual(["Bar", `80 mm · ${busy}`]);
    expect(rows).toContainEqual(["Terrace", "58 mm"]);
  },
);

it("puts an unavailable destination refusal beneath the A4 printer choice", async () => {
  const { el } = await mount(job({ kind: "a4", pageDocument: "invoice" }), {
    resendPrintJob: vi.fn().mockRejectedValue({ code: "print_job.printer_unsuitable" }),
  });
  reprint(el).click();
  await vi.waitFor(() => expect(combobox(el)!.error).toBe("That printer is unavailable."));
});

it("says only printers wide enough are offered for a kitchen ticket or refund receipt", async () => {
  const { el } = await mount(job({ reprintRule: "wide_enough", reprintPrinterIds: ["p3"] }));
  expect(offered(el)).toEqual(["Kitchen", "Bar"]);
  expect(combobox(el)!.value).toBe("p1");
  expect(combobox(el)!.hint).toBe("");
  expect(explanation(el)!.textContent!.trim()).toBe(t("printers.reprint_wide_enough"));
  expect(explanation(el)!.checkVisibility()).toBe(true);
});

it("offers only its own printer for any other printout, and says so", async () => {
  const { el } = await mount(job({ reprintRule: "own", reprintPrinterIds: [] }));
  expect(offered(el)).toEqual(["Kitchen"]);
  expect(combobox(el)!.value).toBe("p1");
  expect(combobox(el)!.hint).toBe("");
  expect(explanation(el)!.textContent!.trim()).toBe(t("printers.reprint_own_only"));
  expect(explanation(el)!.checkVisibility()).toBe(true);
});

it("chooses nothing when the original is disabled, and keeps Reprint quiet until a printer is chosen", async () => {
  const { el } = await mount(job({ printerId: "p4", printerName: "Old counter" }));
  expect(offered(el)).toEqual(["Bar", "Terrace"]);
  expect(combobox(el)!.value).toBe("");
  expect(reprint(el).disabled).toBe(true);
  expect(reprint(el).variant).toBe("secondary");
  await chooseOption(combobox(el)!, "p3");
  await el.updateComplete;
  expect(reprint(el).disabled).toBe(false);
  expect(reprint(el).variant).toBe("primary");
});

it.each([
  ["own", [], "printers.reprint_original_off"],
  ["wide_enough", [], "printers.reprint_none"],
] as const)(
  "says the original is disabled when its %s printout has nowhere else to go",
  async (reprintRule, reprintPrinterIds, key) => {
    const { el } = await mount(
      job({
        printerId: "p4",
        printerName: "Old counter",
        reprintRule,
        reprintPrinterIds: [...reprintPrinterIds],
      }),
    );
    expect(combobox(el)).toBeNull();
    const empty = el.shadowRoot!.querySelector("[data-test=reprint-nowhere] [role=status]");
    expect(empty).not.toBeNull();
    expect(getComputedStyle(empty!).textAlign).toBe("center");
    expect(el.shadowRoot!.querySelector("[data-test=reprint-nowhere]")!.textContent!.trim()).toBe(
      fill(key, { printer: "Old counter" }),
    );
    expect(reprint(el).disabled).toBe(true);
  },
);

it.each([
  ["any", ["p2", "p3"]],
  ["wide_enough", ["p2", "p3"]],
] as const)(
  "does not call a job's own active printer disabled when its stuck %s printout has nowhere else to go",
  async (reprintRule, reprintPrinterIds) => {
    const { el } = await mount(
      job({
        status: "queued",
        deliveredAt: null,
        stuck: true,
        reprintRule,
        reprintPrinterIds: [...reprintPrinterIds],
      }),
    );
    el.printers = printers.map((p) => (p.id === "p1" ? p : { ...p, active: false }));
    await el.updateComplete;
    expect(combobox(el)).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=reprint-nowhere]")!.textContent!.trim()).toBe(
      t("printers.reprint_none_elsewhere"),
    );
    expect(reprint(el).disabled).toBe(true);
  },
);

it("offers a stuck printout only the other printers, chooses nothing and says it is cancelled where it waits", async () => {
  const { el } = await mount(job({ status: "queued", deliveredAt: null, stuck: true }));
  expect(offered(el)).toEqual(["Bar", "Terrace"]);
  expect(combobox(el)!.value).toBe("");
  expect(el.shadowRoot!.querySelector("[data-test=reprint-stuck]")!.textContent!.trim()).toBe(
    fill("printers.reprint_stuck", { printer: "Kitchen" }),
  );
  expect(reprint(el).disabled).toBe(true);
});

it("sends the chosen printer once while the request is on its way, then says where it went", async () => {
  let finish!: (value: { jobId: string }) => void;
  const resendPrintJob = vi.fn().mockReturnValue(new Promise((resolve) => (finish = resolve)));
  const { el } = await mount(job(), { resendPrintJob });
  const reprinted = vi.fn();
  el.addEventListener("reprinted", reprinted);
  await chooseOption(combobox(el)!, "p2");
  reprint(el).click();
  reprint(el).click();
  await el.updateComplete;
  expect(resendPrintJob).toHaveBeenCalledExactlyOnceWith("j1", "p2");
  expect(reprinted).not.toHaveBeenCalled();
  finish({ jobId: "resent" });
  await vi.waitFor(() => expect(reprinted).toHaveBeenCalledOnce());
  expect((reprinted.mock.calls[0]![0] as CustomEvent).detail).toEqual({ printerName: "Terrace" });
});

it("shows a refusal naming no printer at the bottom and leaves Reprint usable", async () => {
  const { el } = await mount(job(), {
    resendPrintJob: vi.fn().mockRejectedValue({ code: "print_job.not_resendable" }),
  });
  const reprinted = vi.fn();
  el.addEventListener("reprinted", reprinted);
  reprint(el).click();
  const dialog = el.shadowRoot!.querySelector("wt-dialog")!;
  await vi.waitFor(async () =>
    expect(await dialogMessageOf(dialog)).toBe(codeMessage("print_job.not_resendable")),
  );
  expect(combobox(el)!.error).toBe("");
  expect(reprint(el).disabled).toBe(false);
  expect(reprint(el).loading).toBe(false);
  expect(reprinted).not.toHaveBeenCalled();
});

it("shows an unsuitable printer's refusal under the printer until another is chosen, and leaves Reprint usable", async () => {
  const { el } = await mount(job(), {
    resendPrintJob: vi.fn().mockRejectedValue({ code: "print_job.printer_unsuitable" }),
  });
  const reprinted = vi.fn();
  el.addEventListener("reprinted", reprinted);
  const send = reprint(el);
  await send.updateComplete;
  send.shadowRoot!.querySelector("button")!.focus();
  expect(el.shadowRoot!.activeElement).toBe(send);
  send.click();
  await vi.waitFor(() =>
    expect(combobox(el)!.error).toBe(codeMessage("print_job.printer_unsuitable")),
  );
  const dialog = el.shadowRoot!.querySelector("wt-dialog")!;
  expect(await dialogMessageOf(dialog)).toBe("");
  await expect.poll(() => el.shadowRoot!.activeElement).toBe(combobox(el));
  expect(reprint(el).disabled).toBe(false);
  expect(reprint(el).loading).toBe(false);
  expect(reprinted).not.toHaveBeenCalled();
  await chooseOption(combobox(el)!, "p3");
  await el.updateComplete;
  expect(combobox(el)!.error).toBe("");
  expect(await dialogMessageOf(dialog)).toBe("");
});

it("stops offering a printer switched off while it is open, and goes back to the job's own printer if it was chosen", async () => {
  const { el } = await mount(job(), {
    resendPrintJob: vi.fn().mockRejectedValue({ code: "print_job.printer_unsuitable" }),
  });
  el.printers = printers.map((p) => (p.id === "p3" ? { ...p, active: false } : p));
  await el.updateComplete;
  expect(offered(el)).toEqual(["Kitchen", "Terrace"]);
  expect(combobox(el)!.value).toBe("p1");
  await chooseOption(combobox(el)!, "p2");
  await el.updateComplete;
  reprint(el).click();
  await vi.waitFor(() =>
    expect(combobox(el)!.error).toBe(codeMessage("print_job.printer_unsuitable")),
  );
  el.printers = el.printers.map((p) => (p.id === "p2" ? { ...p, active: false } : p));
  await el.updateComplete;
  expect(offered(el)).toEqual(["Kitchen"]);
  expect(combobox(el)!.value).toBe("p1");
  expect(combobox(el)!.error).toBe("");
  expect(await dialogMessageOf(el.shadowRoot!.querySelector("wt-dialog")!)).toBe("");
  expect(reprint(el).disabled).toBe(false);
});

it("empties a dropped choice and disables Reprint when the job's own printer is not offered", async () => {
  const { el } = await mount(job({ stuck: true }), {
    resendPrintJob: vi.fn().mockRejectedValue({ code: "print_job.printer_unsuitable" }),
  });
  expect(offered(el)).toEqual(["Bar", "Terrace"]);
  await chooseOption(combobox(el)!, "p2");
  await el.updateComplete;
  reprint(el).click();
  await vi.waitFor(() =>
    expect(combobox(el)!.error).toBe(codeMessage("print_job.printer_unsuitable")),
  );
  el.printers = printers.map((p) => (p.id === "p2" ? { ...p, active: false } : p));
  await el.updateComplete;
  expect(offered(el)).toEqual(["Bar"]);
  expect(combobox(el)!.value).toBe("");
  expect(combobox(el)!.error).toBe("");
  expect(await dialogMessageOf(el.shadowRoot!.querySelector("wt-dialog")!)).toBe("");
  expect(reprint(el).disabled).toBe(true);
});

it("asks to close on Cancel", async () => {
  const { el } = await mount(job());
  const closed = vi.fn();
  el.addEventListener("reprint-close", closed);
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=reprint-cancel]")!.click();
  await vi.waitFor(() => expect(closed).toHaveBeenCalledOnce());
});
