import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { formMessageOf } from "@waitron/ui/src/test-helpers.js";
import type { WtFormActions } from "@waitron/ui/src/components/wt-form-actions.js";
import type {
  PagePrinterRow,
  Printer,
  VenuePrinters,
  VenuePrintersView,
} from "../api/printing-api.js";
import { en, es } from "../i18n/strings.js";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets } from "../widgets/test-helpers.js";
import { deep } from "../testing/department-receipt-app-fixture.js";
import {
  mountPrinterApp,
  officePrinter,
  printerScreen,
  receiptPrinter,
} from "../testing/printer-settings-fixture.js";

const viewport: [number, number] = [window.innerWidth, window.innerHeight];
beforeEach(async () => {
  await page.viewport(1280, 800);
});
afterEach(async () => {
  cleanupWidgets();
  setLocale("en-GB");
  vi.restoreAllMocks();
  await page.viewport(...viewport);
});

const bar: Printer = { ...receiptPrinter, id: "p2", name: "Bar receipts", paperWidth: "58mm" };
const off: Printer = { ...receiptPrinter, id: "p3", name: "Old till", active: false };
const officeOff: PagePrinterRow = {
  ...officePrinter,
  id: "pp2",
  name: "Back office",
  active: false,
};
const PATH = "/management-api/venue-printers";

type Combo = HTMLElement & {
  error: string;
  options: { value: string; label: string; trailing?: string }[];
  value: string;
  disabled: boolean;
};

function json(body: unknown, status = 200): Promise<Response> {
  return Promise.resolve(
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }),
  );
}

async function mount(
  options: {
    saved?: Omit<VenuePrinters, "revision"> & Partial<VenuePrintersView>;
    put?: (body: Record<string, unknown>) => Promise<Response>;
    get?: () => Promise<Response>;
    permissions?: string[];
    path?: string;
    locale?: string;
  } = {},
) {
  const saved = options.saved ?? { receiptPrinterId: null, invoicePrinterId: null };
  const { app } = await mountPrinterApp({
    ...(options.path ? { path: options.path } : {}),
    ...(options.locale ? { locale: options.locale } : {}),
    ...(options.permissions ? { permissions: options.permissions } : {}),
    printers: [receiptPrinter, bar, off],
    pagePrinters: [officePrinter, officeOff],
    respond: (path, init) => {
      if (path !== PATH) return undefined;
      if (init.method === "PUT")
        return (options.put ?? ((body) => json({ ...body, revision: 4 })))(
          JSON.parse(init.body as string),
        );
      return options.get ? options.get() : json({ departmentReceipts: [], ...saved, revision: 3 });
    },
  });
  return printerScreen(app);
}

const box = (screen: HTMLElement) =>
  deep(screen.shadowRoot!, "[data-test=venue-printers]") as HTMLElement | null;
const picker = (screen: HTMLElement, which: "receipt" | "invoice") =>
  deep(screen.shadowRoot!, `[data-test=venue-${which}-printer]`) as Combo | null;
const saveButton = (screen: HTMLElement) =>
  deep(screen.shadowRoot!, "[data-test=venue-printers-save]") as HTMLElement & {
    disabled: boolean;
  };
const actions = (screen: HTMLElement) =>
  deep(box(screen)!, "wt-form-actions") as unknown as WtFormActions;

async function loaded(screen: HTMLElement): Promise<void> {
  await expect.poll(() => picker(screen, "invoice")?.options.length).toBe(4);
}

async function choose(screen: HTMLElement, which: "receipt" | "invoice", value: string) {
  const combo = picker(screen, which)!;
  combo.value = value;
  combo.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
  await new Promise((resolve) => setTimeout(resolve, 0));
}

it("offers None, then the switched-on printers that fit each choice", async () => {
  const screen = await mount();
  await loaded(screen);
  expect(box(screen)!.textContent).toContain("Venue printers");
  const receipt = picker(screen, "receipt")!;
  const invoice = picker(screen, "invoice")!;
  expect(receipt.getAttribute("label")).toBe("Receipt printer");
  expect(invoice.getAttribute("label")).toBe("Invoice printer");
  expect(receipt.options.map(({ value, label }) => [value, label])).toEqual([
    ["", "None"],
    ["p2", "Bar receipts"],
    ["p1", "Kitchen"],
  ]);
  expect(invoice.options.map(({ value, label }) => [value, label])).toEqual([
    ["", "None"],
    ["p2", "Bar receipts"],
    ["p1", "Kitchen"],
    ["pp1", "Office"],
  ]);
  expect(invoice.options.map(({ trailing }) => trailing)).toEqual([
    undefined,
    "58 mm",
    "80 mm",
    "A4",
  ]);
  expect([receipt.value, invoice.value]).toEqual(["", ""]);
  expect(saveButton(screen).disabled).toBe(true);
});

