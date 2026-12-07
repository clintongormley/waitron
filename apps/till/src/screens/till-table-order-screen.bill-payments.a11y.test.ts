import { paymentOf } from "../../test/bill-pay-app.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { resized, showView } from "./till-table-order-screen.test-helpers.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import { setLocale } from "../i18n/t.js";
import "./till-table-order-screen.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";
import type { PartyBill, TableParty } from "../api/floor-api.js";
import type { BillBalance } from "../api/payments-api.js";
import type { TabLine } from "../api/kitchen-api.js";
import { openTableMenu } from "./till-table-order-screen.bill-switcher.test-helpers.js";
import { cardPaymentOf } from "../../test/bill-pay-app.js";

beforeEach(() => setLocale("es-ES"));
afterEach(cleanupWidgets);

const party: TableParty = {
  kitchenNote: { scope: { partyId: "v1" }, note: null, revision: 0, ownerRevision: 4 },
  id: "v1",
  revision: 4,
  guestCount: 3,
  state: "open",
  name: null,
  displayName: "4",
  openingBillId: "wo-4",
  outstanding: "39.00",
  billCount: 1,
  tableIds: ["t4"],
  unsentDrafts: [],
  reminder: null,
};

const bill: PartyBill = {
  dining: "eat_in",
  diningChoice: "none",
  discounts: [],
  workingOrderId: "wo-4",
  revision: 0,
  invoiceType: "F2",
  recipient: null,
  partyId: "v1",
  label: null,
  billNumber: 1,
  billName: null,
  status: "open",
  total: "45.00",
  outstanding: "39.00",
  hasPayments: true,
  receiptAvailable: false,
};

function line(over: Partial<TabLine>): TabLine {
  return {
    customerName: "Customer name",
    changesAfterSending: null,
    stationId: null,
    movable: false,
    id: `line-${over.lineNo}`,
    groupId: null,
    lineNo: 1,
    productId: "p",
    quantity: "1.000",
    unitPrecision: 0,
    unitPriceGross: "1.00",
    servedAt: null,
    courseId: null,
    sentAt: null,
    firedAt: null,
    state: null,
    note: null,
    listId: null,
    menuItemId: null,
    parentProductId: null,
    ...over,
  };
}

const balance: BillBalance = {
  workingOrderId: "wo-4",
  revision: 0,
  status: "open",
  total: "45.00",
  received: "6.00",
  reserved: "0.00",
  outstanding: "39.00",
  tips: "0.00",
  payments: [],
};

const lines = [
  line({ lineNo: 1, name: "Paella", unitPriceGross: "30.00" }),
  line({ lineNo: 2, name: "Caña", quantity: "3.000", unitPriceGross: "3.00" }),
  line({ lineNo: 3, name: "Tiramisú", unitPriceGross: "6.00" }),
];

async function mountHandheld(
  theme: "light" | "dark",
  shownBill: PartyBill,
  billBalance: BillBalance | null,
) {
  const mounted = await mountWidget<TillTableOrderScreen>(
    "till-table-order-screen",
    {
      products: [],
      lines,
      orderId: "wo-4",
      party,
      bills: [shownBill],
      billBalance,
      fullInvoices: true,
      handheld: true,
    },
    theme,
  );
  if (mounted.el.shadowRoot!.querySelector("[data-pay-sheet]") === null)
    throw new Error("the scan must include the handheld's Pay button");
  return mounted;
}

describe.each(["light", "dark"] as const)(
  "till-table-order-screen handheld Pay button a11y (%s theme)",
  (theme) => {
    it.each([
      ["an untouched bill", { ...bill, hasPayments: false }, null],
      ["a partly paid bill", bill, balance],
    ] as const)("has no violations for %s", async (_case, shownBill, billBalance) => {
      const { el, host } = await mountHandheld(theme, shownBill, billBalance);
      await openTableMenu(el);
      await expectNoA11yViolations(host);
    });
  },
);

