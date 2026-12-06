import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { formatMoney } from "@waitron/shared";
import type { WtTopBar } from "@waitron/ui";
import { equipmentItem, roleOf } from "../../test/pay-equipment-fixtures.js";
import {
  billOptions,
  listPage,
  resolvedDates,
  transactionRow,
} from "../../test/find-bill-fixtures.js";
import {
  emit,
  flush,
  lock,
  resetBillPayDrafts,
  shell,
  stubApi,
  till,
} from "../../test/bill-pay-app.js";
import "../till-app.js";
import type { TillApp } from "../till-app.js";
import { foundLine } from "./find-bill-row.js";
import { clockTime, fill, setLocale, t } from "../i18n/t.js";
import {
  cleanupWidgets,
  loadPhoneFont,
  mountWidget,
  pageAt,
  PHONE_FONT,
  resetPage,
  textRects,
} from "../widgets/test-helpers.js";
import type { TillSaleResult } from "../api/payments-api.js";
import type { RefundableTender } from "../api/tender-refund-types.js";
import { refundLeft } from "./till-receipt-screen.js";
import { TillTicketView } from "./till-ticket-view.js";

const result: TillSaleResult = {
  receiptTrim: {},
  venueAddress: [],
  receiptSettings: { printAddress: false },
  orderLabel: "Table 6",
  orderNumber: 41,
  invoiceNumber: "A/1",
  invoiceType: "F2",
  issuedAt: "2026-08-05T12:34:56.000Z",
  total: "9.40",
  vatBreakdown: [{ rate: "10.00", base: "8.55", tax: "0.85" }],
  lines: [{ descriptions: { "es-ES": "Coffee", en: "Coffee" }, quantity: "2", gross: "9.40" }],
  tender: { method: "cash", change: "0.60" },
  qr: "https://example.test/qr",
  receiptPreview: [
    { kind: "text", text: "Casa Delgado", indent: 0 },
    { kind: "rule" },
    { kind: "amount", caption: "2 Coffee", amount: "9,40", indent: 0 },
  ],
};

const tender = (over: Partial<RefundableTender>): RefundableTender => ({
  tenderId: "t1",
  method: "cash",
  last4: null,
  appliedRemaining: "0.00",
  tipRemaining: "0.00",
  pendingRefundId: null,
  manual: false,
  ...over,
});

type Tile = HTMLElement & { label: string; updateComplete: Promise<unknown> };

const mountFound = (over: Partial<TillTicketView> = {}, theme?: "light" | "dark") =>
  mountWidget<TillTicketView>(
    "till-ticket-view",
    { result, historical: true, invoiceLocale: "es-ES", ...over },
    theme,
  );

const topBar = (el: TillTicketView) => el.shadowRoot!.querySelector<WtTopBar>("wt-top-bar")!;
const tile = (el: TillTicketView, selector: string) =>
  el.shadowRoot!.querySelector<Tile>(`wt-choice-tile${selector}`);
const hintOf = async (row: Tile) => {
  await row.updateComplete;
  return row.shadowRoot!.querySelector('[part="hint"]')?.textContent ?? "";
};
const iconOf = (row: Element) =>
  row.querySelector('wt-icon[slot="leading"]')?.getAttribute("name") ?? null;
const offer = (el: TillTicketView) => el.shadowRoot!.querySelector("till-receipt-full-invoice");
const preview = { number: "A/1", total: "9.40", lines: [], operationDay: "2026-08-05" };
/** A length token's size in px, as laid out beside `el`. */
const tokenWidth = (el: HTMLElement, token: string) => {
  const probe = document.createElement("div");
  probe.style.inlineSize = `var(${token})`;
  el.parentElement!.append(probe);
  const width = probe.getBoundingClientRect().width;
  probe.remove();
  return width;
};

afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
});