it("shows the saved choices, keeping one switched off since", async () => {
  const screen = await mount({ saved: { receiptPrinterId: "p3", invoicePrinterId: "pp1" } });
  await expect.poll(() => picker(screen, "receipt")?.value).toBe("p3");
  expect(picker(screen, "invoice")!.value).toBe("pp1");
  const kept = picker(screen, "receipt")!.options.find(({ value }) => value === "p3");
  expect(kept?.trailing).toContain("switched off");
});

it("keeps a picked printer listed, marked switched off, when the live list switches it off", async () => {
  const screen = await mount();
  await loaded(screen);
  await choose(screen, "receipt", "p2");
  const host = deep(screen.shadowRoot!, "dashboard-venue-printers") as HTMLElement & {
    printers: readonly Printer[];
  };
  host.printers = [receiptPrinter, { ...bar, active: false }, off];
  await expect
    .poll(() => picker(screen, "receipt")!.options.find(({ value }) => value === "p2")?.trailing)
    .toContain("switched off");
  const kept = picker(screen, "receipt")!.options.find(({ value }) => value === "p2");
  expect(kept?.label).toBe("Bar receipts");
  expect(picker(screen, "receipt")!.value).toBe("p2");
});

it("saves both choices with the revision it read, then Save goes quiet", async () => {
  const put = vi.fn((body: Record<string, unknown>) => json({ ...body, revision: 4 }));
  const screen = await mount({ put });
  await loaded(screen);
  await choose(screen, "receipt", "p2");
  await choose(screen, "invoice", "pp1");
  await expect.poll(() => saveButton(screen).disabled).toBe(false);
  saveButton(screen).click();
  await expect.poll(() => put.mock.calls.length).toBe(1);
  expect(put).toHaveBeenCalledWith({
    receiptPrinterId: "p2",
    invoicePrinterId: "pp1",
    revision: 3,
  });
  await expect.poll(() => saveButton(screen).disabled).toBe(true);
  expect(picker(screen, "receipt")!.value).toBe("p2");
});

it("shows newer settings that arrived while saving, not the save's own answer", async () => {
  let answer!: (response: Promise<Response>) => void;
  const put = vi.fn(() => new Promise<Response>((resolve) => (answer = resolve)));
  const screen = await mount({ put });
  await loaded(screen);
  await choose(screen, "receipt", "p2");
  await expect.poll(() => saveButton(screen).disabled).toBe(false);
  saveButton(screen).click();
  await expect.poll(() => put.mock.calls.length).toBe(1);
  const host = deep(screen.shadowRoot!, "dashboard-venue-printers") as HTMLElement & {
    saved: VenuePrinters;
  };
  host.saved = { receiptPrinterId: "p1", invoicePrinterId: "pp1", revision: 5 };
  await new Promise((resolve) => setTimeout(resolve, 0));
  answer(json({ receiptPrinterId: "p2", invoicePrinterId: null, revision: 4 }));
  await expect.poll(() => picker(screen, "receipt")!.disabled).toBe(false);
  expect([picker(screen, "receipt")!.value, picker(screen, "invoice")!.value]).toEqual([
    "p1",
    "pp1",
  ]);
  expect(saveButton(screen).disabled).toBe(true);
});

it("saves None as no printer", async () => {
  const put = vi.fn((body: Record<string, unknown>) => json({ ...body, revision: 4 }));
  const screen = await mount({ put, saved: { receiptPrinterId: "p1", invoicePrinterId: null } });
  await expect.poll(() => picker(screen, "receipt")?.value).toBe("p1");
  await choose(screen, "receipt", "");
  await expect.poll(() => saveButton(screen).disabled).toBe(false);
  saveButton(screen).click();
  await expect
    .poll(() => put.mock.calls[0]?.[0])
    .toEqual({
      receiptPrinterId: null,
      invoicePrinterId: null,
      revision: 3,
    });
});

