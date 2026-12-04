import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { decimal, formatMoney } from "@waitron/shared";
import { TillApp } from "./till-app.js";
import { TillApi as TillClient } from "./api/client.js";
import type { TillCounterScreen } from "./screens/till-counter-screen.js";
import { cleanupWidgets, mountWidget } from "./widgets/test-helpers.js";
import { currentLocale, setLocale } from "./i18n/t.js";
import {
  balanceOf,
  emit,
  flush,
  invoiceOf,
  line,
  lock,
  paymentOf,
  resetBillPayDrafts,
  stubApi,
} from "../test/bill-pay-app.js";

const id = "moved-table-bill";
const lunch = {
  id: "meal",
  menuItemId: "offer-meal",
  menuId: "cat-default",
  name: "Lunch",
  pricingUnit: "each" as const,
  unitPrice: "80.52",
  category: null,
  allergens: null,
};

beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(cleanupWidgets);

it("collecting a part-paid, printed bill moved to the Counter gives change from what is still owed", async () => {
  const balance = balanceOf({
    workingOrderId: id,
    status: "placed",
    total: "80.52",
    received: "20.00",
    outstanding: "60.52",
    payments: [paymentOf({ applied: "20.00", tendered: "20.00" })],
  });
  const posted: unknown[] = [];
  const client = new TillClient("", async (input, init) => {
    if (init?.method === "POST") {
      posted.push(JSON.parse(String(init.body)));
      return Response.json({
        outcome: "received",
        payment: paymentOf({ id: "pay-2", applied: "60.52", tendered: "90.00", change: "29.48" }),
        balance: { ...balance, status: "settled", outstanding: "0.00" },
        invoice: invoiceOf("80.52"),
      });
    }
    expect(String(input)).toBe(`/api/working-orders/${id}/payments`);
    return Response.json(balance);
  });
  const api = stubApi({
    getBillBalance: vi.fn(async () => balance),
    collectOrder: vi.fn((...args: Parameters<TillClient["collectOrder"]>) =>
      client.collectOrder(...args),
    ),
    listCounterWaiting: vi.fn().mockResolvedValue([
      {
        id,
        items: [],
        orderNumber: 7,
        label: null,
        status: "placed",
        total: "80.52",
        openedAt: "2026-11-10T10:00:00Z",
        settledAt: null,
        collectedAt: null,
        serviceMode: "ticket_then_pay",
        counts: { ordered: 1, unsent: 0, held: 0, waiting: 1, ready: 0 },
        canHandOver: false,
        movableDishes: [],
        invoiceNumber: "F1/7",
      },
    ]),
    retrievePlacedOrder: vi.fn().mockResolvedValue({
      zoneId: null,
      id,
      orderNumber: 7,
      revision: 0,
      label: null,
      expectedEdit: null,
      kitchenNote: { scope: { workingOrderId: id }, note: null, revision: 0, ownerRevision: 0 },
      lines: [
        {
          workingOrderLineId: "dish-1",
          menuItemId: "offer-meal",
          quantity: "1.000",
          product: lunch,
        },
      ],
    }),
    getTabLines: vi.fn().mockResolvedValue({
      revision: 0,
      lines: [line({ id: "dish-1", lineNo: 1, name: "Lunch", unitPriceGross: "80.52" })],
    }),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await flush(el);
  emit(lock(el), "logged-in", {
    personId: "p1",
    displayName: "Alex",
    permissions: ["payment.take"],
  });
  await flush(el);
  emit(
    el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!,
    "pay-waiting-order",
    {
      id,
    },
  );
  await flush(el, 6);
  const tender = el
    .shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!
    .shadowRoot!.querySelector("till-tender-pay")!;
  await tender.updateComplete;
  const inTender = (selector: string) => tender.shadowRoot!.querySelector<HTMLElement>(selector);

  inTender(".pay")!.click();
  await vi.waitFor(() => expect(inTender(".confirm")).not.toBeNull());
  for (const key of "90") {
    const pad = tender.shadowRoot!.querySelector("till-numeric-pad")!;
    pad.shadowRoot!.querySelector<HTMLElement>(`[data-key="${key}"]`)!.click();
    await tender.updateComplete;
  }
  expect(inTender(".row.change .amount")!.textContent).toBe(
    formatMoney(decimal("29.48"), currentLocale()),
  );
  inTender(".confirm")!.click();
  await flush(el, 6);

  expect(posted).toEqual([
    expect.objectContaining({ method: "cash", tendered: "90", applied: "60.52" }),
  ]);
});