describe("the receipt screen's top bar", () => {
  it("heads a receipt found in Find a bill with its number over the row's place, time and person, back to Find a bill", async () => {
    const { el } = await mountFound({ found: "Table 4 · 22:58 · Ana" });
    const bar = topBar(el);
    expect(bar.heading).toBe("A/1");
    expect(bar.subtitle).toBe("Table 4 · 22:58 · Ana");
    expect(bar.backLabel).toBe(t("find_bill.title"));
    expect(bar.hasAttribute("data-back-to-find-bill")).toBe(true);
    await bar.updateComplete;
    expect(bar.shadowRoot!.querySelector('[part="subtitle"]')!.textContent).toBe(
      "Table 4 · 22:58 · Ana",
    );
  });

  it("has no line under the number when the receipt was opened some other way, and says Back when it goes back there", async () => {
    const { el } = await mountFound({ backKey: "action.back" });
    const bar = topBar(el);
    await bar.updateComplete;
    expect(bar.heading).toBe("A/1");
    expect(bar.shadowRoot!.querySelector('[part="subtitle"]')).toBeNull();
    expect(bar.backLabel).toBe(t("action.back"));
  });

  it("is worded from the Spanish strings in Spanish", async () => {
    setLocale("es-ES");
    const { el } = await mountFound();
    expect(topBar(el).backLabel).toBe(t("find_bill.title", "es-ES"));
  });

  it("shows Spanish Back whole, on one line, with the number still centred on a 390 px phone", async () => {
    const width = window.innerWidth;
    const height = window.innerHeight;
    const face = await loadPhoneFont();
    await page.viewport(390, 844);
    try {
      setLocale("es-ES");
      const { el } = await mountFound({ found: "Table 4 · 22:58 · Ana" });
      el.style.setProperty("--wt-font-family", PHONE_FONT);
      const bar = topBar(el);
      await bar.updateComplete;
      await document.fonts.ready;
      const label = bar.shadowRoot!.querySelector<HTMLElement>('[part="back-label"]')!;
      expect(label.textContent).toBe(t("find_bill.title", "es-ES"));
      expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth);
      expect(textRects(label)).toHaveLength(1);
      const heading = bar.shadowRoot!.querySelector('[part="heading"]')!.getBoundingClientRect();
      const box = bar.getBoundingClientRect();
      expect(heading.left + heading.width / 2).toBeCloseTo(box.left + box.width / 2, 0);
    } finally {
      document.fonts.delete(face);
      await page.viewport(width, height);
    }
  });

  it("runs the full width of a phone for a full invoice found from a bill, which the paid ticket keeps inset", async () => {
    const width = window.innerWidth;
    const height = window.innerHeight;
    await page.viewport(390, 844);
    try {
      const invoice = { result: { ...result, invoiceType: "F1" as const } };
      const { el, host } = await mountFound({ ...invoice, autoRefreshBillDelivery: true });
      const bar = topBar(el).getBoundingClientRect();
      const screen = host.getBoundingClientRect();
      expect([bar.left, bar.width]).toEqual([screen.left, screen.width]);
      cleanupWidgets();
      const paid = await mountFound({
        ...invoice,
        historical: false,
        autoRefreshBillDelivery: true,
      });
      expect(parseFloat(getComputedStyle(paid.el).paddingInlineStart)).toBeGreaterThan(0);
    } finally {
      await page.viewport(width, height);
    }
  });

  it("is not drawn on a new sale's receipt", async () => {
    const { el } = await mountFound({ historical: false });
    expect(el.shadowRoot!.querySelector("wt-top-bar")).toBeNull();
    expect(el.shadowRoot!.querySelector("wt-full-screen-panel")).toBeNull();
  });
});

