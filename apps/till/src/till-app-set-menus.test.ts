import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  emit as emitApp,
  flush,
  menu,
  api as fixtureApi,
  mountApp,
  openTable,
  resetAllergyFixture,
  till as tillOf,
} from "../test/allergy-app-fixture.js";
import type { WtMenuRow } from "@waitron/ui";
import { accessibleDialogs } from "@waitron/ui/src/test-helpers.js";
import { pastEarlyPress, usePressClock } from "./widgets/early-press.test-helpers.js";
import { setMenuCopyOf } from "@waitron/shared";
import {
  balanceOf,
  cash,
  choosePayWay,
  dialog,
  emit,
  flush as flushCounter,
  inDialog,
  invoiceOf,
  line,
  lock,
  money,
  offers,
  openDialog,
  paymentOf,
  press,
  reviewAmount,
  resetBillPayDrafts,
  stubApi as counterApi,
  takenOf,
  till,
  type,
} from "../test/bill-pay-app.js";
import { takeCash } from "../test/cash-pay.js";
import type { TillApp } from "./till-app.js";
import type { TillCounterScreen } from "./screens/till-counter-screen.js";
import type { TillTableOrderScreen } from "./screens/till-table-order-screen.js";
import type { DraftPreview } from "./api/drafts-api.js";
import type { BillPaymentAsk } from "./api/payments-api.js";
import type { TabLine } from "./api/kitchen-api.js";
import { liveReadFixture } from "../test/live-connection.js";
import { daily, bill, special } from "../test/set-menu-widgets.js";
import { setMenuProduct } from "./widgets/product-pick.js";
import {
  burger,
  resized,
  scrollSettled,
  showView,
} from "./screens/till-table-order-screen.test-helpers.js";
import {
  cleanupWidgets,
  counterTicketMenu,
  loadPhoneFont,
  mountWidget,
  PHONE_FONT,
  partyBillOf,
  showCounterMenu,
  startCounterBasket,
} from "./widgets/test-helpers.js";

beforeEach(resetAllergyFixture);
afterEach(cleanupWidgets);