it.each([
  ["printer.not_found", "That printer no longer exists."],
  ["settings.out_of_date", "These settings changed elsewhere."],
  ["management.request_invalid", "The request contains invalid information."],
])("says what failed when the save is refused (%s), keeping the choice", async (code, words) => {
  const screen = await mount({ put: () => json({ error: { code } }, 409) });
  await loaded(screen);
  await choose(screen, "receipt", "p2");
  await expect.poll(() => saveButton(screen).disabled).toBe(false);
  saveButton(screen).click();
  await expect
    .poll(async () => (await formMessageOf(actions(screen)))?.textContent)
    .toContain(words);
  expect(picker(screen, "receipt")!.value).toBe("p2");
});

it.each([
  ["receipt", "receiptPrinterId", "p2", "en-GB", "This printer is switched off."],
  ["invoice", "invoicePrinterId", "pp1", "es-ES", es["printers.venue_switched_off"]],
] as const)(
  "says under the %s picker that its printer is switched off when the save is refused for it",
  async (which, field, value, locale, words) => {
    const screen = await mount({
      locale,
      put: () => json({ error: { code: "management.request_invalid", params: { field } } }, 400),
    });
    await loaded(screen);
    await choose(screen, which, value);
    await expect.poll(() => saveButton(screen).disabled).toBe(false);
    saveButton(screen).click();
    await expect.poll(() => picker(screen, which)!.error).toBe(words);
    const other = which === "receipt" ? "invoice" : "receipt";
    expect(picker(screen, other)!.error).toBe("");
    expect(await formMessageOf(actions(screen))).toBeFalsy();
    await choose(screen, which, "");
    await expect.poll(() => picker(screen, which)!.error).toBe("");
  },
);

it("reads the settings again after someone else saved first, keeps the edit, and Save works", async () => {
  let reads = 0;
  const get = () => {
    reads += 1;
    return reads === 1
      ? json({ receiptPrinterId: null, invoicePrinterId: null, revision: 3 })
      : json({ receiptPrinterId: null, invoicePrinterId: "pp1", revision: 5 });
  };
  const put = vi.fn((body: Record<string, unknown>) =>
    body.revision === 3
      ? json({ error: { code: "settings.out_of_date" } }, 409)
      : json({ ...body, revision: 6 }),
  );
  const screen = await mount({ get, put });
  await loaded(screen);
  await choose(screen, "receipt", "p2");
  await expect.poll(() => saveButton(screen).disabled).toBe(false);
  saveButton(screen).click();
  await expect
    .poll(async () => (await formMessageOf(actions(screen)))?.textContent)
    .toContain("These settings changed elsewhere.");
  expect(picker(screen, "receipt")!.value).toBe("p2");
  await expect.poll(() => saveButton(screen).disabled).toBe(false);
  saveButton(screen).click();
  await expect.poll(() => put.mock.calls.length).toBe(2);
  expect(put.mock.calls[1]![0]).toEqual({
    receiptPrinterId: "p2",
    invoicePrinterId: "pp1",
    revision: 5,
  });
  await expect.poll(() => saveButton(screen).disabled).toBe(true);
});

it("retries just the failed refresh with the latest printer choice", async () => {
  let reads = 0;
  const get = () => {
    if (++reads === 2) return json({ error: { code: "server.internal" } }, 500);
    return json({
      receiptPrinterId: null,
      invoicePrinterId: reads === 1 ? null : "pp1",
      revision: reads,
    });
  };
  const put = vi.fn(() => json({ error: { code: "settings.out_of_date" } }, 409));
  const screen = await mount({ get, put });
  await loaded(screen);
  await choose(screen, "receipt", "p2");
  saveButton(screen).click();
  const retry = () => box(screen)?.querySelector<HTMLElement>("[data-first-read-retry]");
  await expect.poll(retry).toBeTruthy();
  expect(box(screen)?.querySelector("[data-first-read-failed]")?.textContent).toContain(
    "The printers could not be loaded.",
  );
  expect(picker(screen, "receipt")!.value).toBe("p2");
  await choose(screen, "receipt", "p1");
  retry()!.click();
  await expect.poll(() => picker(screen, "invoice")!.value).toBe("pp1");
  expect(picker(screen, "receipt")!.value).toBe("p1");
  expect(retry()).toBeNull();
  expect(put).toHaveBeenCalledOnce();
});