describe("the receipt screen's paper", () => {
  it.each(["light", "dark"] as const)(
    "draws the receipt on a card in a monospace face with dashed rules (%s)",
    async (theme) => {
      const { el } = await mountFound({}, theme);
      const paper = el.shadowRoot!.querySelector<HTMLElement>(".ticket")!;
      const probe = document.createElement("div");
      probe.style.cssText =
        "font-family: var(--wt-font-family-mono); border-radius: var(--wt-radius-sm); background: var(--wt-color-surface); border-top: 1px solid var(--wt-color-border); box-shadow: var(--wt-shadow-1)";
      paper.parentElement!.append(probe);
      const want = getComputedStyle(probe);
      const got = getComputedStyle(paper);
      expect(got.fontFamily).toBe(want.fontFamily);
      expect([got.fontSize, got.lineHeight]).toEqual(["12.5px", "18.75px"]);
      expect(got.borderTopLeftRadius).toBe(want.borderTopLeftRadius);
      expect(got.backgroundColor).toBe(want.backgroundColor);
      expect(got.borderTopWidth).toBe("1px");
      expect(got.borderTopColor).toBe(want.borderTopColor);
      expect(got.boxShadow).toBe(want.boxShadow);
      probe.remove();
      const rule = getComputedStyle(paper.querySelector("hr")!);
      expect(rule.borderTopStyle).toBe("dashed");
      expect(rule.borderTopWidth).toBe("1px");
    },
  );

  it.each(["light", "dark"] as const)(
    "sets the paper a space in from a phone's sides, with the rows under it reaching a little past its edges (%s)",
    async (theme) => {
      await pageAt(390, 844);
      try {
        const { el } = await mountFound(
          {
            refundable: true,
            fullInvoiceApi: { previewFullInvoice: vi.fn().mockResolvedValue(preview) },
            saleId: "sale-1",
          },
          theme,
        );
        await vi.waitFor(() =>
          expect(offer(el)?.shadowRoot!.querySelector("[data-full-invoice-make]")).not.toBeNull(),
        );
        const paper = el.shadowRoot!.querySelector(".ticket")!.getBoundingClientRect();
        const space = parseFloat(
          getComputedStyle(el).getPropertyValue("--wt-space-1").trim() || "4",
        );
        const screen = el.getBoundingClientRect();
        const inset = tokenWidth(el, "--wt-space-4");
        expect(screen.width).toBe(390);
        expect(paper.left - screen.left).toBeCloseTo(inset, 0);
        expect(screen.right - paper.right).toBeCloseTo(inset, 0);
        for (const row of [
          el.shadowRoot!.querySelector("[data-test=reprint]")!,
          el.shadowRoot!.querySelector("[data-give-back]")!,
          offer(el)!.shadowRoot!.querySelector("[data-full-invoice-make]")!,
        ]) {
          const box = row.getBoundingClientRect();
          expect(box.left).toBeCloseTo(paper.left - space, 0);
          expect(box.right).toBeCloseTo(paper.right + space, 0);
          expect(box.top).toBeGreaterThan(paper.top);
        }
        cleanupWidgets();
        const refused = await mountFound(
          {
            fullInvoiceApi: {
              previewFullInvoice: vi
                .fn()
                .mockRejectedValue({ code: "sale.reissue_not_admitted", reason: "nothing_left" }),
            },
            saleId: "sale-1",
          },
          theme,
        );
        await vi.waitFor(() =>
          expect(
            offer(refused.el)?.shadowRoot!.querySelector("[data-full-invoice-refused]"),
          ).not.toBeNull(),
        );
        const reprint = refused.el
          .shadowRoot!.querySelector("[data-test=reprint]")!
          .getBoundingClientRect();
        expect(
          offer(refused.el)!
            .shadowRoot!.querySelector("[data-full-invoice-refused]")!
            .getBoundingClientRect().left,
        ).toBe(reprint.left);
      } finally {
        await resetPage();
      }
    },
  );

  it("keeps the paper to the ticket column's width on a tablet", async () => {
    await pageAt(800, 1280);
    try {
      const { el } = await mountFound();
      const paper = el.shadowRoot!.querySelector(".ticket")!.getBoundingClientRect();
      const column = tokenWidth(el, "--wt-till-ticket-column-width");
      expect(el.getBoundingClientRect().width).toBeGreaterThan(column + 100);
      expect(paper.width).toBeCloseTo(column, 0);
    } finally {
      await resetPage();
    }
  });

  it("puts the line saying how a full invoice went above the paper, inset as the paper is", async () => {
    const { el } = await mountFound({
      result: { ...result, invoiceType: "F1" },
      fullInvoiceLine: "Full invoice F/1 for Example Guest is printing.",
    });
    const line = el.shadowRoot!.querySelector("[data-full-invoice-line]")!.getBoundingClientRect();
    const paper = el.shadowRoot!.querySelector(".ticket")!.getBoundingClientRect();
    expect([line.left, line.right]).toEqual([paper.left, paper.right]);
    expect(line.bottom).toBeLessThan(paper.top);
  });
});

