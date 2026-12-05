import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { adjustmentLabel, guestBillLabelsFor, receiptLabelsFor } from "@waitron/country-packs";
import { formatAbsoluteDate, formatClockTime, formatMoney } from "@waitron/shared";
import type { WtLanguageChooser } from "@waitron/ui";
import type { TabLine } from "../api/kitchen-api.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { guestBillView, type GuestBillSource, type GuestBillView } from "../state/guest-bill.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import "./guest-bill.js";
import type { TillGuestBill } from "./guest-bill.js";

const originalLocale = currentLocale();
const OPENED = "2026-11-26T20:58:00.000Z";
const when = (locale: string) =>
  `${formatAbsoluteDate(OPENED, locale)}, ${formatClockTime(OPENED)}`;

beforeEach(() => setLocale("en"));
afterEach(() => {
  cleanupWidgets();
  setLocale(originalLocale);
});

const burger: TabLine = {
  customerName: "Beef burger",
  name: "Burg. beef",
  id: "b1",
  lineNo: 1,
  stationId: "grill",
  changesAfterSending: null,
  movable: true,
  productId: "burger",
  parentProductId: null,
  parentLineNo: null,
  quantity: "1.000",
  priceQuantity: "1.000",
  unitPrecision: 0,
  unitPriceGross: "14.50",
  servedAt: null,
  courseId: "mains",
  sentAt: null,
  firedAt: null,
  state: null,
  groupId: null,
  note: null,
  listId: null,
  menuItemId: "offer-burger",
  portion: true,
};

const view = (over: Partial<GuestBillSource> = {}): GuestBillView =>
  guestBillView({
    lines: [burger, { ...burger, id: "b2", lineNo: 2 }, { ...burger, id: "b3", lineNo: 3 }],
    discounts: [
      {
        id: "d-bill",
        target: { kind: "bill" },
        action: "discount_percent",
        percentBp: 1000,
        amount: null,
        takes: "4.35",
        holds: "yes",
        origin: "given",
        reasonName: "Regular",
      },
    ],
    receiptTradingName: "Casa Delgado",
    legalName: "Delgado e Hijos SL",
    table: "4",
    openedAt: OPENED,
    languages: ["en-GB", "es-ES", "ca-ES"],
    language: "en-GB",
    balance: {
      workingOrderId: "wo-1",
      status: "open",
      total: "39.15",
      received: "0.00",
      reserved: "0.00",
      outstanding: "39.15",
      tips: "0.00",
      payments: [],
    },
    ...over,
  });

async function mount(guestBill: GuestBillView = view()) {
  const { el } = await mountWidget<TillGuestBill>("till-guest-bill", { view: guestBill });
  return el;
}

const root = (el: TillGuestBill) => el.shadowRoot!;
const text = (el: TillGuestBill, selector: string) =>
  root(el).querySelector(selector)?.textContent?.replace(/\s+/g, " ").trim();
const cells = (el: TillGuestBill, selector: string) =>
  [...root(el).querySelector(selector)!.children].map((cell) => cell.textContent!.trim()).join(" ");
const chooser = (el: TillGuestBill) =>
  root(el).querySelector<WtLanguageChooser>("wt-language-chooser");

async function pick(el: TillGuestBill, code: string) {
  chooser(el)!.dispatchEvent(
    new CustomEvent("wt-locale-selected", { detail: { code }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
}

describe("till-guest-bill", () => {
  it("draws each dish under its customer-facing name, never the staff name", async () => {
    const el = await mount();
    expect(cells(el, "[data-guest-row]")).toBe("3 Beef burger €43.50");
    expect(root(el).textContent).not.toContain("Burg. beef");
  });

  it("heads the bill with the venue's name, the heading and the table with its date and time", async () => {
    const el = await mount();
    expect(text(el, "[data-guest-venue]")).toBe("Casa Delgado");
    expect(text(el, "h2")).toBe("Here is your bill");
    expect(text(el, "[data-guest-when]")).toBe(`Table 4 · ${when("en-GB")}`);
    const legal = await mount(view({ receiptTradingName: null }));
    expect(text(legal, "[data-guest-venue]")).toBe("Delgado e Hijos SL");
  });

  it("shows a whole-bill discount above the box's total", async () => {
    const el = await mount();
    expect(cells(el, "[data-guest-discount]")).toBe("Discount 10% −€4.35");
    expect(cells(el, "[data-guest-total]")).toBe("Total €39.15");
  });

  it("draws a placeholder for the total until the box's balance is read", async () => {
    const el = await mount(view({ balance: null }));
    expect(root(el).querySelector("[data-guest-total] wt-placeholder")).not.toBeNull();
    expect(text(el, "[data-guest-total]")).toBe("Total");
  });

  it("offers each offered language by its own name, and no pill with one language", async () => {
    const el = await mount();
    expect(chooser(el)!.look).toBe("pill");
    expect(chooser(el)!.active).toBe("en-GB");
    expect(await chooser(el)!.loadLocales()).toEqual([
      { code: "en-GB", label: "English" },
      { code: "es-ES", label: "Español" },
      { code: "ca-ES", label: "Català" },
    ]);
    const one = await mount(view({ languages: ["es-ES"], language: "es-ES" }));
    expect(chooser(one)).toBeNull();
  });

  it("redraws the guest's words and money in the language picked, keeping Skip in the staff's", async () => {
    setLocale("es");
    const el = await mount();
    await pick(el, "ca-ES");
    const labels = guestBillLabelsFor("ca-ES");
    expect(chooser(el)!.active).toBe("ca-ES");
    expect(text(el, "h2")).toBe(labels.heading);
    expect(text(el, "[data-guest-when]")).toBe(`Taula 4 · ${when("ca-ES")}`);
    expect(cells(el, "[data-guest-row]")).toBe(`3 Beef burger ${formatMoney("43.50", "ca-ES")}`);
    const discount = adjustmentLabel(
      { kind: "discount", percentBp: 1000 },
      "ca-ES",
      receiptLabelsFor("ca-ES"),
    );
    expect(cells(el, "[data-guest-discount]")).toBe(`${discount} −${formatMoney("4.35", "ca-ES")}`);
    expect(cells(el, "[data-guest-total]")).toBe(
      `${labels.total} ${formatMoney("39.15", "ca-ES")}`,
    );
    expect(text(el, "[data-guest-done]")).toBe(labels.handBack);
    expect(root(el).querySelector("[data-guest-part]")!.getAttribute("lang")).toBe("ca-ES");
    expect(text(el, "[data-guest-skip]")).toBe(t("guest_bill.skip", "es"));
  });

  it("keeps the language pick inside itself", async () => {
    const el = await mount();
    const outside = vi.fn();
    document.addEventListener("wt-locale-selected", outside);
    try {
      await pick(el, "es-ES");
    } finally {
      document.removeEventListener("wt-locale-selected", outside);
    }
    expect(outside).not.toHaveBeenCalled();
    expect(currentLocale()).toBe("en");
  });

  it.each(["[data-guest-skip]", "[data-guest-done]"])(
    "%s hands the bill back once",
    async (selector) => {
      const el = await mount();
      const done = vi.fn();
      document.addEventListener("guest-bill-done", done);
      try {
        root(el).querySelector<HTMLElement>(selector)!.click();
      } finally {
        document.removeEventListener("guest-bill-done", done);
      }
      expect(done).toHaveBeenCalledTimes(1);
    },
  );
});