async function openFreshCounter(
  dining: "eat_in" | "takeaway",
  copy = daily,
  overrides: Record<string, unknown> = {},
) {
  resetBillPayDrafts();
  const zone = {
    ...offers,
    defaultMenuId: "cat-default",
    context: { ...offers.context, dining: { policy: "till_choice", startsAs: dining } },
    setMenus: [{ ...copy, versionIds: ["v1"], orderable: true, newestOnSale: true }],
    menus: offers.menus.map((menu) => ({
      ...menu,
      structure: {
        ...menu.structure,
        members: [{ kind: "set_menu" as const, menuId: copy.menuId, name: copy.name }],
      },
    })),
  };
  const api = counterApi({
    listDefaultZoneOffers: vi.fn(async () => zone),
    listZoneOffers: vi.fn(async () => zone),
    ...overrides,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await flushCounter(el);
  emit(lock(el), "logged-in", { personId: "p1", displayName: "Alex", permissions: [] });
  await flushCounter(el);
  await startCounterBasket(el);
  const counter = el.shadowRoot!.querySelector("till-counter-screen")!;
  await vi.waitFor(() => expect(counter.store.dining).toBe(dining));
  await flushCounter(el);
  return { api, el, counter };
}

function counterPay(counter: TillCounterScreen) {
  return counter
    .shadowRoot!.querySelector("till-tender-pay")!
    .shadowRoot!.querySelector<HTMLElement>("[data-counter-pay]")!;
}

it("adds a takeaway Counter dish from a set-menu folder without asking for counts", async () => {
  const { counter } = await openFreshCounter("takeaway");
  await showCounterMenu(counter);
  const menu = page.elementLocator(counter);
  await userEvent.click(menu.getByRole("button", { name: /Daily menu/ }));
  await userEvent.click(menu.getByRole("button", { name: /Soup/ }));
  expect(counter.shadowRoot!.querySelector("till-set-menu-counts")).toBeNull();
  expect(counter.store.lines).toMatchObject([
    { setMenuId: daily.menuId, product: { menuItemId: "soup", menuVersionId: "v1" } },
  ]);
});

usePressClock();

it.each([
  [390, 844],
  [1280, 800],
])(
  "adds a dish from a set-menu folder to an eat-in Counter basket at %i × %i",
  async (width, height) => {
    const oldWidth = innerWidth;
    const oldHeight = innerHeight;
    onTestFinished(() => page.viewport(oldWidth, oldHeight));
    await page.viewport(width, height);
    const { counter, el, api } = await openFreshCounter("eat_in");
    await showCounterMenu(counter);
    const menu = page.elementLocator(counter);
    const folder = menu.getByRole("button", { name: /Daily menu/ });
    await expect.element(folder, { timeout: 1500 }).toBeVisible();
    await userEvent.click(folder);
    await userEvent.click(menu.getByRole("button", { name: /Soup/ }));
    expect(counter.store.lines).toMatchObject([
      {
        quantity: "1",
        setMenuId: daily.menuId,
        product: { menuItemId: "soup", menuVersionId: "v1" },
      },
    ]);
    const closeMenu = counter.shadowRoot!.querySelector<HTMLElement>("[data-menu-foot]");
    pastEarlyPress();
    if (closeMenu !== null) await userEvent.click(closeMenu);
    api.askSaleDeadEnds = vi.fn().mockResolvedValue({
      sends: true,
      needsPreparation: true,
      numbered: true,
      stations: [],
      deadEnds: [],
    });
    pastEarlyPress();
    await userEvent.click(counterPay(counter));
    await userEvent.click(page.getByRole("button", { name: "Take away" }));
    await userEvent.click(
      el
        .shadowRoot!.querySelector("till-late-send-dialog")!
        .shadowRoot!.querySelector<HTMLElement>("[data-confirm]")!,
    );
    await flushCounter(el);
    expect(counter.store.dining).toBe("takeaway");
    expect(counter.store.lines[0]?.setMenuId).toBe(daily.menuId);
  },
);

it.each(["fresh", "parked"])(
  "shows prices for %s eat-in and takes the amount confirmed in Pay",
  async (kind) => {
    const fromPark = kind === "parked";
    const tendered = fromPark ? "25" : "21";
    const amount = `${tendered}.00`;
    const extrasList = burger.offeredModifiers!.find((modifier) => modifier.kind === "extras")!;
    const item = { ...extrasList.items[0]!, price: "2.00", image: null, available: true };
    const { productId, name, price: unitPrice } = item;
    const extra = { listId: extrasList.id, productId, name, price: unitPrice, quantity: 1 };
    const soup = daily.offers[0]!;
    const sirloin = daily.offers[1]!;
    const dish = fromPark ? soup : sirloin;
    const offer = {
      ...dish,
      aLaCartePrices: { v1: { [dish.productId]: "24.00" } },
      offeredModifiers: [{ ...extrasList, items: [item] }],
    };
    const copy = { ...daily, offers: [offer, fromPark ? sirloin : soup] };
    const folder = { setMenuId: copy.menuId, versionId: "v1" };
    const product = setMenuProduct({ ...folder, offer });
    const folderDish = {
      workingOrderLineId: "folder-dish",
      menuItemId: offer.id,
      menuVersionId: "v1",
      setMenuId: copy.menuId,
      quantity: "1.000",
      extras: fromPark ? [] : [extra],
      product: { ...product, unitPrice: fromPark ? "22.00" : "5.00" },
    };
    const groupedDish = {
      ...folderDish,
      workingOrderLineId: "grouped-dish",
      menuItemId: sirloin.id,
      product: setMenuProduct({ ...folder, offer: sirloin }),
    };
    const kept = {
      ...folderDish,
      workingOrderLineId: "kept-dish",
      menuItemId: burger.menuItemId!,
      setMenuId: undefined,
      product: { ...burger, unitPrice: "23.00" },
      extras: [extra],
    };
    const grouped = { ...bill.dishes[0]!, lineId: fromPark ? "grouped-dish" : "folder-dish" };
    let beforeEdit = fromPark;
    const storedLines = () =>
      beforeEdit ? [kept, folderDish, groupedDish] : [fromPark ? kept : folderDish];
    const { api, el, counter } = await openFreshCounter("eat_in", copy, {
      parkOrder: vi.fn(async ({ id }: { id: string }) => ({ id, orderNumber: 10 })),
      updateWorkingOrder: vi.fn(async () => {
        beforeEdit = false;
        return { revision: 6 };
      }),
      retrieveWorkingOrder: vi.fn(async (id: string) => ({
        id,
        orderNumber: 10,
        revision: beforeEdit ? 5 : 6,
        zoneId: offers.context.zoneId,
        label: null,
        expectedEdit: null,
        invoiceType: "F2",
        dining: "eat_in",
        diningChoice: "locked",
        kitchenNote: { scope: { workingOrderId: id }, note: null, revision: 0, ownerRevision: 0 },
        setMenus: {
          ...bill,
          copies: [setMenuCopyOf(copy, "v1")],
          recorded: { [copy.menuId]: "v1" },
          setMenus: beforeEdit || !fromPark ? [bill.setMenus[0]!] : [],
          dishes: beforeEdit || !fromPark ? [grouped] : [],
        },
        setMenuCopies: [copy],
        lines: storedLines(),
        discounts: [],
      })),
      getTabLines: vi.fn(async () => ({
        revision: beforeEdit ? 5 : 6,
        lines: storedLines().map(({ workingOrderLineId: id, product }) =>
          line({ id, unitPriceGross: product.unitPrice, sentAt: null, firedAt: null }),
        ),
      })),
      getBillBalance: vi.fn(async (workingOrderId: string) =>
        balanceOf({ workingOrderId, total: amount, outstanding: amount }),
      ),
      previewBillPayment: vi.fn(async () => cash(amount, "0.00")),
      takeBillPayment: vi.fn(async () =>
        takenOf(
          { applied: amount, tendered: amount, change: "0.00" },
          { total: amount, received: amount, outstanding: "0.00", status: "settled" },
          invoiceOf(amount),
        ),
      ),
    });
    // A locator built from the basket matches it by its text, which changes once the heading names the order.
    const basket = () => page.elementLocator(counter.shadowRoot!.querySelector("till-basket")!);
    const price = (amount: string) =>
      expect.element(basket().getByText(money(amount), { exact: true }), { timeout: 1500 });
    const total = () => counterPay(counter).textContent;
    const pay = () => page.elementLocator(counterPay(counter));
    if (fromPark) {
      emit(counter, "retrieve-order", { id: "parked-eat-in" });
      await vi.waitFor(() => expect(counter.store.id).toBe("parked-eat-in"));
      await price("22.00").toBeVisible();
      counter.store.removeLine(2);
      counter.store.removeLine(1);
      await flushCounter(el);
    } else {
      counter.store.addProduct(setMenuProduct({ ...folder, offer: soup }), "1", {
        setMenu: { id: copy.menuId },
      });
      await expect.element(pay(), { timeout: 1500 }).toBeEnabled();
      counter.store.removeLine(0);
      counter.store.addProduct(product, "1", { setMenu: { id: copy.menuId }, extras: [extra] });
      await price("24.00").toBeVisible();
      expect(total()).toContain(money("26.00"));
    }
    await price(fromPark ? "25.00" : "2.00").toBeVisible();
    if (fromPark) await expect.element(basket().getByText(extra.name)).toBeVisible();
    const id = counter.store.id;
    await userEvent.click(pay());
    if (!fromPark) {
      const sheet = el.shadowRoot!.querySelector("till-late-send-dialog")!.shadowRoot!;
      await userEvent.click(sheet.querySelector<HTMLElement>("[data-confirm]")!);
    }
    await expect
      .poll(() => inDialog(el, "[data-quiet-pay-amount]")?.textContent ?? "")
      .toContain(money(amount));
    if (fromPark) await price("25.00").toBeInTheDocument();
    else {
      await expect
        .element(basket().getByText("+" + money("5.00"), { exact: true }))
        .toBeInTheDocument();
      await price("2.00").toBeInTheDocument();
    }
    expect(total()).toContain(money(amount));
    const save = fromPark ? api.updateWorkingOrder : api.parkOrder;
    expect(vi.mocked(save).mock.lastCall?.at(-1)).toMatchObject({
      lines: [
        { menuItemId: fromPark ? kept.menuItemId : offer.id, extras: [{ listId: extra.listId }] },
      ],
    });
    await takeCash(el, { tendered });
    expect(api.takeBillPayment).toHaveBeenCalledWith(
      id,
      expect.objectContaining({ kind: "share", shareOf: 1, method: "cash", tendered }),
      expect.anything(),
    );
  },
);

/** The counter with a reopened takeaway holding one Sirloin from the daily set menu, its lines
 * adding up to 19.00; `total` is the box's figure for the order, when it sends one. */
async function reopenedSetMenu(total?: string) {
  resetBillPayDrafts();
  const offer = daily.offers.find(({ id }) => id === "sirloin")!;
  const source = setMenuProduct({ offer, setMenuId: daily.menuId, versionId: "v1" });
  const id = "reopened-takeaway";
  const api = counterApi({
    getTabLines: vi.fn(async () => ({ lines: [], revision: 6 })),
    retrieveWorkingOrder: vi.fn(async () => ({
      ...(total === undefined ? {} : { total }),
      id,
      orderNumber: 10,
      revision: 6,
      zoneId: offers.context.zoneId,
      label: null,
      expectedEdit: null,
      invoiceType: "F2",
      dining: "eat_in",
      diningChoice: "locked",
      kitchenNote: { scope: { workingOrderId: id }, note: null, revision: 0, ownerRevision: 0 },
      setMenus: {
        copies: [setMenuCopyOf(daily, "v1")],
        recorded: { [daily.menuId]: "v1" },
        setMenus: [bill.setMenus[0]!],
        dishes: [bill.dishes[0]!],
      },
      setMenuCopies: [daily],
      discounts: [],
      lines: [
        {
          workingOrderLineId: bill.dishes[0]!.lineId,
          menuItemId: offer.id,
          menuVersionId: "v1",
          setMenuId: daily.menuId,
          quantity: "1.000",
          product: {
            ...source,
            unit: { id: "each", name: { en: "each" }, precision: 0, hardwareUnit: null },
          },
        },
      ],
    })),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await flushCounter(el);
  emit(lock(el), "logged-in", { personId: "p1", displayName: "Alex", permissions: [] });
  await flushCounter(el);
  const counter = el.shadowRoot!.querySelector("till-counter-screen")!;
  emit(counter, "retrieve-order", { id });
  await vi.waitFor(() => expect(counter.store.id).toBe(id));
  await expect
    .element(page.elementLocator(counter).getByText("Sirloin", { exact: true }))
    .toBeVisible();
  return counter;
}

it("renders a reopened set-menu dish from the recorded offer and saved price", async () => {
  const counter = await reopenedSetMenu();
  expect(counterPay(counter).textContent).toContain("€19.00");
});

it("shows the box's total for a reopened set-menu order, not its lines added up", async () => {
  const counter = await reopenedSetMenu("17.10");
  const shown = counterPay(counter).textContent;
  expect(shown).toContain("€17.10");
  expect(shown).not.toContain("€19.00");
});

async function takeawaySetMenuOnCounter(
  id: string,
  invoiceNumber?: string,
  overrides: Record<string, unknown> = {},
) {
  resetBillPayDrafts();
  const soup = daily.offers.find((offer) => offer.id === "soup")!;
  const order = {
    id,
    orderNumber: 10,
    revision: 6,
    zoneId: offers.context.zoneId,
    label: null,
    expectedEdit: null,
    invoiceType: "F2",
    dining: "takeaway",
    diningChoice: "locked",
    kitchenNote: { scope: { workingOrderId: id }, note: null, revision: 0, ownerRevision: 0 },
    setMenus: {
      copies: [setMenuCopyOf(daily, "v1")],
      recorded: { [daily.menuId]: "v1" },
      setMenus: [bill.setMenus[0]!],
      dishes: [
        {
          ...bill.dishes[0]!,
          lineId: "soup-line",
          productId: soup.productId,
          place: 0,
          priceCents: 0,
          countsAsCourseId: "starter",
        },
      ],
    },
    setMenuCopies: [daily],
    discounts: [],
    lines: [
      {
        workingOrderLineId: "soup-line",
        menuItemId: soup.id,
        menuVersionId: "v1",
        setMenuId: daily.menuId,
        quantity: "1.000",
        product: {
          ...setMenuProduct({ offer: soup, setMenuId: daily.menuId, versionId: "v1" }),
          unit: { id: "each", name: { en: "each" }, precision: 0, hardwareUnit: null },
        },
      },
    ],
  };
  const placed = { ...order, ...(invoiceNumber === undefined ? {} : { invoiced: true }) };
  let wholeAmount = "14.00";
  const api = counterApi({
    getTabLines: vi.fn(async () => ({
      lines: [line({ id: "soup-line", lineNo: 2, name: "Soup", unitPriceGross: "0.00" })],
      revision: 6,
    })),
    retrieveWorkingOrder: vi.fn(async () => order),
    retrievePlacedOrder: vi.fn(async () => placed),
    listCounterWaiting: vi.fn(async () => [
      {
        id: "placed-takeaway",
        items: [],
        orderNumber: 10,
        label: null,
        status: "placed",
        total: "14.00",
        openedAt: "2026-11-10T10:00:00Z",
        settledAt: null,
        collectedAt: null,
        serviceMode: "ticket_then_pay",
        counts: { ordered: 1, unsent: 0, held: 0, waiting: 1, ready: 0 },
        canHandOver: false,
        movableDishes: [],
        invoiceNumber,
      },
    ]),
    getBillBalance: vi.fn(async () =>
      balanceOf({ workingOrderId: id, total: "14.00", outstanding: "14.00" }),
    ),
    previewBillPayment: vi.fn(async (_id, ask: BillPaymentAsk) =>
      cash(ask.kind === "contribution" ? ask.amount! : wholeAmount, "0.00"),
    ),
    ...overrides,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await flushCounter(el);
  emit(lock(el), "logged-in", { personId: "p1", displayName: "Alex", permissions: [] });
  await flushCounter(el);
  const counter = () => el.shadowRoot!.querySelector("till-counter-screen")!;
  async function pay({ outstanding = "14.00" } = {}) {
    wholeAmount = outstanding;
    await vi.waitFor(() => expect(counter().store.id).toBe(id));
    await flushCounter(el);
    expect(counter().store.total.toString()).toBe("0.00");
    const tender = counter().shadowRoot!.querySelector("till-tender-pay")!;
    await userEvent.click(tender.shadowRoot!.querySelector("[data-counter-pay]")!);
    await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
    await flushCounter(el);
    expect(api.getBillBalance).toHaveBeenCalledWith(id);
    expect(dialog(el)!.balance).toMatchObject({ total: "14.00", outstanding });
    await expect.poll(() => inDialog(el, "[data-quiet-pay-cash]")?.disabled).toBe(false);
    expect(inDialog(el, "[data-quiet-pay-amount]")?.textContent).toContain(money(outstanding));
  }
  /** Pays €4 in cash and reports the receipt choice Pay offered for that contribution. */
  async function toTakePart(): Promise<string | null> {
    if (inDialog(el, "[data-amount-pay]") === null) await choosePayWay(el, "contribution");
    await type(el, "amount", "4");
    const choice = (section: string) =>
      dialog(el)!.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-segmented-control"]>(
        `${section} wt-segmented-control`,
      )?.value ?? null;
    if (!dialog(el)!.quiet) {
      await type(el, "tendered", "4");
      await press(el, "[data-pay-continue]");
      expect(inDialog(el, "[data-pay-confirm]")).not.toBeNull();
      return choice("[data-pay-own-receipt]");
    }
    expect(inDialog(el, "[data-amount-pay]")).not.toBeNull();
    const selected = choice("[data-amount-receipt]");
    await reviewAmount(el);
    await expect
      .poll(() => dialog(el)!.checkedQuote?.request.asked.choice)
      .toEqual({
        kind: "contribution",
        amount: "4",
      });
    await expect.poll(() => inDialog(el, "[data-quiet-pay-cash]")?.disabled).toBe(false);
    const takes = vi.mocked(api.takeBillPayment).mock.calls.length;
    await takeCash(el, { tendered: "4" });
    expect(vi.mocked(api.takeBillPayment).mock.calls.length).toBe(takes + 1);
    expect(vi.mocked(api.takeBillPayment).mock.calls[takes]![1]).not.toHaveProperty("ownReceipt");
    return selected;
  }
  return { api, el, counter, pay, toTakePart };
}

it("pays a Counter takeaway set menu at the server's balance", async () => {
  const { counter, pay } = await takeawaySetMenuOnCounter("counter-takeaway");
  emit(counter(), "retrieve-order", { id: "counter-takeaway" });
  await pay();
});

it.each([undefined, "F1/7"])(
  "pays a placed Counter takeaway set menu at the server's balance (invoice %s)",
  async (invoiceNumber) => {
    const { counter, pay, toTakePart } = await takeawaySetMenuOnCounter(
      "placed-takeaway",
      invoiceNumber,
    );
    emit(counter(), "pay-waiting-order", { id: "placed-takeaway" });
    await pay();
    expect(await toTakePart()).toBe(invoiceNumber === undefined ? "part" : null);
  },
);

it.each([
  ["has not answered", () => new Promise<never>(() => {})],
  ["failed", () => Promise.reject({ code: "server.internal" })],
  ["no longer lists it", () => Promise.resolve([])],
])(
  "asks for no own receipt on an invoiced Counter order when the waiting list %s",
  async (_, list) => {
    const { counter, pay, toTakePart } = await takeawaySetMenuOnCounter("placed-takeaway", "F1/7", {
      listCounterWaiting: vi.fn().mockResolvedValueOnce([]).mockImplementation(list),
    });
    emit(counter(), "pay-waiting-order", { id: "placed-takeaway" });
    await pay();
    expect(await toTakePart()).toBeNull();
  },
);

it.each([[undefined], ["F1/7"]])(
  "refunds a payment with its own receipt on a placed Counter set menu (invoice %s) through Give money back",
  async (invoiceNumber) => {
    const id = "placed-takeaway";
    const { api, el, counter, pay } = await takeawaySetMenuOnCounter(id, invoiceNumber, {
      getBillBalance: vi.fn().mockResolvedValue(
        balanceOf({
          workingOrderId: id,
          status: "placed",
          total: "14.00",
          received: "4.00",
          outstanding: "10.00",
          payments: [
            paymentOf({
              applied: "4.00",
              hasTicket: true,
              saleId: "advance-sale",
              left: "4.00",
              tipLeft: "0.00",
              givenBack: "0.00",
              ...(invoiceNumber === undefined
                ? {}
                : { takenOffBy: { saleId: "bill-sale", invoiceNumber } }),
            }),
          ],
        }),
      ),
      getTransactionReceipt: vi.fn().mockResolvedValue(invoiceOf("4.00")),
      getRefundableTenders: vi.fn().mockResolvedValue([
        {
          tenderId: "11111111-1111-4111-8111-111111111111",
          method: "cash",
          last4: null,
          appliedRemaining: "4.00",
          tipRemaining: "0.00",
          pendingRefundId: null,
          manual: false,
        },
      ]),
      readGiveBack: vi.fn(() => new Promise(() => {})),
    });
    emit(counter(), "pay-waiting-order", { id });
    await pay({ outstanding: "10.00" });
    await press(el, '[data-payment-refund="pay-1"]');
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("till-give-back-dialog")).not.toBeNull(),
    );
    expect(api.getTransactionReceipt).toHaveBeenCalledWith("advance-sale", expect.anything());
    expect(api.readGiveBack).toHaveBeenCalledWith("advance-sale", {});
    expect(el.shadowRoot!.querySelector("till-give-back-dialog")!.saleId).toBe("advance-sale");
    expect(el.shadowRoot!.querySelector("till-bill-refund-dialog")).toBeNull();
    expect(dialog(el)).toBeNull();
  },
);

it.each([
  [undefined, true],
  ["F1/7", false],
])(
  "a paid placed Counter set menu (invoice %s) has its original receipt to print: %s",
  async (invoiceNumber, original) => {
    const id = "placed-takeaway";
    const { el, counter, pay } = await takeawaySetMenuOnCounter(id, invoiceNumber, {
      previewBillPayment: vi.fn().mockResolvedValue(cash("14.00", "0.00")),
      takeBillPayment: vi.fn(async () =>
        takenOf(
          { applied: "14.00", tendered: "14.00" },
          {
            workingOrderId: id,
            status: "settled",
            total: "14.00",
            received: "14.00",
            outstanding: "0.00",
          },
          invoiceOf("14.00"),
        ),
      ),
    });
    emit(counter(), "pay-waiting-order", { id });
    await pay();
    await takeCash(el, { tendered: "14" });
    await vi.waitFor(() => expect(dialog(el)).toBeNull());
    const ticket = () => el.shadowRoot!.querySelector("till-settlement-document-dialog");
    await vi.waitFor(() => expect(ticket()).not.toBeNull());
    expect(ticket()!.originalReceiptAvailable).toBe(original);
  },
);

it.each([undefined, "F1/7"])(
  "asks for an own receipt as before when staff open Pay after cancelling Defer payment (invoice %s)",
  async (invoiceNumber) => {
    const id = "placed-takeaway";
    const { el, counter, pay, toTakePart } = await takeawaySetMenuOnCounter(id, invoiceNumber, {
      getTill: vi
        .fn()
        .mockResolvedValue({ ...till, capabilities: [...till.capabilities, "close-deferred"] }),
    });
    emit(counter(), "pay-waiting-order", { id });
    await vi.waitFor(() => expect(counter().store.id).toBe(id));
    await flushCounter(el);
    counterTicketMenu(counter()).querySelector<HTMLButtonElement>('[data-action="defer"]')!.click();
    const closing = () => el.shadowRoot!.querySelector("till-deferred-close-dialog");
    await vi.waitFor(() => expect(closing()).not.toBeNull());
    expect(dialog(el)).toBeNull();
    emit(closing()!, "deferred-close-cancel");
    await vi.waitFor(() => expect(closing()).toBeNull());
    expect(dialog(el)).toBeNull();
    await pay();
    expect((await toTakePart()) !== null).toBe(invoiceNumber === undefined);
  },
);

it.each([undefined, "F1/7"])(
  "asks for an own receipt only before the invoice in the window a short card capture opens (invoice %s)",
  async (invoiceNumber) => {
    const id = "placed-takeaway";
    const balance = balanceOf({
      workingOrderId: id,
      status: "placed",
      total: "14.00",
      received: "5.00",
      outstanding: "9.00",
    });
    const { el, counter, toTakePart } = await takeawaySetMenuOnCounter(id, invoiceNumber, {
      pay: vi.fn().mockResolvedValue({ outcome: "partial", balance }),
      getBillBalance: vi.fn().mockResolvedValue(balance),
    });
    emit(counter(), "pay-waiting-order", { id });
    await vi.waitFor(() => expect(counter().store.id).toBe(id));
    await flushCounter(el);
    emit(counter(), "collect-card", {});
    await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
    await flushCounter(el);
    expect(inDialog(el, "[data-amount-pay]")).not.toBeNull();
    expect(inDialog(el, 'wt-price-input[name="amount"]')).toHaveProperty("value", "9.00");
    expect((await toTakePart()) !== null).toBe(invoiceNumber === undefined);
  },
);

async function tableWithSetMenus(overrides: Record<string, unknown> = {}, smallScreen = false) {
  const zone = menu("lunch");
  zone.setMenus = [daily, special].map((copy) => ({
    ...copy,
    versionIds: ["lunch"],
    orderable: true,
    newestOnSale: true,
  }));
  const state = { bill: bill as typeof bill };
  const getPartyBills = vi.fn(async () => [
    { ...partyBillOf("v1", "wo-4", 1), setMenus: state.bill, setMenuCopies: [daily, special] },
  ]);
  const { el } = await mountApp(
    {
      listZoneOffers: vi.fn(async () => zone),
      getPartyBills,
      previewDraftLines: vi.fn(async () => {
        throw new Error("no held removal to price");
      }),
      ...overrides,
    },
    undefined,
    undefined,
    smallScreen,
  );
  const screen = await openTable(el);
  await showView(screen, "order", { ifShown: true, scripted: true });
  await flush(el);
  return { el, screen, state, getPartyBills };
}

const tabRow = (over: Partial<TabLine> & Pick<TabLine, "id" | "lineNo">): TabLine => ({
  customerName: "Customer name",
  changesAfterSending: null,
  stationId: null,
  movable: false,
  productId: null,
  quantity: "1.000",
  unitPrecision: 0,
  unitPriceGross: "0.00",
  servedAt: null,
  courseId: null,
  sentAt: "2026-11-19T12:00:00Z",
  firedAt: null,
  state: null,
  groupId: null,
  note: null,
  listId: null,
  menuItemId: null,
  parentProductId: null,
  ...over,
});

function holdPrice() {
  let release!: () => void;
  const reply = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { reply, release };
}

it("shows the box's price for an unsent set menu on the menu's Order button", async () => {
  const { reply: repriced, release: releasePrice } = holdPrice();
  const getDraftPreview = vi.fn(async () => {
    const [dish, beer] = screen.draftStore!.lines;
    const draftId = screen.billEdit!.draftId;
    const draftRevision = screen.routingRevision;
    if (beer !== undefined) await repriced;
    return {
      billId: "wo-4",
      billRevision: 1,
      draftId,
      draftRevision,
      exact: true,
      total: beer === undefined ? "16.00" : "21.00",
      discounts: [],
      copies: [
        { setMenuId: daily.menuId, versionId: "lunch", name: daily.name, terms: daily.terms },
      ],
      menus: [
        { key: "projected-menu", setMenuId: daily.menuId, menuVersionId: "lunch", charge: "14.00" },
      ],
      lines: [
        {
          draftLineId: dish!.draftLineId,
          portion: 0,
          quantity: "1.000",
          charge: "0.00",
          setMenu: { key: "projected-menu", place: 1 },
          extras: [{ productId: "sauce", quantity: "1.000", charge: "2.00" }],
        },
        ...(beer === undefined
          ? []
          : [
              {
                draftLineId: beer.draftLineId,
                portion: 0,
                quantity: "1.000",
                charge: "5.00",
                setMenu: null,
                extras: [],
              },
            ]),
      ],
    };
  });
  const { screen } = await tableWithSetMenus({
    getDraftPreview,
    getPartyBills: vi.fn(async () => [partyBillOf("v1", "wo-4")]),
    getTabLines: vi.fn().mockResolvedValue({ lines: [], revision: 1 }),
  });
  expect(getDraftPreview).not.toHaveBeenCalled();
  const offer = daily.offers[1]!;
  screen.draftStore!.addProduct(
    setMenuProduct({ offer, setMenuId: daily.menuId, versionId: "lunch" }),
    "1",
    {
      setMenu: { id: daily.menuId },
      extras: [{ listId: "extras", productId: "sauce", name: "Sauce", quantity: 1, price: "2.00" }],
    },
  );
  const order = page.elementLocator(screen);
  await expect.element(order.getByText("+€2.00", { exact: true }), { timeout: 2000 }).toBeVisible();
  await vi.waitFor(() => expect(screen.unsentAdds()).toBe("16.00"));
  expect(screen.shadowRoot!.querySelector("[data-set-menu-discount-picker]")).toBeNull();

  const beer = screen.products.find(({ menuItemId }) => menuItemId === "offer-beer")!;
  screen.draftStore!.addProduct(beer, "1");
  try {
    await vi.waitFor(() => expect(getDraftPreview).toHaveBeenCalledTimes(2));
    expect(screen.unsentAdds()).toBeUndefined();
  } finally {
    releasePrice();
  }
  await vi.waitFor(() => expect(screen.unsentAdds()).toBe("21.00"));

  await showView(screen, "menu", { scripted: true });
  const foot = screen.shadowRoot!.querySelector("[data-menu-foot]")!;
  expect(foot.textContent!.replace(/\s+/g, " ").trim()).toBe("Order 2 new · +€21.00");
});

async function orderWithQuotedSetMenu(
  beforeReprice: () => Promise<void>,
  overrides: Record<string, unknown> = {},
  beforeOrder: (el: TillApp) => Promise<void> = async () => {},
  adds = "14.00",
) {
  const getDraftPreview = vi.fn(async (): Promise<DraftPreview> => {
    const lines = screen.draftStore!.lines;
    const revision = screen.routingRevision;
    const draftId = screen.billEdit!.draftId!;
    const [dish, ...rest] = lines;
    if (rest.length > 0) await beforeReprice();
    return {
      billId: "wo-4",
      billRevision: 1,
      draftId,
      draftRevision: revision,
      exact: true,
      total: (14 + 5 * rest.length).toFixed(2),
      discounts: [],
      copies: [
        { setMenuId: daily.menuId, versionId: "lunch", name: daily.name, terms: daily.terms },
      ],
      menus: [
        {
          key: "projected-menu",
          setMenuId: daily.menuId,
          menuVersionId: "lunch",
          charge: "14.00",
        },
      ],
      lines: [
        {
          draftLineId: dish!.draftLineId!,
          portion: 0,
          quantity: "1.000",
          charge: "0.00",
          setMenu: { key: "projected-menu", place: 1 },
          extras: [],
        },
        ...rest.map((line) => ({
          draftLineId: line.draftLineId!,
          portion: 0,
          quantity: "1.000",
          charge: "5.00",
          setMenu: null,
          extras: [],
        })),
      ],
    };
  });
  const { el, screen } = await tableWithSetMenus({
    getDraftPreview,
    getPartyBills: vi.fn(async () => [partyBillOf("v1", "wo-4")]),
    getTabLines: vi.fn().mockResolvedValue({ lines: [], revision: 1 }),
    ...overrides,
  });
  await beforeOrder(el);
  screen.draftStore!.addProduct(
    setMenuProduct({ offer: daily.offers[1]!, setMenuId: daily.menuId, versionId: "lunch" }),
    "1",
    { setMenu: { id: daily.menuId } },
  );
  await vi.waitFor(() => expect(screen.unsentAdds()).toBe(adds), { timeout: 2000 });

  return { el, screen, getDraftPreview };
}

it.each([
  [414, 896, false],
  [1280, 800, true],
])(
  "at %i × %i keeps the order's first row in place, while the box prices a dish just added",
  async (width, height, wide) => {
    const oldWidth = innerWidth;
    const oldHeight = innerHeight;
    await page.viewport(width, height);
    const { reply: repriced, release: releasePrice } = holdPrice();
    try {
      const { el, screen, getDraftPreview } = await orderWithQuotedSetMenu(() => repriced);
      await vi.waitFor(() => {
        expect(screen.shadowRoot!.querySelector(".ordering.side-by-side") !== null).toBe(wide);
      });
      await flush(el);
      await resized(screen);
      const firstRow = () =>
        screen
          .shadowRoot!.querySelector("[data-draft-section] till-basket")!
          .shadowRoot!.querySelector("[data-draft-row]")!
          .getBoundingClientRect().top;
      const top = firstRow();
      expect(top).toBeGreaterThan(0);
      const beer = screen.products.find(({ menuItemId }) => menuItemId === "offer-beer")!;
      screen.draftStore!.addProduct(beer, "1");
      await vi.waitFor(() => expect(getDraftPreview).toHaveBeenCalledTimes(2), { timeout: 2000 });
      await flush(el);
      await resized(screen);
      expect(firstRow()).toBeCloseTo(top, 0);
    } finally {
      releasePrice();
      await page.viewport(oldWidth, oldHeight);
    }
  },
);

it(
  "keeps the new dish visible and withholds its price after both price requests fail",
  { timeout: 10000 },
  async () => {
    const { screen, getDraftPreview } = await orderWithQuotedSetMenu(async () => {
      throw new Error("price request refused");
    });
    const order = page.elementLocator(screen);
    const beer = screen.products.find(({ menuItemId }) => menuItemId === "offer-beer")!;
    screen.draftStore!.addProduct(beer, "1");

    await vi.waitFor(() => expect(getDraftPreview).toHaveBeenCalledTimes(3), { timeout: 6000 });
    expect(screen.unsentAdds()).toBeUndefined();
    const courses = order.getByRole("region", { name: "New order", exact: true });
    await expect.element(courses.getByText("Beer", { exact: true })).toBeVisible();
  },
);

it("Take off opened before a round counts it in what is left to pay, and leaves that out while the box prices it", async () => {
  const { reply: repriced, release: releasePrice } = holdPrice();
  const owed = { total: "6.00", outstanding: "6.00" };
  const acme = { saleId: "f3", left: "10.00", payer: "Acme SL", bookingDate: "2026-12-14" };
  const balance = { ...balanceOf(owed), revision: 1, bookingPaymentsWaiting: [acme] };
  const lines = [tabRow({ id: "l1", lineNo: 1, unitPriceGross: "6.00" })];
  const left = (el: TillApp) => inDialog(el, "[data-take-off-facts] div + div dd")?.textContent;
  const { el, screen } = await orderWithQuotedSetMenu(
    () => repriced,
    {
      getPartyBills: vi.fn(async () => [partyBillOf("v1", "wo-4", 1, owed)]),
      getTabLines: vi.fn().mockResolvedValue({ lines, revision: 1 }),
      getBillBalance: vi.fn().mockResolvedValue(balance),
    },
    async (opened) => {
      await openDialog(opened, "rest");
      await vi.waitFor(() => inDialog(opened, "[data-booking-payment]")!.click());
      await vi.waitFor(() => expect(left(opened)).toBe(money("0.00")));
    },
    "8.00",
  );
  await vi.waitFor(() => expect(left(el)).toBe(money("8.00")));
  await vi.waitFor(() => expect(dialog(el)!.refusal).not.toBeNull());
  const refused = dialog(el)!.refusal;

  const beer = screen.products.find(({ menuItemId }) => menuItemId === "offer-beer")!;
  screen.draftStore!.addProduct(beer, "1");
  try {
    await vi.waitFor(() => expect(left(el)).toBeUndefined());
    // Pay's own late answer to the new round redraws the page; after it only the price is to come.
    await vi.waitFor(() => expect(dialog(el)!.refusal).not.toBe(refused));
    await flush(el);
  } finally {
    releasePrice();
  }
  await vi.waitFor(() => expect(left(el)).toBe(money("13.00")));
});

it("shows a set-menu dish just added whole above the dock at 844 × 390, with no scrolling", async () => {
  const oldWidth = innerWidth;
  const oldHeight = innerHeight;
  await page.viewport(844, 390);
  const font = await loadPhoneFont();
  try {
    const { el, screen } = await tableWithSetMenus(
      {
        getTill: vi.fn(async () => tillOf("pos")),
        getPartyBills: vi.fn(async () => [partyBillOf("v1", "wo-4")]),
        getTabLines: vi.fn().mockResolvedValue({ lines: [], revision: 1 }),
      },
      true,
    );
    // The page laid out as index.html lays it out.
    Object.assign(el.parentElement!.style, {
      position: "fixed",
      inset: "0",
      padding: "24px",
      boxSizing: "border-box",
    });
    el.parentElement!.style.setProperty("--wt-page-padding", "24px");
    Object.assign(el.style, { display: "block", height: "100%" });
    el.style.setProperty("--wt-font-family", PHONE_FONT);
    await showView(screen, "order", { ifShown: true, scripted: true });
    const scroller = screen.assignedSlot!.parentElement!;
    await resized(screen);
    scroller.scrollTop = 0;
    await resized(screen);
    // A tap adds from a task of its own; continuing from `resized`'s frame callback instead would
    // add inside a frame, letting that frame measure the dock before the reveal.
    await flush(el);

    screen.draftStore!.addProduct(
      setMenuProduct({ offer: daily.offers[1]!, setMenuId: daily.menuId, versionId: "lunch" }),
      "1",
      { setMenu: { id: daily.menuId } },
    );
    await flush(el);
    await resized(screen);
    await scrollSettled(scroller);

    const root = screen.shadowRoot!;
    expect(screen.draftStore!.lines[0]!.setMenuId).toBe(daily.menuId);
    const row = root
      .querySelector("[data-draft-section] till-basket")!
      .shadowRoot!.querySelector<HTMLElement>("[data-draft-row]")!;
    expect(row.checkVisibility()).toBe(true);
    const dock = root.querySelector<HTMLElement>("[data-order-dock]")!;
    // Side by side at rest, the dock holds no selection foot.
    expect(screen.wide).toBe(true);
    expect(dock.querySelector("[data-selection-foot]")).toBeNull();
    const { top, bottom } = row.getBoundingClientRect();
    expect(bottom).toBeLessThanOrEqual(dock.getBoundingClientRect().top + 0.5);
    expect(top).toBeGreaterThanOrEqual(scroller.getBoundingClientRect().top - 0.5);
  } finally {
    document.fonts.delete(font);
    await page.viewport(oldWidth, oldHeight);
  }
});

it('marks a set-menu dish whose station has stopped "Kitchen closed" in the New order', async () => {
  const at = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();
  const sirloin = daily.offers[1]!;
  const { el, screen } = await tableWithSetMenus({
    lastOrders: vi.fn(async () => ({
      stations: [{ id: "st-kitchen", name: "Kitchen" }],
      menus: [{ menuId: "menu-lunch", periodName: "Lunch", ended: false, until: null }],
      dishes: [
        {
          menuId: "menu-lunch",
          menuItemId: sirloin.id,
          menuVersionId: "lunch",
          stopsAt: at(-1),
          stationId: "st-kitchen",
          ownStop: true,
          noPreparation: false,
        },
      ],
      now: at(0),
      timeZone: "Europe/Madrid",
    })),
  });

  screen.draftStore!.addProduct(
    setMenuProduct({ offer: sirloin, setMenuId: daily.menuId, versionId: "lunch" }),
    "1",
    { setMenu: { id: daily.menuId } },
  );
  await flush(el);

  const marks = screen
    .shadowRoot!.querySelector("[data-draft-section] till-basket")!
    .shadowRoot!.querySelectorAll<HTMLElement>("[data-period-ended]");
  expect([...marks].map((mark) => mark.textContent!.replace(/\s+/g, " ").trim())).toEqual([
    "⚠ Kitchen closed",
  ]);
});

/** The box's price for the owner's case: a sent €8 starter and a new €12 main make a €14 set menu. */
function starterMenuQuote(screen: TillTableOrderScreen): DraftPreview {
  const [main] = screen.draftStore!.lines;
  return {
    billId: "wo-4",
    billRevision: 1,
    draftId: screen.billEdit!.draftId,
    draftRevision: screen.routingRevision,
    exact: true,
    total: "14.00",
    discounts: [],
    copies: [{ setMenuId: daily.menuId, versionId: "lunch", name: daily.name, terms: daily.terms }],
    menus: [
      { key: "projected-menu", setMenuId: daily.menuId, menuVersionId: "lunch", charge: "14.00" },
    ],
    lines: [
      {
        lineId: "bravas",
        quantity: "1.000",
        charge: "0.00",
        setMenu: { key: "projected-menu", place: 0 },
        extras: [],
      },
      {
        draftLineId: main!.draftLineId!,
        portion: 0,
        quantity: "1.000",
        charge: "0.00",
        setMenu: { key: "projected-menu", place: 1 },
        extras: [],
      },
    ],
  };
}

async function tableWithSentStarter(getDraftPreview: () => Promise<DraftPreview>) {
  const { el, screen } = await tableWithSetMenus({
    getDraftPreview,
    getPartyBills: vi.fn(async () => [partyBillOf("v1", "wo-4", 1, { outstanding: "8.00" })]),
    getTabLines: vi.fn().mockResolvedValue({
      lines: [tabRow({ id: "bravas", lineNo: 1, name: "Bravas", unitPriceGross: "8.00" })],
      revision: 1,
    }),
  });
  await vi.waitFor(() => expect(screen.lines).toHaveLength(1));
  const main = screen.products.find(({ menuItemId }) => menuItemId === "offer-beer")!;
  screen.draftStore!.addProduct({ ...main, unitPrice: "12.00" }, "1");
  return { el, screen };
}

const footText = (screen: TillTableOrderScreen) =>
  screen.shadowRoot!.querySelector("[data-menu-foot]")!.textContent!.replace(/\s+/g, " ").trim();

const payAmount = (screen: TillTableOrderScreen) =>
  screen
    .shadowRoot!.querySelector('[data-order-foot-bar] [data-foot="pay"] .foot-amount')
    ?.textContent?.trim();

it("shows on the menu's Order button what a new set menu taking in a sent dish adds to the total", async () => {
  const getDraftPreview = vi.fn(async () => starterMenuQuote(screen));
  const { screen } = await tableWithSentStarter(getDraftPreview);
  await vi.waitFor(() => expect(payAmount(screen)).toBe("€14.00"), { timeout: 2000 });

  await showView(screen, "menu", { scripted: true });
  expect(footText(screen)).toBe("Order 1 new · +€6.00");
});

it("shows only the count on the menu's Order button until the box has priced the new order", async () => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const getDraftPreview = vi.fn(async () => {
    await held;
    return starterMenuQuote(screen);
  });
  const { el, screen } = await tableWithSentStarter(getDraftPreview);
  await vi.waitFor(() => expect(getDraftPreview).toHaveBeenCalled(), { timeout: 2000 });
  await showView(screen, "menu", { scripted: true });
  await flush(el);
  expect(footText(screen)).toBe("Order 1 new");

  release();
  await vi.waitFor(() => expect(footText(screen)).toBe("Order 1 new · +€6.00"), {
    timeout: 2000,
  });
});

it("starts Pay from the set-menu bill's figure on a bill with set menus sent and another unsent", async () => {
  const getDraftPreview = vi.fn(async () => {
    const [dish] = screen.draftStore!.lines;
    const menu = { setMenuId: daily.menuId, menuVersionId: "lunch", charge: "14.00" };
    return {
      billId: "wo-4",
      billRevision: 1,
      draftId: screen.billEdit!.draftId,
      draftRevision: screen.routingRevision,
      exact: true,
      total: "61.00",
      discounts: [],
      copies: [
        { setMenuId: daily.menuId, versionId: "lunch", name: daily.name, terms: daily.terms },
      ],
      menus: [
        ...["daily-1", "daily-2"].map((key) => ({ key, ...menu })),
        { key: "projected-menu", ...menu },
      ],
      lines: [
        {
          lineId: "sent-sirloin",
          charge: "0.00",
          setMenu: { key: "daily-2", place: 1 },
          extras: [],
        },
        {
          draftLineId: dish!.draftLineId,
          portion: 0,
          quantity: "1.000",
          charge: "0.00",
          setMenu: { key: "projected-menu", place: 1 },
          extras: [],
        },
      ],
    };
  });
  const { screen } = await tableWithSetMenus({
    getDraftPreview,
    getPartyBills: vi.fn(async () => [
      partyBillOf("v1", "wo-4", 1, {
        outstanding: "47.00",
        setMenus: bill,
        setMenuCopies: [daily, special],
      }),
    ]),
    getTabLines: vi.fn().mockResolvedValue({
      lines: [tabRow({ id: "sent-sirloin", lineNo: 4, name: "Sirloin" })],
      revision: 1,
    }),
  });
  await vi.waitFor(() => expect(payAmount(screen)).toBe("€47.00"), { timeout: 2000 });
  screen.draftStore!.addProduct(
    setMenuProduct({ offer: daily.offers[1]!, setMenuId: daily.menuId, versionId: "lunch" }),
    "1",
    { setMenu: { id: daily.menuId } },
  );
  await vi.waitFor(() => expect(getDraftPreview).toHaveBeenCalledOnce(), { timeout: 2000 });
  await vi.waitFor(() => expect(payAmount(screen)).toBe("€61.00"), { timeout: 2000 });
  const picker = screen.shadowRoot!.querySelector("[data-set-menu-discount-picker]")!;
  const choices = [...picker.querySelectorAll<WtMenuRow>("[data-discount-menu-key] wt-menu-row")];
  expect(choices.map(({ label }) => label)).toEqual(["Daily menu 1", "Daily menu 2"]);
  const firstMenu = picker.querySelector<WtMenuRow>(
    '[data-discount-menu-key="daily-1"] wt-menu-row',
  );
  const secondMenu = picker.querySelector<WtMenuRow>(
    '[data-discount-menu-key="daily-2"] wt-menu-row',
  );
  expect(firstMenu?.description).toBe("Sirloin");
  expect(secondMenu?.description).toBe("");
});

it("shows Pay without an amount from adding a set-menu dish until the box's price for it arrives", async () => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const getDraftPreview = vi.fn(async () => {
    await held;
    const [dish] = screen.draftStore!.lines;
    return {
      billId: "wo-4",
      billRevision: 1,
      draftId: screen.billEdit!.draftId,
      draftRevision: screen.routingRevision,
      exact: true,
      total: "61.00",
      discounts: [],
      copies: [
        { setMenuId: daily.menuId, versionId: "lunch", name: daily.name, terms: daily.terms },
      ],
      menus: [
        { key: "projected-menu", setMenuId: daily.menuId, menuVersionId: "lunch", charge: "14.00" },
      ],
      lines: [
        {
          draftLineId: dish!.draftLineId,
          portion: 0,
          quantity: "1.000",
          charge: "0.00",
          setMenu: { key: "projected-menu", place: 1 },
          extras: [],
        },
      ],
    };
  });
  const { screen } = await tableWithSetMenus({
    getDraftPreview,
    getPartyBills: vi.fn(async () => [
      partyBillOf("v1", "wo-4", 1, {
        outstanding: "47.00",
        setMenus: bill,
        setMenuCopies: [daily, special],
      }),
    ]),
    getTabLines: vi.fn().mockResolvedValue({ lines: [], revision: 1 }),
  });
  await vi.waitFor(() => expect(payAmount(screen)).toBe("€47.00"), { timeout: 2000 });

  screen.draftStore!.addProduct(
    setMenuProduct({ offer: daily.offers[1]!, setMenuId: daily.menuId, versionId: "lunch" }),
    "1",
    { setMenu: { id: daily.menuId } },
  );
  await screen.updateComplete;
  // While the draft is being saved, before the box is asked.
  expect(getDraftPreview).not.toHaveBeenCalled();
  expect(payAmount(screen)).toBeUndefined();
  await vi.waitFor(() => expect(getDraftPreview).toHaveBeenCalledOnce(), { timeout: 2000 });
  await screen.updateComplete;
  expect(payAmount(screen)).toBeUndefined();

  release();
  await vi.waitFor(() => expect(payAmount(screen)).toBe("€61.00"), { timeout: 2000 });
});

it("shows Pay without an amount while a set-menu dish's save is refused, then the box's price once a save goes through", async () => {
  const getDraftPreview = vi.fn(async () => {
    const [dish, beer] = screen.draftStore!.lines;
    return {
      billId: "wo-4",
      billRevision: 1,
      draftId: screen.billEdit!.draftId,
      draftRevision: screen.routingRevision,
      exact: true,
      total: beer === undefined ? "61.00" : "66.00",
      discounts: [],
      copies: [
        { setMenuId: daily.menuId, versionId: "lunch", name: daily.name, terms: daily.terms },
      ],
      menus: [
        { key: "projected-menu", setMenuId: daily.menuId, menuVersionId: "lunch", charge: "14.00" },
      ],
      lines: [
        {
          draftLineId: dish!.draftLineId,
          portion: 0,
          quantity: "1.000",
          charge: "0.00",
          setMenu: { key: "projected-menu", place: 1 },
          extras: [],
        },
        ...(beer === undefined
          ? []
          : [
              {
                draftLineId: beer.draftLineId,
                portion: 0,
                quantity: "1.000",
                charge: "5.00",
                setMenu: null,
                extras: [],
              },
            ]),
      ],
    };
  });
  const { el, screen } = await tableWithSetMenus({
    getDraftPreview,
    getPartyBills: vi.fn(async () => [
      partyBillOf("v1", "wo-4", 1, {
        outstanding: "47.00",
        setMenus: bill,
        setMenuCopies: [daily, special],
      }),
    ]),
    getTabLines: vi.fn().mockResolvedValue({ lines: [], revision: 1 }),
  });
  await vi.waitFor(() => expect(payAmount(screen)).toBe("€47.00"), { timeout: 2000 });
  const saveDraft = fixtureApi.saveDraft!;
  saveDraft.mockRejectedValueOnce({ code: "tab.portions_too_many", status: 400 });
  const saves = saveDraft.mock.calls.length;

  screen.draftStore!.addProduct(
    setMenuProduct({ offer: daily.offers[1]!, setMenuId: daily.menuId, versionId: "lunch" }),
    "1",
    { setMenu: { id: daily.menuId } },
  );
  await vi.waitFor(() => expect(saveDraft).toHaveBeenCalledTimes(saves + 1), { timeout: 2000 });
  await expect(saveDraft.mock.results[saves]!.value).rejects.toEqual(
    expect.objectContaining({ code: "tab.portions_too_many" }),
  );
  await flush(el);
  expect(screen.draftStore!.lines).toHaveLength(1);
  expect(getDraftPreview).not.toHaveBeenCalled();
  expect(payAmount(screen)).toBeUndefined();

  const beer = screen.products.find(({ menuItemId }) => menuItemId === "offer-beer")!;
  screen.draftStore!.addProduct(beer, "1");
  await vi.waitFor(() => expect(payAmount(screen)).toBe("€66.00"), { timeout: 2000 });
  expect(saveDraft).toHaveBeenCalledTimes(saves + 2);
});

it("withholds the amount on Pay when a stale quote finishes and the new quote is refused", async () => {
  let finishFirst!: (quote: DraftPreview) => void;
  const first = new Promise<DraftPreview>((resolve) => {
    finishFirst = resolve;
  });
  const getDraftPreview = vi
    .fn()
    .mockReturnValueOnce(first)
    .mockRejectedValueOnce({ code: "server.internal" });
  const { el, screen } = await tableWithSetMenus({
    getDraftPreview,
    getPartyBills: vi.fn(async () => [
      partyBillOf("v1", "wo-4", 1, {
        outstanding: "47.00",
        setMenus: bill,
        setMenuCopies: [daily, special],
      }),
    ]),
    getTabLines: vi.fn().mockResolvedValue({ lines: [], revision: 1 }),
  });
  const beer = screen.products.find(({ menuItemId }) => menuItemId === "offer-beer")!;
  screen.draftStore!.addProduct(beer, "1");
  await vi.waitFor(() => expect(getDraftPreview).toHaveBeenCalledOnce(), { timeout: 2000 });
  const draftId = screen.billEdit!.draftId;
  const draftRevision = screen.routingRevision;

  screen.draftStore!.setLineQuantity(0, "2");
  await vi.waitFor(() => expect(screen.routingRevision).toBe((draftRevision ?? 0) + 1), {
    timeout: 2000,
  });
  expect(getDraftPreview).toHaveBeenCalledOnce();
  finishFirst({
    billId: "wo-4",
    billRevision: 1,
    draftId,
    draftRevision,
    total: "99.00",
    discounts: [],
    exact: true,
    copies: [],
    menus: [],
    lines: [],
  });
  await vi.waitFor(() => expect(getDraftPreview).toHaveBeenCalledTimes(2));
  await flush(el);

  expect(payAmount(screen)).toBeUndefined();
  const order = page.elementLocator(screen);
  await expect
    .element(
      order
        .getByRole("region", { name: "New order", exact: true })
        .getByText("Beer", { exact: true }),
    )
    .toBeVisible();
});

it("gives Items the covered dishes with their set menu names", async () => {
  const lines = [
    tabRow({ id: "daily-1", lineNo: 1, name: "Daily menu", unitPriceGross: "14.00" }),
    tabRow({ id: "daily-2", lineNo: 2, name: "Daily menu", unitPriceGross: "14.00" }),
    tabRow({ id: "special-1", lineNo: 3, name: "Special menu", unitPriceGross: "19.00" }),
    tabRow({
      id: "sent-sirloin",
      lineNo: 4,
      productId: "product-sirloin",
      name: "Sirloin",
      unitPriceGross: "5.00",
    }),
    tabRow({ id: "sent-soup", lineNo: 5, productId: "product-soup", name: "Soup" }),
  ];
  const withSoup = {
    ...bill,
    dishes: [
      ...bill.dishes,
      { ...bill.dishes[0]!, lineId: "sent-soup", productId: "product-soup", priceCents: 0 },
    ],
  };
  const { screen } = await tableWithSetMenus({
    getTabLines: vi.fn().mockResolvedValue({ lines, revision: 6 }),
    getPartyBills: vi.fn(async () => [
      {
        ...partyBillOf("v1", "wo-4", 1, { outstanding: "52.00" }),
        setMenus: withSoup,
        setMenuCopies: [daily, special],
      },
    ]),
  });
  await vi.waitFor(() => expect(screen.lines).toHaveLength(5));
  const paid = vi.fn();
  screen.addEventListener("bill-pay", (event) => paid((event as CustomEvent).detail));

  await userEvent.click(screen.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!);

  expect(paid.mock.calls[0]![0].lines).toMatchObject([
    { lineNo: 4, total: "5.00" },
    { lineNo: 5, total: "0.00", setMenu: { name: "Daily menu" } },
  ]);
});

it("the till's own figure after a comped set menu equals the server's balance", async () => {
  const twoDaily = { ...bill, setMenus: bill.setMenus.slice(0, 2) };
  const lines = [
    tabRow({
      id: "daily-1",
      lineNo: 1,
      name: "Daily menu",
      unitPriceGross: "0.00",
      listUnitPriceGross: "14.00",
    }),
    tabRow({ id: "daily-2", lineNo: 2, name: "Daily menu", unitPriceGross: "14.00" }),
    tabRow({
      id: "sent-sirloin",
      lineNo: 3,
      productId: "product-sirloin",
      name: "Sirloin",
      unitPriceGross: "5.00",
    }),
  ];
  const { el, screen } = await tableWithSetMenus({
    getTabLines: vi.fn().mockResolvedValue({ lines, revision: 6 }),
    getPartyBills: vi.fn(async () => [
      {
        ...partyBillOf("v1", "wo-4", 1, { outstanding: "19.00", revision: 6 }),
        setMenus: twoDaily,
        setMenuCopies: [daily],
      },
    ]),
  });
  await vi.waitFor(() => expect(screen.lines).toHaveLength(3));
  const sirloin = setMenuProduct({
    offer: daily.offers[1]!,
    setMenuId: daily.menuId,
    versionId: "lunch",
  });
  screen.draftStore!.addProduct(sirloin, "1", { setMenu: { id: daily.menuId } });
  await flush(el);

  // The draft Sirloin takes Daily 2's open main at +5.00; the bill's balance is 19.00. This test
  // gives the box no price to answer with, so Pay shows none and holds its room with the till's own
  // figure, the one it shows where there is no box to ask.
  await vi.waitFor(() => {
    const held = screen.shadowRoot!.querySelector<HTMLElement>(
      "[data-pay-sheet] .foot-amount-held",
    )!;
    expect(held.textContent).toContain("24.00");
    expect(held.checkVisibility({ visibilityProperty: true })).toBe(false);
  });
  expect(screen.shadowRoot!.querySelector("[data-pay-sheet] .foot-amount")).toBeNull();
});

const soupBill = {
  ...bill,
  dishes: [
    ...bill.dishes,
    { ...bill.dishes[0]!, lineId: "sent-soup", productId: "product-soup", priceCents: 0 },
  ],
};

const soupLines = [
  tabRow({ id: "daily-1", lineNo: 1, name: "Daily menu", unitPriceGross: "14.00" }),
  tabRow({ id: "daily-2", lineNo: 2, name: "Daily menu", unitPriceGross: "14.00" }),
  tabRow({ id: "special-1", lineNo: 3, name: "Special menu", unitPriceGross: "19.00" }),
  tabRow({ id: "sent-soup", lineNo: 4, productId: "product-soup", name: "Soup" }),
];

const soupPartyBill = (setMenus: typeof bill) => ({
  ...partyBillOf("v1", "wo-4", 1, { outstanding: "47.00" }),
  setMenus,
  setMenuCopies: [daily, special],
});

const payDialogLines = (el: TillApp) =>
  el
    .shadowRoot!.querySelector("till-bill-pay-dialog")
    ?.lines.map(({ lineNo, total }) => [lineNo, total]);

it("a refund's pay window leaves out a covered dish at 0.00", async () => {
  const stream = liveReadFixture();
  const getPartyBills = vi.fn(async () => [soupPartyBill(soupBill)]);
  const { el, screen } = await tableWithSetMenus({
    readLiveEvents: stream.read,
    getTabLines: vi.fn().mockResolvedValue({ lines: soupLines, revision: 6 }),
    getPartyBills,
  });
  stream.event("ready");
  await flush(el);
  await vi.waitFor(() => expect(screen.lines).toHaveLength(4));

  emitApp(screen, "refund-excess", { excess: "5.00" });

  await vi.waitFor(() =>
    expect(payDialogLines(el)).toEqual([
      [1, "14.00"],
      [2, "14.00"],
      [3, "19.00"],
    ]),
  );

  const reads = getPartyBills.mock.calls.length;
  stream.event("change", '[{"type":"working_orders"}]');
  await vi.waitFor(() => expect(getPartyBills.mock.calls.length).toBeGreaterThan(reads));
  await flush(el, 10);
  expect(payDialogLines(el)).toEqual([
    [1, "14.00"],
    [2, "14.00"],
    [3, "19.00"],
  ]);
});

it("an open pay window refreshes the Items menu name when only the bills read answers", async () => {
  const stream = liveReadFixture();
  const getTabLines = vi.fn().mockResolvedValue({ lines: soupLines, revision: 6 });
  const getPartyBills = vi.fn(async () => [soupPartyBill(bill)]);
  const { el, screen } = await tableWithSetMenus({
    readLiveEvents: stream.read,
    getTabLines,
    getPartyBills,
  });
  stream.event("ready");
  await flush(el);
  await vi.waitFor(() => expect(screen.lines).toHaveLength(4));
  await userEvent.click(screen.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!);
  await vi.waitFor(() => expect(payDialogLines(el)).toContainEqual([4, "0.00"]));

  const reads = getPartyBills.mock.calls.length;
  getPartyBills.mockImplementation(async () => [soupPartyBill(soupBill)]);
  getTabLines.mockRejectedValue(new TypeError("Failed to fetch"));
  stream.event("change", '[{"type":"working_orders"}]');
  await flush(el, 10);

  await vi.waitFor(() => expect(getPartyBills.mock.calls.length).toBeGreaterThan(reads));
  await vi.waitFor(() =>
    expect(screen.bills[0]!.setMenus!.dishes.map(({ lineId }) => lineId)).toContain("sent-soup"),
  );
  await vi.waitFor(() => {
    expect(payDialogLines(el)).toEqual([[4, "0.00"]]);
    expect(el.shadowRoot!.querySelector("till-bill-pay-dialog")?.lines[0]?.setMenu?.name).toBe(
      "Daily menu",
    );
  });
});

/** Opens the Discount sheet from the second Daily menu's Discount… on a bill of two at 14.00. */
async function openSetMenuDiscount(
  bill_: Partial<ReturnType<typeof partyBillOf>> = {},
  reasonActions = ["comp", "discount_percent"],
  overrides: Record<string, unknown> = {},
) {
  const lines = [
    tabRow({ id: "daily-1", lineNo: 1, name: "Daily menu", unitPriceGross: "14.00" }),
    tabRow({ id: "daily-2", lineNo: 2, name: "Daily menu", unitPriceGross: "14.00" }),
  ];
  const { el, screen } = await tableWithSetMenus({
    getTabLines: vi.fn().mockResolvedValue({ lines, revision: 6 }),
    getPartyBills: vi.fn(async () => [
      {
        ...partyBillOf("v1", "wo-4", 1, { outstanding: "28.00", revision: 6, ...bill_ }),
        setMenus: { ...bill, setMenus: bill.setMenus.slice(0, 2), dishes: [] },
        setMenuCopies: [daily],
      },
    ]),
    listAdjustmentReasons: vi.fn().mockResolvedValue([
      {
        id: "r-1",
        name: "Regular",
        kind: "comp",
        actions: reasonActions,
        noteRequired: false,
        maxPercentBp: null,
        maxAmount: null,
      },
    ]),
    ...overrides,
  });
  await vi.waitFor(() => expect(screen.lines).toHaveLength(2));
  const order = page.elementLocator(screen);
  const opener = screen.shadowRoot!.querySelector("wt-row-actions[data-table-menu]")!;
  await userEvent.click(order.getByRole("button", { name: "Bill actions", exact: true }));
  await userEvent.click(order.getByRole("button", { name: "Discount a set menu…", exact: true }));
  await expect.element(order.getByRole("button", { name: /Daily menu 2/ })).toBeVisible();
  expect(
    order.getByRole("dialog", { name: "Discount a set menu", exact: true }).elements(),
  ).toHaveLength(1);
  const heading = order.getByRole("heading", { name: "Discount a set menu", exact: true });
  await expect.element(heading).toBeVisible();
  await userEvent.click(order.getByRole("button", { name: /Daily menu 2/ }));
  await flush(el);
  const sheet = () => el.shadowRoot!.querySelector("till-discount-sheet");
  await expect.poll(sheet).not.toBeNull();
  return { el, screen, opener, sheet };
}

it("lists each saved menu’s dishes in menu place order in the discount picker", async () => {
  const sirloin = bill.dishes[0]!;
  const { screen } = await tableWithSetMenus({
    getTabLines: vi.fn().mockResolvedValue({
      lines: [
        tabRow({ id: "daily-1", lineNo: 1, name: "Daily menu", unitPriceGross: "14.00" }),
        tabRow({ id: "daily-2", lineNo: 2, name: "Daily menu", unitPriceGross: "14.00" }),
        tabRow({ id: "sent-sirloin", lineNo: 3, name: "Sirloin" }),
        tabRow({ id: "sent-flan", lineNo: 4, name: "Flan" }),
        tabRow({ id: "sent-soup", lineNo: 5, name: "Soup" }),
        tabRow({ id: "cancelled-starter", lineNo: 6, name: "Salad", cancelledQuantity: "1" }),
      ],
      revision: 1,
    }),
    getPartyBills: vi.fn(async () => [
      partyBillOf("v1", "wo-4", 1, {
        outstanding: "28.00",
        setMenuCopies: [daily],
        setMenus: {
          ...bill,
          setMenus: bill.setMenus.slice(0, 2),
          dishes: [
            sirloin,
            { ...sirloin, lineId: "cancelled-starter", place: 0 },
            { ...sirloin, lineId: "sent-flan", setMenuLineId: "daily-2", place: 1 },
            { ...sirloin, lineId: "sent-soup", setMenuLineId: "daily-2", place: 0 },
          ],
        },
      }),
    ]),
  });
  const order = page.elementLocator(screen);
  await userEvent.click(order.getByRole("button", { name: "Bill actions", exact: true }));
  await userEvent.click(order.getByRole("button", { name: "Discount a set menu…", exact: true }));
  await expect.element(order.getByRole("button", { name: /Daily menu 2/ })).toBeVisible();
  expect(
    order.getByRole("button", { name: /Daily menu 1 Sirloin €14\.00/ }).elements(),
  ).toHaveLength(1);
  expect(
    order.getByRole("button", { name: /Daily menu 2 Soup · Flan €14\.00/ }).elements(),
  ).toHaveLength(1);
});

it("goes back to the bill menu from the set-menu discount picker", async () => {
  const { screen } = await tableWithSetMenus({
    getTabLines: vi.fn().mockResolvedValue({
      lines: [tabRow({ id: "daily-1", lineNo: 1, name: "Daily menu", unitPriceGross: "14.00" })],
      revision: 1,
    }),
  });
  const order = page.elementLocator(screen);
  await userEvent.click(order.getByRole("button", { name: "Bill actions", exact: true }));
  const action = order.getByRole("button", { name: "Discount a set menu…", exact: true });
  await userEvent.click(action);
  const back = order.getByRole("button", { name: "Back", exact: true });
  await expect.element(back, { timeout: 2000 }).toBeVisible();
  await userEvent.click(back);
  const opener = screen.shadowRoot!.querySelector("[data-set-menu-discount-picker] [slot=opener]");
  await expect.poll(() => screen.shadowRoot!.activeElement).toBe(opener);
  expect(
    order.getByRole("dialog", { name: "Discount a set menu", exact: true }).elements(),
  ).toHaveLength(0);
});

it("opens the Discount sheet from the bill menu for the selected set menu and restores focus on Escape", async () => {
  const { screen, opener, sheet } = await openSetMenuDiscount();
  expect(sheet()!.target).toMatchObject({ lineId: "daily-2", total: "14.00", setMenu: true });
  expect(sheet()!.backLabel).toBe("");
  expect(sheet()!.anchor).toBeNull();
  await sheet()!.updateComplete;
  const step = sheet()!.shadowRoot!.querySelector("wt-step-sheet")!;
  await step.updateComplete;
  expect(step.shadowRoot!.querySelector("[part='back']")).toBeNull();
  await expect.poll(accessibleDialogs).toEqual(["DISCOUNT Daily menu 2"]);
  expect(sheet()!.style.getPropertyValue("--wt-row-actions-sheet-inline-inset").trim()).toBe(
    `${screen.orderSheetInsets.start}px ${screen.orderSheetInsets.end}px`,
  );

  await userEvent.keyboard("{Escape}");
  await expect.poll(sheet).toBeNull();
  await expect.poll(() => screen.shadowRoot!.activeElement).toBe(opener);
});

describe("a set menu's one-tap Free, weighed against what the table's bill has already taken", () => {
  const freeOnTheMenu = () =>
    vi.fn().mockResolvedValue({
      reduction: "14.00",
      nominalValue: "14.00",
      billTotal: { before: "28.00", after: "14.00" },
      needsApproval: null,
      lines: [],
    });
  const applies = () =>
    vi.fn().mockResolvedValue({
      adjustmentIds: ["a-1"],
      revision: 7,
      party: { id: "v1", revision: 2 },
    });
  const tapIn = async (el: TillApp, sheet: () => HTMLElement | null, selector: string) => {
    await expect.poll(() => sheet()?.shadowRoot!.querySelector(selector) ?? null).not.toBeNull();
    pastEarlyPress();
    await userEvent.click(sheet()!.shadowRoot!.querySelector<HTMLElement>(selector)!);
    await flush(el);
  };

  it("stops on How much when it takes the bill to what it has taken, and its button applies once", async () => {
    const previewAdjustment = freeOnTheMenu();
    const applyAdjustment = applies();
    const { el, sheet } = await openSetMenuDiscount(
      { total: "28.00", outstanding: "14.00", hasPayments: true },
      ["comp"],
      { previewAdjustment, applyAdjustment },
    );

    await tapIn(el, sheet, '[data-reason="r-1"]');
    await expect
      .poll(() => sheet()?.shadowRoot!.querySelector("[data-discount-confirm]") ?? null)
      .not.toBeNull();
    expect(previewAdjustment).toHaveBeenCalledOnce();
    expect(applyAdjustment).not.toHaveBeenCalled();
    expect(sheet()!.shadowRoot!.querySelector("[data-discount-fact]")!.textContent).toContain(
      "The bill goes from €28.00 to €14.00",
    );

    await tapIn(el, sheet, "[data-discount-confirm]");
    await expect.poll(() => applyAdjustment.mock.calls.length).toBe(1);
    expect(applyAdjustment).toHaveBeenCalledExactlyOnceWith(
      "wo-4",
      expect.objectContaining({ lineId: "daily-2", action: "comp", reasonId: "r-1" }),
      expect.anything(),
    );
  });

  it("applies at once on a bill that has taken nothing", async () => {
    const previewAdjustment = freeOnTheMenu();
    const applyAdjustment = applies();
    const { el, sheet } = await openSetMenuDiscount({}, ["comp"], {
      previewAdjustment,
      applyAdjustment,
    });

    await tapIn(el, sheet, '[data-reason="r-1"]');
    await expect.poll(() => applyAdjustment.mock.calls.length).toBe(1);
    expect(applyAdjustment).toHaveBeenCalledExactlyOnceWith(
      "wo-4",
      expect.objectContaining({ lineId: "daily-2", action: "comp", reasonId: "r-1" }),
      expect.anything(),
    );
    await expect.poll(sheet).toBeNull();
  });
});