describe("the receipt's print status", () => {
  const done = { status: "done", jobId: "j1", canRetry: false } as const;
  /** The print status box, when it is drawn. */
  const status = (el: TillTicketView) => {
    const box = el.shadowRoot!.querySelector<HTMLElement>("[data-test=original-delivery]");
    return box !== null && box.getBoundingClientRect().height > 0 ? box : null;
  };

  it("stays off the screen until Print again opens its printer choices", async () => {
    const bar = equipmentItem("bar", "Bar");
    const { el } = await mountFound({
      invoicePrintersEnabled: true,
      historicalDelivery: true,
      originalReceiptPrint: done,
      receiptEquipment: roleOf("receipt", bar, [bar]),
    });
    expect(status(el)).toBeNull();
    await userEvent.click(tile(el, "[data-test=document-print-toggle]")!);
    await el.updateComplete;
    expect(status(el)?.textContent).toContain(t("invoice.print_done"));
  });

  it("stays off the screen until Print again prints straight away", async () => {
    const { el } = await mountFound({ historicalDelivery: true, originalReceiptPrint: done });
    const reprinted = vi.fn();
    el.addEventListener("reprint", reprinted);
    expect(status(el)).toBeNull();
    await userEvent.click(tile(el, "[data-test=reprint]")!);
    await el.updateComplete;
    expect(reprinted).toHaveBeenCalledOnce();
    expect(status(el)?.textContent).toContain(t("invoice.print_done"));
  });

  it.each([
    [
      "a device that may print",
      true,
      { status: "failed", jobId: "j1", canRetry: true } as const,
      "invoice.print_failed" as const,
    ],
    [
      "a device that may not print",
      false,
      { status: "failed", jobId: "j1", canRetry: false } as const,
      "invoice.print_auto_retry" as const,
    ],
  ])(
    "shows a failed print and Check print status from the start on %s",
    async (_, canPrintReceipt, originalReceiptPrint, key) => {
      const { el } = await mountFound({
        historicalDelivery: true,
        canPrintReceipt,
        originalReceiptPrint,
      });
      expect(status(el)?.textContent).toContain(t(key));
      const check = el.shadowRoot!.querySelector<HTMLElement>("[data-test=refresh-receipt]");
      expect(check?.getBoundingClientRect().height).toBeGreaterThan(0);
    },
  );

  it("shows a print status it could not read, and Check print status, from the start", async () => {
    const { el } = await mountFound({
      historicalDelivery: true,
      originalReceiptPrint: done,
      originalReceiptReadFailed: true,
    });
    expect(status(el)?.textContent).toContain(t("invoice.print_status_failed"));
    expect(el.shadowRoot!.querySelector("[data-test=refresh-receipt]")).not.toBeNull();
  });

  it("hides the next receipt's routine status after Print again, and keeps it through a re-read", async () => {
    const { el } = await mountFound({ historicalDelivery: true, originalReceiptPrint: done });
    await userEvent.click(tile(el, "[data-test=reprint]")!);
    await el.updateComplete;
    el.result = { ...result };
    el.originalReceiptPrint = { ...done };
    await el.updateComplete;
    expect(status(el)?.textContent).toContain(t("invoice.print_done"));
    el.result = { ...result, invoiceNumber: "A/2" };
    await el.updateComplete;
    expect(status(el)).toBeNull();
  });

  it("keeps the receipt's email action and email state on the screen from the start", async () => {
    const failed = {
      id: "email-1",
      medium: "email" as const,
      designation: "original" as const,
      status: "failed" as const,
      failureCode: "email.transport_failed",
      requestedAt: "2026-08-05T12:40:00.000Z",
      at: null,
      personId: "p1",
      printerHold: null,
      lateSuccess: false,
    };
    const { el } = await mountFound({
      historicalDelivery: true,
      originalReceiptPrint: done,
      deliveries: {
        current: failed,
        history: [failed],
        originalCompleted: false,
        originalPrinterId: null,
        actions: {
          print: null,
          receiptInstead: null,
          retryOriginal: { medium: "email" },
          email: { designation: "original" },
        },
      },
    });
    expect(status(el)).not.toBeNull();
    for (const name of ["email-invoice", "email-again", "delivery-status"])
      expect(el.shadowRoot!.querySelector(`[data-test=${name}]`), name).not.toBeNull();
    expect(status(el)!.textContent).not.toContain(t("invoice.print_done"));
    expect(el.shadowRoot!.querySelector("[data-test=refresh-receipt]")).toBeNull();
  });

  it("keeps a full invoice's delivery state on the screen from the start", async () => {
    const { el } = await mountFound({
      result: { ...result, invoiceType: "F1" },
      historicalDelivery: true,
      invoicePrintersEnabled: true,
      originalReceiptPrint: done,
    });
    expect(status(el)).not.toBeNull();
  });
});