describe("till-table-order-screen handheld Pay button look", () => {
  it("is captured in both themes at 390 and 1280, and the themes paint differently", async () => {
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const backgrounds: Record<string, string> = {};
    try {
      for (const theme of ["light", "dark"] as const)
        for (const width of [390, 1280]) {
          await page.viewport(width, 900);
          expect(window.innerWidth).toBe(width);
          const { el } = await mountHandheld(theme, bill, balance);
          await resized(el);
          await showView(el, "order", { ifShown: true });
          // The bill switcher is painted in the surface colour the drawer was.
          const switcher = el
            .shadowRoot!.querySelector("[data-bill-switcher]")!
            .shadowRoot!.querySelector<HTMLElement>('[part~="trigger"]')!;
          const totals = el.shadowRoot!.querySelector<HTMLElement>("[data-bill-totals]")!;
          const pay = el.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!;
          expect(totals.getBoundingClientRect().width).toBeGreaterThan(0);
          expect(totals.scrollWidth).toBeLessThanOrEqual(totals.clientWidth);
          expect(pay.checkVisibility()).toBe(true);
          backgrounds[theme] = getComputedStyle(switcher).backgroundColor;
          totals.scrollIntoView({ block: "end" });
          await page.screenshot({
            path: `__screenshots__/look/a796-handheld-pay-${theme}-${width}.png`,
          });
          console.info(
            `look ${theme} ${width}: totals ${totals.getBoundingClientRect().width}px, Pay ${pay.getBoundingClientRect().width}px`,
          );
          cleanupWidgets();
        }
      expect(backgrounds.light).not.toBe(backgrounds.dark);
    } finally {
      await page.viewport(viewport.width, viewport.height);
    }
  });
});

describe.each(["light", "dark"] as const)(
  "till-table-order-screen bill payments a11y (%s theme)",
  (theme) => {
    it.each([
      ["an untouched bill offering the three ways", { ...bill, hasPayments: false }, null],
      ["a partly paid bill", bill, balance],
    ] as const)("has no violations for %s", async (_case, shownBill, billBalance) => {
      const { el, host } = await mountWidget<TillTableOrderScreen>(
        "till-table-order-screen",
        {
          products: [],
          lines: [
            line({ lineNo: 1, name: "Paella", unitPriceGross: "30.00" }),
            line({ lineNo: 2, name: "Caña", quantity: "3.000", unitPriceGross: "3.00" }),
            line({
              lineNo: 3,
              name: "Tiramisú",
              unitPriceGross: "6.00",
              servedAt: "2026-09-30T20:00:00.000Z",
            }),
          ],
          orderId: "wo-4",
          party,
          bills: [shownBill],
          billBalance,
        },
        theme,
      );
      await openTableMenu(el);
      if (el.shadowRoot!.querySelector("[data-pay-sheet]") === null)
        throw new Error("the scan must include Pay");
      await expectNoA11yViolations(host);
    });
  },
);

describe.each(["light", "dark"] as const)(
  "till-table-order-screen overpaid bill a11y (%s theme)",
  (theme) => {
    it("has no violations for the overpaid notice and its choices", async () => {
      const { el, host } = await mountWidget<TillTableOrderScreen>(
        "till-table-order-screen",
        {
          products: [],
          lines,
          orderId: "wo-4",
          party,
          bills: [{ ...bill, total: "10.00", outstanding: "0.00", overpaid: "5.00" }],
          billBalance: {
            ...balance,
            total: "10.00",
            received: "15.00",
            outstanding: "-5.00",
            overpaid: "5.00",
            payments: [cardPaymentOf({ applied: "15.00" })],
          },
          tipsEnabled: true,
        },
        theme,
      );
      if (el.shadowRoot!.querySelector("[data-keep-as-tip]") === null)
        throw new Error("the scan must include the overpaid notice's choices");
      await expectNoA11yViolations(host);
    });
  },
);