it("after a stale save, shows None in the untouched picker whose printer was deleted elsewhere", async () => {
  let reads = 0;
  const get = () => {
    reads += 1;
    return reads === 1
      ? json({ receiptPrinterId: "p2", invoicePrinterId: null, revision: 3 })
      : json({ receiptPrinterId: null, invoicePrinterId: null, revision: 4 });
  };
  const put = () => json({ error: { code: "settings.out_of_date", params: { revision: 4 } } }, 409);
  const screen = await mount({ get, put });
  await expect.poll(() => picker(screen, "receipt")?.value).toBe("p2");
  await choose(screen, "invoice", "pp1");
  await expect.poll(() => saveButton(screen).disabled).toBe(false);
  saveButton(screen).click();
  await expect
    .poll(async () => (await formMessageOf(actions(screen)))?.textContent)
    .toContain("These settings changed elsewhere.");
  await expect.poll(() => picker(screen, "receipt")!.value).toBe("");
  expect(picker(screen, "invoice")!.value).toBe("pp1");
  expect(picker(screen, "receipt")!.error).toBe("");
});

it("shows nothing of the venue's printers to a person who cannot manage printers", async () => {
  const screen = await mount({ permissions: ["venue.view"] });
  await expect.poll(() => deep(screen.shadowRoot!, "[data-test=printers-table]")).toBeTruthy();
  expect(box(screen)).toBeNull();
});

it("leaves the Payments card's 12 px between the pickers and Save", async () => {
  const screen = await mount();
  await loaded(screen);
  const pickers = deep(box(screen)!, ".pickers")!.getBoundingClientRect();
  const save = (deep(box(screen)!, "wt-form-actions") as HTMLElement).getBoundingClientRect();
  expect(save.top - pickers.bottom).toBeCloseTo(12, 0);
});

it("names the box and its choices in Spanish", async () => {
  const screen = await mount({ locale: "es-ES" });
  await loaded(screen);
  const keys = [
    "printers.venue_heading",
    "printers.venue_receipt",
    "printers.venue_invoice",
    "equipment.none_printer",
    "printers.venue_switched_off",
  ] as const;
  for (const key of keys) expect(es[key]).not.toBe(en[key]);
  expect(box(screen)!.textContent).toContain(es["printers.venue_heading"]);
  expect(picker(screen, "receipt")!.getAttribute("label")).toBe(es["printers.venue_receipt"]);
  expect(picker(screen, "invoice")!.getAttribute("label")).toBe(es["printers.venue_invoice"]);
  expect(picker(screen, "receipt")!.options[0]!.label).toBe(es["equipment.none_printer"]);
});

it.each([
  [
    "p2",
    { receiptPrinterId: "p2", invoicePrinterId: "p2" },
    ["Dashboard receipts", "Dashboard invoices"],
  ],
  ["p2", { receiptPrinterId: "p2", invoicePrinterId: null }, ["Dashboard receipts"]],
  ["pp1", { receiptPrinterId: null, invoicePrinterId: "pp1" }, ["Dashboard invoices"]],
  ["p1", { receiptPrinterId: "p2", invoicePrinterId: "pp1" }, []],
])("a printer's window lists what the Dashboard prints on it (%s)", async (id, saved, lines) => {
  const screen = await mount({ saved, path: `/printers/view/printers/printer/${id}` });
  await expect
    .poll(() => deep(screen.shadowRoot!, "[data-test=printer-section-used-by]"))
    .toBeTruthy();
  await expect
    .poll(() =>
      [
        deep(screen.shadowRoot!, "[data-test=printer-prints-venue-receipt]"),
        deep(screen.shadowRoot!, "[data-test=printer-prints-venue-invoice]"),
      ].flatMap((dd) => (dd ? [dd.previousElementSibling!.textContent!.trim()] : [])),
    )
    .toEqual(lines);
});

it("a printer's window names the departments whose receipts it prints", async () => {
  const screen = await mount({
    saved: {
      receiptPrinterId: null,
      invoicePrinterId: null,
      departmentReceipts: ["Dining room", "Terrace"].map((departmentName) => ({
        departmentName,
        printerId: "p2",
      })),
    },
    path: "/printers/view/printers/printer/p2",
  });
  const line = () => deep(screen.shadowRoot!, "[data-test=printer-prints-departments]");
  await expect.poll(() => line()?.textContent?.trim()).toBe("Dining room, Terrace");
  expect(line()!.previousElementSibling!.textContent!.trim()).toBe("Department receipts");
});