describe("the receipt screen's rows", () => {
  it("offers Print again, Make it a full invoice and Refund, in that order, each an action row with its icon", async () => {
    const { el } = await mountFound({
      refundable: true,
      fullInvoiceApi: { previewFullInvoice: vi.fn().mockResolvedValue(preview) },
      saleId: "sale-1",
    });
    await vi.waitFor(() =>
      expect(offer(el)?.shadowRoot!.querySelector("[data-full-invoice-make]")).not.toBeNull(),
    );
    const print = tile(el, "[data-test=reprint]")!;
    const refund = tile(el, "[data-give-back]")!;
    const make = offer(el)!.shadowRoot!.querySelector<Tile>(
      "wt-choice-tile[data-full-invoice-make]",
    )!;
    for (const [row, icon, label] of [
      [print, "printer", t("receipt_screen.print_again")],
      [make, "page", t("full_invoice.make")],
      [refund, "undo", t("give_back.title")],
    ] as const) {
      expect(row.getAttribute("size"), label).toBe("row");
      expect(row.getAttribute("check-position"), label).toBe("none");
      expect(iconOf(row), label).toBe(icon);
      expect(row.label).toBe(label);
    }
    expect(await hintOf(make)).toBe(t("full_invoice.make_hint"));
    const tops = [print, make, refund].map((row) => row.getBoundingClientRect().top);
    expect([...tops].sort((a, b) => a - b)).toEqual(tops);
  });

  it("draws Open the full invoice as a row with no hint", async () => {
    const { el } = await mountFound({
      fullInvoiceApi: { previewFullInvoice: vi.fn().mockResolvedValue(preview) },
      saleId: "sale-1",
      fullInvoiceMade: "sale-9",
    });
    await vi.waitFor(() =>
      expect(offer(el)?.shadowRoot!.querySelector("[data-full-invoice-show]")).not.toBeNull(),
    );
    const show = offer(el)!.shadowRoot!.querySelector<Tile>(
      "wt-choice-tile[data-full-invoice-show]",
    )!;
    expect(iconOf(show)).toBe("page");
    expect(show.label).toBe(t("full_invoice.show"));
    expect(await hintOf(show)).toBe("");
  });

  it("hints Print again with this device's receipt printer, once it is known", async () => {
    const { el } = await mountFound();
    const print = tile(el, "[data-test=reprint]")!;
    expect(await hintOf(print)).toBe("");
    const bar = equipmentItem("bar", "Bar");
    el.receiptEquipment = roleOf("receipt", bar, [bar]);
    await el.updateComplete;
    expect(await hintOf(print)).toBe("Bar");
  });

  it("hints Print again with the device's own receipt printer until the document's printers are read", async () => {
    const { el } = await mountFound({ deviceReceiptPrinter: "Kitchen pass" });
    const print = tile(el, "[data-test=reprint]")!;
    expect(await hintOf(print)).toBe("Kitchen pass");
    const bar = equipmentItem("bar", "Bar");
    el.receiptEquipment = roleOf("receipt", bar, [bar]);
    await el.updateComplete;
    expect(await hintOf(print)).toBe("Bar");
  });

  it("makes Print again the printer choice on a device that may choose its printer", async () => {
    const { el } = await mountFound({ invoicePrintersEnabled: true });
    expect(tile(el, "[data-test=document-print-toggle]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=reprint]")).toBeNull();
    expect(iconOf(tile(el, "[data-test=document-print-toggle]")!)).toBe("printer");
  });

  it("says whether Print again's printer choices are open, and says nothing when it prints straight away", async () => {
    const { el } = await mountFound({ invoicePrintersEnabled: true });
    const toggle = tile(el, "[data-test=document-print-toggle]")!;
    const expanded = async () => {
      await toggle.updateComplete;
      return toggle.shadowRoot!.querySelector("button")!.getAttribute("aria-expanded");
    };
    expect(await expanded()).toBe("false");
    await userEvent.click(toggle);
    await el.updateComplete;
    expect(await expanded()).toBe("true");
    await userEvent.click(toggle);
    await el.updateComplete;
    expect(await expanded()).toBe("false");
    cleanupWidgets();
    const straight = await mountFound();
    const reprint = tile(straight.el, "[data-test=reprint]")!;
    await reprint.updateComplete;
    expect(reprint.shadowRoot!.querySelector("button")!.hasAttribute("aria-expanded")).toBe(false);
  });

  it("offers no Print again to someone who may not print receipts", async () => {
    const { el } = await mountFound({ canPrintReceipt: false, invoicePrintersEnabled: true });
    expect(el.shadowRoot!.querySelector("[data-test=reprint]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=document-print-toggle]")).toBeNull();
  });

  it("offers Refund only on a past receipt with money to give back", async () => {
    const fresh = await mountFound({ historical: false, refundable: true });
    expect(fresh.el.shadowRoot!.querySelector("[data-give-back]")).toBeNull();
    const spent = await mountFound();
    expect(spent.el.shadowRoot!.querySelector("[data-give-back]")).toBeNull();
  });

  it("is worded from the Spanish strings in Spanish", async () => {
    setLocale("es-ES");
    const { el } = await mountFound({
      refundable: true,
      refundableTenders: [tender({ appliedRemaining: "9.40" })],
    });
    expect(tile(el, "[data-test=reprint]")!.label).toBe(t("receipt_screen.print_again", "es-ES"));
    const refund = tile(el, "[data-give-back]")!;
    expect(refund.label).toBe(t("give_back.title", "es-ES"));
    expect(await hintOf(refund)).toBe(
      fill(t("receipt_screen.refund_up_to", "es-ES"), {
        amount: formatMoney("9.40", "es-ES"),
      }),
    );
  });
});

