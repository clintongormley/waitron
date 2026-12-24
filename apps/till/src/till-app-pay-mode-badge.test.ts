import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import type { TillApp } from "./till-app.js";
import "./till-app.js";
import type { TillCounterScreen } from "./screens/till-counter-screen.js";
import { t } from "./i18n/t.js";
import { cleanupWidgets, mountWidget } from "./widgets/test-helpers.js";
import {
  balanceOf,
  billOf,
  dialog,
  emit,
  flush,
  line,
  lock,
  press,
  resetBillPayDrafts,
  stubApi,
  text,
  till,
} from "../test/bill-pay-app.js";
import { onPhone, openPhoneTable, presented, pressPaySheet } from "../test/handheld-pay-app.js";
import { cashScreen } from "../test/cash-pay.js";

type Mode = "prepare" | "demo" | "live" | undefined;
const opened = { width: innerWidth, height: innerHeight };

beforeEach(resetBillPayDrafts);
afterEach(async () => {
  cleanupWidgets();
  await page.viewport(opened.width, opened.height);
});

async function onTable(mode: Mode, bill: Parameters<typeof billOf>[0] = {}): Promise<TillApp> {
  const { smallScreen, ...api } = onPhone(
    { getPartyBills: vi.fn().mockResolvedValue([billOf(bill)]) },
    { onboardingIntent: mode },
  );
  const { el } = await mountWidget<TillApp>("till-app", { api: stubApi(api), smallScreen });
  await pressPaySheet(el, await openPhoneTable(el));
  return el;
}

async function tableBill(mode: Mode, way: "cash" | "manual"): Promise<HTMLElement> {
  const el = await onTable(mode);
  expect(dialog(el)!.shadowRoot!.querySelector("[data-mode]")).toBeNull();
  await press(el, `[data-quiet-pay-${way}]`);
  return dialog(el)!;
}

/** A bill whose receipt is out, paid whole. */
async function presentedBill(mode: Mode, way: "cash" | "manual"): Promise<HTMLElement> {
  const el = await onTable(mode, { status: "placed", receiptAvailable: true });
  const pay = presented(el)!;
  expect(pay.shadowRoot!.querySelector("[data-mode]")).toBeNull();
  pay.shadowRoot!.querySelector<HTMLElement>(`[data-quiet-pay-${way}]`)!.click();
  await flush(el);
  return pay;
}

const id = "counter-7";
const balance = balanceOf({ workingOrderId: id });
const order = {
  zoneId: null,
  id,
  orderNumber: 7,
  revision: 0,
  label: null,
  expectedEdit: null,
  kitchenNote: { scope: { workingOrderId: id }, note: null, revision: 0, ownerRevision: 0 },
  discounts: [],
  lines: [
    {
      workingOrderLineId: "dish-1",
      menuItemId: "offer-lunch",
      quantity: "1.000",
      product: {
        id: "lunch",
        menuItemId: "offer-lunch",
        menuId: "cat-default",
        name: "Lunch",
        pricingUnit: "each",
        unitPrice: balance.total,
        category: null,
        allergens: null,
      },
    },
  ],
};

async function atCounter(mode: Mode, overrides: Record<string, unknown>) {
  const api = stubApi({
    getTill: vi.fn().mockResolvedValue({
      ...till,
      capabilities: [...till.capabilities, "hand-keyed-card-payment"],
      onboardingIntent: mode,
    }),
    getTabLines: vi.fn().mockResolvedValue({
      revision: 0,
      lines: [line({ id: "dish-1", lineNo: 1, name: "Lunch", unitPriceGross: balance.total })],
    }),
    ...overrides,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await flush(el);
  emit(lock(el), "logged-in", {
    personId: "p1",
    displayName: "Alex",
    permissions: ["payment.take"],
  });
  await flush(el);
  return { el, counter: el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")! };
}

/** A sent order collected in the Counter form, with no Pay window. */
async function counterCash(mode: Mode): Promise<HTMLElement> {
  const { el, counter } = await atCounter(mode, {
    getBillBalance: vi.fn().mockResolvedValue({ ...balance, status: "placed" }),
    listCounterWaiting: vi.fn().mockResolvedValue([
      {
        id,
        items: [],
        orderNumber: 7,
        label: null,
        status: "placed",
        total: balance.total,
        openedAt: "2026-11-10T10:00:00Z",
        settledAt: null,
        collectedAt: null,
        serviceMode: "ticket_then_pay",
        counts: { ordered: 1, unsent: 0, held: 0, waiting: 0, ready: 1 },
        canHandOver: false,
        movableDishes: [],
        invoiceNumber: "F1/7",
      },
    ]),
    retrievePlacedOrder: vi.fn().mockResolvedValue(order),
  });
  emit(counter, "pay-waiting-order", { id });
  await flush(el, 6);
  const tender = counter.shadowRoot!.querySelector("till-tender-pay")!;
  await tender.updateComplete;
  tender.shadowRoot!.querySelector<HTMLElement>(".pay")!.click();
  await vi.waitFor(() => expect(cashScreen(tender)).not.toBeNull());
  return tender;
}

const screens = [
  ["Cash for a table's bill", "tender.cash", (mode: Mode) => tableBill(mode, "cash")],
  [
    "Other card machine for a table's bill",
    "bill_pay.method_other_terminal",
    (mode: Mode) => tableBill(mode, "manual"),
  ],
  ["Cash for a presented bill", "tender.cash", (mode: Mode) => presentedBill(mode, "cash")],
  [
    "Other card machine for a presented bill",
    "bill_pay.method_other_terminal",
    (mode: Mode) => presentedBill(mode, "manual"),
  ],
  ["Cash for a sent counter order", "tender.cash", counterCash],
] as const;

const [first] = screens;
it.each([
  ...screens.map(([name, title, open]) => [name, "prepare", "mode.prepare", title, open] as const),
  ...(
    [
      ["demo", "mode.demo"],
      ["live", null],
      [undefined, null],
    ] as const
  ).map(([mode, badge]) => [first[0], mode, badge, first[1], first[2]] as const),
])("%s, on a box set up as %s, has the badge %s", async (_name, mode, word, title, open) => {
  const badge = word && t(word);
  const pay = await open(mode);
  const bar = await vi.waitFor(() => {
    const drawn = pay.shadowRoot!.querySelector("wt-top-bar")!;
    expect(drawn.heading).toBe(t(title));
    return drawn;
  });
  const badges = [...pay.shadowRoot!.querySelectorAll("wt-lozenge")].map((node) => text(node));
  expect(badges).toEqual(badge === null ? [] : [badge]);
  if (badge === null) {
    expect(bar.querySelector("[slot=title]")).toBeNull();
    return;
  }
  const heading = bar.shadowRoot!.querySelector("h2")!;
  await expect
    .element(page.elementLocator(heading))
    .toHaveAccessibleName(new RegExp(`^${t(title)} ${badge}\\b`));
  const words = bar.querySelector<HTMLElement>("[slot=title] > span")!.getBoundingClientRect();
  const mark = bar.querySelector("wt-lozenge")!.getBoundingClientRect();
  expect(mark.left).toBeGreaterThanOrEqual(words.right);
  expect(Math.abs(mark.top + mark.height / 2 - (words.top + words.height / 2))).toBeLessThan(2);
});