/** The height the till app leaves a drill screen on an 844 × 390 phone: all but its 73 px menu bar
 * below, as measured in the whole app. */
const SIDEWAYS_ROOM = 390 - 73;

describe("the receipt screen in the till", () => {
  async function openFound(width: number, height: number) {
    await pageAt(width, height);
    resetBillPayDrafts();
    const row = transactionRow({ type: "sale", invoiceNumber: "A/1", workingOrderId: "wo-1" });
    const api = stubApi({
      getTill: vi.fn().mockResolvedValue({ ...till, deviceId: "dev-1" }),
      findBillOptions: vi.fn().mockResolvedValue(billOptions),
      listInvoiceCorrections: vi.fn().mockResolvedValue({ corrections: [], waitingRefunds: [] }),
      listBills: vi.fn().mockResolvedValue(listPage([])),
      listTransactions: vi.fn().mockResolvedValue({ ...listPage([row], 1), dates: resolvedDates }),
      getTransactionReceipt: vi.fn(async () => structuredClone(result)),
      getRefundableTenders: vi.fn().mockResolvedValue([]),
    });
    const { el, host } = await mountWidget<TillApp>("till-app", {
      api,
      smallScreen: width < 1000,
    } as never);
    host.style.height = "100%";
    await flush(el);
    emit(lock(el), "logged-in", {
      personId: "p1",
      displayName: "Ana",
      permissions: ["payment.take"],
    });
    await flush(el);
    emit(shell(el), "find-bill");
    await flush(el);
    const findBill = () => el.shadowRoot!.querySelector("till-find-bill-screen");
    await vi.waitFor(() =>
      expect(findBill()?.shadowRoot?.querySelector("button[data-transaction]")).toBeTruthy(),
    );
    await userEvent.click(
      findBill()!.shadowRoot!.querySelector<HTMLElement>("button[data-transaction]")!,
    );
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("till-ticket-view[historical]")).not.toBeNull(),
    );
    await flush(el);
    return el.shadowRoot!.querySelector<TillTicketView>("till-ticket-view")!;
  }

  afterEach(async () => {
    document.body.style.removeProperty("--wt-page-padding");
    await resetPage();
  });

  it("reaches the top and sides of a phone held sideways, which keep the page's padding elsewhere", async () => {
    const view = await openFound(844, 390);
    const box = view.getBoundingClientRect();
    expect(parseFloat(getComputedStyle(document.body).paddingTop)).toBeGreaterThan(0);
    expect([box.top, box.left, box.width]).toEqual([0, 0, 844]);
  });

  it("keeps to the window's sides beside a sideways floor that carries its job list", async () => {
    const view = await openFound(780, 390);
    const floor = view.parentElement!.querySelector(":scope > till-floor-screen");
    expect(floor?.hasAttribute("data-floor-job-list")).toBe(true);
    const box = view.getBoundingClientRect();
    expect([box.left, box.right]).toEqual([0, 780]);
  });

  it("reaches the top and sides of a phone held upright", async () => {
    document.body.style.setProperty("--wt-page-padding", "8px");
    const view = await openFound(390, 844);
    const box = view.getBoundingClientRect();
    expect([box.top, box.left, box.width]).toEqual([0, 0, 390]);
  });

  it("keeps the page's padding round it on a tablet", async () => {
    const view = await openFound(1280, 800);
    const padding = parseFloat(getComputedStyle(document.body).paddingTop);
    const top = view.shadowRoot!.querySelector("wt-top-bar")!.getBoundingClientRect();
    expect(padding).toBeGreaterThan(0);
    expect([top.top, top.left, top.width]).toEqual([padding, padding, 1280 - 2 * padding]);
  });
});

describe("the receipt screen on a phone held sideways", () => {
  afterEach(resetPage);

  it("gives the receipt at least half the screen's height and keeps every row whole, the printer choices brought into view where the receipt scrolls", async () => {
    await pageAt(844, 390);
    const bar = equipmentItem("bar", "Bar");
    const { el, host } = await mountFound({
      invoicePrintersEnabled: true,
      receiptEquipment: roleOf("receipt", bar, [bar]),
      refundable: true,
      refundableTenders: [tender({ appliedRemaining: "9.40" })],
      fullInvoiceApi: { previewFullInvoice: vi.fn().mockResolvedValue(preview) },
      saleId: "sale-1",
    });
    host.style.blockSize = `${SIDEWAYS_ROOM}px`;
    await vi.waitFor(() =>
      expect(offer(el)?.shadowRoot!.querySelector("[data-full-invoice-make]")).not.toBeNull(),
    );
    const scroller = el
      .shadowRoot!.querySelector("wt-full-screen-panel")!
      .shadowRoot!.querySelector<HTMLElement>(".body")!;
    const view = () => scroller.getBoundingClientRect();
    const toggle = tile(el, "[data-test=document-print-toggle]")!;
    const rows = () => [
      toggle,
      offer(el)!.shadowRoot!.querySelector("[data-full-invoice-make]")!,
      tile(el, "[data-give-back]")!,
    ];
    const rowsWhole = () => {
      const room = host.getBoundingClientRect();
      for (const row of rows()) {
        const box = row.getBoundingClientRect();
        expect(box.top).toBeGreaterThanOrEqual(room.top);
        expect(box.bottom).toBeLessThanOrEqual(room.bottom);
        expect(box.left).toBeGreaterThanOrEqual(room.left);
        expect(box.right).toBeLessThanOrEqual(room.right);
        expect(box.left >= view().right || box.top >= view().bottom).toBe(true);
      }
    };
    expect(view().height).toBeGreaterThanOrEqual(390 / 2);
    expect(view().bottom).toBeLessThanOrEqual(host.getBoundingClientRect().bottom);
    rowsWhole();
    await userEvent.click(toggle);
    await el.updateComplete;
    const choices = el.shadowRoot!.querySelector<HTMLElement>("section.invoice-printer")!;
    expect(choices.querySelector("[data-test=reprint]")).not.toBeNull();
    expect(view().height).toBeGreaterThanOrEqual(390 / 2);
    await vi.waitFor(() =>
      expect(Math.abs(choices.getBoundingClientRect().top - view().top)).toBeLessThan(1),
    );
    rowsWhole();
    const controls = choices.querySelectorAll<HTMLElement>("wt-button, wt-combobox");
    expect(controls.length).toBeGreaterThan(1);
    for (const control of controls) {
      control.scrollIntoView({ block: "nearest" });
      const box = control.getBoundingClientRect();
      // Scrolling lands on whole pixels; the paper's 18.75 px lines leave half a pixel over.
      expect(box.top).toBeGreaterThanOrEqual(view().top - 0.5);
      expect(box.bottom).toBeLessThanOrEqual(view().bottom + 0.5);
    }
  });
});

describe("the receipt screen's printer choices and print status", () => {
  afterEach(resetPage);

  it.each([
    ["a tablet", 1280, 800],
    ["a phone", 390, 844],
  ])("line up with the rows on %s", async (_, width, height) => {
    await pageAt(width, height);
    const bar = equipmentItem("bar", "Bar");
    const { el } = await mountFound({
      invoicePrintersEnabled: true,
      historicalDelivery: true,
      originalReceiptPrint: { status: "done", jobId: "j1", canRetry: false },
      receiptEquipment: roleOf("receipt", bar, [bar]),
      refundable: true,
      refundableTenders: [tender({ appliedRemaining: "9.40" })],
    });
    const toggle = tile(el, "[data-test=document-print-toggle]")!;
    await userEvent.click(toggle);
    await el.updateComplete;
    const rows = [toggle, tile(el, "[data-give-back]")!].map((row) => row.getBoundingClientRect());
    const status = el.shadowRoot!.querySelector("[data-test=original-delivery]")!;
    const choices = el.shadowRoot!.querySelector("section.invoice-printer")!;
    const boxes = [status, choices].map((part) => part.getBoundingClientRect());
    for (const box of boxes)
      for (const row of rows) {
        expect(box.left).toBeCloseTo(row.left, 0);
        expect(box.right).toBeCloseTo(row.right, 0);
      }
  });
});

describe("the Refund row's hint", () => {
  const upTo = (amount: string) =>
    fill(t("receipt_screen.refund_up_to"), { amount: formatMoney(amount, "en-GB") });

  it.each([
    [
      "cash and card",
      [
        tender({ appliedRemaining: "10.00" }),
        tender({ tenderId: "t2", method: "card", appliedRemaining: "20.00" }),
      ],
      "30.00",
    ],
    [
      "a card with a tip",
      [tender({ method: "card", appliedRemaining: "73.20", tipRemaining: "7.32" })],
      "80.52",
    ],
    [
      "a tender with a refund pending",
      [
        tender({ appliedRemaining: "5.00" }),
        tender({ tenderId: "t2", method: "card", appliedRemaining: "3.00", pendingRefundId: "r1" }),
      ],
      "8.00",
    ],
  ] as const)(
    "adds up what is left over every way it was paid: %s",
    async (_name, tenders, sum) => {
      expect(refundLeft(tenders)).toBe(sum);
      const { el } = await mountFound({ refundable: true, refundableTenders: [...tenders] });
      expect(await hintOf(tile(el, "[data-give-back]")!)).toBe(upTo(sum));
    },
  );

  it("shows no hint until the read of what is left answers, nor when nothing is left", async () => {
    expect(refundLeft([])).toBeNull();
    expect(refundLeft([tender({ pendingRefundId: "r1" })])).toBeNull();
    const { el } = await mountFound({ refundable: true });
    const refund = tile(el, "[data-give-back]")!;
    expect(await hintOf(refund)).toBe("");
    el.refundableTenders = [tender({ appliedRemaining: "4.00" })];
    await el.updateComplete;
    expect(await hintOf(refund)).toBe(upTo("4.00"));
  });
});

describe("the line under a found receipt's number", () => {
  it("names the Find a bill row's place, time and person, leaving out what the row does not name", () => {
    const row = transactionRow({ issuedAt: new Date().toISOString() });
    const time = clockTime(new Date(row.issuedAt), "Europe/Madrid");
    expect(foundLine(row, "Europe/Madrid")).toBe(`T3 · ${time} · Alex`);
    expect(
      foundLine({ ...row, tableName: null, customerName: null, staff: null }, "Europe/Madrid"),
    ).toBe(time);
  });
});
