import { appRefusal, appText } from "../test/order-refusal.js";
import {
  spanishCoffeesWord,
  coffeeName,
  spanishStaysOnOrderAsSaved,
  spanishCannotChargeUntilRemoved,
  spanishHowDoYouWantIt,
  spanishRareForCustomer,
  spanishMediumForCustomer,
  spanishBirthdayPartyName,
  spanishTableNotOnTodaysPlan,
  spanishGuestName,
  spanishGuestOrderTitle,
  spanishGuestMovedOrderTitle,
  spanishCustomerLegalName,
  spanishCatalanTicketLabel,
  spanishSpanishTicketLabel,
} from "../test/i18n/till-app-text.js";
import { invoiceScreen } from "../test/invoice-screen.js";
import { balanceOf, closeBillPay } from "../test/bill-pay-app.js";
import { deviceZonesFor } from "../test/device-zones.js";
import type { TillFindBillScreen } from "./screens/till-find-bill-screen.js";
import { billRow } from "../test/find-bill-fixtures.js";
import { payFound, takeCash } from "../test/cash-pay.js";
import { page, userEvent } from "vitest/browser";
import { describe, expect, it, vi } from "vitest";
import { formatMoney, DEFAULT_HOME_ORDER } from "@waitron/shared";
import { cleanupWidgets, startCounterBasket } from "./widgets/test-helpers.js";
import { TillApp } from "./till-app.js";
import { TillApi as CollectApi } from "./api/client.js";
import {
  SUBMIT_RETRIES,
  SUBMIT_RETRY_PAUSE_MS,
  TABLE_REQUEST_LIMIT_MS,
} from "./state/draft-sync.js";
import { currentLocale, fill, setLocale, t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import type { TillCounterScreen } from "./screens/till-counter-screen.js";
import type { TillCounterWaiting } from "./widgets/counter-waiting.js";
import type { CapabilityFlag } from "./layout.js";
import type { TillApi } from "./api/client.js";
import type { CounterWaitingOrder, HeldOrder, HeldOrderSummary } from "./api/orders-api.js";
import type { FloorZone, TableState } from "./api/floor-api.js";
import type { TabLine } from "./api/kitchen-api.js";
import type { TillProduct, ZoneOffers } from "./api/menu-api.js";
import type { WorkingOrderStore } from "./state/working-order.js";
import {
  coffee,
  counter,
  counterBody,
  currentApi,
  defaultMenu,
  emit,
  fixtureOffers,
  flush,
  lock,
  mountApp,
  placedResult,
  saleResult,
  shell,
  tenderPay,
  till,
  toCounter,
} from "../test/till-app-fixture.js";
import {
  alertShown,
  recoveryLink,
  ham,
  heldSummary,
  parkedAtCounter,
  floorZone,
  freeTable,
  openTable,
  ticket,
  closeTicket,
  selectTab,
  openCounterLine,
  counterFloor,
  parkedList,
  openCounterFloor,
  openParkedMove,
  openFindBillFromMore,
  selectDebt,
  answerCounterMoveIfAsked,
  counterMovePreview,
  discardBasketChanges,
} from "../test/till-app-shared.js";

/** A dish only the terrace offers, and an order parked there holding one. */
const terraceSoup: TillProduct = {
  id: "terrace-soup",
  productId: "terrace-soup",
  menuItemId: "offer-terrace-soup",
  name: "Terrace soup",
  customerName: { en: "Terrace soup" },
  pricingUnit: "each",
  unitPrice: "8.50",
  category: "Starter",
  allergens: null,
  menuId: "cat-default",
  menuName: "Carta",
  diet: null,
  dietOverride: null,
  courseId: null,
};
const terraceOrder = (): HeldOrder =>
  ({
    kitchenNote: {
      scope: { workingOrderId: "wo-terrace" },
      note: null,
      revision: 0,
      ownerRevision: 0,
    },
    id: "wo-terrace",
    zoneId: "zone-terrace",
    orderNumber: 9,
    label: null,
    revision: 0,
    discounts: [],
    lines: [
      {
        menuItemId: "offer-terrace-soup",
        productId: "terrace-soup",
        quantity: "1.000",
        product: terraceSoup,
      },
    ],
  }) as unknown as HeldOrder;

/** The counter on its own area, offering coffee, with {@link terraceOrder} to read; the terrace
 * offers the soup, and every other area coffee. */
async function terraceRetrieve(overrides: Record<string, unknown> = {}) {
  const counterOffers = fixtureOffers({ menus: [defaultMenu], products: [coffee] });
  const terraceOffers = fixtureOffers(
    { menus: [defaultMenu], products: [terraceSoup] },
    { zoneId: "zone-terrace" },
  );
  const listZoneOffers = vi.fn(async (zoneId: string) =>
    zoneId === "zone-terrace" ? terraceOffers : counterOffers,
  );
  const { el } = await mountApp({
    listDefaultZoneOffers: vi.fn().mockResolvedValue(counterOffers),
    listZoneOffers,
    retrieveWorkingOrder: vi.fn(async () => terraceOrder()),
    retrievePlacedOrder: vi.fn(async () => terraceOrder()),
    ...overrides,
  });
  const c = await toCounter(el);
  return { el, c, listZoneOffers: currentApi.listZoneOffers as typeof listZoneOffers };
}

describe("till-app", () => {
  describe(`a stored line of two ${spanishCoffeesWord} the listing shows is not a portion (A1208)`, () => {
    const listedCoffee = (over: Partial<TabLine> = {}): TabLine => ({
      customerName: "Customer name",
      changesAfterSending: "held-or-waiting",
      stationId: null,
      movable: false,
      id: "wl-1",
      groupId: null,
      lineNo: 1,
      productId: "cafe",
      quantity: "2.000",
      unitPriceGross: "1.50",
      servedAt: null,
      courseId: null,
      sentAt: null,
      firedAt: null,
      state: null,
      note: null,
      listId: null,
      menuItemId: "menu-item-cafe-0",
      parentProductId: null,
      ...over,
    });
    async function raisedAndSaved(listed: TabLine) {
      const updateWorkingOrder = vi
        .fn()
        .mockResolvedValueOnce({ revision: 4 })
        .mockResolvedValue({ revision: 5 });
      const retrieveWorkingOrder = vi.fn().mockResolvedValue({
        zoneId: null,
        kitchenNote: {
          scope: { workingOrderId: "wo-1" },
          note: null,
          revision: 0,
          ownerRevision: 3,
        },
        id: "wo-1",
        orderNumber: 5,
        label: "Table 4",
        revision: 3,
        discounts: [],
        lines: [
          {
            workingOrderLineId: "wl-1",
            menuItemId: "menu-item-cafe-0",
            productId: "cafe",
            quantity: "2.000",
          },
        ],
      });
      const { el } = await mountApp({
        updateWorkingOrder,
        retrieveWorkingOrder,
        getTabLines: vi.fn().mockResolvedValue({ revision: 3, lines: [listed] }),
        placeOrder: vi.fn().mockRejectedValue({ code: "place.refused" }),
      });
      const c = await toCounter(el);
      emit(c, "retrieve-order", { id: "wo-1" });
      await flush(el);
      c.store.setLineQuantity(0, "3");
      emit(c, "place-order");
      await flush(el);
      return { el, c, updateWorkingOrder, retrieveWorkingOrder };
    }

    it("raises it in place and reads nothing back; the next save goes from the revision the save answered", async () => {
      const { el, c, updateWorkingOrder, retrieveWorkingOrder } =
        await raisedAndSaved(listedCoffee());
      expect(retrieveWorkingOrder).toHaveBeenCalledOnce();
      c.store.setLineExtras(0, { note: "Decaf" });
      emit(c, "place-order");
      await flush(el);
      expect(updateWorkingOrder.mock.calls.map(([, req]) => req.revision)).toEqual([3, 4]);
    });

    it(`reads the order back after raising it once a comp has repriced it, as the added ${spanishCoffeesWord} go on a line of their own`, async () => {
      const { retrieveWorkingOrder } = await raisedAndSaved(
        listedCoffee({ unitPriceGross: "0.00", listUnitPriceGross: "1.50" }),
      );
      expect(retrieveWorkingOrder).toHaveBeenCalledTimes(2);
    });
  });

  it("place-order refused station.no_default says no station can make the dish", async () => {
    const { el } = await mountApp({
      placeOrder: vi.fn().mockRejectedValue({ code: "station.no_default", status: 409 }),
    });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "1");
    await el.updateComplete;

    emit(c, "place-order", {});
    await flush(el);

    expect(alertShown(el)!.textContent!.trim()).toBe(codeMessage("station.no_default"));
  });

  it("place-order refused station.no_default naming its dishes says which dishes no station can make", async () => {
    const { el } = await mountApp({
      placeOrder: vi.fn().mockRejectedValue({
        code: "station.no_default",
        status: 409,
        dishes: "Navajas, Almejas",
      }),
    });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "1");
    await el.updateComplete;

    emit(c, "place-order", {});
    await flush(el);

    expect(alertShown(el)!.textContent!.trim()).toBe(
      fill(t("station.no_default_named"), { dishes: "Navajas, Almejas" }),
    );
  });

  it("a held order parked from this till is saved from revision 0", async () => {
    const updateWorkingOrder = vi.fn().mockResolvedValue({ revision: 4 });
    const placeOrder = vi
      .fn()
      .mockRejectedValueOnce({ code: "station.no_default" })
      .mockResolvedValue(placedResult);
    const { el } = await mountApp({ updateWorkingOrder, placeOrder });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "1");
    await el.updateComplete;
    emit(c, "place-order", {});
    await flush(el);
    c.store.addProduct(coffee, "1");
    await el.updateComplete;

    emit(c, "place-order", {});
    await flush(el);

    expect(updateWorkingOrder).toHaveBeenCalledWith(
      c.store.id,
      expect.objectContaining({ revision: 0 }),
    );
  });

  it("a save refused as out of date reloads the order and says it changed on another till, paying nothing", async () => {
    // Menus spec §10.7 example 2: the second save is refused, and that till reloads the order.
    const retrieveWorkingOrder = vi
      .fn()
      .mockResolvedValueOnce({
        zoneId: null,
        kitchenNote: {
          scope: { workingOrderId: "wo-1" },
          note: null,
          revision: 0,
          ownerRevision: 3,
        },
        id: "wo-1",
        orderNumber: 5,
        label: "Table 4",
        revision: 3,
        discounts: [],
        lines: [{ menuItemId: "menu-item-cafe-0", productId: "cafe", quantity: "2.000" }],
      })
      .mockResolvedValueOnce({
        zoneId: null,
        kitchenNote: {
          scope: { workingOrderId: "wo-1" },
          note: null,
          revision: 0,
          ownerRevision: 4,
        },
        id: "wo-1",
        orderNumber: 5,
        label: "Table 4",
        revision: 4,
        discounts: [],
        lines: [{ menuItemId: "menu-item-cafe-0", productId: "cafe", quantity: "5.000" }],
      });
    const recordSale = vi
      .fn()
      .mockRejectedValue({ code: "working_order.out_of_date", params: { revision: 4 } });
    const { el } = await mountApp({ retrieveWorkingOrder, recordSale });
    const c = await toCounter(el);
    emit(c, "retrieve-order", { id: "wo-1" });
    await flush(el);
    c.store.addProduct(coffee, "1");
    await el.updateComplete;

    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);

    expect(recordSale).toHaveBeenCalledOnce();
    expect(ticket(el)).toBeNull();
    expect(retrieveWorkingOrder).toHaveBeenCalledTimes(2);
    // The basket is the order as the other till left it, at its new revision.
    expect(c.store.lines.map((line) => line.quantity)).toEqual(["5"]);
    expect(c.store.revision).toBe(4);
    const banner = alertShown(el)!;
    expect(banner.textContent).toContain(t("held.changed_elsewhere"));
    expect(appText(el)).not.toContain("working_order.out_of_date");
  });

  it("an out-of-date save whose order has since closed says so, as a stale retrieve does", async () => {
    const retrieveWorkingOrder = vi
      .fn()
      .mockResolvedValueOnce({
        zoneId: null,
        kitchenNote: {
          scope: { workingOrderId: "wo-1" },
          note: null,
          revision: 0,
          ownerRevision: 3,
        },
        id: "wo-1",
        orderNumber: 5,
        label: null,
        revision: 3,
        discounts: [],
        lines: [{ menuItemId: "menu-item-cafe-0", productId: "cafe", quantity: "2.000" }],
      })
      .mockRejectedValueOnce({ code: "working_order.not_found" });
    const { el } = await mountApp({
      retrieveWorkingOrder,
      updateWorkingOrder: vi.fn().mockRejectedValue({ code: "working_order.out_of_date" }),
    });
    const c = await toCounter(el);
    emit(c, "retrieve-order", { id: "wo-1" });
    await flush(el);
    c.store.addProduct(coffee, "1");
    await el.updateComplete;

    emit(c, "park-order", {});
    await flush(el);

    const banner = alertShown(el)!;
    expect(banner.textContent).toContain(t("held.stale"));
    expect(currentApi.parkOrder).not.toHaveBeenCalled();
  });

  it("sends a retrieved line's stable server id on a quantity edit", async () => {
    const updateWorkingOrder = vi.fn().mockResolvedValue({ revision: 4 });
    const { el } = await mountApp({
      updateWorkingOrder,
      retrieveWorkingOrder: vi.fn().mockResolvedValue({
        zoneId: null,
        kitchenNote: {
          scope: { workingOrderId: "wo-stable" },
          note: null,
          revision: 0,
          ownerRevision: 0,
        },
        id: "wo-stable",
        orderNumber: 8,
        label: null,
        discounts: [],
        lines: [
          {
            workingOrderLineId: "line-stable",
            menuItemId: "menu-item-cafe-0",
            productId: "cafe",
            quantity: "1.000",
          },
        ],
      }),
    });
    const counter = await toCounter(el);
    emit(counter, "retrieve-order", { id: "wo-stable" });
    await flush(el);

    counter.store.setLineQuantity(0, "2");
    emit(counter, "park-order", { label: counter.store.label });
    await flush(el);

    expect(updateWorkingOrder).toHaveBeenCalledWith("wo-stable", {
      dining: "eat_in",
      lines: [
        {
          makeAt: null,
          workingOrderLineId: "line-stable",
          menuItemId: "menu-item-cafe-0",
          quantity: "2",
        },
      ],
      label: undefined,
      revision: 0,
      expectedEdit: null,
    });
  });

  // A held line's extras come back as VALUES and the id of the list each was picked from, so the till
  // finds that list in the dish's LIVE offer before the line can be re-sent. The three names of the list
  // and of the picked product differ, so reading the wrong one fails (CLAUDE.md §3).
  const milkList = {
    kind: "extras" as const,
    id: "list-milk",
    name: "Leches",
    customerName: { es: "Leches carta" },
    kitchenName: "Leches KDS",
    minPicks: 0,
    maxPicks: null,
    items: [
      {
        presentation: {
          name: "Leche extra",
          customerName: { es: "Leche extra carta" },
          kitchenName: "Leche extra KDS",
          variantName: null,
          variantCustomerName: null,
          variantKitchenName: null,
        },
        portion: "1",
        unit: {
          staffName: "Staff unit",
          staffAbbreviation: "su",
          name: { en: "Each", es: "Unidad", ca: "Unitat", eu: "Unitatea", gl: "Unidade" },
          hardwareUnit: null,
          id: "00000000-0000-0000-0000-000000000001",
          abbreviation: { en: "ea", es: "ud", ca: "u", eu: "u", gl: "u" },
          precision: 0,
        },
        productId: "p-milk",
        name: "Leche extra",
        customerName: { es: "Leche extra carta" },
        kitchenName: "Leche extra KDS",
        price: "0.75",
        maxQuantity: 3,
        preselected: false,
        addAllergens: null,
        suitableFor: [],
        image: null,
        available: true,
      },
    ],
  };

  /** The dish's child line as the server hands it back: values, and the list it was picked from. */
  const heldMilk = {
    productId: "p-milk",
    name: "Leche extra",
    descriptions: { "es-ES": "Leche extra carta" },
    kitchenName: "Leche extra KDS",
    price: "0.75",
    quantity: 2,
    listId: "list-milk",
  };

  it("rebuilds a retrieved line's picks under the list its dish still offers", async () => {
    const offering: TillProduct = { ...coffee, offeredModifiers: [milkList] };
    const { el } = await mountApp({
      listDefaultZoneOffers: vi
        .fn()
        .mockResolvedValue(fixtureOffers({ menus: [defaultMenu], products: [offering] })),
      retrieveWorkingOrder: vi.fn().mockResolvedValue({
        zoneId: null,
        kitchenNote: {
          scope: { workingOrderId: "wo-customised" },
          note: null,
          revision: 0,
          ownerRevision: 0,
        },
        id: "wo-customised",
        orderNumber: 9,
        label: "Takeaway",
        discounts: [],
        lines: [
          {
            workingOrderLineId: "line-customised",
            menuItemId: "menu-item-cafe-0",
            productId: "cafe",
            quantity: "2.000",
            product: coffee,
            extras: [heldMilk],
            note: "Sin espuma",
          },
        ],
      }),
    });
    const counter = await toCounter(el);

    emit(counter, "retrieve-order", { id: "wo-customised" });
    await flush(el);

    expect(counter.store.lines).toEqual([
      {
        workingOrderLineId: "line-customised",
        // The stored snapshot keeps the line's own names and price; the OFFERED lists come from
        // today's live offer, which is what the pick has to be answered against.
        product: { ...coffee, offeredModifiers: [milkList] },
        quantity: "2",
        extras: [
          {
            listId: "list-milk",
            productId: "p-milk",
            name: "Leche extra",
            price: "0.75",
            quantity: 2,
          },
        ],
        note: "Sin espuma",
      },
    ]);
    // Re-sending the edit names the list the pick was matched to.
    counter.store.setLineQuantity(0, "3");
    await el.updateComplete;
    emit(counter, "park-order", { label: counter.store.label });
    await flush(el);
    expect(currentApi.updateWorkingOrder).toHaveBeenCalledWith("wo-customised", {
      dining: "eat_in",
      label: "Takeaway",
      revision: 0,
      lines: [
        {
          makeAt: null,
          workingOrderLineId: "line-customised",
          menuItemId: "menu-item-cafe-0",
          quantity: "3",
          note: "Sin espuma",
          extras: [{ listId: "list-milk", picks: [{ productId: "p-milk", quantity: 2 }] }],
        },
      ],
      expectedEdit: null,
    });
  });

  const mlUnit = {
    id: "unit-ml",
    staffName: "Staff unit",
    staffAbbreviation: "su",
    name: { en: "millilitre", es: "mililitro" },
    abbreviation: { en: "ml", es: "ml" },
    precision: 0,
    hardwareUnit: null,
  };
  const heldWineProduct: TillProduct = { ...coffee, unit: mlUnit };
  const liveWineProduct: TillProduct = {
    ...coffee,
    unit: { ...mlUnit, measure: true },
    offeredModifiers: [milkList],
  };
  function heldWineOrder(extras: (typeof heldMilk)[], product = heldWineProduct) {
    return {
      zoneId: null,
      kitchenNote: {
        scope: { workingOrderId: "wo-vino" },
        note: null,
        revision: 0,
        ownerRevision: 0,
      },
      id: "wo-vino",
      orderNumber: 10,
      label: "Takeaway",
      discounts: [],
      lines: [
        {
          workingOrderLineId: "line-vino",
          menuItemId: "menu-item-cafe-0",
          productId: "cafe",
          quantity: "250.000",
          product,
          ...(extras.length === 0 ? {} : { extras }),
        },
      ],
    };
  }

  it("a reopened held line on a dish now sold in a measure offers no extras list", async () => {
    const { el } = await mountApp({
      listDefaultZoneOffers: vi
        .fn()
        .mockResolvedValue(fixtureOffers({ menus: [defaultMenu], products: [liveWineProduct] })),
      retrieveWorkingOrder: vi.fn().mockResolvedValue(heldWineOrder([])),
    });
    const counter = await toCounter(el);

    emit(counter, "retrieve-order", { id: "wo-vino" });
    await flush(el);

    expect(counter.store.lines[0]!.product.offeredModifiers).toEqual([]);
    const basket = counterBody(el)!.shadowRoot!.querySelector("till-basket")!;
    expect(basket.shadowRoot!.textContent).toContain(coffeeName);
    const opened = await openCounterLine(counter);
    expect(opened.querySelector("wt-stepper")).not.toBeNull();
    await userEvent.click(opened.querySelector<HTMLElement>("[data-draft-open-options]")!);
    await flush(el);
    const picker = basket.shadowRoot!.querySelector("till-modifier-picker")!;
    expect(picker.product.offeredModifiers).toEqual([]);
  });

  it("shows the saved unit of a reopened measured line", async () => {
    const product: TillProduct = {
      ...heldWineProduct,
      unit: { ...mlUnit, abbreviation: { es: "ml" }, staffAbbreviation: "ml", measure: true },
    };
    const { el } = await mountApp({
      retrieveWorkingOrder: vi.fn().mockResolvedValue(heldWineOrder([], product)),
    });
    const counter = await toCounter(el);
    emit(counter, "retrieve-order", { id: "wo-vino" });
    await flush(el);
    const basket = counterBody(el)!.shadowRoot!.querySelector("till-basket")!;
    expect(basket.shadowRoot!.querySelector("[data-draft-row] .row-qty")?.textContent?.trim()).toBe(
      "250\u00a0ml",
    );
    const opened = await openCounterLine(counter);
    expect(opened.querySelector("wt-stepper")).toBeNull();
  });

  it("a held pick on a dish now sold in a measure is marked not offered", async () => {
    const { el } = await mountApp({
      listDefaultZoneOffers: vi
        .fn()
        .mockResolvedValue(fixtureOffers({ menus: [defaultMenu], products: [liveWineProduct] })),
      retrieveWorkingOrder: vi.fn().mockResolvedValue(heldWineOrder([heldMilk])),
    });
    const counter = await toCounter(el);

    emit(counter, "retrieve-order", { id: "wo-vino" });
    await flush(el);

    expect(counter.store.lines[0]!.extras).toBeUndefined();
    expect(counter.store.lines[0]!.notOfferedExtras).toEqual([
      { productId: "p-milk", listId: "list-milk", name: "Leche extra", price: "0.75", quantity: 2 },
    ]);
    const banner = alertShown(el)!;
    expect(banner.textContent).toContain(t("held.extra_not_offered"));
  });

  /** A retrieved order whose one coffee line (×2) carries `heldMilk` (×2 per dish). */
  function milkOrder(product: TillProduct = coffee) {
    return {
      zoneId: null,
      kitchenNote: {
        scope: { workingOrderId: "wo-customised" },
        note: null,
        revision: 0,
        ownerRevision: 0,
      },
      id: "wo-customised",
      orderNumber: 9,
      label: "Takeaway",
      discounts: [],
      lines: [
        {
          workingOrderLineId: "line-customised",
          menuItemId: product.menuItemId,
          productId: product.id,
          quantity: "2.000",
          product,
          extras: [heldMilk],
        },
      ],
    };
  }

  const basketText = (el: TillApp) =>
    counterBody(el)!.shadowRoot!.querySelector("till-basket")!.shadowRoot!.textContent!;
  const totalText = (el: TillApp) =>
    tenderPay(el).shadowRoot!.querySelector("[data-counter-pay] .foot-amount")!.textContent!;

  it("shows a retrieved pick no list offers any more, marked, and counts it in the total", async () => {
    const { el } = await mountApp({
      retrieveWorkingOrder: vi.fn().mockResolvedValue(milkOrder()),
    });
    const counter = await toCounter(el);

    emit(counter, "retrieve-order", { id: "wo-customised" });
    await flush(el);

    expect(basketText(el)).toContain("Leche extra\u00a0×\u00a02");
    expect(basketText(el)).toContain(t("basket.not_offered"));
    // Two coffees at 1.50, and two milks per coffee at 0.75.
    expect(totalText(el)).toContain(formatMoney("6.00", currentLocale()));
  });

  it("shows and charges the box's total for a retrieved order, not its lines added up", async () => {
    const { el } = await mountApp({
      retrieveWorkingOrder: vi.fn().mockResolvedValue({ ...milkOrder(), total: "5.40" }),
    });
    const counter = await toCounter(el);
    emit(counter, "retrieve-order", { id: "wo-customised" });
    await flush(el);

    // The lines add up to 6.00; the box's figure is 5.40.
    expect(totalText(el)).toContain(formatMoney("5.40", currentLocale()));
    expect(totalText(el)).not.toContain(formatMoney("6.00", currentLocale()));
    // The tender charges its store's total (pinned in tender-pay.test.ts).
    expect(tenderPay(el).store.total).toBe("5.40");
  });

  it("shows the lines' sum once a retrieved order is edited on the till", async () => {
    const { el } = await mountApp({
      retrieveWorkingOrder: vi.fn().mockResolvedValue({ ...milkOrder(), total: "5.40" }),
    });
    const counter = await toCounter(el);
    emit(counter, "retrieve-order", { id: "wo-customised" });
    await flush(el);

    counter.store.setLineQuantity(0, "1");
    await flush(el);

    // One coffee at 1.50, with two milks at 0.75.
    expect(totalText(el)).toContain(formatMoney("3.00", currentLocale()));
  });

  it("shows the lines' sum for a new basket after a retrieved one", async () => {
    const { el } = await mountApp({
      retrieveWorkingOrder: vi.fn().mockResolvedValue({ ...milkOrder(), total: "5.40" }),
    });
    const counter = await toCounter(el);
    emit(counter, "retrieve-order", { id: "wo-customised" });
    await flush(el);

    counter.store.clear();
    counter.store.addProduct(coffee, "4");
    await flush(el);

    expect(totalText(el)).toContain(formatMoney("6.00", currentLocale()));
  });

  it("keeps a not-offered pick on the basket and in the total when its line's count is lowered", async () => {
    const { el } = await mountApp({
      retrieveWorkingOrder: vi.fn().mockResolvedValue(milkOrder()),
    });
    const counter = await toCounter(el);
    emit(counter, "retrieve-order", { id: "wo-customised" });
    await flush(el);

    counter.store.setLineQuantity(0, "1");
    await flush(el);

    expect(basketText(el)).toContain("Leche extra\u00a0×\u00a02");
    // One coffee at 1.50, with two milks at 0.75.
    expect(totalText(el)).toContain(formatMoney("3.00", currentLocale()));
  });

  it("refuses raising the count of a line holding a not-offered pick, saying what to do, and sends nothing", async () => {
    const { el } = await mountApp({
      retrieveWorkingOrder: vi.fn().mockResolvedValue(milkOrder()),
    });
    const counter = await toCounter(el);
    emit(counter, "retrieve-order", { id: "wo-customised" });
    await flush(el);

    counter.store.setLineQuantity(0, "3");
    await flush(el);

    expect(appRefusal(el)!.textContent!.trim()).toBe(t("held.extra_blocks_raise"));
    expect(counter.store.lines[0]!.quantity).toBe("2");
    expect(totalText(el)).toContain(formatMoney("6.00", currentLocale()));

    setLocale("en-GB");
    counter.store.setLineQuantity(0, "3");
    await flush(el);
    expect(appRefusal(el)!.textContent!.trim()).toBe(t("held.extra_blocks_raise"));

    emit(counter, "park-order", { label: undefined });
    await flush(el);
    expect(currentApi.updateWorkingOrder).not.toHaveBeenCalled();
  });

  it("names a not-offered pick again under its list, whether the order is paid unedited, held, or edited", async () => {
    const { el } = await mountApp({
      retrieveWorkingOrder: vi.fn().mockResolvedValue(milkOrder()),
    });
    const counter = await toCounter(el);
    const retrieve = async () => {
      emit(counter, "retrieve-order", { id: "wo-customised" });
      await flush(el);
    };
    const milkLine = (quantity: string) => ({
      workingOrderLineId: "line-customised",
      menuItemId: "menu-item-cafe-0",
      quantity,
      makeAt: null,
      extras: [{ listId: "list-milk", picks: [{ productId: "p-milk", quantity: 2 }] }],
    });

    await retrieve();
    emit(counter, "confirm-payment", { method: "cash", amount: "10" });
    await flush(el);
    expect(currentApi.recordSale).toHaveBeenCalledWith(
      [milkLine("2")],
      { method: "cash", amount: "10" },
      "wo-customised",
      undefined,
      undefined,
      undefined,
      undefined,
      null,
      "eat_in",
      null,
      undefined,
      undefined,
    );

    emit(counter, "new-sale");
    await flush(el);
    await retrieve();
    counter.store.setLineQuantity(0, "1");
    emit(counter, "park-order", { label: undefined });
    await flush(el);
    expect(currentApi.updateWorkingOrder).toHaveBeenCalledWith("wo-customised", {
      dining: "eat_in",
      label: "Takeaway",
      revision: 0,
      lines: [milkLine("1")],
      expectedEdit: null,
    });
    expect(currentApi.parkOrder).not.toHaveBeenCalled();
  });

  it("keeps a not-offered pick, and names it again, when another line of the order is edited", async () => {
    const order = milkOrder();
    order.lines.push({
      workingOrderLineId: "line-plain",
      menuItemId: coffee.menuItemId,
      productId: coffee.id,
      quantity: "1.000",
      product: coffee,
      extras: [],
    });
    const { el } = await mountApp({
      retrieveWorkingOrder: vi.fn().mockResolvedValue(order),
    });
    const counter = await toCounter(el);
    emit(counter, "retrieve-order", { id: "wo-customised" });
    await flush(el);

    counter.store.setLineQuantity(1, "2");
    await flush(el);

    expect(basketText(el)).toContain("Leche extra\u00a0×\u00a02");
    // Two coffees with two milks each (2 × 1.50 + 4 × 0.75), and two plain coffees.
    expect(totalText(el)).toContain(formatMoney("9.00", currentLocale()));
    emit(counter, "park-order", { label: undefined });
    await flush(el);
    expect(currentApi.updateWorkingOrder).toHaveBeenCalledWith("wo-customised", {
      dining: "eat_in",
      label: "Takeaway",
      revision: 0,
      lines: [
        {
          workingOrderLineId: "line-customised",
          menuItemId: "menu-item-cafe-0",
          quantity: "2",
          makeAt: null,
          extras: [{ listId: "list-milk", picks: [{ productId: "p-milk", quantity: 2 }] }],
        },
        {
          workingOrderLineId: "line-plain",
          menuItemId: "menu-item-cafe-0",
          quantity: "2",
          makeAt: null,
        },
      ],
      expectedEdit: null,
    });
  });

  it("says a retrieved extra is no longer offered, not that it was dropped", async () => {
    const { el } = await mountApp({
      retrieveWorkingOrder: vi.fn().mockResolvedValue(milkOrder()),
    });
    const counter = await toCounter(el);

    emit(counter, "retrieve-order", { id: "wo-customised" });
    await flush(el);

    const banner = alertShown(el)!;
    expect(banner.textContent).toContain(t("held.extra_not_offered"));
    expect(banner.textContent).not.toContain(t("held.product_gone"));
  });

  // The till cannot tell a list that withdrew a still-sellable extra from an extra that can no
  // longer be sold (both are simply absent from the live offer), nor whether the line has gone to
  // the kitchen, so the banner may not promise that the extra is charged: paying refuses an unsent
  // one that can no longer be sold (`priceStoredOrderForIssuance`, apps/server/src/stored-order-lines.ts).
  it("warns that paying is refused if a no-longer-offered extra cannot be sold, in both languages", async () => {
    const { el } = await mountApp({
      retrieveWorkingOrder: vi.fn().mockResolvedValue(milkOrder()),
    });
    const counter = await toCounter(el);
    const banner = () => alertShown(el)!.textContent!;

    emit(counter, "retrieve-order", { id: "wo-customised" });
    await flush(el);
    expect(banner()).toContain(spanishStaysOnOrderAsSaved);
    expect(banner()).toContain(spanishCannotChargeUntilRemoved);
    expect(banner()).not.toContain("Se sigue cobrando");

    setLocale("en-GB");
    emit(counter, "retrieve-order", { id: "wo-customised" });
    await flush(el);
    expect(banner()).toContain("It stays on the order as saved");
    expect(banner()).toContain("paying is refused until it is removed");
    expect(banner()).not.toContain("still charged");
  });

  it("reports a dropped line before a not-offered extra, and a not-offered extra before a stale answer", async () => {
    const offering: TillProduct = { ...coffee, offeredModifiers: [donenessList] };
    const answered = {
      workingOrderLineId: "line-answered",
      menuItemId: "menu-item-cafe-0",
      productId: "cafe",
      quantity: "1.000",
      product: coffee,
      optionSnapshots: [{ ...frozenDoneness, labelName: { es: "Muy hecho" } }],
      extras: [heldMilk],
    };
    const retrieveWorkingOrder = vi
      .fn()
      .mockResolvedValueOnce({
        zoneId: null,
        kitchenNote: {
          scope: { workingOrderId: "wo-both" },
          note: null,
          revision: 0,
          ownerRevision: 0,
        },
        id: "wo-both",
        orderNumber: 12,
        label: null,
        discounts: [],
        lines: [answered, { menuItemId: "menu-item-ghost", productId: "ghost", quantity: "1.000" }],
      })
      .mockResolvedValueOnce({
        zoneId: null,
        kitchenNote: {
          scope: { workingOrderId: "wo-one" },
          note: null,
          revision: 0,
          ownerRevision: 0,
        },
        id: "wo-one",
        orderNumber: 13,
        label: null,
        discounts: [],
        lines: [answered],
      });
    const { el } = await mountApp({
      listDefaultZoneOffers: vi
        .fn()
        .mockResolvedValue(fixtureOffers({ menus: [defaultMenu], products: [offering] })),
      retrieveWorkingOrder,
    });
    const counter = await toCounter(el);
    const banner = () => alertShown(el)!.textContent;

    emit(counter, "retrieve-order", { id: "wo-both" });
    await flush(el);
    expect(banner()).toContain(t("held.product_gone"));

    emit(counter, "retrieve-order", { id: "wo-one" });
    await flush(el);
    expect(banner()).toContain(t("held.extra_not_offered"));
  });

  it("shows a retrieved line's frozen answer when the dish no longer offers its list", async () => {
    const snapshot = {
      listId: "list-gone",
      listName: { "es-ES": "Punto personal" },
      listCustomerName: { "es-ES": spanishHowDoYouWantIt },
      listKitchenName: "PTO",
      labelName: { "es-ES": "Poco personal" },
      labelCustomerName: { "es-ES": "Poco hecho" },
      labelKitchenName: "PH",
    };
    const { el } = await mountApp({
      retrieveWorkingOrder: vi.fn().mockResolvedValue({
        zoneId: null,
        kitchenNote: {
          scope: { workingOrderId: "wo-answered" },
          note: null,
          revision: 0,
          ownerRevision: 0,
        },
        id: "wo-answered",
        orderNumber: 10,
        label: null,
        discounts: [],
        lines: [
          {
            workingOrderLineId: "line-answered",
            menuItemId: "menu-item-cafe-0",
            productId: "cafe",
            quantity: "1.000",
            product: coffee,
            optionSnapshots: [snapshot],
          },
        ],
      }),
    });
    const counter = await toCounter(el);

    emit(counter, "retrieve-order", { id: "wo-answered" });
    await flush(el);

    const line = counter.store.lines[0]!;
    expect(line.optionSnapshots).toEqual([snapshot]);
    // This dish offers no options list today (`coffee` carries no `offeredModifiers`), so there is no
    // list for the frozen wording to be matched back to and the wire carries no answer. A dish that
    // still offers the list is the next case.
    expect(line.options).toBeUndefined();
  });

  // The list and label each use distinct names so only the staff wording matches.
  const donenessList = {
    kind: "options" as const,
    id: "list-punto",
    name: "Punto",
    customerName: { es: spanishHowDoYouWantIt },
    kitchenName: "PTO",
    defaultLabelId: null,
    labels: [
      {
        id: "label-rare",
        name: "Poco hecho",
        customerName: { es: spanishRareForCustomer },
        kitchenName: "PH",
        available: true,
      },
      {
        id: "label-medium",
        name: "Al punto",
        customerName: { es: spanishMediumForCustomer },
        kitchenName: "AP",
        available: true,
      },
    ],
  };

  /** The answer as the server froze it: the list's three names and the chosen label's three. */
  const frozenDoneness = {
    listId: donenessList.id,
    listName: { es: "Punto" },
    listCustomerName: { es: spanishHowDoYouWantIt },
    listKitchenName: "PTO",
    labelName: { es: "Al punto" },
    labelCustomerName: { es: spanishMediumForCustomer },
    labelKitchenName: "AP",
  };

  /** A retrieved order whose one line froze `answer` against a dish offering `donenessList`. */
  function answeredOrder(answer: Record<string, unknown>) {
    return {
      zoneId: null,
      kitchenNote: {
        scope: { workingOrderId: "wo-answered" },
        note: null,
        revision: 0,
        ownerRevision: 0,
      },
      id: "wo-answered",
      orderNumber: 11,
      label: "Table 2",
      discounts: [],
      lines: [
        {
          workingOrderLineId: "line-answered",
          menuItemId: "menu-item-cafe-0",
          productId: "cafe",
          quantity: "2.000",
          product: coffee,
          optionSnapshots: [answer],
        },
      ],
    };
  }

  it("offers and sends a required answer for a recalled dish off the live menu", async () => {
    const order = answeredOrder(frozenDoneness);
    order.lines[0]!.optionSnapshots = [];
    order.lines[0]!.product = { ...coffee, offeredModifiers: [donenessList] };
    const lines = order.lines.map((line) => ({ ...line, extras: [heldMilk] }));
    const { el } = await mountApp({
      listDefaultZoneOffers: vi
        .fn()
        .mockResolvedValue(fixtureOffers({ menus: [defaultMenu], products: [] })),
      retrieveWorkingOrder: vi.fn().mockResolvedValue({ ...order, lines }),
      getTabLines: vi.fn().mockResolvedValue({ lines: [], revision: 0 }),
    });
    const counter = await toCounter(el);
    emit(counter, "retrieve-order", { id: "wo-answered" });
    await flush(el);

    expect.soft(appText(el)).toContain(t("held.options_changed"));
    const basket = counterBody(el)!.shadowRoot!.querySelector("till-basket")!;
    const opened = await openCounterLine(counter);
    await userEvent.click(opened.querySelector<HTMLElement>("[data-draft-open-options]")!);
    const picker = basket.shadowRoot!.querySelector("till-modifier-picker")!;
    await picker.updateComplete;
    const breakdown = picker.shadowRoot!.querySelector(".retained-extras");
    expect.soft(breakdown?.textContent?.replace(/\s+/g, " ").trim()).toBe("Leche extra 3,00 €");
    expect.soft(breakdown?.querySelector("button, input")).toBeNull();
    expect
      .soft(picker.shadowRoot!.querySelector(".confirm")!.textContent!.trim())
      .toBe(t("modifier.done"));
    await userEvent.click(
      picker.shadowRoot!.querySelector<HTMLElement>("#label-list-punto-label-rare")!,
    );
    await userEvent.click(picker.shadowRoot!.querySelector<HTMLButtonElement>(".confirm")!);
    await flush(el);

    emit(counter, "park-order", { label: counter.store.label });
    await flush(el);
    expect(currentApi.updateWorkingOrder).toHaveBeenCalledWith(
      "wo-answered",
      expect.objectContaining({
        lines: [
          expect.objectContaining({
            workingOrderLineId: "line-answered",
            options: [{ listId: "list-punto", labelId: "label-rare" }],
            extras: [{ listId: "list-milk", picks: [{ productId: "p-milk", quantity: 2 }] }],
          }),
        ],
      }),
    );
  });

  it("re-sends a retrieved line's options answer, matched to the list its dish still offers", async () => {
    const offering: TillProduct = { ...coffee, offeredModifiers: [donenessList] };
    const { el } = await mountApp({
      listDefaultZoneOffers: vi
        .fn()
        .mockResolvedValue(fixtureOffers({ menus: [defaultMenu], products: [offering] })),
      retrieveWorkingOrder: vi.fn().mockResolvedValue(answeredOrder(frozenDoneness)),
    });
    const counter = await toCounter(el);

    emit(counter, "retrieve-order", { id: "wo-answered" });
    await flush(el);

    expect(counter.store.lines[0]!.options).toEqual([
      { listId: "list-punto", labelId: "label-medium" },
    ]);
    expect(appText(el)).not.toContain(t("held.options_changed"));

    // Without that answer on the wire the server refuses the whole edit with
    // `options.label_required` — pinned by "refuses a quantity-only edit that names no answer for an
    // active options list" (`apps/server/src/working-order-held-write.test.ts`).
    counter.store.setLineQuantity(0, "3");
    await el.updateComplete;
    emit(counter, "park-order", { label: counter.store.label });
    await flush(el);
    expect(currentApi.updateWorkingOrder).toHaveBeenCalledWith("wo-answered", {
      dining: "eat_in",
      label: "Table 2",
      revision: 0,
      lines: [
        {
          makeAt: null,
          workingOrderLineId: "line-answered",
          menuItemId: "menu-item-cafe-0",
          quantity: "3",
          options: [{ listId: "list-punto", labelId: "label-medium" }],
        },
      ],
      expectedEdit: null,
    });
  });

  it("sends a walk-up line's options answer and not the names the picker copied onto it for display", async () => {
    const { el } = await mountApp();
    const c = await toCounter(el);
    c.store.addProduct(coffee, "1", {
      options: [{ listId: "list-punto", labelId: "label-medium" }],
      optionSnapshots: [frozenDoneness],
    });
    await el.updateComplete;

    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);

    expect(currentApi.recordSale).toHaveBeenCalledWith(
      [
        {
          makeAt: null,
          menuItemId: "menu-item-cafe-0",
          quantity: "1",
          options: [{ listId: "list-punto", labelId: "label-medium" }],
        },
      ],
      { method: "cash", amount: "5" },
      c.store.id,
      undefined,
      undefined,
      undefined,
      undefined,
      null,
      "eat_in",
      null,
      undefined,
      undefined,
    );
  });

  const oatMilkList = {
    ...donenessList,
    id: "list-leche",
    name: "Leche",
    labels: [{ ...donenessList.labels[0]!, id: "label-avena", name: "Avena" }],
  };
  const frozenMilk = {
    ...frozenDoneness,
    listId: oatMilkList.id,
    listName: { es: "Leche" },
    labelName: { es: "Avena" },
  };
  const renamedDoneness = { ...frozenDoneness, labelName: { es: "Muy hecho" } };

  async function retrieveAnswered(offered: TillProduct["offeredModifiers"], answers: object[]) {
    const offering: TillProduct = { ...coffee, offeredModifiers: offered };
    const order = answeredOrder(answers[0] as Record<string, unknown>);
    order.lines[0]!.optionSnapshots = answers as never;
    const { el } = await mountApp({
      listDefaultZoneOffers: vi
        .fn()
        .mockResolvedValue(fixtureOffers({ menus: [defaultMenu], products: [offering] })),
      retrieveWorkingOrder: vi.fn().mockResolvedValue(order),
      getTabLines: vi.fn().mockResolvedValue({ lines: [], revision: 0 }),
    });
    const counter = await toCounter(el);
    emit(counter, "retrieve-order", { id: "wo-answered" });
    await flush(el);
    return { el, counter };
  }

  it("keeps a retrieved line's frozen answer without asking again when it no longer matches its list", async () => {
    // The label was renamed between the park and the retrieve, so the six frozen names name nothing
    // on offer. The list's default is not substituted: the order keeps what the diner asked for.
    const { el, counter } = await retrieveAnswered([donenessList], [renamedDoneness]);

    const line = counter.store.lines[0]!;
    expect(line.options).toBeUndefined();
    expect(line.optionSnapshots).toEqual([renamedDoneness]);
    expect(appText(el)).not.toContain(t("held.options_changed"));
    expect(appText(el)).not.toContain(t("held.reread_failed"));
  });

  it("does not offer a withdrawn label as the retrieved line's answer, and does not ask again", async () => {
    const withdrawn = {
      ...donenessList,
      labels: donenessList.labels.map((label) =>
        label.id === "label-medium" ? { ...label, available: false } : label,
      ),
    };
    const { el, counter } = await retrieveAnswered([withdrawn], [frozenDoneness]);

    expect(counter.store.lines[0]!.options).toBeUndefined();
    expect(counter.store.lines[0]!.optionSnapshots).toEqual([frozenDoneness]);
    expect(appText(el)).not.toContain(t("held.options_changed"));
  });

  it.each([
    { held: "a matching answer", answers: [frozenDoneness] },
    { held: "a renamed answer", answers: [renamedDoneness] },
  ])("asks to choose again for a list added since the order held $held", async ({ answers }) => {
    const { el } = await retrieveAnswered([donenessList, oatMilkList], answers);

    expect(appText(el)).toContain(t("held.options_changed"));
  });

  it("saves only the answers that still match, leaving the server to keep the rest", async () => {
    const { el, counter } = await retrieveAnswered(
      [donenessList, oatMilkList],
      [renamedDoneness, frozenMilk],
    );
    expect(appText(el)).not.toContain(t("held.options_changed"));

    counter.store.setLineQuantity(0, "3");
    await el.updateComplete;
    emit(counter, "park-order", { label: counter.store.label });
    await flush(el);

    expect(currentApi.updateWorkingOrder).toHaveBeenCalledWith(
      "wo-answered",
      expect.objectContaining({
        lines: [
          {
            makeAt: null,
            workingOrderLineId: "line-answered",
            menuItemId: "menu-item-cafe-0",
            quantity: "3",
            options: [{ listId: "list-leche", labelId: "label-avena" }],
          },
        ],
      }),
    );
  });

  describe("after a save changes one answer of a parked dish", () => {
    const frozenRare = {
      ...frozenDoneness,
      labelName: { es: "Poco hecho" },
      labelCustomerName: { es: spanishRareForCustomer },
      labelKitchenName: "PH",
    };
    const listedWith = (optionSnapshots: object[]) =>
      ({
        changesAfterSending: "held-or-waiting",
        stationId: null,
        movable: false,
        id: "line-answered",
        groupId: null,
        lineNo: 1,
        productId: "cafe",
        quantity: "2.000",
        unitPriceGross: "1.50",
        servedAt: null,
        courseId: null,
        sentAt: null,
        firedAt: null,
        state: null,
        note: null,
        listId: null,
        menuItemId: "menu-item-cafe-0",
        parentProductId: null,
        optionSnapshots,
      }) as unknown as TabLine;
    const orderWith = (answers: object[]) => {
      const order = answeredOrder(answers[0] as Record<string, unknown>);
      order.lines[0]!.optionSnapshots = answers as never;
      return order;
    };

    /** The parked dish holds `frozenDoneness` and `frozenMilk`; staff pick "Poco hecho" and try to place it, and
     * the refused placement leaves the basket showing what the save left. */
    async function changeDoneness(offered: TillProduct["offeredModifiers"], stored: object[]) {
      const offering: TillProduct = { ...coffee, offeredModifiers: offered };
      const before = [frozenDoneness, frozenMilk];
      const retrieveWorkingOrder = vi
        .fn()
        .mockResolvedValueOnce(orderWith(before))
        .mockResolvedValue(orderWith(stored));
      const { el } = await mountApp({
        listDefaultZoneOffers: vi
          .fn()
          .mockResolvedValue(fixtureOffers({ menus: [defaultMenu], products: [offering] })),
        retrieveWorkingOrder,
        getTabLines: vi
          .fn()
          .mockResolvedValueOnce({ lines: [listedWith(before)], revision: 0 })
          .mockResolvedValue({ lines: [listedWith(stored)], revision: 1 }),
        placeOrder: vi.fn().mockRejectedValue({ code: "place.refused" }),
      });
      const counter = await toCounter(el);
      emit(counter, "retrieve-order", { id: "wo-answered" });
      await flush(el);
      const kept = offered!.length > 1 ? [frozenMilk] : [];
      const picked = offered!.length > 1 ? [{ listId: "list-leche", labelId: "label-avena" }] : [];
      const [answered] = counter.store.lines;
      counter.store.setLineDetails(0, {
        quantity: answered!.quantity,
        note: answered!.note ?? "",
        selection: {
          options: [{ listId: "list-punto", labelId: "label-rare" }, ...picked],
          optionSnapshots: [frozenRare, ...kept],
        },
      });
      await el.updateComplete;
      emit(counter, "place-order");
      await flush(el);
      return { counter, retrieveWorkingOrder };
    }

    it("shows the answer the server kept for a deleted list", async () => {
      const { counter } = await changeDoneness([donenessList], [frozenRare, frozenMilk]);

      expect(currentApi.updateWorkingOrder).toHaveBeenCalledWith(
        "wo-answered",
        expect.objectContaining({
          lines: [
            expect.objectContaining({
              workingOrderLineId: "line-answered",
              options: [{ listId: "list-punto", labelId: "label-rare" }],
            }),
          ],
        }),
      );
      expect(counter.store.lines[0]!.optionSnapshots).toEqual([frozenRare, frozenMilk]);
      expect(counter.store.dirty).toBe(false);
    });

    const recreatedCooking = {
      ...donenessList,
      id: "list-punto-recreated",
      labels: donenessList.labels.map((label) => ({ ...label, id: `new-${label.id}` })),
    };
    it.each([
      {
        scenario: "asks for Milk and reads back Cooking after the Cooking list is deleted",
        list: oatMilkList,
        choice: frozenMilk,
        keepsCooking: true,
      },
      {
        scenario: "asks for a re-created Cooking choice and reads back one Cooking answer",
        list: recreatedCooking,
        choice: frozenRare,
        keepsCooking: false,
      },
    ])("$scenario", async ({ list, choice, keepsCooking }) => {
      const sauceList = { ...donenessList, id: "list-sauce", name: "Sauce" };
      const sauce = { ...frozenDoneness, listId: sauceList.id, listName: { es: "Sauce" } };
      const before = [frozenDoneness, sauce];
      const saved = [
        ...(keepsCooking ? [frozenDoneness] : []),
        sauce,
        { ...choice, listId: list.id, labelKitchenName: "Recorded kitchen wording" },
      ];
      const offering = { ...coffee, offeredModifiers: [sauceList, list] };
      const { el } = await mountApp({
        listDefaultZoneOffers: vi
          .fn()
          .mockResolvedValue(fixtureOffers({ menus: [defaultMenu], products: [offering] })),
        retrieveWorkingOrder: vi
          .fn()
          .mockResolvedValueOnce(orderWith(before))
          .mockResolvedValue(orderWith(saved)),
        getTabLines: vi
          .fn()
          .mockResolvedValueOnce({ lines: [listedWith(before)], revision: 0 })
          .mockResolvedValue({ lines: [listedWith(saved)], revision: 1 }),
        placeOrder: vi.fn().mockRejectedValue({ code: "place.refused" }),
      });
      const counter = await toCounter(el);
      emit(counter, "retrieve-order", { id: "wo-answered" });
      await flush(el);

      expect(appText(el)).toContain(t("held.options_changed"));
      const basket = counterBody(el)!.shadowRoot!.querySelector("till-basket")!;
      const opened = await openCounterLine(counter);
      await userEvent.click(opened.querySelector<HTMLElement>("[data-draft-open-options]")!);
      await flush(el);
      const picker = basket.shadowRoot!.querySelector("till-modifier-picker")!;
      await picker.updateComplete;
      await userEvent.click(
        picker.shadowRoot!.querySelector<HTMLElement>(`[id^="label-${list.id}-"]`)!,
      );
      await userEvent.click(picker.shadowRoot!.querySelector<HTMLButtonElement>(".confirm")!);
      await flush(el);
      expect(counter.store.lines[0]!.optionSnapshots).toHaveLength(2);

      emit(counter, "place-order");
      await flush(el);

      expect(currentApi.updateWorkingOrder).toHaveBeenCalledWith(
        "wo-answered",
        expect.objectContaining({
          lines: [
            expect.objectContaining({
              workingOrderLineId: "line-answered",
              options: [
                { listId: "list-sauce", labelId: "label-medium" },
                { listId: list.id, labelId: list.labels[0]!.id },
              ],
            }),
          ],
        }),
      );
      expect(counter.store.lines[0]!.optionSnapshots).toEqual(saved);
    });

    it("does not read the order back when the row holds every stored answer", async () => {
      const { counter, retrieveWorkingOrder } = await changeDoneness(
        [donenessList, oatMilkList],
        [frozenRare, frozenMilk],
      );

      expect(currentApi.updateWorkingOrder).toHaveBeenCalledOnce();
      expect(retrieveWorkingOrder).toHaveBeenCalledOnce();
      expect(counter.store.lines[0]!.optionSnapshots).toEqual([frozenRare, frozenMilk]);
    });
  });

  it("adds a fresh dish beside a line keeping an answer from a deleted list, never into it", async () => {
    const { el, counter } = await retrieveAnswered([], [frozenDoneness]);

    counter.store.addProduct({ ...coffee, offeredModifiers: [] }, "1");
    await el.updateComplete;
    emit(counter, "park-order", { label: counter.store.label });
    await flush(el);

    expect(currentApi.updateWorkingOrder).toHaveBeenCalledWith(
      "wo-answered",
      expect.objectContaining({
        lines: [
          {
            makeAt: null,
            workingOrderLineId: "line-answered",
            menuItemId: "menu-item-cafe-0",
            quantity: "2",
          },
          { makeAt: null, menuItemId: "menu-item-cafe-0", quantity: "1" },
        ],
      }),
    );
  });

  it.each([
    { kitchen: "sent", sentAt: "2026-11-17T20:00:00.000Z", firedAt: null },
    { kitchen: "fired", sentAt: null, firedAt: "2026-11-17T20:00:00.000Z" },
    { kitchen: "not sent", sentAt: null, firedAt: null },
  ])("does not ask to choose a renamed answer again: $kitchen", async ({ sentAt, firedAt }) => {
    const offering: TillProduct = { ...coffee, offeredModifiers: [donenessList] };
    const listed: TabLine = {
      customerName: "Customer name",
      changesAfterSending: "held-or-waiting",
      stationId: null,
      movable: false,
      id: "line-answered",
      groupId: null,
      lineNo: 1,
      productId: "cafe",
      quantity: "2.000",
      unitPriceGross: "1.50",
      servedAt: null,
      courseId: null,
      sentAt,
      firedAt,
      state: null,
      note: null,
      listId: null,
      menuItemId: "menu-item-cafe-0",
      parentProductId: null,
    };
    const { el } = await mountApp({
      listDefaultZoneOffers: vi
        .fn()
        .mockResolvedValue(fixtureOffers({ menus: [defaultMenu], products: [offering] })),
      retrieveWorkingOrder: vi.fn().mockResolvedValue(answeredOrder(renamedDoneness)),
      getTabLines: vi.fn().mockResolvedValue({ lines: [listed], revision: 0 }),
    });
    const counter = await toCounter(el);

    emit(counter, "retrieve-order", { id: "wo-answered" });
    await flush(el);

    expect(counter.store.lines[0]!.optionSnapshots).toEqual([renamedDoneness]);
    expect(appText(el)).not.toContain(t("held.options_changed"));
  });

  it("asks to read the order again, not to choose again, when it cannot tell which lines were sent", async () => {
    // Choosing for the new list on a dish already sent recalls it, or is refused once started.
    const offering: TillProduct = { ...coffee, offeredModifiers: [donenessList, oatMilkList] };
    const { el } = await mountApp({
      listDefaultZoneOffers: vi
        .fn()
        .mockResolvedValue(fixtureOffers({ menus: [defaultMenu], products: [offering] })),
      retrieveWorkingOrder: vi.fn().mockResolvedValue(answeredOrder(renamedDoneness)),
      getTabLines: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    const counter = await toCounter(el);

    emit(counter, "retrieve-order", { id: "wo-answered" });
    await flush(el);

    expect(counter.store.lines[0]!.optionSnapshots).toEqual([renamedDoneness]);
    expect(appText(el)).toContain(t("held.reread_failed"));
    expect(appText(el)).not.toContain(t("held.options_changed"));
  });

  it("a retry of the edited basket opens the recovered sale ticket", async () => {
    const recordSale = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValue(saleResult);
    const { el } = await mountApp({ recordSale });
    const c = await toCounter(el);
    const store = c.store;

    emit(c, "retrieve-order", { id: "wo-1" });
    await flush(el);
    store.addProduct(coffee, "1"); // an edit → the basket is dirty, so the re-sync is attempted
    await el.updateComplete;

    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);

    expect(ticket(el)).toBeNull();
    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);
    expect(currentApi.updateWorkingOrder).not.toHaveBeenCalled();
    expect(recordSale).toHaveBeenCalledTimes(2);
    expect(recordSale.mock.calls[1]).toEqual(recordSale.mock.calls[0]);
    expect(ticket(el)).not.toBeNull();
    expect(alertShown(el)).toBeNull();
  });

  it("a refused payment of an edited basket leaves it intact and shows the error", async () => {
    const recordSale = vi.fn().mockRejectedValue({ code: "server.internal" });
    const { el } = await mountApp({ recordSale });
    const c = await toCounter(el);
    const store = c.store;

    emit(c, "retrieve-order", { id: "wo-1" });
    await flush(el);
    store.addProduct(coffee, "1"); // edit → dirty → re-sync attempted
    await el.updateComplete;

    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);

    expect(recordSale).toHaveBeenCalledOnce();
    expect(currentApi.updateWorkingOrder).not.toHaveBeenCalled();
    expect(ticket(el)).toBeNull();
    expect(counter(el)).not.toBeNull();
    expect(store.lines).toHaveLength(2); // basket intact — coffee×2 retrieved + coffee×1 edit
    const banner = alertShown(el)!;
    expect(banner.textContent).toContain(t("sale.error"));
    expect(appText(el)).not.toContain("server.internal"); // never leaks the raw code
  });

  it("shows sale.unconfirmed, basket kept, when the sale request got no answer", async () => {
    // A `recordSale` whose `fetch` rejects at the NETWORK level (a TypeError — the host never answered)
    // is not the same as a server that refused with a `{ code }` (#264): the operator must
    // check whether the sale went through before retrying, so the banner is `sale.unconfirmed`, not the
    // free-to-retry `sale.error`. Basket kept, still on the counter.
    const recordSale = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const { el } = await mountApp({ recordSale });
    const c = await toCounter(el);
    const store = c.store;
    store.addProduct(coffee, "1");
    await el.updateComplete;

    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);

    expect(ticket(el)).toBeNull();
    expect(counter(el)).not.toBeNull();
    expect(store.lines).toHaveLength(1);
    const banner = alertShown(el)!;
    expect(banner.textContent).toContain(t("sale.unconfirmed"));
  });

  it("a lost confirm-payment response leaves an edited order unconfirmed", async () => {
    const recordSale = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const { el } = await mountApp({ recordSale });
    const c = await toCounter(el);
    const store = c.store;

    emit(c, "retrieve-order", { id: "wo-1" });
    await flush(el);
    store.addProduct(coffee, "1"); // edit → dirty → the pre-pay sync is attempted
    await el.updateComplete;

    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);

    expect(recordSale).toHaveBeenCalledOnce();
    expect(ticket(el)).toBeNull();
    expect(counter(el)).not.toBeNull();
    expect(store.lines).toHaveLength(2);
    const banner = alertShown(el)!;
    expect(banner.textContent).toContain(t("sale.unconfirmed"));
    expect(banner.textContent).not.toContain(t("sale.error"));
  });

  it("walk-up pay retry: a re-tapped confirm sends the SAME store id (idempotent replay, never two ids)", async () => {
    // A lost pay response then an operator re-tap must replay against the same working-order id, not
    // mint a second one — otherwise a payment on a new bill files a second chained fiscal record
    // (the client holds the id stable across retries). The first attempt rejects (response
    // lost); the re-tap succeeds. Both must carry the identical store id.
    const recordSale = vi
      .fn()
      .mockRejectedValueOnce({ code: "sale.rejected" })
      .mockResolvedValueOnce(saleResult);
    const { el } = await mountApp({ recordSale });
    const c = await toCounter(el);
    const store = c.store;
    store.addProduct(coffee, "2");
    await el.updateComplete;
    const stableId = store.id;

    emit(c, "confirm-payment", { method: "cash", amount: "5" }); // first — rejects, basket intact
    await flush(el);
    emit(c, "confirm-payment", { method: "cash", amount: "5" }); // re-tap — succeeds
    await flush(el);

    expect(recordSale).toHaveBeenCalledTimes(2);
    // the SAME id both times (not two random uuids) — a re-tap replays rather than double-files.
    expect(recordSale.mock.calls[0]![2]).toBe(stableId);
    expect(recordSale.mock.calls[1]![2]).toBe(stableId);
  });

  it("Done clears the paid basket and returns to an empty counter", async () => {
    const { el } = await mountApp();
    const c = await toCounter(el);
    const store = c.store;
    store.addProduct(coffee, "2");
    await el.updateComplete;
    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);

    closeTicket(el);
    await flush(el);

    expect(counter(el)).not.toBeNull();
    expect(ticket(el)).toBeNull();
    expect(store.lines).toHaveLength(0);
  });

  it("park-order: parks the basket with its id + mapped lines + label, then empties it and stays on the counter", async () => {
    const { el } = await mountApp();
    const c = await toCounter(el);
    const store = c.store;
    store.addProduct(coffee, "2");
    await el.updateComplete;
    const parkedId = store.id; // captured BEFORE the park — clear() re-mints it on success

    emit(c, "park-order", { label: "Table 4" });
    await flush(el);

    expect(currentApi.parkOrder).toHaveBeenCalledWith({
      dining: "eat_in",
      id: parkedId,
      lines: [{ makeAt: null, menuItemId: "menu-item-cafe-0", quantity: "2" }],
      label: "Table 4",
    });
    // The basket is emptied and its id re-minted, ready for the next customer; still on the counter.
    expect(store.lines).toHaveLength(0);
    expect(store.id).not.toBe(parkedId);
    expect(counter(el)).not.toBeNull();
    expect(ticket(el)).toBeNull();
  });

  it("park-order: forwards an unlabelled park (label undefined)", async () => {
    const { el } = await mountApp();
    const c = await toCounter(el);
    c.store.addProduct(coffee, "2");
    await el.updateComplete;

    emit(c, "park-order", { label: undefined });
    await flush(el);

    expect(currentApi.parkOrder).toHaveBeenCalledWith({
      dining: "eat_in",
      id: expect.any(String),
      lines: [{ makeAt: null, menuItemId: "menu-item-cafe-0", quantity: "2" }],
      label: undefined,
    });
  });

  it.each([
    [{ code: "storage.disk_full", status: 507 }, () => codeMessage("storage.disk_full")],
    [{ code: "station.no_default", status: 409 }, () => codeMessage("station.no_default")],
    [{ code: "server.internal", status: 500 }, () => t("held.park_error")],
  ])("park-order refused %o shows that refusal's sentence", async (refused, shown) => {
    const { el } = await mountApp({ parkOrder: vi.fn().mockRejectedValue(refused) });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "2");
    await el.updateComplete;

    emit(c, "park-order", { label: "Table 4" });
    await flush(el);

    expect(alertShown(el)!.textContent!.trim()).toBe(shown());
  });

  it.each(["en-GB", "es-ES"])(
    "offers module recovery after invoice-first parking is refused (%s)",
    async (locale) => {
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue({ ...till, locale }),
        parkOrder: vi.fn().mockRejectedValue({
          code: "sif.allocation_invalid",
          reason: "conflict_requires_administrator",
          recoveryUrl: "/recovery/fiscal-conflict",
          status: 409,
        }),
      });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "2");
      await el.updateComplete;
      emit(c, "park-order", { label: "Table 4" });
      await flush(el);
      expect(recoveryLink(el)?.getAttribute("href")).toBe("/recovery/fiscal-conflict");
      expect(alertShown(el)!.textContent).toContain(t("recovery.issuance_stopped"));
    },
  );

  it.each([
    ["en-GB", "clock.unconfirmed"],
    ["es-ES", "clock.unconfirmed"],
  ])(
    "park-order refused by a clock stop says it can't be recorded (%s, %s)",
    async (locale, code) => {
      const { el } = await mountApp({
        parkOrder: vi.fn().mockRejectedValue({ code, status: 409 }),
      });
      await toCounter(el);
      setLocale(locale);
      await flush(el);
      const c = counter(el)!;
      expect(currentLocale()).toBe(locale);
      c.store.addProduct(coffee, "2");
      await el.updateComplete;

      emit(c, "park-order", { label: "Table 4" });
      await flush(el);

      expect(currentApi.parkOrder).toHaveBeenCalledOnce();
      const shown = alertShown(el)!.textContent!.trim();
      expect(shown).toBe(codeMessage(code, locale));
      expect(shown).not.toBe(codeMessage("server.internal", locale));
    },
  );

  it("a failed parkOrder keeps the counter and the basket, showing a non-fatal error", async () => {
    const { el } = await mountApp({
      parkOrder: vi.fn().mockRejectedValue({ code: "working_order.rejected" }),
    });
    const c = await toCounter(el);
    const store = c.store;
    store.addProduct(coffee, "2");
    await el.updateComplete;

    emit(c, "park-order", { label: "Table 4" });
    await flush(el);

    expect(currentApi.parkOrder).toHaveBeenCalledOnce();
    expect(ticket(el)).toBeNull();
    expect(counter(el)).not.toBeNull();
    expect(store.lines).toHaveLength(1); // basket intact — a failed park never loses the order
    const banner = alertShown(el)!;
    expect(banner.textContent).toContain(t("held.park_error"));
    expect(appText(el)).not.toContain("working_order.rejected"); // never leaks the code
  });

  it("park single-flight: a second park-order while the first is pending parks EXACTLY ONCE", async () => {
    // A re-entrant park (double-tap / laggy link) must not fire a second POST.
    const parkOrder = vi.fn(() => new Promise(() => {}));
    const { el } = await mountApp({ parkOrder });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "2");
    await el.updateComplete;

    emit(c, "park-order", { label: "Table 4" }); // first — raises the guard, awaits
    await el.updateComplete;
    emit(c, "park-order", { label: "Table 4" }); // second — guarded, a no-op
    await el.updateComplete;

    expect(parkOrder).toHaveBeenCalledOnce();
  });

  it("entering the counter loads the held-orders list and threads it to the counter", async () => {
    const { el } = await mountApp({
      listWorkingOrders: vi.fn().mockResolvedValue([heldSummary]),
    });
    const c = await toCounter(el);
    expect(currentApi.listWorkingOrders).toHaveBeenCalledOnce();
    expect(c.heldOrders).toEqual([heldSummary]);
  });

  it("park success: refreshes the held-orders list", async () => {
    const { el } = await mountApp();
    const c = await toCounter(el);
    c.store.addProduct(coffee, "2");
    await el.updateComplete;

    emit(c, "park-order", { label: "Table 4" });
    await flush(el);

    // once on entering the counter, once after the successful park.
    expect(currentApi.listWorkingOrders).toHaveBeenCalledTimes(2);
  });

  it("retrieve → edit → Hold re-syncs the edit via updateWorkingOrder instead of re-parking", async () => {
    // The server's park is IDEMPOTENT (a re-sent park with the same id REPLAYS the existing OPEN order
    // and inserts nothing — the re-sent basket is DISCARDED), so re-parking a RETRIEVED, EDITED order
    // would SILENTLY DISCARD the edit yet show success. So Hold must mirror the pay/place paths: route a
    // PERSISTED order through `syncIfDirty` (`updateWorkingOrder`), never `parkOrder`.
    const updateWorkingOrder = vi.fn().mockResolvedValue({ revision: 4 });
    const parkOrder = vi.fn().mockResolvedValue({ id: "wo-1", orderNumber: 5 });
    const { el } = await mountApp({ updateWorkingOrder, parkOrder });
    const c = await toCounter(el);
    const store = c.store;

    emit(c, "retrieve-order", { id: "wo-1" });
    await flush(el);
    expect(store.persisted).toBe(true); // a retrieved order is persisted server-side

    store.addProduct(coffee, "1"); // the edit AFTER retrieve → the basket is dirty
    await el.updateComplete;

    emit(c, "park-order", { label: "Table 4" });
    await flush(el);

    // The edit is re-locked via updateWorkingOrder (coffee×2 retrieved + coffee×1 edit), under the order's
    // id and label — NOT re-parked (a re-park would idempotently replay and discard the edit).
    expect(updateWorkingOrder).toHaveBeenCalledWith("wo-1", {
      dining: "eat_in",
      lines: [
        { makeAt: null, menuItemId: "menu-item-cafe-0", quantity: "2" },
        { makeAt: null, menuItemId: "menu-item-cafe-0", quantity: "1" },
      ],
      label: "Table 4",
      revision: 3,
      expectedEdit: null,
    });
    expect(parkOrder).not.toHaveBeenCalled();
    // Success path: the basket empties and stays on the counter (a hold is not a completed sale).
    expect(store.lines).toHaveLength(0);
    expect(counter(el)).not.toBeNull();
    expect(ticket(el)).toBeNull();
  });

  it("an edited retrieved basket held with a new label saves its lines too", async () => {
    const setWorkingOrderLabel = vi.fn().mockResolvedValue({ revision: 4 });
    const { el } = await mountApp({ setWorkingOrderLabel });
    const c = await toCounter(el);
    emit(c, "retrieve-order", { id: "wo-1" });
    await flush(el);
    c.store.addProduct(coffee, "1");
    await el.updateComplete;
    emit(c, "park-order", { label: "Ana" });
    await flush(el);
    expect(currentApi.updateWorkingOrder).toHaveBeenCalledExactlyOnceWith("wo-1", {
      dining: "eat_in",
      lines: [
        { makeAt: null, menuItemId: "menu-item-cafe-0", quantity: "2" },
        { makeAt: null, menuItemId: "menu-item-cafe-0", quantity: "1" },
      ],
      label: "Ana",
      revision: 3,
      expectedEdit: null,
    });
    expect(setWorkingOrderLabel).not.toHaveBeenCalled();
    expect(c.store.lines).toHaveLength(0);
  });

  it("a closed order's label-only Hold shows stale instead of asking to retry", async () => {
    const setWorkingOrderLabel = vi.fn().mockRejectedValue({ code: "working_order.not_open" });
    const { el } = await mountApp({ setWorkingOrderLabel });
    const c = await toCounter(el);
    emit(c, "retrieve-order", { id: "wo-1" });
    await flush(el);
    emit(c, "park-order", { label: "Ana" });
    await flush(el);
    expect(c.store.lines).toHaveLength(1);
    expect(alertShown(el)!.textContent).toContain(t("held.stale"));
  });

  it("a label-only Hold reply after logout keeps the basket", async () => {
    let answer!: (value: { revision: number }) => void;
    const pending = new Promise<{ revision: number }>((resolve) => {
      answer = resolve;
    });
    const setWorkingOrderLabel = vi.fn().mockReturnValue(pending);
    const { el } = await mountApp({ setWorkingOrderLabel });
    const c = await toCounter(el);
    emit(c, "retrieve-order", { id: "wo-1" });
    await flush(el);
    const store = c.store;
    emit(c, "park-order", { label: "Ana" });
    await flush(el);
    expect(setWorkingOrderLabel).toHaveBeenCalledOnce();
    emit(c, "park-order", { label: "Ana" });
    await flush(el);
    expect(setWorkingOrderLabel).toHaveBeenCalledOnce();
    emit(c, "logout");
    await flush(el);
    answer({ revision: 4 });
    await flush(el);
    expect(store.lines).toHaveLength(1);
    expect(store.revision).toBe(3);
    expect(store.label).toBe("Table 4");
  });

  it("a stale label-only Hold reloads the order without clearing it", async () => {
    const setWorkingOrderLabel = vi.fn().mockRejectedValue({ code: "working_order.out_of_date" });
    const { el } = await mountApp({ setWorkingOrderLabel });
    const c = await toCounter(el);
    emit(c, "retrieve-order", { id: "wo-1" });
    await flush(el);
    emit(c, "park-order", { label: "Ana" });
    await flush(el);
    expect(currentApi.retrieveWorkingOrder).toHaveBeenCalledTimes(2);
    expect(c.store.lines).toHaveLength(1);
    expect(alertShown(el)!.textContent).toContain(t("held.changed_elsewhere"));
  });

  it.each([undefined, "Table 4"])(
    "an unchanged label %s re-holds without a label write",
    async (label) => {
      const setWorkingOrderLabel = vi.fn().mockResolvedValue({ revision: 4 });
      const { el } = await mountApp({ setWorkingOrderLabel });
      const c = await toCounter(el);
      emit(c, "retrieve-order", { id: "wo-1" });
      await flush(el);
      emit(c, "park-order", { label });
      await flush(el);
      expect(setWorkingOrderLabel).not.toHaveBeenCalled();
      expect(currentApi.updateWorkingOrder).not.toHaveBeenCalled();
      expect(c.store.lines).toHaveLength(0);
    },
  );

  it("a failed label-only Hold retains the retrieved basket", async () => {
    const setWorkingOrderLabel = vi.fn().mockRejectedValue({ code: "working_order.rejected" });
    const { el } = await mountApp({ setWorkingOrderLabel });
    const c = await toCounter(el);
    emit(c, "retrieve-order", { id: "wo-1" });
    await flush(el);
    emit(c, "park-order", { label: "Ana" });
    await flush(el);
    expect(setWorkingOrderLabel).toHaveBeenCalledOnce();
    expect(c.store.lines).toHaveLength(1);
    expect(c.store.label).toBe("Table 4");
    expect(currentApi.updateWorkingOrder).not.toHaveBeenCalled();
    expect(alertShown(el)!.textContent).toContain(t("held.park_error"));
  });

  it("re-holding a clean retrieved order saves a typed label without sending lines", async () => {
    const setWorkingOrderLabel = vi.fn().mockResolvedValue({ revision: 4 });
    const { el } = await mountApp({ setWorkingOrderLabel });
    const c = await toCounter(el);
    emit(c, "retrieve-order", { id: "wo-1" });
    await flush(el);
    expect(c.store.dirty).toBe(false);
    emit(c, "park-order", { label: "Ana" });
    await flush(el);
    expect(setWorkingOrderLabel).toHaveBeenCalledExactlyOnceWith("wo-1", {
      label: "Ana",
      revision: 3,
      expectedEdit: null,
    });
    expect(currentApi.updateWorkingOrder).not.toHaveBeenCalled();
    expect(currentApi.parkOrder).not.toHaveBeenCalled();
    expect(c.store.lines).toHaveLength(0);
  });

  it("retrieve → (no edit) → Hold does not re-park an unedited retrieved order", async () => {
    // A retrieved order tapped straight to Hold has nothing to save — and must STILL not re-park,
    // because an idempotent re-park is a needless round trip that only replays the already-stored order.
    // `syncIfDirty` no-ops on a clean basket (`persisted && !dirty`), so neither `updateWorkingOrder`
    // nor `parkOrder` fires; the basket clears so the operator can move on.
    const updateWorkingOrder = vi.fn().mockResolvedValue({ revision: 4 });
    const parkOrder = vi.fn().mockResolvedValue({ id: "wo-1", orderNumber: 5 });
    const { el } = await mountApp({ updateWorkingOrder, parkOrder });
    const c = await toCounter(el);
    const store = c.store;

    emit(c, "retrieve-order", { id: "wo-1" });
    await flush(el);
    expect(store.persisted).toBe(true);
    expect(store.dirty).toBe(false); // retrieved but never edited

    emit(c, "park-order", { label: "Table 4" });
    await flush(el);

    expect(parkOrder).not.toHaveBeenCalled();
    expect(updateWorkingOrder).not.toHaveBeenCalled();
    expect(store.lines).toHaveLength(0);
    expect(counter(el)).not.toBeNull();
  });

  it("retrieve → edit → Hold with a BLANK label keeps the retrieved order's name, does not wipe it", async () => {
    // The Hold field opens BLANK, so `park-order` carries `label: undefined`. `updateWorkingOrder` writes
    // `label ?? null`, so forwarding that undefined would WIPE the retrieved order's name ("Table 4" → NULL)
    // — anonymising it in the cross-till held list. The persisted branch falls back to the STORED label,
    // so a blank re-hold preserves the name. (A typed label still renames — the case above.)
    const updateWorkingOrder = vi.fn().mockResolvedValue({ revision: 4 });
    const parkOrder = vi.fn().mockResolvedValue({ id: "wo-1", orderNumber: 5 });
    const { el } = await mountApp({ updateWorkingOrder, parkOrder });
    const c = await toCounter(el);
    const store = c.store;

    emit(c, "retrieve-order", { id: "wo-1" });
    await flush(el);
    expect(store.label).toBe("Table 4"); // loadFrom adopted the retrieved order's name

    store.addProduct(coffee, "1"); // edit AFTER retrieve → dirty
    await el.updateComplete;

    emit(c, "park-order", { label: undefined }); // the blank Hold field
    await flush(el);

    // The stored "Table 4" is preserved, NOT wiped — updateWorkingOrder carries the name, not undefined.
    expect(updateWorkingOrder).toHaveBeenCalledWith("wo-1", {
      dining: "eat_in",
      lines: [
        { makeAt: null, menuItemId: "menu-item-cafe-0", quantity: "2" },
        { makeAt: null, menuItemId: "menu-item-cafe-0", quantity: "1" },
      ],
      label: "Table 4",
      revision: 3,
      expectedEdit: null,
    });
    expect(parkOrder).not.toHaveBeenCalled();
  });

  it("retrieve → edit → Hold surfaces held.park_error and keeps the basket when the update fails", async () => {
    // A REAL `updateWorkingOrder` failure (not the `working_order.not_open` that `syncIfDirty`
    // swallows) must surface the same non-fatal `held.park_error` banner and leave the basket intact, as
    // the fresh-walk-up park does (see "a failed parkOrder keeps the counter and the basket").
    const updateWorkingOrder = vi.fn().mockRejectedValue({ code: "working_order.rejected" });
    const parkOrder = vi.fn().mockResolvedValue({ id: "wo-1", orderNumber: 5 });
    const { el } = await mountApp({ updateWorkingOrder, parkOrder });
    const c = await toCounter(el);
    const store = c.store;

    emit(c, "retrieve-order", { id: "wo-1" });
    await flush(el);
    store.addProduct(coffee, "1"); // edit → dirty, so syncIfDirty attempts the update
    await el.updateComplete;

    emit(c, "park-order", { label: "Table 4" });
    await flush(el);

    expect(updateWorkingOrder).toHaveBeenCalledOnce();
    expect(parkOrder).not.toHaveBeenCalled();
    expect(store.lines).toHaveLength(2); // basket intact (not cleared) so the operator can retry
    expect(counter(el)).not.toBeNull();
    const banner = alertShown(el)!;
    expect(banner.textContent).toContain(t("held.park_error"));
  });

  it("retrieve-order: fetches, maps productId→OrderLine via products, loads it under the order's id", async () => {
    const { el } = await mountApp();
    const c = await toCounter(el);
    const store = c.store;

    emit(c, "retrieve-order", { id: "wo-1" });
    await flush(el);

    expect(currentApi.retrieveWorkingOrder).toHaveBeenCalledWith("wo-1");
    // the retrieved order's own id is adopted (so paying it later keys the same idempotency slot)
    expect(store.id).toBe("wo-1");
    expect(store.label).toBe("Table 4");
    expect(store.lines).toHaveLength(1);
    expect(store.lines[0]!.product).toMatchObject({
      id: "cafe",
      productId: "cafe",
      menuItemId: "menu-item-cafe-0",
      unitPrice: "1.50",
    });
    expect(counter(el)).not.toBeNull();
    expect(ticket(el)).toBeNull();
  });

  it("retrieve-order resolves the stored menu-item identity when one product has two offers", async () => {
    const homeFields = {
      orderable: true,
      endedPeriodName: null,
      audience: "customer" as const,
      structure: { members: [] },
      home: {
        shortcuts: [],
        order: DEFAULT_HOME_ORDER,
      },
    };
    const zoneOffers = {
      service: {
        open: true,
        zoneOpen: true,
        periodName: null,
        periodOccurrenceKey: null,
        keepOpen: null,
        closedZoneName: null,
      },
      context: {
        dining: null,
        departmentName: "Restaurant",
        zoneId: "zone-counter",
        departmentId: "department-bar",
        serviceMode: "prepay",
      },
      defaultMenuId: "menu-standard",
      menus: [
        {
          id: "menu-standard",
          name: "Standard",
          isDefault: true,
          versionId: "version-standard",
          ...homeFields,
        },
        {
          id: "menu-happy",
          name: "Happy hour",
          isDefault: false,
          versionId: "version-happy",
          ...homeFields,
        },
      ],
      offers: [
        {
          ...fixtureOffers({
            menus: [{ id: "menu-standard", name: "Standard", isDefault: true }],
            products: [{ ...coffee, id: "negroni", unitPrice: "9.00" }],
          }).offers[0]!,
          id: "offer-standard",
          productId: "negroni",
          menuId: "menu-standard",
          menuName: "Standard",
          grossPrice: "9.00",
        },
        {
          ...fixtureOffers({
            menus: [{ id: "menu-happy", name: "Happy hour", isDefault: true }],
            products: [{ ...coffee, id: "negroni", unitPrice: "7.00" }],
          }).offers[0]!,
          id: "offer-happy",
          productId: "negroni",
          menuId: "menu-happy",
          menuName: "Happy hour",
          grossPrice: "7.00",
        },
      ],
    } satisfies ZoneOffers;
    const { el } = await mountApp({
      getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFor(zoneOffers)),
      listDefaultZoneOffers: vi.fn().mockResolvedValue(zoneOffers),
      retrieveWorkingOrder: vi.fn().mockResolvedValue({
        zoneId: null,
        kitchenNote: {
          scope: { workingOrderId: "wo-happy" },
          note: null,
          revision: 0,
          ownerRevision: 0,
        },
        id: "wo-happy",
        orderNumber: 8,
        label: null,
        discounts: [],
        lines: [{ menuItemId: "offer-happy", productId: "negroni", quantity: "1.000" }],
      }),
    });
    const c = await toCounter(el);

    emit(c, "retrieve-order", { id: "wo-happy" });
    await flush(el);

    expect(c.store.lines[0]!.product).toMatchObject({
      id: "negroni",
      menuItemId: "offer-happy",
      unitPrice: "7.00",
    });
  });

  it("retrieve-order keeps a snapshotted offer that is no longer in the live zone menu", async () => {
    const storedProduct: TillProduct = {
      id: "seasonal-soup",
      productId: "seasonal-soup",
      menuItemId: "offer-seasonal-soup",
      name: "Seasonal soup",
      customerName: { en: "Seasonal soup for the customer" },
      pricingUnit: "each",
      unitPrice: "8.50",
      category: "Starter",
      allergens: null,
      menuId: "menu-winter",
      menuName: "Winter menu",
      diet: null,
      dietOverride: null,
      courseId: null,
    };
    const { el } = await mountApp({
      listDefaultZoneOffers: vi.fn().mockResolvedValue({
        service: {
          open: true,
          zoneOpen: true,
          periodName: null,
          periodOccurrenceKey: null,
          keepOpen: null,
          closedZoneName: null,
        },
        context: {
          departmentName: "Restaurant",
          zoneId: "zone-counter",
          departmentId: "department-default",
          serviceMode: "prepay",
        },
        defaultMenuId: null,
        menus: [],
        offers: [],
      }),
      retrieveWorkingOrder: vi.fn().mockResolvedValue({
        zoneId: null,
        kitchenNote: {
          scope: { workingOrderId: "wo-seasonal" },
          note: null,
          revision: 0,
          ownerRevision: 0,
        },
        id: "wo-seasonal",
        orderNumber: 9,
        label: null,
        discounts: [],
        lines: [
          {
            menuItemId: "offer-seasonal-soup",
            productId: "seasonal-soup",
            quantity: "1.000",
            product: storedProduct,
          },
        ],
      }),
    });
    const c = await toCounter(el);

    emit(c, "retrieve-order", { id: "wo-seasonal" });
    await flush(el);

    expect(c.store.lines).toEqual([{ product: storedProduct, quantity: "1", notOffered: true }]);
    const basket = counterBody(el)!.shadowRoot!.querySelector("till-basket")!.shadowRoot!;
    expect(basket.querySelector("[data-draft-row]")!.textContent).toContain(
      t("basket.not_offered"),
    );
    expect(alertShown(el)).toBeNull();
  });

  it("retrieve-order judges a line against the offer of the area the order was parked in, not the counter's", async () => {
    const { el, c } = await terraceRetrieve();

    emit(c, "retrieve-order", { id: "wo-terrace" });
    await flush(el);

    expect(c.store.lines).toHaveLength(1);
    expect(c.store.lines[0]!.notOffered).toBeUndefined();
    const basket = counterBody(el)!.shadowRoot!.querySelector("till-basket")!.shadowRoot!;
    expect(basket.querySelector("[data-draft-row]")!.textContent).not.toContain(
      t("basket.not_offered"),
    );
  });

  it("retrieve-order refuses an order whose own area's offer cannot be read, rather than judging it by the counter's", async () => {
    const { el, c } = await terraceRetrieve({
      listZoneOffers: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    const id = c.store.id;

    emit(c, "retrieve-order", { id: "wo-terrace" });
    await flush(el);

    expect(c.store.id).toBe(id);
    expect(c.store.lines).toHaveLength(0);
    expect(alertShown(el)!.textContent!.trim()).toBe(t("held.open_failed"));
  });

  it("retrieve-order says to try again, not that the order is gone, when the order's read fails for another reason", async () => {
    const { el } = await mountApp({
      retrieveWorkingOrder: vi.fn().mockRejectedValue({ code: "server.internal", status: 500 }),
      listWorkingOrders: vi.fn().mockResolvedValue([heldSummary]),
    });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "2");
    await el.updateComplete;

    emit(c, "retrieve-order", { id: "wo-1" });
    await discardBasketChanges(el);

    expect(alertShown(el)!.textContent!.trim()).toBe(t("held.open_failed"));
    expect(c.store.lines).toHaveLength(1);
    expect(c.store.lines[0]!.product).toBe(coffee);
  });

  it.each(["service_zone.not_allowed", "device_profile.no_service_zone"])(
    "retrieve-order says what %s means, not to try again, when the device's profile may not open the order",
    async (code) => {
      const { el } = await mountApp({
        retrieveWorkingOrder: vi.fn().mockRejectedValue({ code, status: 403 }),
        listWorkingOrders: vi.fn().mockResolvedValue([heldSummary]),
      });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "2");
      await el.updateComplete;

      emit(c, "retrieve-order", { id: "wo-1" });
      await discardBasketChanges(el);

      expect(alertShown(el)!.textContent!.trim()).toBe(codeMessage(code));
      expect(c.store.lines).toHaveLength(1);
      expect(c.store.lines[0]!.product).toBe(coffee);
    },
  );

  /** Runs `body`, answering with every promise rejection nobody handled while it ran. */
  async function unhandledDuring(body: () => Promise<void>): Promise<unknown[]> {
    const rejections: unknown[] = [];
    const onRejection = (event: PromiseRejectionEvent): void => {
      rejections.push(event.reason);
      event.preventDefault();
    };
    window.addEventListener("unhandledrejection", onRejection);
    try {
      await body();
    } finally {
      window.removeEventListener("unhandledrejection", onRejection);
    }
    return rejections;
  }

  it("retrieve-order refuses the order when the area the held list names cannot be read and the order is still there", async () => {
    let answer!: (order: HeldOrder) => void;
    const { el, c } = await terraceRetrieve({
      listWorkingOrders: vi
        .fn()
        .mockResolvedValue([{ ...heldSummary, id: "wo-terrace", zoneId: "zone-terrace" }]),
      retrieveWorkingOrder: vi.fn(() => new Promise<HeldOrder>((resolve) => (answer = resolve))),
    });
    const id = c.store.id;
    (currentApi.listZoneOffers as ReturnType<typeof vi.fn>).mockImplementation(async () => {
      throw new TypeError("Failed to fetch");
    });

    const rejections = await unhandledDuring(async () => {
      emit(c, "retrieve-order", { id: "wo-terrace" });
      // The area's read fails while the order's is still out.
      await flush(el);
      await flush(el);
      answer(terraceOrder());
      await flush(el);
      await flush(el);
    });

    expect(rejections).toEqual([]);
    expect(c.store.id).toBe(id);
    expect(c.store.lines).toHaveLength(0);
    expect(alertShown(el)!.textContent!.trim()).toBe(t("held.open_failed"));
  });

  it("retrieve-order judges a moved order by its new area when the area the held list names cannot be read", async () => {
    let answer!: (order: HeldOrder) => void;
    const { el, c, listZoneOffers } = await terraceRetrieve({
      listWorkingOrders: vi
        .fn()
        .mockResolvedValue([{ ...heldSummary, id: "wo-terrace", zoneId: "zone-bar" }]),
      retrieveWorkingOrder: vi.fn(() => new Promise<HeldOrder>((resolve) => (answer = resolve))),
    });
    const terrace = listZoneOffers.getMockImplementation()!;
    listZoneOffers.mockImplementation(async (zoneId: string) => {
      if (zoneId === "zone-bar") throw new TypeError("Failed to fetch");
      return terrace(zoneId);
    });

    const rejections = await unhandledDuring(async () => {
      emit(c, "retrieve-order", { id: "wo-terrace" });
      await flush(el);
      await flush(el);
      answer(terraceOrder());
      await flush(el);
      await flush(el);
    });

    expect(rejections).toEqual([]);
    expect(listZoneOffers.mock.calls.map(([zoneId]) => zoneId)).toEqual([
      "zone-bar",
      "zone-terrace",
    ]);
    expect(c.store.id).toBe("wo-terrace");
    expect(c.store.lines.map((line) => line.notOffered)).toEqual([undefined]);
    expect(alertShown(el)).toBeNull();
  });

  it("retrieve-order reads the area's offer the held list names while the order is still being read", async () => {
    let answer!: (order: HeldOrder) => void;
    const { el, c, listZoneOffers } = await terraceRetrieve({
      listWorkingOrders: vi
        .fn()
        .mockResolvedValue([{ ...heldSummary, id: "wo-terrace", zoneId: "zone-terrace" }]),
      retrieveWorkingOrder: vi.fn(() => new Promise<HeldOrder>((resolve) => (answer = resolve))),
    });

    emit(c, "retrieve-order", { id: "wo-terrace" });
    await flush(el);
    expect(listZoneOffers.mock.calls.map(([zoneId]) => zoneId)).toEqual(["zone-terrace"]);

    answer(terraceOrder());
    await flush(el);
    expect(listZoneOffers).toHaveBeenCalledOnce();
    expect(c.store.lines.map((line) => line.notOffered)).toEqual([undefined]);
  });

  it("retrieve-order reads the area the order is in when it has moved since the held list was read", async () => {
    const { el, c, listZoneOffers } = await terraceRetrieve({
      listWorkingOrders: vi
        .fn()
        .mockResolvedValue([{ ...heldSummary, id: "wo-terrace", zoneId: "zone-bar" }]),
    });

    emit(c, "retrieve-order", { id: "wo-terrace" });
    await flush(el);

    expect(listZoneOffers.mock.calls.map(([zoneId]) => zoneId)).toEqual([
      "zone-bar",
      "zone-terrace",
    ]);
    expect(c.store.lines.map((line) => line.notOffered)).toEqual([undefined]);
  });

  it("retrieve-order: an each quantity is held without trailing zeros; a weight keeps its decimals", async () => {
    const { el } = await mountApp({
      listDefaultZoneOffers: vi
        .fn()
        .mockResolvedValue(fixtureOffers({ menus: [defaultMenu], products: [coffee, ham] })),
      retrieveWorkingOrder: vi.fn().mockResolvedValue({
        zoneId: null,
        kitchenNote: {
          scope: { workingOrderId: "wo-1" },
          note: null,
          revision: 0,
          ownerRevision: 0,
        },
        id: "wo-1",
        orderNumber: 5,
        label: null,
        discounts: [],
        lines: [
          { menuItemId: "menu-item-cafe-0", productId: "cafe", quantity: "2.000" },
          { menuItemId: "menu-item-jamon", productId: "jamon", quantity: "0.320" },
        ],
      }),
    });
    const c = await toCounter(el);

    emit(c, "retrieve-order", { id: "wo-1" });
    await flush(el);

    const store = c.store;
    expect(store.lines).toHaveLength(2);
    // each: the three-place "2.000" is cleaned to "2" for display; re-pricing is unaffected
    expect(store.lines[0]!.quantity).toBe("2");
    // weight: decimals are kept verbatim
    expect(store.lines[1]!.quantity).toBe("0.320");
  });

  it("retrieve-order: drops a line whose product no longer resolves and shows a non-fatal held.product_gone", async () => {
    const { el } = await mountApp({
      retrieveWorkingOrder: vi.fn().mockResolvedValue({
        zoneId: null,
        kitchenNote: {
          scope: { workingOrderId: "wo-1" },
          note: null,
          revision: 0,
          ownerRevision: 0,
        },
        id: "wo-1",
        orderNumber: 5,
        label: "Table 4",
        discounts: [],
        lines: [
          { menuItemId: "menu-item-cafe-0", productId: "cafe", quantity: "1.000" },
          { menuItemId: "menu-item-ghost", productId: "ghost", quantity: "1.000" }, // deactivated since the order was parked
        ],
      }),
    });
    const c = await toCounter(el); // products default to [coffee] — "ghost" won't resolve
    const store = c.store;

    emit(c, "retrieve-order", { id: "wo-1" });
    await flush(el);

    // the unresolved line is dropped; the rest of the order is loaded
    expect(store.lines).toHaveLength(1);
    expect(store.lines[0]!.product).toMatchObject({
      id: "cafe",
      productId: "cafe",
      menuItemId: "menu-item-cafe-0",
      unitPrice: "1.50",
    });
    const banner = alertShown(el)!;
    expect(banner.textContent).toContain(t("held.product_gone"));
    expect(counter(el)).not.toBeNull();
  });

  for (const locale of ["en-GB", "es-ES"])
    for (const theme of ["light", "dark"] as const)
      for (const width of [390, 1280])
        it(`retrieve-order: does not replace a missing menu offer with a live product match, ${locale}, ${theme}, ${width}`, async () => {
          const size = { width: window.innerWidth, height: window.innerHeight };
          const previousLocale = currentLocale();
          await page.viewport(width, 900);
          try {
            const { el } = await mountApp(
              {
                getTill: vi.fn().mockResolvedValue({ ...till, locale }),
                retrieveWorkingOrder: vi.fn().mockResolvedValue({
                  zoneId: null,
                  kitchenNote: {
                    scope: { workingOrderId: "wo-missing-offer" },
                    note: null,
                    revision: 0,
                    ownerRevision: 0,
                  },
                  id: "wo-missing-offer",
                  orderNumber: 5,
                  label: null,
                  revision: 0,
                  discounts: [],
                  lines: [
                    { menuItemId: "menu-item-cafe-0", productId: "cafe", quantity: "1.000" },
                    { productId: "cafe", quantity: "2.000" },
                  ],
                }),
              },
              theme,
            );
            const c = await toCounter(el);
            expect(currentLocale()).toBe(locale);

            emit(c, "retrieve-order", { id: "wo-missing-offer" });
            await flush(el);

            expect(c.store.lines.map((line) => line.quantity)).toEqual(["1"]);
            expect(alertShown(el)!.textContent).toContain(t("held.product_gone"));
            await page.screenshot({
              path: `__screenshots__/a988-held-offer/${locale}-${theme}-${width}.png`,
            });
          } finally {
            setLocale(previousLocale);
            await page.viewport(size.width, size.height);
          }
        });

  it("retrieve-order: drops a line whose product is null beside an offered line", async () => {
    const { el } = await mountApp({
      retrieveWorkingOrder: vi.fn().mockResolvedValue({
        zoneId: null,
        kitchenNote: {
          scope: { workingOrderId: "wo-null" },
          note: null,
          revision: 0,
          ownerRevision: 0,
        },
        id: "wo-null",
        orderNumber: 5,
        label: null,
        revision: 0,
        discounts: [],
        lines: [
          { menuItemId: "menu-item-cafe-0", productId: "cafe", quantity: "1.000" },
          { productId: null, quantity: "1.000", makeAt: null, optionSnapshots: [] },
        ],
      }),
    });
    const c = await toCounter(el);
    emit(c, "retrieve-order", { id: "wo-null" });
    await flush(el);
    expect(c.store.lines.map((line) => line.quantity)).toEqual(["1"]);
    expect(alertShown(el)!.textContent).toContain(t("held.product_gone"));
  });

  it("retrieve-order: refreshes the held-orders list after loading", async () => {
    const { el } = await mountApp({
      listWorkingOrders: vi
        .fn()
        .mockResolvedValueOnce([heldSummary]) // on entering the counter
        .mockResolvedValueOnce([]), // after the retrieve
    });
    const c = await toCounter(el);
    expect(c.heldOrders).toEqual([heldSummary]);

    emit(c, "retrieve-order", { id: "wo-1" });
    await flush(el);

    expect(currentApi.listWorkingOrders).toHaveBeenCalledTimes(2);
    expect(c.heldOrders).toEqual([]);
  });

  it("discard-order: abandons the order and refreshes the held-orders list", async () => {
    const { el } = await mountApp();
    const c = await toCounter(el);

    emit(c, "discard-order", { id: "wo-1" });
    await flush(el);

    expect(currentApi.abandonWorkingOrder).toHaveBeenCalledWith("wo-1", null);
    // once on entering the counter, once after the discard.
    expect(currentApi.listWorkingOrders).toHaveBeenCalledTimes(2);
  });

  it("retrieve-order: a stale row (order gone on another till) shows held.stale, refreshes, keeps the basket, leaks no code", async () => {
    const { el } = await mountApp({
      retrieveWorkingOrder: vi.fn().mockRejectedValue({ code: "working_order.not_found" }),
      listWorkingOrders: vi
        .fn()
        .mockResolvedValueOnce([heldSummary]) // on entering the counter
        .mockResolvedValueOnce([]), // recovery refresh drops the vanished row
    });
    const c = await toCounter(el);
    expect(c.heldOrders).toEqual([heldSummary]);
    const store = c.store;
    store.addProduct(coffee, "2"); // a basket already in progress
    await el.updateComplete;

    emit(c, "retrieve-order", { id: "wo-1" });
    await discardBasketChanges(el);

    // non-fatal, translated banner — never the raw code
    const banner = alertShown(el)!;
    expect(banner.textContent).toContain(t("held.stale"));
    expect(appText(el)).not.toContain("working_order.not_found");
    // the vanished order drops off the list on the recovery refresh
    expect(currentApi.listWorkingOrders).toHaveBeenCalledTimes(2);
    expect(c.heldOrders).toEqual([]);
    // the in-progress basket is UNTOUCHED — loadFrom never ran on the rejected retrieve
    expect(store.lines).toHaveLength(1);
    expect(store.lines[0]!.product).toBe(coffee);
    expect(counter(el)).not.toBeNull();
    expect(ticket(el)).toBeNull();
  });

  it("discard-order: a stale row (order gone on another till) shows held.stale, refreshes, leaks no code", async () => {
    const { el } = await mountApp({
      abandonWorkingOrder: vi.fn().mockRejectedValue({ code: "working_order.not_open" }),
      listWorkingOrders: vi
        .fn()
        .mockResolvedValueOnce([heldSummary]) // on entering the counter
        .mockResolvedValueOnce([]), // recovery refresh drops the vanished row
    });
    const c = await toCounter(el);
    expect(c.heldOrders).toEqual([heldSummary]);

    emit(c, "discard-order", { id: "wo-1" });
    await flush(el);

    expect(currentApi.abandonWorkingOrder).toHaveBeenCalledWith("wo-1", null);
    const banner = alertShown(el)!;
    expect(banner.textContent).toContain(t("held.stale"));
    expect(appText(el)).not.toContain("working_order.not_open");
    // the recovery refresh runs even though the discard rejected, so the stale row drops off
    expect(currentApi.listWorkingOrders).toHaveBeenCalledTimes(2);
    expect(c.heldOrders).toEqual([]);
  });

  it.each([
    [{ code: "storage.disk_full", status: 507 }, () => codeMessage("storage.disk_full")],
    [
      { code: "fiscal.chain_handed_over", status: 409, nodeId: "this-box" },
      () => codeMessage("fiscal.chain_handed_over"),
    ],
    [{ code: "server.internal", status: 500 }, () => t("held.stale")],
  ])("discard-order refused %o shows that refusal's sentence", async (refused, shown) => {
    const { el } = await mountApp({
      abandonWorkingOrder: vi.fn().mockRejectedValue(refused),
      listWorkingOrders: vi.fn().mockResolvedValue([heldSummary]),
    });
    const c = await toCounter(el);

    emit(c, "discard-order", { id: "wo-1" });
    await flush(el);

    expect(alertShown(el)!.textContent!.trim()).toBe(shown());
  });

  it.each([
    ["en-GB", "clock.unconfirmed"],
    ["es-ES", "clock.unconfirmed"],
  ])(
    "discard-order refused by a clock stop says it can't be recorded (%s, %s)",
    async (locale, code) => {
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue({ ...till, locale }),
        abandonWorkingOrder: vi.fn().mockRejectedValue({ code, status: 409 }),
        listWorkingOrders: vi.fn().mockResolvedValue([heldSummary]),
      });
      const c = await toCounter(el);
      expect(currentLocale()).toBe(locale);

      emit(c, "discard-order", { id: "wo-1" });
      await flush(el);

      const shown = alertShown(el)!.textContent!.trim();
      expect(shown).toBe(codeMessage(code, locale));
      expect(shown).not.toBe(codeMessage("server.internal", locale));
    },
  );

  it("discard-order: refused for an order still holding money, says to give it back, and refreshes", async () => {
    const { el } = await mountApp({
      abandonWorkingOrder: vi
        .fn()
        .mockRejectedValue({ code: "bill.payments_received", status: 409, workingOrderId: "wo-1" }),
      listWorkingOrders: vi.fn().mockResolvedValue([heldSummary]),
    });
    const c = await toCounter(el);

    emit(c, "discard-order", { id: "wo-1" });
    await flush(el);

    expect(currentApi.abandonWorkingOrder).toHaveBeenCalledWith("wo-1", null);
    const banner = alertShown(el)!;
    expect(banner.textContent).toContain(t("held.discard_holds_money"));
    expect(banner.textContent).not.toContain(t("held.stale"));
    expect(banner.textContent).not.toContain(codeMessage("bill.payments_received"));
    expect(appText(el)).not.toContain("bill.payments_received");
    expect(currentApi.listWorkingOrders).toHaveBeenCalledTimes(2);
    expect(c.heldOrders).toEqual([heldSummary]);
  });

  it("discard-order: a money refusal for an order the refreshed list no longer holds shows held.stale", async () => {
    const { el } = await mountApp({
      abandonWorkingOrder: vi
        .fn()
        .mockRejectedValue({ code: "bill.payments_received", status: 409, workingOrderId: "wo-1" }),
      listWorkingOrders: vi.fn().mockResolvedValueOnce([heldSummary]).mockResolvedValue([]),
    });
    const c = await toCounter(el);
    expect(c.heldOrders).toEqual([heldSummary]);

    emit(c, "discard-order", { id: "wo-1" });
    await flush(el);

    const banner = alertShown(el)!;
    expect(banner.textContent).toContain(t("held.stale"));
    expect(banner.textContent).not.toContain(t("held.discard_holds_money"));
    expect(currentApi.listWorkingOrders).toHaveBeenCalledTimes(2);
    expect(c.heldOrders).toEqual([]);
  });

  it("discard-order: refused while a card payment is under way, says so in that code's own words, and refreshes", async () => {
    const { el } = await mountApp({
      abandonWorkingOrder: vi.fn().mockRejectedValue({
        code: "order.payment_in_flight",
        status: 409,
        workingOrderId: "wo-1",
      }),
      listWorkingOrders: vi.fn().mockResolvedValue([heldSummary]),
    });
    const c = await toCounter(el);

    emit(c, "discard-order", { id: "wo-1" });
    await flush(el);

    const banner = alertShown(el)!;
    expect(banner.textContent).toContain(codeMessage("order.payment_in_flight"));
    expect(banner.textContent).not.toContain(t("held.stale"));
    expect(appText(el)).not.toContain("order.payment_in_flight");
    expect(currentApi.listWorkingOrders).toHaveBeenCalledTimes(2);
  });

  it("discard-order: refused while a card refund is pending, says so in that code's own words, and refreshes", async () => {
    const { el } = await mountApp({
      abandonWorkingOrder: vi.fn().mockRejectedValue({
        code: "bill.refund_in_progress",
        status: 409,
        workingOrderId: "wo-1",
      }),
      listWorkingOrders: vi.fn().mockResolvedValue([heldSummary]),
    });
    const c = await toCounter(el);

    emit(c, "discard-order", { id: "wo-1" });
    await flush(el);

    const banner = alertShown(el)!;
    expect(banner.textContent).toContain(codeMessage("bill.refund_in_progress"));
    expect(banner.textContent).not.toContain(t("held.stale"));
    expect(appText(el)).not.toContain("bill.refund_in_progress");
    expect(currentApi.listWorkingOrders).toHaveBeenCalledTimes(2);
  });

  it("discard success clears a stale banner left by a prior failed action", async () => {
    // A failed retrieve sets a `held.stale` banner; a SUCCESSFUL discard must clear it, like every
    // sibling handler.
    const { el } = await mountApp({
      retrieveWorkingOrder: vi.fn().mockRejectedValue({ code: "working_order.not_found" }),
    });
    const c = await toCounter(el);

    emit(c, "retrieve-order", { id: "wo-1" }); // fails → held.stale banner
    await flush(el);
    expect(alertShown(el)).not.toBeNull();

    emit(c, "discard-order", { id: "wo-1" }); // succeeds → clears the banner
    await flush(el);
    expect(alertShown(el)).toBeNull();
  });

  it("logout locks and keeps the basket when parking is refused", async () => {
    const { el } = await mountApp({
      parkOrder: vi.fn().mockRejectedValue({ code: "service_zone.closed" }),
    });
    const c = await toCounter(el);
    const store: WorkingOrderStore = c.store;
    store.addProduct(coffee, "2");
    store.addProduct(coffee, "1");
    await el.updateComplete;

    emit(c, "logout");
    await flush(el);

    expect(currentApi.logout).toHaveBeenCalledOnce();
    expect(lock(el)).not.toBeNull();
    expect(counter(el)).toBeNull();
    expect(currentApi.parkOrder).toHaveBeenCalledOnce();
    expect(store.lines).toHaveLength(2);
    expect(store.lines[0]!.product).toBe(coffee);
  });
});

async function discardMoveDraftIfAsked(el: TillApp): Promise<void> {
  const question = el.shadowRoot!.querySelector("wt-unsaved-changes");
  if (!question?.open) return;
  await question.updateComplete;
  await userEvent.click(
    question.shadowRoot!.querySelector<HTMLElement>('[data-choice="discard"]')!,
  );
  await flush(el);
}

describe("the counter's held orders: moving one to a table, and paying a moved bill", () => {
  const counterOrder: HeldOrderSummary = {
    ...parkedAtCounter,
    id: "wo-12",
    orderNumber: 12,
    label: "Ana",
  };
  const luisParty = {
    kitchenNote: { scope: { partyId: "v7" }, note: null, revision: 0, ownerRevision: 9 },
    id: "v7",
    revision: 9,
    guestCount: 2,
    state: "open" as const,
    name: "Luis",
    displayName: "Luis",
    openingBillId: "wo-7",
    outstanding: "12.00",
    billCount: 1,
    tableIds: ["t7"],
    unsentDrafts: [],
    reminder: null,
  };
  const table9: TableState = { ...freeTable, id: "t9", label: "Table 9", shortName: "Table 9" };
  const table7: TableState = {
    ...openTable,
    id: "t7",
    label: "Table 7",
    shortName: "Table 7",
    condition: "held",
    party: luisParty,
  };
  const heldList = (el: TillApp) => parkedList(el)!;
  const toast = (el: TillApp) =>
    el.shadowRoot!.querySelector<HTMLElement & { open: boolean; message: string }>(
      "wt-toast[data-submitted-toast]",
    )!;
  const alert = (el: TillApp) => alertShown(el) as HTMLElement | null;

  async function counterWith(overrides: Record<string, unknown> = {}) {
    const mounted = await mountApp({
      listWorkingOrders: vi.fn().mockResolvedValue([counterOrder]),
      getTablesState: vi.fn().mockResolvedValue([table7, table9]),
      previewBillMoveAllergy: counterMovePreview(),
      moveBill: vi.fn().mockResolvedValue({ partyId: "v-new", billId: "wo-12" }),
      getFindBill: vi.fn().mockResolvedValue({
        ...billRow({ workingOrderId: "wo-12", partyId: null }),
        edit: {
          billId: "wo-12",
          editorId: null,
          editorName: null,
          editorVersion: 8,
          draftId: null,
          draftRevision: null,
        },
      }),
      listDrafts: vi.fn().mockResolvedValue({
        drafts: [],
        billEdits: [
          {
            billId: "wo-7",
            editorId: null,
            editorName: null,
            editorVersion: 3,
            draftId: null,
            draftRevision: null,
          },
          {
            billId: "wo-2",
            editorId: "p1",
            editorName: "Ana",
            editorVersion: 5,
            draftId: "draft-2",
            draftRevision: 9,
          },
        ],
      }),
      ...overrides,
    });
    const c = await toCounter(mounted.el, false);
    return { ...mounted, c };
  }

  it("counter relocation sends at once the destination observations read when the table is picked", async () => {
    const { el } = await counterWith();
    const held = heldList(el);
    await openParkedMove(held);
    await flush(el);
    await userEvent.click(held.shadowRoot!.querySelector<HTMLElement>('[data-target="t7"]')!);
    await flush(el);
    expect(currentApi.listDrafts).toHaveBeenCalledWith("v7", { signal: expect.any(AbortSignal) });
    await answerCounterMoveIfAsked(el);
    expect(currentApi.moveBill).toHaveBeenCalledWith(
      "wo-12",
      { tableId: "t7" },
      {
        partyId: null,
        otherPartyId: "v7",
        expectedOtherPartyRevision: 9,
        expectedEdits: [
          { billId: "wo-12", editorVersion: 8, draftId: null, draftRevision: null },
          { billId: "wo-2", editorVersion: 5, draftId: "draft-2", draftRevision: 9 },
          { billId: "wo-7", editorVersion: 3, draftId: null, draftRevision: null },
        ],
      },
      { submissionId: expect.any(String), allergy: { ticks: [] } },
      { signal: expect.any(AbortSignal) },
    );
  });

  it("counter relocation ignores the reply after its API changes", async () => {
    let answer!: (result: unknown) => void;
    const { el, c } = await counterWith({
      moveBill: vi.fn(
        () =>
          new Promise((resolve) => {
            answer = resolve;
          }),
      ),
    });
    emit(c, "move-held-order", { orderId: "wo-12", tableId: "t9", seated: null });
    await flush(el);
    await answerCounterMoveIfAsked(el);
    expect(currentApi.moveBill).toHaveBeenCalledOnce();
    const reads = vi.mocked(currentApi.listWorkingOrders).mock.calls.length;
    el.api = { ...currentApi } as unknown as TillApi;
    await flush(el);
    answer({ partyId: "v-new", billId: "wo-12" });
    await flush(el);
    expect(currentApi.listWorkingOrders).toHaveBeenCalledTimes(reads);
    expect(toast(el).open).toBe(false);
  });

  it.each(["read", "reply"])(
    "counter relocation keeps the floor unchanged after leaving during %s",
    async (phase) => {
      let release!: (value: unknown) => void;
      const delayed = vi.fn(
        () =>
          new Promise((resolve) => {
            release = resolve;
          }),
      );
      const { el, c } = await counterWith({
        [phase === "read" ? "getFindBill" : "moveBill"]: delayed,
      });
      emit(c, "move-held-order", { orderId: "wo-12", tableId: "t9", seated: null });
      await flush(el);
      await answerCounterMoveIfAsked(el);
      expect(delayed).toHaveBeenCalledOnce();
      selectTab(el, "floor");
      await flush(el);
      await discardMoveDraftIfAsked(el);
      const reads = vi.mocked(currentApi.listWorkingOrders).mock.calls.length;
      release(
        phase === "read"
          ? {
              ...billRow({ workingOrderId: "wo-12", partyId: null }),
              edit: {
                billId: "wo-12",
                editorVersion: 8,
                draftId: null,
                draftRevision: null,
              },
            }
          : { partyId: "v-new", billId: "wo-12" },
      );
      await flush(el);
      expect(currentApi.moveBill).toHaveBeenCalledTimes(phase === "read" ? 0 : 1);
      expect(currentApi.listWorkingOrders).toHaveBeenCalledTimes(reads);
      expect(toast(el).open).toBe(false);
    },
  );

  it("counter relocation asks before replacing a basket retrieved during the source read", async () => {
    let release!: (row: unknown) => void;
    const getFindBill = vi.fn(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    const { el, c } = await counterWith({ getFindBill });
    const held = heldList(el);
    await openParkedMove(held);
    await flush(el);
    await userEvent.click(held.shadowRoot!.querySelector<HTMLElement>('[data-target="t9"]')!);
    await flush(el);
    expect(getFindBill).toHaveBeenCalledOnce();
    c.store.loadFrom("wo-12", [{ product: coffee, quantity: "2" }], "Retrieved", 0);
    c.store.setLineQuantity(0, "3");
    release({
      ...billRow({ workingOrderId: "wo-12", partyId: null }),
      edit: {
        billId: "wo-12",
        editorVersion: 8,
        draftId: null,
        draftRevision: null,
      },
    });
    await flush(el);
    const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
    expect(question.open).toBe(true);
    await question.updateComplete;
    await userEvent.click(question.shadowRoot!.querySelector<HTMLElement>('[data-choice="keep"]')!);
    await flush(el);
    expect(c.store.id).toBe("wo-12");
    expect(c.store.lines[0]!.quantity).toBe("3");
    expect(currentApi.moveBill).not.toHaveBeenCalled();
  });

  it("counter relocation sends the complete sorted source and destination bill observations", async () => {
    const { el, c } = await counterWith();
    emit(c, "move-held-order", {
      orderId: "wo-12",
      tableId: "t7",
      seated: { id: "v7", revision: 9 },
    });
    await flush(el);
    await answerCounterMoveIfAsked(el);
    expect(currentApi.moveBill).toHaveBeenCalledWith(
      "wo-12",
      { tableId: "t7" },
      {
        partyId: null,
        otherPartyId: "v7",
        expectedOtherPartyRevision: 9,
        expectedEdits: [
          { billId: "wo-12", editorVersion: 8, draftId: null, draftRevision: null },
          { billId: "wo-2", editorVersion: 5, draftId: "draft-2", draftRevision: 9 },
          { billId: "wo-7", editorVersion: 3, draftId: null, draftRevision: null },
        ],
      },
      { submissionId: expect.any(String), allergy: { ticks: [] } },
      { signal: expect.any(AbortSignal) },
    );
  });

  it("counter relocation refuses missing source metadata before moving", async () => {
    const { el, c } = await counterWith({
      getFindBill: vi.fn().mockResolvedValue({
        ...billRow({ workingOrderId: "wo-12", partyId: null }),
        edit: null,
      }),
    });
    emit(c, "move-held-order", { orderId: "wo-12", tableId: "t9", seated: null });
    await flush(el);
    await answerCounterMoveIfAsked(el);
    expect(currentApi.moveBill).not.toHaveBeenCalled();
    expect(alert(el)?.textContent).toContain(codeMessage("draft.out_of_date"));
  });

  it("counter relocation ignores a source read after API replacement", async () => {
    let answer!: (row: unknown) => void;
    const getFindBill = vi.fn(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    const { el, c } = await counterWith({ getFindBill });
    emit(c, "move-held-order", { orderId: "wo-12", tableId: "t9", seated: null });
    await flush(el);
    await answerCounterMoveIfAsked(el);
    expect(getFindBill).toHaveBeenCalledOnce();
    el.api = { ...currentApi } as unknown as TillApi;
    await flush(el);
    answer({
      ...billRow({ workingOrderId: "wo-12", partyId: null }),
      edit: {
        billId: "wo-12",
        editorVersion: 8,
        draftId: null,
        draftRevision: null,
      },
    });
    await flush(el);
    expect(currentApi.moveBill).not.toHaveBeenCalled();
  });

  it("does not reload held orders when a move to a table answers after sign-out", async () => {
    let answer!: (result: { partyId: string; billId: string }) => void;
    const { el, c } = await counterWith({
      moveBill: vi.fn(() => new Promise((resolve) => (answer = resolve))),
    });
    emit(c, "move-held-order", { orderId: "wo-12", tableId: "t9", seated: null });
    await flush(el);
    await answerCounterMoveIfAsked(el);
    expect(currentApi.moveBill).toHaveBeenCalledOnce();

    emit(c, "logout");
    await flush(el);
    await discardMoveDraftIfAsked(el);
    const heldReads = vi.mocked(currentApi.listWorkingOrders).mock.calls.length;
    answer({ partyId: "v-new", billId: "wo-12" });
    await flush(el);

    expect(currentApi.listWorkingOrders).toHaveBeenCalledTimes(heldReads);
  });

  it("does not send a counter move after its dead-end read outlives sign-out", async () => {
    let answer!: (result: { sends: boolean; deadEnds: [] }) => void;
    const moveBill = vi.fn();
    const { el, c } = await counterWith({
      askOrderDeadEnds: vi.fn(() => new Promise((resolve) => (answer = resolve))),
      moveBill,
    });
    emit(c, "move-held-order", { orderId: "wo-12", tableId: "t9", seated: null });
    await flush(el);
    await answerCounterMoveIfAsked(el);
    expect(currentApi.askOrderDeadEnds).toHaveBeenCalledOnce();

    emit(c, "logout");
    await flush(el);
    await discardMoveDraftIfAsked(el);
    answer({ sends: false, deadEnds: [] });
    await flush(el);

    expect(moveBill).not.toHaveBeenCalled();
  });

  it("does not reload held orders after a move refusal's floor read outlives sign-out", async () => {
    let answerFloor!: (tables: (typeof table7)[]) => void;
    const { el, c } = await counterWith({
      moveBill: vi.fn().mockRejectedValue({ code: "party.out_of_date" }),
    });
    vi.mocked(currentApi.getTablesState).mockImplementation(
      () => new Promise((resolve) => (answerFloor = resolve)),
    );

    emit(c, "move-held-order", { orderId: "wo-12", tableId: "t9", seated: null });
    await flush(el);
    await answerCounterMoveIfAsked(el);
    expect(currentApi.getTablesState).toHaveBeenCalled();

    emit(c, "logout");
    await flush(el);
    await discardMoveDraftIfAsked(el);
    const heldReads = vi.mocked(currentApi.listWorkingOrders).mock.calls.length;
    answerFloor([table7, table9]);
    await flush(el);

    expect(currentApi.listWorkingOrders).toHaveBeenCalledTimes(heldReads);
  });

  it("asks where to make a stored counter dish before moving its bill to a table", async () => {
    const askOrderDeadEnds = vi.fn().mockResolvedValue({
      sends: true,
      revision: 3,
      deadEnds: [
        {
          key: "line-1",
          name: coffeeName,
          quantity: "1",
          stationId: "bar",
          stationName: "Bar",
          why: "closed",
        },
      ],
      stations: [{ id: "kitchen", name: "Kitchen", open: true }],
    });
    const setMakeAt = vi.fn().mockResolvedValue({ revision: 4 });
    const moveBill = vi.fn().mockResolvedValue({ partyId: "v-new", billId: "wo-12" });
    const { el, c } = await counterWith({ askOrderDeadEnds, setMakeAt, moveBill });
    emit(c, "move-held-order-open", { orderId: "wo-12" });
    await flush(el);
    emit(c, "move-held-order", { orderId: "wo-12", tableId: "t9", seated: null });
    await flush(el);
    await answerCounterMoveIfAsked(el);
    expect(askOrderDeadEnds).toHaveBeenCalledWith("wo-12", "z1");
    expect(moveBill).not.toHaveBeenCalled();
    const dialog = el.shadowRoot!.querySelector<HTMLElement>("till-dead-ends-dialog")!;
    expect(dialog).not.toBeNull();
    expect((dialog as HTMLElement & { allowRemove: boolean }).allowRemove).toBe(false);
    dialog
      .shadowRoot!.querySelector<HTMLElement>("till-dead-ends-section")!
      .dispatchEvent(
        new CustomEvent("make-at", { detail: { key: "line-1", stationId: "kitchen" } }),
      );
    await (dialog as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
    dialog.shadowRoot!.querySelector<HTMLElement>("[data-continue]")!.click();
    await flush(el);
    await answerCounterMoveIfAsked(el);
    expect(setMakeAt).toHaveBeenCalledWith("wo-12", 3, { "line-1": "kitchen" }, null);
    expect(moveBill).toHaveBeenCalledOnce();
    expect(setMakeAt.mock.invocationCallOrder[0]!).toBeLessThan(
      moveBill.mock.invocationCallOrder[0]!,
    );
  });

  it("rechecks a move refused because its station lost its replacement", async () => {
    const askOrderDeadEnds = vi
      .fn()
      .mockResolvedValueOnce({ sends: false, deadEnds: [], stations: [] })
      .mockResolvedValue({
        sends: true,
        revision: 3,
        deadEnds: [
          {
            key: "line-1",
            name: coffeeName,
            quantity: "1",
            stationId: "bar",
            stationName: "Bar",
            why: "closed",
          },
        ],
        stations: [{ id: "kitchen", name: "Kitchen", open: true }],
      });
    const moveBill = vi
      .fn()
      .mockRejectedValueOnce({ code: "station.no_replacement" })
      .mockResolvedValue({ partyId: "v-new", billId: "wo-12" });
    const setMakeAt = vi.fn().mockResolvedValue({ revision: 4 });
    const { el, c } = await counterWith({ askOrderDeadEnds, moveBill, setMakeAt });
    emit(c, "move-held-order-open", { orderId: "wo-12" });
    await flush(el);
    emit(c, "move-held-order", { orderId: "wo-12", tableId: "t9", seated: null });
    await flush(el);
    await answerCounterMoveIfAsked(el);
    expect(moveBill).toHaveBeenCalledOnce();
    expect(askOrderDeadEnds).toHaveBeenCalledTimes(2);
    const dialog = el.shadowRoot!.querySelector<HTMLElement>("till-dead-ends-dialog")!;
    expect(dialog).not.toBeNull();
    dialog
      .shadowRoot!.querySelector<HTMLElement>("till-dead-ends-section")!
      .dispatchEvent(
        new CustomEvent("make-at", { detail: { key: "line-1", stationId: "kitchen" } }),
      );
    await (dialog as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
    dialog.shadowRoot!.querySelector<HTMLElement>("[data-continue]")!.click();
    await flush(el);
    await answerCounterMoveIfAsked(el);
    expect(setMakeAt).toHaveBeenCalledOnce();
    expect(moveBill).toHaveBeenCalledTimes(2);
  });

  it("held-order Move to table reads area policies on the counter and on reopening", async () => {
    const listZones = vi.fn().mockResolvedValue([
      { ...floorZone, serviceMode: "prepay" },
      { ...floorZone, id: "dining" },
    ]);
    const { el } = await counterWith({
      listZones,
      getTablesState: vi
        .fn()
        .mockResolvedValue([table9, { ...table9, id: "dining-table", zoneId: "dining" }]),
    });
    const held = heldList(el);
    await openParkedMove(held);
    await flush(el);
    await vi.waitFor(() => {
      expect(held.shadowRoot!.querySelector('[data-target="t9"]')).toBeNull();
      expect(held.shadowRoot!.querySelector('[data-target="dining-table"]')).not.toBeNull();
    });
    await userEvent.click(held.shadowRoot!.querySelector<HTMLElement>("[data-picker-cancel]")!);
    await flush(el);
    listZones.mockResolvedValue([floorZone, { ...floorZone, id: "dining" }]);
    await openParkedMove(held);
    await flush(el);
    await vi.waitFor(() => {
      expect(held.shadowRoot!.querySelector('[data-target="t9"]')).not.toBeNull();
      expect(held.shadowRoot!.querySelector('[data-target="dining-table"]')).not.toBeNull();
    });
  });

  it("held-order Move to table keeps the newer area's answer when the earlier opening answers late", async () => {
    let late!: (zones: FloorZone[]) => void;
    const listZones = vi.fn().mockResolvedValue([floorZone]);
    const { el } = await counterWith({
      listZones,
      getTablesState: vi.fn().mockResolvedValue([table9]),
    });
    const held = heldList(el);
    listZones.mockImplementationOnce(() => new Promise((resolve) => (late = resolve)));
    await openParkedMove(held);
    await flush(el);
    await userEvent.click(held.shadowRoot!.querySelector<HTMLElement>("[data-picker-cancel]")!);
    await flush(el);
    await openParkedMove(held);
    await flush(el);
    late([{ ...floorZone, serviceMode: "prepay" }]);
    await flush(el);
    expect(held.shadowRoot!.querySelector('[data-target="t9"]')).not.toBeNull();
  });

  it("held-order Move to table ignores an area's answer from the signed-out operator", async () => {
    let late!: (zones: FloorZone[]) => void;
    let current!: (zones: FloorZone[]) => void;
    const listZones = vi
      .fn()
      .mockImplementationOnce(() => new Promise((resolve) => (late = resolve)))
      .mockImplementationOnce(() => new Promise((resolve) => (current = resolve)));
    const { el, c } = await counterWith({
      listZones,
      getTablesState: vi.fn().mockResolvedValue([table9]),
    });
    await openParkedMove(heldList(el));
    await flush(el);
    emit(c, "logout");
    await flush(el);
    await discardMoveDraftIfAsked(el);
    await toCounter(el);
    late([{ ...floorZone, serviceMode: "prepay" }]);
    await flush(el);
    await openCounterFloor(el);
    const held = heldList(el);
    await openParkedMove(held);
    await flush(el);
    expect(held.shadowRoot!.querySelector('[data-target="t9"]')).not.toBeNull();
    current([floorZone]);
    await flush(el);
    expect(held.shadowRoot!.querySelector('[data-target="t9"]')).not.toBeNull();
  });

  it("reads the floor when Move to table opens, and gives it to the held orders", async () => {
    const { el, c } = await counterWith();
    const reads = vi.mocked(currentApi.getTablesState).mock.calls.length;

    emit(c, "move-held-order-open", { orderId: "wo-12" });
    await flush(el);

    expect(currentApi.getTablesState).toHaveBeenCalledTimes(reads + 1);
    expect(heldList(el).tables).toEqual([table7, table9]);
  });

  it("moves a counter order to a table read free as a bill read with no party, stays on the counter and says where it went", async () => {
    const { el, c } = await counterWith();
    emit(c, "move-held-order-open", { orderId: "wo-12" });
    await flush(el);
    const heldReads = vi.mocked(currentApi.listWorkingOrders).mock.calls.length;

    emit(c, "move-held-order", { orderId: "wo-12", tableId: "t9", seated: null });
    await flush(el);
    await answerCounterMoveIfAsked(el);

    expect(currentApi.moveBill).toHaveBeenCalledWith(
      "wo-12",
      { tableId: "t9" },
      {
        partyId: null,
        otherPartyId: null,
        expectedEdits: [{ billId: "wo-12", editorVersion: 8, draftId: null, draftRevision: null }],
      },
      {
        submissionId: expect.any(String),
        allergy: { party: { answer: "none", guests: [] }, ticks: [] },
      },
      { signal: expect.any(AbortSignal) },
    );
    expect(counter(el)).not.toBeNull();
    expect(toast(el).open).toBe(true);
    expect(toast(el).message).toBe(t("counter.moved_to_table").replace("{table}", "Table 9"));
    expect(currentApi.listWorkingOrders).toHaveBeenCalledTimes(heldReads + 1);
    expect(alert(el)).toBeNull();
  });

  const todayAs = (over: Partial<NonNullable<TableState["today"]>>): TableState["today"] => ({
    placement: { x: 0, y: 0, width: 2, height: 2, shape: "rect", rotation: 0 },
    seats: 4,
    fixed: false,
    takenOff: false,
    joinId: null,
    joinSeats: null,
    zoneRevision: 1,
    ...over,
  });

  it("says where a counter order went by the table's name for today", async () => {
    const { el, c } = await counterWith({
      getTablesState: vi
        .fn()
        .mockResolvedValue([table7, { ...table9, today: todayAs({ name: "Window" }) }]),
    });
    emit(c, "move-held-order-open", { orderId: "wo-12" });
    await flush(el);

    emit(c, "move-held-order", { orderId: "wo-12", tableId: "t9", seated: null });
    await flush(el);
    await answerCounterMoveIfAsked(el);

    expect(toast(el).message).toBe(t("counter.moved_to_table").replace("{table}", "Window"));
  });

  it("says where a counter order went by its group's name for today", async () => {
    const group = { joinId: "j1", joinSeats: 8, joinName: spanishBirthdayPartyName };
    const { el, c } = await counterWith({
      getTablesState: vi.fn().mockResolvedValue([
        { ...table7, party: null, condition: "free", today: todayAs(group) },
        { ...table9, today: todayAs({ name: "Window", ...group }) },
      ]),
    });
    emit(c, "move-held-order-open", { orderId: "wo-12" });
    await flush(el);

    emit(c, "move-held-order", { orderId: "wo-12", tableId: "t9", seated: null });
    await flush(el);
    await answerCounterMoveIfAsked(el);

    expect(toast(el).message).toBe(
      t("counter.moved_to_table").replace("{table}", spanishBirthdayPartyName),
    );
  });

  it("sends the party it read at a seated table, with that party's revision", async () => {
    const { el, c } = await counterWith();
    emit(c, "move-held-order-open", { orderId: "wo-12" });
    await flush(el);

    emit(c, "move-held-order", {
      orderId: "wo-12",
      tableId: "t7",
      seated: { id: "v7", revision: 9 },
    });
    await flush(el);
    await answerCounterMoveIfAsked(el);

    expect(currentApi.moveBill).toHaveBeenCalledWith(
      "wo-12",
      { tableId: "t7" },
      {
        partyId: null,
        otherPartyId: "v7",
        expectedOtherPartyRevision: 9,
        expectedEdits: [
          { billId: "wo-12", editorVersion: 8, draftId: null, draftRevision: null },
          { billId: "wo-2", editorVersion: 5, draftId: "draft-2", draftRevision: 9 },
          { billId: "wo-7", editorVersion: 3, draftId: null, draftRevision: null },
        ],
      },
      { submissionId: expect.any(String), allergy: { ticks: [] } },
      { signal: expect.any(AbortSignal) },
    );
    expect(toast(el).message).toBe(t("counter.moved_to_table").replace("{table}", "Table 7"));
  });

  it("gives each move-to-table notice its full time on screen", async () => {
    const otherOrder = { ...counterOrder, id: "wo-13", orderNumber: 13 };
    const { el, c } = await counterWith({
      listWorkingOrders: vi.fn().mockResolvedValue([counterOrder, otherOrder]),
      getFindBill: vi.fn(async (orderId: string) => ({
        ...billRow({ workingOrderId: orderId, partyId: null }),
        edit: {
          billId: orderId,
          editorId: null,
          editorName: null,
          editorVersion: 8,
          draftId: null,
          draftRevision: null,
        },
      })),
      moveBill: vi.fn(async (orderId: string) => ({ partyId: "v7", billId: orderId })),
    });
    emit(c, "move-held-order-open", { orderId: counterOrder.id });
    await flush(el);
    const notice =
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-toast"]>("[data-submitted-toast]")!;
    notice.duration = 1000;
    async function moveToTable(orderId: string) {
      emit(c, "move-held-order", { orderId, tableId: "t7", seated: luisParty });
      const rendered = flush(el);
      await vi.advanceTimersByTimeAsync(0);
      await rendered;
    }

    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      await moveToTable(counterOrder.id);
      expect(notice.open).toBe(true);
      expect(notice.message).toBe(t("counter.moved_to_table").replace("{table}", "Table 7"));

      await vi.advanceTimersByTimeAsync(600);
      await moveToTable(otherOrder.id);
      expect(currentApi.moveBill).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(600);
      expect(notice.open).toBe(true);
      await vi.advanceTimersByTimeAsync(400);
      expect(notice.open).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("sends the party the waiter picked, though the floor read since seats another there", async () => {
    const pedro = { ...luisParty, id: "v8", revision: 2, name: "Pedro", displayName: "Pedro" };
    const { el, c } = await counterWith({
      getTablesState: vi.fn().mockResolvedValue([{ ...table7, party: pedro }, table9]),
    });
    emit(c, "move-held-order-open", undefined);
    await flush(el);
    expect(heldList(el).tables[0]!.party!.id).toBe("v8");

    emit(c, "move-held-order", {
      orderId: "wo-12",
      tableId: "t7",
      seated: { id: "v7", revision: 9 },
    });
    await flush(el);
    await answerCounterMoveIfAsked(el);

    expect(currentApi.moveBill).toHaveBeenCalledWith(
      "wo-12",
      { tableId: "t7" },
      {
        partyId: null,
        otherPartyId: "v7",
        expectedOtherPartyRevision: 9,
        expectedEdits: [
          { billId: "wo-12", editorVersion: 8, draftId: null, draftRevision: null },
          { billId: "wo-2", editorVersion: 5, draftId: "draft-2", draftRevision: 9 },
          { billId: "wo-7", editorVersion: 3, draftId: null, draftRevision: null },
        ],
      },
      { submissionId: expect.any(String), allergy: { ticks: [] } },
      { signal: expect.any(AbortSignal) },
    );
  });

  it("keeps the floor it had when Move to table cannot read it again", async () => {
    const { el, c } = await counterWith({
      getTablesState: vi
        .fn()
        .mockResolvedValueOnce([table7, table9])
        .mockRejectedValue(new TypeError("Failed to fetch")),
    });
    emit(c, "move-held-order-open", undefined);
    await flush(el);
    expect(heldList(el).tables).toEqual([table7, table9]);
    emit(c, "move-held-order-open", undefined);
    await flush(el);

    expect(heldList(el).tables).toEqual([table7, table9]);
  });

  it("says the move stands when the held orders cannot be read again after it", async () => {
    const { el, c } = await counterWith({
      listWorkingOrders: vi
        .fn()
        .mockResolvedValueOnce([counterOrder])
        .mockRejectedValue(new TypeError("Failed to fetch")),
    });

    emit(c, "move-held-order", { orderId: "wo-12", tableId: "t9", seated: null });
    await flush(el);
    await answerCounterMoveIfAsked(el);

    expect(currentApi.moveBill).toHaveBeenCalledOnce();
    expect(toast(el).open).toBe(true);
    expect(
      el
        .shadowRoot!.querySelector('[data-refresh-notice="held"] .refresh-message')!
        .textContent!.trim(),
    ).toBe(t("refresh.held_after_move"));
  });

  it("empties the basket when the order moved is the one retrieved into it", async () => {
    const { el, c } = await counterWith({
      retrieveWorkingOrder: vi.fn().mockResolvedValue({
        zoneId: null,
        kitchenNote: {
          scope: { workingOrderId: "wo-12" },
          note: null,
          revision: 0,
          ownerRevision: 3,
        },
        id: "wo-12",
        orderNumber: 12,
        label: "Ana",
        revision: 3,
        discounts: [],
        lines: [{ menuItemId: "menu-item-cafe-0", productId: "cafe", quantity: "2.000" }],
      }),
    });
    emit(c, "retrieve-order", { id: "wo-12" });
    await flush(el);
    expect(c.store.id).toBe("wo-12");
    emit(c, "move-held-order-open", { orderId: "wo-12" });
    await flush(el);

    emit(c, "move-held-order", { orderId: "wo-12", tableId: "t9", seated: null });
    await flush(el);
    await answerCounterMoveIfAsked(el);

    expect(c.store.lines).toHaveLength(0);
    expect(c.store.id).not.toBe("wo-12");
  });

  it("keeps the basket when another order is moved", async () => {
    const { el, c } = await counterWith();
    c.store.addProduct(coffee, "1");
    await el.updateComplete;
    const id = c.store.id;

    emit(c, "move-held-order", { orderId: "wo-12", tableId: "t9", seated: null });
    await flush(el);
    await answerCounterMoveIfAsked(el);

    expect(c.store.id).toBe(id);
    expect(c.store.lines).toHaveLength(1);
  });

  it.each(["table.needs_clearing", "table.inactive", "service_zone.mode_incompatible"])(
    "shows %s in its own words and reads the held orders again",
    async (code) => {
      const { el, c } = await counterWith({ moveBill: vi.fn().mockRejectedValue({ code }) });
      const heldReads = vi.mocked(currentApi.listWorkingOrders).mock.calls.length;

      emit(c, "move-held-order", { orderId: "wo-12", tableId: "t9", seated: null });
      await flush(el);
      await answerCounterMoveIfAsked(el);

      expect(alert(el)!.textContent).toContain(codeMessage(code));
      expect(toast(el).open).toBe(false);
      expect(currentApi.listWorkingOrders).toHaveBeenCalledTimes(heldReads + 1);
    },
  );

  it("confirms the whole-bill move without opening or printing a receipt", async () => {
    const { el, c } = await counterWith();

    emit(c, "move-held-order", { orderId: "wo-12", tableId: "t9", seated: null });
    await flush(el);
    await answerCounterMoveIfAsked(el);

    expect(currentApi.moveBill).toHaveBeenCalledOnce();
    expect(toast(el).open).toBe(true);
    expect(ticket(el)).toBeNull();
    expect(currentApi.printReceipt).not.toHaveBeenCalled();
  });

  it("offers to send a move again once it has had no answer for the time limit", async () => {
    const moveBill = vi.fn(
      (...sent: unknown[]) =>
        new Promise((_, reject) =>
          (sent[4] as { signal: AbortSignal }).signal.addEventListener("abort", () =>
            reject(new DOMException("Aborted", "AbortError")),
          ),
        ),
    );
    const { el, c } = await counterWith({ moveBill });
    const form = () => el.shadowRoot!.querySelector("till-party-allergy-dialog");

    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      emit(c, "move-held-order", { orderId: "wo-12", tableId: "t7", seated: luisParty });
      await vi.advanceTimersByTimeAsync(TABLE_REQUEST_LIMIT_MS - 1);
      expect(moveBill).toHaveBeenCalledOnce();
      expect(form()).toBeNull();
      await vi.advanceTimersByTimeAsync(1);
    } finally {
      vi.useRealTimers();
    }
    await flush(el);

    expect(moveBill).toHaveBeenCalledOnce();
    expect(form()!.retryOnly).toBe(true);
  });

  describe("an answer that comes after staff have moved on", () => {
    async function lateAnswer(moveOn: (el: TillApp, c: TillCounterScreen) => unknown) {
      let answer!: (result: unknown) => void;
      const mounted = await counterWith({
        moveBill: vi.fn(
          (...sent: unknown[]) =>
            new Promise((resolve, reject) => {
              answer = resolve;
              (sent[4] as { signal: AbortSignal }).signal.addEventListener("abort", () =>
                reject(new DOMException("Aborted", "AbortError")),
              );
            }),
        ),
      });
      const { el, c } = mounted;
      emit(c, "move-held-order-open", { orderId: "wo-12" });
      await flush(el);
      emit(c, "move-held-order", { orderId: "wo-12", tableId: "t7", seated: luisParty });
      await flush(el);
      expect(el.shadowRoot!.querySelector("till-party-allergy-dialog")).toBeNull();
      expect(currentApi.moveBill).toHaveBeenCalledOnce();
      await moveOn(el, c);
      el.requestUpdate();
      await flush(el);
      answer({ partyId: "v7", billId: "wo-12" });
      await flush(el);
      return el;
    }
    const allergyDialog = (el: TillApp) =>
      el.shadowRoot!.querySelector("till-party-allergy-dialog");
    const ringUp = (_: TillApp, c: TillCounterScreen) => c.store.addProduct(coffee, "1");

    it("leaves a second move's allergy dialog up", async () => {
      const el = await lateAnswer(async (el) => {
        selectTab(el, "floor");
        await flush(el);
        selectTab(el, "counter");
        await flush(el);
        emit(counter(el)!, "move-held-order", { orderId: "wo-12", tableId: "t9", seated: null });
        await flush(el);
        expect(allergyDialog(el)).not.toBeNull();
      });

      expect(allergyDialog(el)).not.toBeNull();
      await answerCounterMoveIfAsked(el);
      expect(currentApi.moveBill).toHaveBeenCalledTimes(2);
      expect(vi.mocked(currentApi.moveBill).mock.calls[1]![1]).toEqual({ tableId: "t9" });
    });

    describe("to a first send that was dropped", () => {
      async function droppedSend(
        moveOn: (el: TillApp, c: TillCounterScreen) => unknown,
        again: ReturnType<typeof vi.fn>,
      ) {
        let drop!: (error: Error) => void;
        again.mockImplementationOnce(() => new Promise((_, reject) => (drop = reject)));
        const { el, c } = await counterWith({ moveBill: again });
        emit(c, "move-held-order-open", { orderId: "wo-12" });
        await flush(el);
        emit(c, "move-held-order", { orderId: "wo-12", tableId: "t7", seated: luisParty });
        await flush(el);
        expect(again).toHaveBeenCalledOnce();
        await moveOn(el, c);
        el.requestUpdate();
        await flush(el);
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        try {
          drop(new TypeError("Failed to fetch"));
          await vi.advanceTimersByTimeAsync(SUBMIT_RETRY_PAUSE_MS * (SUBMIT_RETRIES + 1));
        } finally {
          vi.useRealTimers();
        }
        await flush(el);
        return el;
      }

      it("sends the move again and keeps the new basket on its answer", async () => {
        const moveBill = vi.fn().mockResolvedValue({
          partyId: "v7",
          billId: "wo-12",
        });
        const el = await droppedSend(ringUp, moveBill);

        expect(moveBill).toHaveBeenCalledTimes(2);
        expect(moveBill.mock.calls[1]!.slice(0, 4)).toEqual(moveBill.mock.calls[0]!.slice(0, 4));
        expect(currentApi.printReceipt).not.toHaveBeenCalled();
        expect(toast(el).open).toBe(false);
        expect(counter(el)!.store.lines).toHaveLength(1);
      });

      it("says nothing when no send is answered", async () => {
        const moveBill = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
        const el = await droppedSend(ringUp, moveBill);

        expect(moveBill).toHaveBeenCalledTimes(SUBMIT_RETRIES + 1);
        expect(currentApi.printReceipt).not.toHaveBeenCalled();
        expect(toast(el).open).toBe(false);
        expect(alert(el)).toBeNull();
        expect(allergyDialog(el)).toBeNull();
      });

      it.each([
        [
          "API",
          (el: TillApp) => {
            el.api = { ...currentApi } as unknown as TillApi;
          },
        ],
        ["operator", (el: TillApp) => emit(shell(el)!, "logout")],
      ] as const)("sends nothing more for another %s", async (_, moveOn) => {
        const moveBill = vi.fn().mockResolvedValue({ partyId: "v7", billId: "wo-12" });
        await droppedSend(moveOn, moveBill);

        expect(moveBill).toHaveBeenCalledOnce();
      });
    });

    it("keeps the new basket when an earlier move completes", async () => {
      const el = await lateAnswer(ringUp);

      expect(currentApi.printReceipt).not.toHaveBeenCalled();
      expect(toast(el).open).toBe(false);
      expect(counter(el)!.store.lines).toHaveLength(1);
    });

    it.each([
      [
        "API",
        (el: TillApp) => {
          el.api = { ...currentApi } as unknown as TillApi;
        },
      ],
      ["operator", (el: TillApp) => emit(shell(el)!, "logout")],
    ] as const)("keeps the new %s free of a late move receipt or notice", async (_, moveOn) => {
      const el = await lateAnswer(moveOn);

      expect(currentApi.printReceipt).not.toHaveBeenCalled();
      expect(toast(el)?.open ?? false).toBe(false);
    });
  });

  it.each([
    {
      code: "bill.below_advances",
      advances: "20.00",
      excess: "6.00",
      said: (locale: string) =>
        codeMessage("bill.below_advances", locale, {
          reason: "seating",
          advances: "20.00",
          excess: "6.00",
        }),
    },
    {
      code: "bill.below_advances",
      said: (locale: string) => codeMessage("bill.below_advances", locale, { reason: "seating" }),
    },
    {
      code: "venue.time_zone_not_ready",
      reason: "restart_required",
      said: (locale: string) =>
        codeMessage("venue.time_zone_not_ready", locale, { reason: "restart_required" }),
    },
    {
      code: "advance.correction_open",
      invoiceNumber: "A/7",
      said: (locale: string) =>
        codeMessage("advance.correction_open", locale, { invoiceNumber: "A/7" }),
    },
    { code: "order.payment_in_flight" },
    { code: "bill.refund_in_progress" },
    { code: "clock.unconfirmed" },
    { code: "clock.unusable", clockAt: "2020-01-01T00:00:00Z", offsetMinutes: 0 },
    { code: "storage.disk_full" },
    { code: "fiscal.fingerprint_mismatch" },
    { code: "fiscal.chain_handed_over" },
    { code: "fiscal.taxpayer_domicile_missing" },
    { code: "invoice.recipient_invalid", field: "address" },
    { code: "product.unavailable", productId: "soup" },
    { code: "department.operation_description_required", departmentId: "d1" },
    { code: "handover.stepping_down" },
    ...["fiscal.record_invalid", "fiscal.foreign_recipient_unsupported", "sale.number_reused"].map(
      (code) => ({ code, said: () => t("place.refused") }),
    ),
    {
      code: "sale.total_exceeds_simplified_limit",
      limit: "400.00",
      said: (locale: string) =>
        t("sale.over_simplified_limit").replace("{amount}", formatMoney("400.00", locale)),
    },
  ] as { code: string; said?: (locale: string) => string }[])(
    "words $code refusing the move in both languages",
    async ({ said, ...refusal }) => {
      const { el, c } = await counterWith({ moveBill: vi.fn().mockRejectedValue(refusal) });
      const sentence = said ?? ((locale: string) => codeMessage(refusal.code, locale));

      emit(c, "move-held-order", { orderId: "wo-12", tableId: "t9", seated: null });
      await flush(el);
      await answerCounterMoveIfAsked(el);

      expect(toast(el).open).toBe(false);
      const locale = currentLocale();
      try {
        for (const each of ["es-ES", "en"]) {
          setLocale(each);
          el.requestUpdate();
          await el.updateComplete;
          expect(alert(el)!.textContent).toContain(sentence(each));
          expect(sentence(each)).not.toBe(codeMessage("constructor", each));
          expect(alert(el)!.textContent).not.toContain(t("table.error"));
        }
      } finally {
        setLocale(locale);
      }
    },
  );

  it("words a move refused with nothing to read as any failed table command", async () => {
    const { el, c } = await counterWith({
      previewBillMoveAllergy: vi.fn().mockRejectedValue(undefined),
    });

    emit(c, "move-held-order", { orderId: "wo-12", tableId: "t9", seated: null });
    await flush(el);

    expect(alert(el)!.textContent).toContain(t("table.error"));
  });

  it("names a table absent from today's plan and reads the held orders again", async () => {
    const { el, c } = await counterWith({
      moveBill: vi.fn().mockRejectedValue({ code: "table.not_on_today_plan" }),
    });
    const heldReads = vi.mocked(currentApi.listWorkingOrders).mock.calls.length;

    emit(c, "move-held-order", { orderId: "wo-12", tableId: "t9", seated: null });
    await flush(el);
    await answerCounterMoveIfAsked(el);

    expect(alert(el)!.textContent).toContain(spanishTableNotOnTodaysPlan);
    expect(toast(el).open).toBe(false);
    expect(currentApi.listWorkingOrders).toHaveBeenCalledTimes(heldReads + 1);
  });

  it("says the held orders could not refresh when they cannot be read again after a refused move", async () => {
    const { el, c } = await counterWith({
      moveBill: vi.fn().mockRejectedValue({ code: "table.needs_clearing" }),
      listWorkingOrders: vi
        .fn()
        .mockResolvedValueOnce([counterOrder])
        .mockRejectedValue(new TypeError("Failed to fetch")),
    });
    const heldReads = vi.mocked(currentApi.listWorkingOrders).mock.calls.length;

    emit(c, "move-held-order", { orderId: "wo-12", tableId: "t9", seated: null });
    await flush(el);
    await answerCounterMoveIfAsked(el);

    expect(currentApi.listWorkingOrders).toHaveBeenCalledTimes(heldReads + 1);
    expect(alert(el)!.textContent).toContain(codeMessage("table.needs_clearing"));
    expect(toast(el).open).toBe(false);
    expect(
      el
        .shadowRoot!.querySelector('[data-refresh-notice="held"] .refresh-message')
        ?.textContent?.trim(),
    ).toBe(t("refresh.held"));
  });

  it("says the table changed when a party sat there since it was read free", async () => {
    const reads = vi
      .fn()
      .mockResolvedValueOnce([table7, table9])
      .mockResolvedValue([
        table7,
        { ...table9, condition: "held", party: { ...luisParty, id: "v9", tableIds: ["t9"] } },
      ]);
    const { el, c } = await counterWith({
      getTablesState: reads,
      moveBill: vi
        .fn()
        .mockRejectedValue({ code: "party.out_of_date", partyId: "v9", revision: 1 }),
    });
    emit(c, "move-held-order-open", { orderId: "wo-12" });
    await flush(el);

    emit(c, "move-held-order", { orderId: "wo-12", tableId: "t9", seated: null });
    await flush(el);
    await answerCounterMoveIfAsked(el);

    expect(el.shadowRoot!.querySelector("till-party-allergy-dialog")!.refusal).toBe(
      t("allergy.stale"),
    );
    expect(counter(el)).not.toBeNull();
  });

  it("pays a bill moved to the counter, with nothing paid on it, as the one sale of that bill", async () => {
    const moved: HeldOrderSummary = { ...heldSummary, label: "4" };
    const { el, c } = await counterWith({ listWorkingOrders: vi.fn().mockResolvedValue([moved]) });
    emit(c, "retrieve-order", { id: "wo-1" });
    await flush(el);
    expect(tenderPay(el).busy).toBe(false);

    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);

    expect(currentApi.recordSale).toHaveBeenCalledOnce();
    expect(currentApi.recordSale).toHaveBeenCalledWith(
      [{ makeAt: null, menuItemId: "menu-item-cafe-0", quantity: "2" }],
      { method: "cash", amount: "5" },
      "wo-1",
      undefined,
      undefined,
      undefined,
      undefined,
      null,
      "eat_in",
      null,
      undefined,
      undefined,
    );
  });

  it("shows what a partly paid bill still owes and takes no single payment", async () => {
    const partly: HeldOrderSummary = { ...heldSummary, outstanding: "1.00", hasPayments: true };
    const { el, c } = await counterWith({
      getTill: vi.fn().mockResolvedValue({ ...till, locale: "en-GB" }),
      listWorkingOrders: vi.fn().mockResolvedValue([partly]),
    });

    emit(c, "retrieve-order", { id: "wo-1" });
    await flush(el);
    expect(alert(el)).toBeNull();
    emit(c, "confirm-payment", { method: "cash", amount: "1.00" });
    await flush(el);
    const said = alert(el)!.textContent!;
    emit(c, "collect-card", {});
    await flush(el);

    expect(said).toContain("Part of this bill is already paid.");
    expect(said).toContain(
      t("table.bill_to_pay").replace("{amount}", formatMoney("1.00", currentLocale())),
    );
    expect(
      tenderPay(el)
        .shadowRoot!.querySelector("[data-counter-pay]")!
        .shadowRoot!.querySelector("button")!.disabled,
    ).toBe(false);
    expect(currentApi.recordSale).not.toHaveBeenCalled();
    expect(currentApi.pay).not.toHaveBeenCalled();
    expect(alert(el)!.textContent).toContain(t("bill.pay_with_bill_payments"));
    expect(alert(el)!.classList.contains("form-message")).toBe(true);
    expect(el.shadowRoot!.querySelector("wt-banner[data-bill-payments]")).toBeNull();
    expect(c.store.id).toBe("wo-1");
  });

  it("names the held order it opens in the Counter's heading", async () => {
    const lucia: HeldOrderSummary = { ...heldSummary, orderNumber: 428, label: spanishGuestName };
    const { el, c } = await counterWith({
      getTill: vi.fn().mockResolvedValue({ ...till, locale: "en-GB" }),
      listWorkingOrders: vi.fn().mockResolvedValue([lucia]),
      retrieveWorkingOrder: vi.fn(async (id: string) => ({
        zoneId: null,
        kitchenNote: { scope: { workingOrderId: id }, note: null, revision: 0, ownerRevision: 3 },
        id,
        orderNumber: 428,
        label: spanishGuestName,
        billName: spanishGuestName,
        revision: 3,
        discounts: [],
        lines: [{ menuItemId: "menu-item-cafe-0", productId: "cafe", quantity: "2.000" }],
      })),
    });
    const title = () => c.shadowRoot!.querySelector("#counter-title .order-title");

    expect(title()).toBeNull();
    emit(c, "retrieve-order", { id: "wo-1" });
    await flush(el);

    expect(c.store.id).toBe("wo-1");
    expect(title()?.textContent?.trim()).toBe(spanishGuestOrderTitle);
    expect(c.shadowRoot!.querySelector("#counter-title [data-service-open]")).toBeNull();
  });

  it("names a renumbered held order in the heading as the held-orders list does", async () => {
    const lucia: HeldOrderSummary = {
      ...heldSummary,
      orderNumber: 428,
      label: spanishGuestName,
      formerNumbers: [412],
    };
    const { el, c } = await counterWith({
      getTill: vi.fn().mockResolvedValue({ ...till, locale: "en-GB" }),
      listWorkingOrders: vi.fn().mockResolvedValue([lucia]),
      retrieveWorkingOrder: vi.fn(async (id: string) => ({
        zoneId: null,
        kitchenNote: { scope: { workingOrderId: id }, note: null, revision: 0, ownerRevision: 3 },
        id,
        orderNumber: 428,
        label: spanishGuestName,
        billName: spanishGuestName,
        revision: 3,
        discounts: [],
        lines: [{ menuItemId: "menu-item-cafe-0", productId: "cafe", quantity: "2.000" }],
      })),
    });

    emit(c, "retrieve-order", { id: "wo-1" });
    await flush(el);

    const title = c.shadowRoot!.querySelector("#counter-title .order-title")!;
    expect(title.textContent!.replace(/\s+/g, " ").trim()).toBe(spanishGuestMovedOrderTitle);
    expect(title.querySelector(".was")?.textContent).toBe("(was 412)");
  });

  it("draws no notice when a part-paid held order opens: its totals say what is paid and left", async () => {
    const partly: HeldOrderSummary = { ...heldSummary, outstanding: "1.00", hasPayments: true };
    const { el, c } = await counterWith({
      getTill: vi.fn().mockResolvedValue({ ...till, locale: "en-GB" }),
      listWorkingOrders: vi.fn().mockResolvedValue([partly]),
      getBillBalance: vi.fn().mockResolvedValue(
        balanceOf({
          workingOrderId: "wo-1",
          total: "3.00",
          received: "2.00",
          outstanding: "1.00",
        }),
      ),
    });

    emit(c, "retrieve-order", { id: "wo-1" });
    await flush(el);

    expect(c.store.id).toBe("wo-1");
    expect(el.shadowRoot!.querySelector("wt-banner[data-bill-payments]")).toBeNull();
    expect(alert(el)).toBeNull();
    expect(appText(el)).not.toContain(t("bill.pay_with_bill_payments"));
    const totals = c.shadowRoot!.querySelector("[data-bill-totals]")!;
    expect(totals.querySelector("[data-bill-received]")!.textContent).toContain(t("paid.title"));
    expect(totals.querySelector("[data-bill-received]")!.textContent).toContain("€2.00");
    expect(totals.querySelector("[data-last]")!.textContent).toContain(t("bill_pay.outstanding"));
    expect(totals.querySelector("[data-last]")!.textContent).toContain("€1.00");
  });

  it("treats a card payment still at the reader as a payment on the bill", async () => {
    const pending: HeldOrderSummary = { ...heldSummary, hasPayments: true };
    const { el, c } = await counterWith({
      listWorkingOrders: vi.fn().mockResolvedValue([pending]),
    });

    emit(c, "retrieve-order", { id: "wo-1" });
    await flush(el);
    emit(c, "confirm-payment", { method: "cash", amount: "3.00" });
    await flush(el);

    expect(currentApi.recordSale).not.toHaveBeenCalled();
    expect(alert(el)!.textContent).toContain(t("bill.pay_with_bill_payments"));
  });

  it("says the bill already holds a payment when the single payment is refused", async () => {
    const { el, c } = await counterWith({
      recordSale: vi.fn().mockRejectedValue({ code: "bill.payments_received" }),
    });
    c.store.addProduct(coffee, "1");
    await el.updateComplete;

    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);

    expect(alert(el)!.textContent).toContain(t("bill.pay_with_bill_payments"));
  });

  it("says the parked orders could not refresh when they cannot be read after one is brought back", async () => {
    const { el, c } = await counterWith({
      listWorkingOrders: vi
        .fn()
        .mockResolvedValueOnce([heldSummary])
        .mockRejectedValue(new TypeError("Failed to fetch")),
    });

    emit(c, "retrieve-order", { id: "wo-1" });
    await flush(el);

    expect(c.store.id).toBe("wo-1");
    expect(
      el
        .shadowRoot!.querySelector('[data-refresh-notice="held"] .refresh-message')!
        .textContent!.trim(),
    ).toBe(t("refresh.held"));
  });
});

describe("the counter's waiting orders (sent and not paid, or settled and not handed over)", () => {
  const sentOrder: CounterWaitingOrder = {
    items: [],
    id: "wo-sent",
    orderNumber: 12,
    label: null,
    status: "placed",
    openedAt: "2026-10-01T10:02:00.000Z",
    settledAt: null,
    readyAt: null,
    zoneId: "zone-counter",
    collectedAt: null,
    total: "3.00",
    counts: { ordered: 1, unsent: 0, held: 0, waiting: 0, ready: 0 },
    canHandOver: true,
    serviceMode: "ticket_then_pay",
    movableDishes: [],
  };
  const handedOrder: CounterWaitingOrder = {
    ...sentOrder,
    id: "wo-handed",
    orderNumber: 13,
    collectedAt: "2026-10-01T10:05:00.000Z",
    canHandOver: false,
  };
  const paidOrder: CounterWaitingOrder = {
    ...sentOrder,
    id: "wo-paid",
    orderNumber: 11,
    status: "settled",
    settledAt: "2026-10-01T10:01:00.000Z",
    serviceMode: null,
  };
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

  const waitingLists = (el: TillApp) => [
    ...(counterFloor(el)?.querySelectorAll<TillCounterWaiting>("till-counter-waiting") ?? []),
  ];
  const waitingList = (el: TillApp) => waitingLists(el)[0] ?? null;
  const rowOf = (el: TillApp, id: string) =>
    waitingLists(el)
      .find(({ orders }) => orders.some((order) => order.id === id))
      ?.shadowRoot?.querySelector<HTMLElement>(`[data-waiting-order="${id}"]`);
  const alert = (el: TillApp) => alertShown(el) as HTMLElement | null;
  const invoiceFirst = {
    zonePolicy: { serviceMode: "ticket_then_pay" },
    getTill: vi.fn().mockResolvedValue({ ...till, orderFlow: "ticket_then_pay" }),
  };

  async function counterWaiting(overrides: Record<string, unknown> = {}) {
    const mounted = await mountApp(overrides);
    const c = await toCounter(mounted.el, false);
    return { ...mounted, c };
  }

  const dispatchPay = (source: Element, screen: TillCounterScreen, id: string) =>
    emit(source, "pay-waiting-order", {
      id,
      serviceMode: screen.counterWaiting.find((order) => order.id === id)?.serviceMode,
    });
  const pressPay = (el: TillApp, id: string) => {
    const row = rowOf(el, id);
    expect(row, `Waiting row for ${id}`).toBeDefined();
    dispatchPay(row!, counter(el)!, id);
  };
  const placedRead = (id: string) => ({
    zoneId: null,
    kitchenNote: { scope: { workingOrderId: id }, note: null, revision: 0, ownerRevision: 2 },
    id,
    orderNumber: 12,
    label: null,
    revision: 2,
    discounts: [],
    lines: [{ menuItemId: "menu-item-cafe-0", productId: "cafe", quantity: "2.000" }],
  });
  /** A read that answers only when the test says so. */
  function heldRead() {
    let answer!: (order: unknown) => void;
    let refuse!: (error: unknown) => void;
    const promise = new Promise((resolve, reject) => {
      answer = resolve;
      refuse = reject;
    });
    return { promise, answer, refuse };
  }

  it("lists paid Preparing and unpaid Ready orders, and leaves handed-over orders out", async () => {
    const preparing = { ...paidOrder, counts: { ...paidOrder.counts, waiting: 1 } };
    const { el } = await counterWaiting({
      ...invoiceFirst,
      listCounterWaiting: vi.fn().mockResolvedValue([preparing, sentOrder, handedOrder]),
    });

    const sections = counterFloor(el)!.querySelector("till-counter-sections")!.shadowRoot!;
    const labels = (id: string) =>
      sections
        .querySelector(`slot[name="${id}"]`)
        ?.closest("section")
        ?.getAttribute("aria-labelledby");
    expect(labels(preparing.id)).toBe("preparing");
    expect(labels(sentOrder.id)).toBe("ready");
    expect(rowOf(el, handedOrder.id)).toBeUndefined();
    const unpaid = rowOf(el, sentOrder.id)!;
    expect(unpaid.querySelector("[data-waiting-pay]")).toBeVisible();
    expect(unpaid.querySelector("[data-waiting-hand-over]")).toBeNull();
  });

  it("shows no waiting list, and no held-orders card, when nothing waits and nothing is held", async () => {
    const { el } = await counterWaiting();
    expect(currentApi.listCounterWaiting).toHaveBeenCalled();
    expect(waitingList(el)).toBeNull();
    expect(counterBody(el)!.shadowRoot!.querySelector("till-held-orders")).toBeNull();
  });

  it("offers Pay on a till that pays at ordering, and collects the order there in its own mode until the next sale", async () => {
    const listCounterWaiting = vi.fn().mockResolvedValue([sentOrder]);
    const { el, c } = await counterWaiting({
      listCounterWaiting,
      retrievePlacedOrder: vi.fn().mockResolvedValue(placedRead("wo-sent")),
    });
    const row = rowOf(el, "wo-sent")!;
    expect(row.querySelector("[data-waiting-hand-over]")).toBeNull();

    await userEvent.click(
      row.querySelector("[data-waiting-pay]")!.shadowRoot!.querySelector("button")!,
    );
    await flush(el);

    expect(c.store.id).toBe("wo-sent");
    expect(tenderPay(el).mode).toBe("ticket_then_pay");
    expect(tenderPay(el).stage).toBe("collect");
    emit(counter(el)!, "collect-order", { method: "cash", amount: "5" });
    await flush(el);
    expect(currentApi.collectOrder).toHaveBeenCalledWith(
      "wo-sent",
      {
        method: "cash",
        amount: "5",
      },
      undefined,
      null,
      null,
    );

    await userEvent.click(
      ticket(el)!.shadowRoot!.querySelector<HTMLElement>("[data-settlement-done]")!,
    );
    await flush(el);
    await startCounterBasket(el);
    expect(tenderPay(el).mode).toBe("prepay");
    expect(tenderPay(el).stage).toBe("order");
  });

  it.each(["on another till", "while the till was on another order"])(
    "pays a reloaded bill above the simplified limit with a full invoice saved %s",
    async (saved) => {
      const pay = vi.fn().mockResolvedValue({ outcome: "captured", ticket: saleResult });
      let finishSave!: (value: { revision: number }) => void;
      const setOrderInvoiceChoice = vi.fn(
        () =>
          new Promise<{ revision: number }>((resolve) => {
            finishSave = resolve;
          }),
      );
      const { el, c } = await counterWaiting({
        zonePolicy: { serviceMode: "ticket_then_pay" },
        setOrderInvoiceChoice,
        getTill: vi.fn().mockResolvedValue({
          ...till,
          fullInvoices: true,
          simplifiedInvoiceLimit: "2.00",
        }),
        listCounterWaiting: vi.fn().mockResolvedValue([sentOrder]),
        retrievePlacedOrder: vi.fn().mockResolvedValue({
          ...placedRead("wo-sent"),
          invoiceType: "F1",
          dining: "eat_in",
          diningChoice: "locked",
          expectedEdit: null,
        }),
        pay,
      });
      if (saved === "while the till was on another order") {
        c.store.loadFrom("wo-sent", [{ product: coffee, quantity: "2" }], undefined, 2);
        await flush(el);
        emit(c, "choose-invoice");
        await flush(el);
        emit(invoiceScreen(el)!, "invoice-recipient-confirm", {
          invoiceType: "F1",
          recipient: {
            taxId: "12345678Z",
            legalName: spanishCustomerLegalName,
            address: "1 Main Street, 28013 Madrid, Madrid",
            countryCode: "ES",
          },
        });
        await flush(el);
        emit(c, "place-order");
        await flush(el);
        expect(setOrderInvoiceChoice).toHaveBeenCalledOnce();
        c.store.loadFrom("another-order", [{ product: coffee, quantity: "1" }]);
        finishSave({ revision: 3 });
        await flush(el);
        expect(currentApi.placeOrder).not.toHaveBeenCalled();
      }
      if (saved === "while the till was on another order") dispatchPay(c, c, "wo-sent");
      else pressPay(el, "wo-sent");
      await flush(el);
      expect(tenderPay(el).stage).toBe("collect");
      expect(c.store.total).toBe("3.00");

      emit(c, "collect-card", {});
      await flush(el);

      expect(invoiceScreen(el)).toBeNull();
      expect(pay).toHaveBeenCalledExactlyOnceWith({
        id: "wo-sent",
        lines: [],
        dining: "eat_in",
        expectedEdit: null,
        shownInvoice: saved === "on another till" ? null : { taxId: "12345678Z" },
      });
    },
  );

  it("pays a reloaded order on the reader naming the full invoice's customer it read", async () => {
    const pay = vi.fn().mockResolvedValue({ outcome: "captured", ticket: saleResult });
    const { el, c } = await counterWaiting({
      zonePolicy: { serviceMode: "ticket_then_pay" },
      getTill: vi.fn().mockResolvedValue({ ...till, fullInvoices: true }),
      listCounterWaiting: vi.fn().mockResolvedValue([sentOrder]),
      retrievePlacedOrder: vi.fn().mockResolvedValue({
        ...placedRead("wo-sent"),
        invoiceType: "F1",
        recipient: {
          taxId: "P1234567",
          identifierType: "passport",
          identifierCountryCode: "FR",
          legalName: "Example Guest",
          address: "1 Main Street, 28013 Madrid, Madrid",
          countryCode: "ES",
        },
        dining: "eat_in",
        diningChoice: "locked",
        expectedEdit: null,
      }),
      pay,
    });
    pressPay(el, "wo-sent");
    await flush(el);
    expect(tenderPay(el).stage).toBe("collect");

    emit(c, "collect-card", {});
    await flush(el);

    expect(pay).toHaveBeenCalledOnce();
    expect(pay.mock.calls[0]![0].shownInvoice).toEqual({
      taxId: "P1234567",
      identifierType: "passport",
      identifierCountryCode: "FR",
    });
  });

  const clockWaiting = {
    owner: "box-clock",
    key: "clock.unconfirmed",
    code: "clock.unconfirmed",
    severity: "error",
    params: { agreed: 1, cause: "start" },
  } as const;

  it("Pay on a waiting order shows that payments are paused, keeping the basket, while they wait for the time", async () => {
    const getDeviceEquipment = vi.fn().mockResolvedValue({ roles: [], notices: [clockWaiting] });
    const retrievePlacedOrder = vi.fn().mockResolvedValue(placedRead("wo-sent"));
    const { el, c } = await counterWaiting({
      listCounterWaiting: vi.fn().mockResolvedValue([sentOrder]),
      retrievePlacedOrder,
      getDeviceEquipment,
    });
    await vi.waitFor(() => expect(getDeviceEquipment).toHaveBeenCalled());
    await flush(el);
    const basket = c.store.id;

    pressPay(el, "wo-sent");
    await flush(el);

    expect(el.shadowRoot!.querySelector("till-payments-paused-dialog")).not.toBeNull();
    expect(retrievePlacedOrder).not.toHaveBeenCalled();
    expect(c.store.id).toBe(basket);
  });

  it("Pay on a waiting order whose collection got no answer still loads it while payments wait for the time", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const getDeviceEquipment = vi.fn().mockResolvedValue({ roles: [], notices: [] });
      const retrievePlacedOrder = vi.fn().mockResolvedValue(placedRead("wo-sent"));
      const { el, c } = await counterWaiting({
        listCounterWaiting: vi.fn().mockResolvedValue([sentOrder]),
        retrievePlacedOrder,
        collectOrder: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
        getDeviceEquipment,
      });
      pressPay(el, "wo-sent");
      await flush(el);
      emit(c, "collect-order", { method: "cash", amount: "5" });
      await flush(el);
      expect(currentApi.collectOrder).toHaveBeenCalledOnce();
      emit(c, "new-sale");
      await flush(el);
      expect(c.store.id).not.toBe("wo-sent");
      getDeviceEquipment.mockResolvedValue({ roles: [], notices: [clockWaiting] });
      vi.advanceTimersByTime(15_000);
      await flush(el);
      expect((el as unknown as { staffNotices: unknown[] }).staffNotices).toContainEqual(
        clockWaiting,
      );
      await openCounterFloor(el);

      pressPay(el, "wo-sent");
      await flush(el);

      expect(el.shadowRoot!.querySelector("till-payments-paused-dialog")).toBeNull();
      expect(retrievePlacedOrder).toHaveBeenCalledTimes(2);
      expect(c.store.id).toBe("wo-sent");
    } finally {
      vi.useRealTimers();
    }
  });

  it("Pay on a waiting order whose collection from Find a bill got no answer still loads it while payments wait for the time", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const getDeviceEquipment = vi.fn().mockResolvedValue({ roles: [], notices: [] });
      const retrievePlacedOrder = vi.fn().mockResolvedValue(placedRead("wo-sent"));
      const { el, c } = await counterWaiting({
        listCounterWaiting: vi.fn().mockResolvedValue([sentOrder]),
        retrievePlacedOrder,
        getFindBill: vi.fn().mockResolvedValue(
          billRow({
            workingOrderId: "wo-sent",
            orderStatus: "placed",
            collectionStatus: "waiting_for_payment",
            stillOwed: "3.00",
          }),
        ),
        collectOrder: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
        getDeviceEquipment,
      });
      await openFindBillFromMore(el);
      await el.updateComplete;
      const finder = await selectDebt(el, "wo-sent");
      const pay = await payFound(finder, { method: "cash", amount: "3.00" });
      await flush(el);
      expect(currentApi.collectOrder).toHaveBeenCalledOnce();
      expect(pay.refusal).toEqual({ code: "sale.unconfirmed", text: t("sale.unconfirmed") });
      emit(finder, "find-bill-close");
      await expect.poll(() => el.shadowRoot!.querySelector("till-find-bill-dialog")).toBeNull();
      getDeviceEquipment.mockResolvedValue({ roles: [], notices: [clockWaiting] });
      vi.advanceTimersByTime(15_000);
      await flush(el);
      await openCounterFloor(el);

      pressPay(el, "wo-sent");
      await flush(el);

      expect(el.shadowRoot!.querySelector("till-payments-paused-dialog")).toBeNull();
      expect(retrievePlacedOrder).toHaveBeenCalledOnce();
      expect(c.store.id).toBe("wo-sent");
    } finally {
      vi.useRealTimers();
    }
  });

  it("Find a bill still loads an unsent, unpaid counter order while payments wait for the time", async () => {
    const getDeviceEquipment = vi.fn().mockResolvedValue({ roles: [], notices: [clockWaiting] });
    const { el, c } = await counterWaiting({
      getFindBill: vi
        .fn()
        .mockResolvedValue(
          billRow({ workingOrderId: "wo-held", orderStatus: "open", state: "unpaid" }),
        ),
      getDeviceEquipment,
    });
    await vi.waitFor(() => expect(getDeviceEquipment).toHaveBeenCalled());
    await flush(el);
    await openFindBillFromMore(el);
    await el.updateComplete;
    const view = el.shadowRoot!.querySelector<TillFindBillScreen>("till-find-bill-screen")!;

    emit(view, "find-bill-open", { row: billRow({ workingOrderId: "wo-held" }) });
    await flush(el);

    await vi.waitFor(() => expect(c.store.id).toBe("wo-held"));
    expect(currentApi.retrieveWorkingOrder).toHaveBeenCalledWith("wo-held", expect.anything());
    expect(el.shadowRoot!.querySelector("till-payments-paused-dialog")).toBeNull();
  });

  it.each(["the waiting order's Pay", "Find a bill"])(
    "%s still loads a waiting order whose part payment is out while payments wait for the time",
    async (route) => {
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
      try {
        const getDeviceEquipment = vi.fn().mockResolvedValue({ roles: [], notices: [] });
        const retrievePlacedOrder = vi.fn().mockResolvedValue(placedRead("wo-sent"));
        const balance = balanceOf({
          workingOrderId: "wo-sent",
          total: "3.00",
          received: "1.00",
          outstanding: "2.00",
        });
        const takeBillPayment = vi.fn(() => new Promise(() => {}));
        const { el, c } = await counterWaiting({
          getTill: vi.fn().mockResolvedValue({
            ...till,
            cardProvider: "simulator",
            capabilities: [
              "print-receipt",
              "integrated-card-payment",
              "take-cash",
            ] as CapabilityFlag[],
          }),
          listCounterWaiting: vi.fn().mockResolvedValue([sentOrder]),
          retrievePlacedOrder,
          pay: vi.fn().mockResolvedValue({ outcome: "partial", balance }),
          getBillBalance: vi.fn().mockResolvedValue(balance),
          previewBillPayment: vi.fn().mockResolvedValue({
            kind: "allocated",
            applied: "2.00",
            tip: "0.00",
            change: "3.00",
            charged: "2.00",
          }),
          takeBillPayment,
          getFindBill: vi.fn().mockResolvedValue(
            billRow({
              workingOrderId: "wo-sent",
              orderStatus: "placed",
              state: "part-paid",
              stillOwed: "2.00",
            }),
          ),
          getDeviceEquipment,
        });
        pressPay(el, "wo-sent");
        await flush(el);
        emit(c, "collect-card", {});
        await flush(el);
        expect(el.shadowRoot!.querySelector("till-bill-pay-dialog")).not.toBeNull();
        await takeCash(el, { tendered: "5" });
        expect(takeBillPayment).toHaveBeenCalledOnce();
        await closeBillPay(el);
        emit(c, "new-sale");
        await flush(el);
        expect(c.store.id).not.toBe("wo-sent");
        getDeviceEquipment.mockResolvedValue({ roles: [], notices: [clockWaiting] });
        vi.advanceTimersByTime(15_000);
        await flush(el);
        expect((el as unknown as { staffNotices: unknown[] }).staffNotices).toContainEqual(
          clockWaiting,
        );

        const loadsBefore = retrievePlacedOrder.mock.calls.length;
        if (route === "Find a bill") {
          await openFindBillFromMore(el);
          await el.updateComplete;
          const view = el.shadowRoot!.querySelector<TillFindBillScreen>("till-find-bill-screen")!;
          emit(view, "find-bill-open", { row: billRow({ workingOrderId: "wo-sent" }) });
        } else {
          await openCounterFloor(el);
          pressPay(el, "wo-sent");
        }
        await flush(el);

        expect(el.shadowRoot!.querySelector("till-payments-paused-dialog")).toBeNull();
        await vi.waitFor(() => expect(retrievePlacedOrder).toHaveBeenCalledTimes(loadsBefore + 1));
        await vi.waitFor(() => expect(c.store.id).toBe("wo-sent"));
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it.each([false, true])(
    "Find a bill on a sent, unpaid order (a collection already sent with no answer: %s) loads it while payments wait for the time only when one was sent",
    async (sent) => {
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
      try {
        const getDeviceEquipment = vi.fn().mockResolvedValue({ roles: [], notices: [] });
        const retrievePlacedOrder = vi.fn().mockResolvedValue(placedRead("wo-sent"));
        const { el, c } = await counterWaiting({
          listCounterWaiting: vi.fn().mockResolvedValue([sentOrder]),
          retrievePlacedOrder,
          getFindBill: vi.fn().mockResolvedValue(
            billRow({
              workingOrderId: "wo-sent",
              orderStatus: "placed",
              state: "unpaid",
              stillOwed: "3.00",
            }),
          ),
          collectOrder: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
          getDeviceEquipment,
        });
        if (sent) {
          pressPay(el, "wo-sent");
          await flush(el);
          emit(c, "collect-order", { method: "cash", amount: "5" });
          await flush(el);
          expect(currentApi.collectOrder).toHaveBeenCalledOnce();
          emit(c, "new-sale");
          await flush(el);
        }
        const loadsBefore = retrievePlacedOrder.mock.calls.length;
        getDeviceEquipment.mockResolvedValue({ roles: [], notices: [clockWaiting] });
        vi.advanceTimersByTime(15_000);
        await flush(el);
        await openFindBillFromMore(el);
        await el.updateComplete;
        const view = el.shadowRoot!.querySelector<TillFindBillScreen>("till-find-bill-screen")!;

        emit(view, "find-bill-open", { row: billRow({ workingOrderId: "wo-sent" }) });
        await flush(el);

        await vi.waitFor(() =>
          expect(retrievePlacedOrder.mock.calls.length - loadsBefore).toBe(sent ? 1 : 0),
        );
        expect(el.shadowRoot!.querySelector("till-payments-paused-dialog") === null).toBe(sent);
        if (sent) expect(c.store.id).toBe("wo-sent");
        else expect(view.busy).toBe(false);
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it.each([
    ["timed out", { outcome: "timeout" }, true],
    ["was declined", { outcome: "declined", failureReason: "insufficient_funds" }, false],
  ] as const)(
    "Pay on a waiting order whose reader card %s (%j) loads it while payments wait for the time: %s",
    async (_, outcome, loads) => {
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
      try {
        const getDeviceEquipment = vi.fn().mockResolvedValue({ roles: [], notices: [] });
        const retrievePlacedOrder = vi.fn().mockResolvedValue(placedRead("wo-sent"));
        const pay = vi.fn().mockResolvedValue({ ...outcome });
        const { el, c } = await counterWaiting({
          getTill: vi.fn().mockResolvedValue({
            ...till,
            cardProvider: "simulator",
            capabilities: ["print-receipt", "integrated-card-payment"] as CapabilityFlag[],
          }),
          listCounterWaiting: vi.fn().mockResolvedValue([sentOrder]),
          retrievePlacedOrder,
          pay,
          getDeviceEquipment,
        });
        pressPay(el, "wo-sent");
        await flush(el);
        emit(c, "collect-card", {});
        await flush(el);
        expect(pay).toHaveBeenCalledOnce();
        emit(c, "new-sale");
        await flush(el);
        expect(c.store.id).not.toBe("wo-sent");
        getDeviceEquipment.mockResolvedValue({ roles: [], notices: [clockWaiting] });
        vi.advanceTimersByTime(15_000);
        await flush(el);
        await openCounterFloor(el);

        pressPay(el, "wo-sent");
        await flush(el);

        expect(el.shadowRoot!.querySelector("till-payments-paused-dialog") === null).toBe(loads);
        expect(retrievePlacedOrder).toHaveBeenCalledTimes(loads ? 2 : 1);
        expect(c.store.id === "wo-sent").toBe(loads);
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it("collects a sent order in its stored language, saving a new choice at once against the revision it was read at", async () => {
    const setOrderReceiptLanguage = vi.fn().mockResolvedValue({ revision: 3 });
    const { el, c } = await counterWaiting({
      getTill: vi.fn().mockResolvedValue({ ...till, receiptLanguages: ["es-ES", "ca-ES"] }),
      listCounterWaiting: vi.fn().mockResolvedValue([sentOrder]),
      retrievePlacedOrder: vi
        .fn()
        .mockResolvedValue({ ...placedRead("wo-sent"), receiptLanguage: "ca-ES" }),
      setOrderReceiptLanguage,
    });
    pressPay(el, "wo-sent");
    await flush(el);
    const button = () =>
      tenderPay(el).shadowRoot!.querySelector<HTMLElement>("[data-receipt-language]")!;
    expect(tenderPay(el).stage).toBe("collect");
    expect(button().textContent!.trim()).toBe(spanishCatalanTicketLabel);

    button().click();
    await flush(el);
    const dialog = el.shadowRoot!.querySelector("till-reprint-language-dialog")!;
    dialog.shadowRoot!.querySelector<HTMLInputElement>('input[value="es-ES"]')!.click();
    dialog.shadowRoot!.querySelector<HTMLElement>("[data-reprint-confirm]")!.click();
    await flush(el);

    expect(setOrderReceiptLanguage).toHaveBeenCalledWith("wo-sent", {
      expectedEdit: null,
      revision: 2,
      language: "es-ES",
    });
    expect(c.store.revision).toBe(3);
    expect(button().textContent!.trim()).toBe(spanishSpanishTicketLabel);
    emit(counter(el)!, "collect-order", { method: "cash", amount: "5" });
    await flush(el);
    expect(currentApi.collectOrder).toHaveBeenCalledWith(
      "wo-sent",
      { method: "cash", amount: "5" },
      "es-ES",
      null,
      null,
    );
  });

  it.each([
    ["prepay", "ticket_then_pay"],
    ["ticket_then_pay", "ticket_then_pay"],
    ["ticket_then_pay", "ticket_then_pay"],
  ] as const)(
    "a held order retrieved after Pay on a %s till is taken in the till's own mode, at the order stage",
    async (tillMode, orderMode) => {
      const { el, c } = await counterWaiting({
        zonePolicy: { serviceMode: tillMode },
        getTill: vi.fn().mockResolvedValue({ ...till, orderFlow: tillMode }),
        listCounterWaiting: vi.fn().mockResolvedValue([{ ...sentOrder, serviceMode: orderMode }]),
        retrievePlacedOrder: vi.fn().mockResolvedValue(placedRead("wo-sent")),
      });
      pressPay(el, "wo-sent");
      await flush(el);
      expect(tenderPay(el).mode).toBe("ticket_then_pay");
      expect(tenderPay(el).stage).toBe("collect");

      emit(c, "retrieve-order", { id: "wo-1" });
      await flush(el);

      expect(c.store.id).toBe("wo-1");
      expect(tenderPay(el).mode).toBe(tillMode);
      expect(tenderPay(el).stage).toBe("order");
    },
  );

  it.each([
    ["ticket_then_pay", "ticket_then_pay", "cash", true],
    ["ticket_then_pay", "ticket_then_pay", "card", true],
    ["ticket_then_pay", "ticket_then_pay", "cash", true],
    ["ticket_then_pay", "ticket_then_pay", "card", true],
  ] as const)(
    "a %s order collected on a till whose zone is %s, by %s, offers the receipt issued by payment",
    async (orderMode, tillMode, method, original) => {
      const { el } = await counterWaiting({
        zonePolicy: { serviceMode: tillMode },
        getTill: vi.fn().mockResolvedValue({ ...till, orderFlow: tillMode }),
        listCounterWaiting: vi.fn().mockResolvedValue([{ ...sentOrder, serviceMode: orderMode }]),
        retrievePlacedOrder: vi.fn().mockResolvedValue(placedRead("wo-sent")),
      });

      pressPay(el, "wo-sent");
      await flush(el);
      expect(tenderPay(el).mode).toBe("ticket_then_pay");
      if (method === "cash") emit(counter(el)!, "collect-order", { method: "cash", amount: "5" });
      else emit(counter(el)!, "collect-card", {});
      await flush(el);

      expect(ticket(el)!.originalReceiptAvailable).toBe(original);
    },
  );

  it.each(["the older", "the newer"] as const)(
    "a Pay answered after a newer Pay was pressed loads nothing, when %s answer comes first",
    async (firstToAnswer) => {
      const older = heldRead();
      const newer = heldRead();
      const retrievePlacedOrder = vi
        .fn()
        .mockReturnValueOnce(older.promise)
        .mockReturnValueOnce(newer.promise);
      const next = { ...sentOrder, id: "wo-next", orderNumber: 13 };
      const { el, c } = await counterWaiting({
        ...invoiceFirst,
        listCounterWaiting: vi.fn().mockResolvedValue([sentOrder, next]),
        retrievePlacedOrder,
      });
      const own = c.store.id;

      pressPay(el, "wo-sent");
      pressPay(el, next.id);
      if (firstToAnswer === "the older") {
        older.answer(placedRead("wo-sent"));
        await flush(el);
        expect(c.store.id).toBe(own);
        newer.answer(placedRead(next.id));
        await flush(el);
      } else {
        newer.answer(placedRead(next.id));
        await flush(el);
        expect(c.store.id).toBe(next.id);
        older.answer(placedRead("wo-sent"));
        await flush(el);
      }

      expect(c.store.id).toBe(next.id);
      expect(alert(el)).toBeNull();
    },
  );

  it("a Pay answered after a held order was retrieved loads nothing", async () => {
    const read = heldRead();
    const { el, c } = await counterWaiting({
      ...invoiceFirst,
      listCounterWaiting: vi.fn().mockResolvedValue([sentOrder]),
      retrievePlacedOrder: vi.fn().mockReturnValue(read.promise),
    });

    pressPay(el, "wo-sent");
    emit(c, "retrieve-order", { id: "wo-held" });
    await flush(el);
    const retrieved = c.store.id;
    read.answer(placedRead("wo-sent"));
    await flush(el);

    expect(retrieved).not.toBe("wo-sent");
    expect(c.store.id).toBe(retrieved);
    expect(tenderPay(el).stage).toBe("order");
  });

  it("a Pay answered after the basket's order was opened for a bill payment loads nothing", async () => {
    const read = heldRead();
    const partly: HeldOrderSummary = { ...heldSummary, outstanding: "1.00", hasPayments: true };
    const { el, c } = await counterWaiting({
      ...invoiceFirst,
      listWorkingOrders: vi.fn().mockResolvedValue([partly]),
      listCounterWaiting: vi.fn().mockResolvedValue([sentOrder]),
      retrievePlacedOrder: vi.fn().mockReturnValue(read.promise),
      getBillBalance: vi.fn(() => new Promise(() => {})),
    });
    emit(c, "retrieve-order", { id: "wo-1" });
    await flush(el);

    dispatchPay(c, c, "wo-sent");
    emit(c, "counter-bill-pay", {});
    await flush(el);
    read.answer(placedRead("wo-sent"));
    await flush(el);

    expect(c.store.id).toBe("wo-1");
    expect(tenderPay(el).stage).toBe("order");
  });

  it.each([
    ["without a refusal", new TypeError("Failed to fetch")],
    ["with a refusal other than not found", { code: "server.internal" }],
  ])(
    "a Pay whose read failed %s says the order could not be opened, not that it is gone",
    async (_how, failure) => {
      const { el, c } = await counterWaiting({
        ...invoiceFirst,
        listCounterWaiting: vi.fn().mockResolvedValue([sentOrder]),
        retrievePlacedOrder: vi.fn().mockRejectedValue(failure),
      });
      const own = c.store.id;

      pressPay(el, "wo-sent");
      await flush(el);

      expect(c.store.id).toBe(own);
      expect(alert(el)!.textContent).toContain(t("waiting.pay_error"));
      expect(alert(el)!.textContent).not.toContain(t("held.stale"));
    },
  );

  it("collecting a waiting order reads the waiting list again and never the kitchen queue", async () => {
    const getStationQueue = vi.fn().mockResolvedValue({ items: [], notices: [] });
    const listCounterWaiting = vi.fn().mockResolvedValue([sentOrder]);
    const { el } = await counterWaiting({
      ...invoiceFirst,
      getStationQueue,
      listCounterWaiting,
      retrievePlacedOrder: vi.fn().mockResolvedValue(placedRead("wo-sent")),
    });
    pressPay(el, "wo-sent");
    await flush(el);
    const reads = listCounterWaiting.mock.calls.length;

    emit(counter(el)!, "collect-order", { method: "cash", amount: "5" });
    await flush(el);

    expect(currentApi.collectOrder).toHaveBeenCalledOnce();
    expect(listCounterWaiting).toHaveBeenCalledTimes(reads + 1);
    expect(getStationQueue).not.toHaveBeenCalled();
  });

  it.each([
    [
      "handed over",
      "that the order was handed over",
      () => Promise.resolve(),
      "refresh.waiting_after_hand_over",
    ],
    [
      "refused",
      "only that the list could not refresh",
      () => Promise.reject({ code: "server.internal" }),
      "refresh.waiting",
    ],
  ] as const)(
    "a waiting list that cannot be read after a hand over was %s says %s",
    async (_how, _says, markCollected, key) => {
      const { el } = await counterWaiting({
        ...invoiceFirst,
        markCollected: vi.fn(markCollected),
        listCounterWaiting: vi
          .fn()
          .mockResolvedValueOnce([paidOrder])
          .mockRejectedValue(new TypeError("Failed to fetch")),
      });

      emit(waitingList(el)!, "hand-over-order", { id: "wo-paid" });
      await flush(el);

      const notice = el.shadowRoot!.querySelector<HTMLElement>('[data-refresh-notice="waiting"]')!;
      expect(notice.textContent).toContain(t(key));
    },
  );

  it("a waiting-list read after a refused hand over still out when the till's request limit passes is cancelled and said in the list's notice", async () => {
    const listCounterWaiting = vi.fn().mockResolvedValue([paidOrder]);
    const { el } = await counterWaiting({
      ...invoiceFirst,
      markCollected: vi.fn().mockRejectedValue({ code: "server.internal" }),
      listCounterWaiting,
    });
    const reads = listCounterWaiting.mock.calls.length;
    listCounterWaiting.mockImplementation(
      (options?: { signal?: AbortSignal }) =>
        new Promise((_, reject) =>
          options?.signal?.addEventListener("abort", () => reject(options.signal!.reason)),
        ),
    );
    const said = () =>
      el.shadowRoot!.querySelector('[data-refresh-notice="waiting"]')?.textContent ?? "";
    vi.useFakeTimers();
    try {
      emit(waitingList(el)!, "hand-over-order", { id: "wo-paid" });
      await vi.advanceTimersByTimeAsync(0);
      expect(listCounterWaiting).toHaveBeenCalledTimes(reads + 1);
      const [options] = listCounterWaiting.mock.lastCall as [{ signal?: AbortSignal }?];

      // TABLE_REQUEST_LIMIT_MS in till-app.ts.
      await vi.advanceTimersByTimeAsync(149_999);
      await el.updateComplete;
      expect(options?.signal?.aborted).toBe(false);
      expect(said()).not.toContain(t("refresh.waiting"));
      await vi.advanceTimersByTimeAsync(1);
      await el.updateComplete;
      expect(options?.signal?.aborted).toBe(true);
      expect(said()).toContain(t("refresh.waiting"));
      expect(alert(el)!.textContent).toContain(t("waiting.hand_over_error"));
    } finally {
      vi.useRealTimers();
    }
  });

  it("the basket takes no edit while Pay's read is out", async () => {
    const read = heldRead();
    const { el, c } = await counterWaiting({
      ...invoiceFirst,
      listCounterWaiting: vi.fn().mockResolvedValue([sentOrder]),
      retrievePlacedOrder: vi.fn().mockReturnValue(read.promise),
    });

    pressPay(el, "wo-sent");
    c.store.addProduct(coffee, "1");
    expect(c.store.lineCount).toBe(0);
    read.answer(placedRead("wo-sent"));
    await flush(el);

    expect(c.store.id).toBe("wo-sent");
    expect(c.store.editsLocked).toBe(false);
  });

  it("a Pay whose read failed lets the basket be edited again", async () => {
    const { el, c } = await counterWaiting({
      ...invoiceFirst,
      listCounterWaiting: vi.fn().mockResolvedValue([sentOrder]),
      retrievePlacedOrder: vi.fn().mockRejectedValue({ code: "working_order.not_found" }),
    });

    pressPay(el, "wo-sent");
    await flush(el);

    expect(c.store.editsLocked).toBe(false);
  });

  it("a hand over reads the waiting list again and never the kitchen queue", async () => {
    const getStationQueue = vi.fn().mockResolvedValue({ items: [], notices: [] });
    const listCounterWaiting = vi.fn().mockResolvedValue([sentOrder]);
    const { el } = await counterWaiting({
      ...invoiceFirst,
      getStationQueue,
      listCounterWaiting,
    });
    const reads = listCounterWaiting.mock.calls.length;

    emit(waitingList(el)!, "hand-over-order", { id: "wo-sent" });
    await flush(el);

    expect(listCounterWaiting).toHaveBeenCalledTimes(reads + 1);
    expect(getStationQueue).not.toHaveBeenCalled();
  });

  it.each([
    ["a sale", "refresh.waiting_after_sale"],
    ["a card sale", "refresh.waiting_after_sale"],
    ["a place", "refresh.waiting_after_place"],
    ["a collect", "refresh.waiting_after_sale"],
  ] as const)(
    "a waiting list that cannot be read after %s says the write went through",
    async (write, key) => {
      const { el, c } = await counterWaiting({
        ...(write === "a place" || write === "a collect" ? invoiceFirst : {}),
        listCounterWaiting: vi
          .fn()
          .mockResolvedValueOnce([])
          .mockRejectedValue(new TypeError("Failed to fetch")),
      });
      c.store.addProduct(coffee, "2");
      await el.updateComplete;
      if (write === "a sale") emit(c, "confirm-payment", { method: "cash", amount: "5" });
      if (write === "a card sale") emit(c, "collect-card", {});
      if (write === "a place" || write === "a collect") emit(c, "place-order");
      await flush(el);
      if (write === "a collect") {
        emit(counter(el)!, "collect-order", { method: "cash", amount: "5" });
        await flush(el);
      }

      const notice = el.shadowRoot!.querySelector<HTMLElement>('[data-refresh-notice="waiting"]')!;
      expect(notice.textContent).toContain(t(key));
    },
  );

  it.each([
    ["still out", () => new Promise(() => {})],
    ["refused", () => Promise.reject(new TypeError("Failed to fetch"))],
  ])(
    "a Pay answered after the basket's own payment started loads nothing (the payment %s)",
    async (_state, recordSale) => {
      const read = heldRead();
      const { el, c } = await counterWaiting({
        ...invoiceFirst,
        listCounterWaiting: vi.fn().mockResolvedValue([sentOrder]),
        retrievePlacedOrder: vi.fn().mockReturnValue(read.promise),
        recordSale: vi.fn(recordSale),
      });
      c.store.addProduct(coffee, "1");
      const own = c.store.id;
      await el.updateComplete;

      dispatchPay(c, c, "wo-sent");
      emit(c, "confirm-payment", { method: "cash", amount: "5" });
      await flush(el);
      read.answer(placedRead("wo-sent"));
      await flush(el);

      expect(c.store.id).toBe(own);
      expect(tenderPay(el).stage).toBe("order");
    },
  );

  it.each([
    ["answered", (read: ReturnType<typeof heldRead>) => read.answer(placedRead("wo-sent"))],
    [
      "refused",
      (read: ReturnType<typeof heldRead>) => read.refuse({ code: "working_order.not_found" }),
    ],
  ])(
    "a Pay %s after the operator signed out and another signed in loads nothing and says nothing",
    async (_how, settle) => {
      const read = heldRead();
      const listCounterWaiting = vi.fn().mockResolvedValue([sentOrder]);
      const { el, c } = await counterWaiting({
        ...invoiceFirst,
        listCounterWaiting,
        retrievePlacedOrder: vi.fn().mockReturnValue(read.promise),
      });
      const own = c.store.id;
      pressPay(el, "wo-sent");
      await flush(el);

      emit(c, "logout");
      await flush(el);
      expect(c.store.editsLocked).toBe(false);
      emit(lock(el)!, "logged-in", {
        personId: "p2",
        displayName: "Luis",
        permissions: [],
      });
      await flush(el);
      await startCounterBasket(el);
      const reads = listCounterWaiting.mock.calls.length;
      settle(read);
      await flush(el);

      expect(counter(el)!.store.id).toBe(own);
      expect(tenderPay(el).stage).toBe("order");
      expect(alert(el)).toBeNull();
      expect(listCounterWaiting).toHaveBeenCalledTimes(reads);
    },
  );

  it("Hand over sends a fresh submission id on each press, and the list is read again after each", async () => {
    const listCounterWaiting = vi
      .fn()
      .mockResolvedValueOnce([paidOrder, sentOrder])
      .mockResolvedValueOnce([sentOrder])
      .mockResolvedValue([]);
    const { el } = await counterWaiting({ listCounterWaiting });

    emit(waitingList(el)!, "hand-over-order", { id: "wo-paid" });
    await flush(el);
    expect(waitingList(el)!.orders).toEqual([sentOrder]);
    emit(waitingList(el)!, "hand-over-order", { id: "wo-sent" });
    await flush(el);

    const calls = vi.mocked(currentApi.markCollected).mock.calls;
    expect(calls.map(([id]) => id)).toEqual(["wo-paid", "wo-sent"]);
    expect(calls[0]![1]).toMatch(UUID);
    expect(calls[1]![1]).toMatch(UUID);
    expect(calls[1]![1]).not.toBe(calls[0]![1]);
    expect(listCounterWaiting).toHaveBeenCalledTimes(3);
    expect(waitingList(el)).toBeNull();
    expect(alert(el)).toBeNull();
  });

  it("a second press while a hand over is out sends nothing more, and a press after it answers sends again under a new id", async () => {
    let answer!: () => void;
    const markCollected = vi
      .fn<(id: string, submissionId: string) => Promise<void>>()
      .mockImplementationOnce(() => new Promise<void>((resolve) => (answer = resolve)))
      .mockResolvedValue(undefined);
    const { el } = await counterWaiting({
      listCounterWaiting: vi.fn().mockResolvedValue([paidOrder]),
      markCollected,
    });

    emit(waitingList(el)!, "hand-over-order", { id: "wo-paid" });
    emit(waitingList(el)!, "hand-over-order", { id: "wo-paid" });
    await flush(el);

    expect(markCollected).toHaveBeenCalledOnce();

    answer();
    await flush(el);
    emit(waitingList(el)!, "hand-over-order", { id: "wo-paid" });
    await flush(el);

    const calls = markCollected.mock.calls;
    expect(calls.map(([id]) => id)).toEqual(["wo-paid", "wo-paid"]);
    expect(calls[1]![1]).toMatch(UUID);
    expect(calls[1]![1]).not.toBe(calls[0]![1]);
  });

  it("a hand over that got no answer is sent again under the SAME submission id", async () => {
    const markCollected = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValue(undefined);
    const { el } = await counterWaiting({
      listCounterWaiting: vi.fn().mockResolvedValue([paidOrder]),
      markCollected,
    });

    emit(waitingList(el)!, "hand-over-order", { id: "wo-paid" });
    await vi.waitFor(() => expect(markCollected).toHaveBeenCalledTimes(2), { timeout: 3000 });
    await flush(el);

    const [first, second] = markCollected.mock.calls;
    expect(first![1]).toMatch(UUID);
    expect(second![1]).toBe(first![1]);
    expect(alert(el)).toBeNull();
  });

  it("a hand over that got no answer is sent again with the same request body and signal on the wire", async () => {
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValue(new Response(null, { status: 200 }));
    const client = new CollectApi("", fetch);
    const { el } = await counterWaiting({
      listCounterWaiting: vi.fn().mockResolvedValue([paidOrder]),
      markCollected: client.markCollected.bind(client),
    });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      emit(waitingList(el)!, "hand-over-order", { id: "wo-paid" });
      await vi.advanceTimersByTimeAsync(0);
      await el.updateComplete;
      expect(fetch).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(SUBMIT_RETRY_PAUSE_MS);
      await vi.advanceTimersByTimeAsync(0);
      await el.updateComplete;
      expect(fetch).toHaveBeenCalledTimes(2);
      const [first, second] = fetch.mock.calls;
      expect(first![0]).toBe("/api/orders/wo-paid/collect");
      expect(JSON.parse(first![1].body)).toEqual({ submissionId: expect.stringMatching(UUID) });
      expect(second![1].body).toBe(first![1].body);
      expect(second![1].signal).toBe(first![1].signal);
      expect(alert(el)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("a hand over that got no answer is not sent again after the operator signs out", async () => {
    const markCollected = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const { el, c } = await counterWaiting({
      listCounterWaiting: vi.fn().mockResolvedValue([paidOrder]),
      markCollected,
    });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      emit(waitingList(el)!, "hand-over-order", { id: "wo-paid" });
      await vi.advanceTimersByTimeAsync(0);
      emit(c, "logout");
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(SUBMIT_RETRY_PAUSE_MS);
      await el.updateComplete;
      expect(markCollected).toHaveBeenCalledTimes(1);
      expect(alert(el)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    "working_order.already_collected",
    "working_order.not_settled",
    "ticket.not_fired",
    "storage.disk_full",
  ])(
    "a hand over refused %s says why in the counter's words and reads the list again",
    async (code) => {
      const listCounterWaiting = vi.fn().mockResolvedValue([paidOrder]);
      const { el } = await counterWaiting({
        listCounterWaiting,
        markCollected: vi.fn().mockRejectedValue({ code }),
      });

      emit(waitingList(el)!, "hand-over-order", { id: "wo-paid" });
      await flush(el);

      expect(alert(el)!.textContent).toContain(codeMessage(code));
      expect(alert(el)!.textContent).not.toContain(code);
      expect(codeMessage(code)).not.toBe(codeMessage("some.unmapped_code"));
      expect(listCounterWaiting).toHaveBeenCalledTimes(2);
    },
  );

  it("a hand over that failed without a refusal says it could not hand the order over", async () => {
    const { el } = await counterWaiting({
      listCounterWaiting: vi.fn().mockResolvedValue([paidOrder]),
      markCollected: vi.fn().mockRejectedValue({ code: "server.internal" }),
    });

    emit(waitingList(el)!, "hand-over-order", { id: "wo-paid" });
    await flush(el);

    expect(alert(el)!.textContent).toContain(t("waiting.hand_over_error"));
  });

  it("Pay opens the counter's collect stage on THAT order, with its lines, and collects it by its id", async () => {
    const retrievePlacedOrder = vi.fn().mockResolvedValue({
      zoneId: null,
      kitchenNote: {
        scope: { workingOrderId: "wo-sent" },
        note: null,
        revision: 0,
        ownerRevision: 2,
      },
      id: "wo-sent",
      orderNumber: 12,
      label: null,
      revision: 2,
      discounts: [],
      lines: [{ menuItemId: "menu-item-cafe-0", productId: "cafe", quantity: "2.000" }],
    });
    const listCounterWaiting = vi.fn().mockResolvedValueOnce([sentOrder]).mockResolvedValue([]);
    const { el, c } = await counterWaiting({
      ...invoiceFirst,
      listCounterWaiting,
      retrievePlacedOrder,
    });

    emit(waitingList(el)!, "pay-waiting-order", { id: "wo-sent" });
    await flush(el);

    expect(retrievePlacedOrder).toHaveBeenCalledWith("wo-sent", expect.anything());
    expect(c.store.id).toBe("wo-sent");
    expect(c.store.lineCount).toBe(1);
    expect(c.store.total).toBe("3.00");
    expect(tenderPay(el).stage).toBe("collect");
    expect(c.shadowRoot!.querySelector("#counter-title .order-title")?.textContent?.trim()).toBe(
      t("find_page.order_number").replace("{number}", "12"),
    );

    emit(counter(el)!, "collect-order", { method: "cash", amount: "5" });
    await flush(el);

    expect(currentApi.collectOrder).toHaveBeenCalledWith(
      "wo-sent",
      {
        method: "cash",
        amount: "5",
      },
      undefined,
      null,
      null,
    );
    expect(ticket(el)).not.toBeNull();
    expect(listCounterWaiting.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it("Pay judges the order's lines against the offer of the area it was sent from, not the counter's", async () => {
    const listZoneOffers = vi.fn(async (zoneId: string) =>
      fixtureOffers(
        { menus: [defaultMenu], products: zoneId === "zone-terrace" ? [terraceSoup] : [coffee] },
        { serviceMode: "ticket_then_pay", zoneId },
      ),
    );
    const { el, c } = await counterWaiting({
      ...invoiceFirst,
      listCounterWaiting: vi.fn().mockResolvedValue([{ ...sentOrder, id: "wo-terrace" }]),
      listZoneOffers,
      retrievePlacedOrder: vi.fn(async () => terraceOrder()),
    });

    emit(waitingList(el)!, "pay-waiting-order", { id: "wo-terrace" });
    await flush(el);

    expect(listZoneOffers).toHaveBeenCalledWith("zone-terrace", expect.anything());
    expect(tenderPay(el).stage).toBe("collect");
    expect(c.store.lines.map((line) => [line.product.id, line.notOffered])).toEqual([
      ["terrace-soup", undefined],
    ]);
  });

  it("Pay loads nothing when the offer of the area the order was sent from cannot be read", async () => {
    const { el, c } = await counterWaiting({
      ...invoiceFirst,
      listCounterWaiting: vi.fn().mockResolvedValue([{ ...sentOrder, id: "wo-terrace" }]),
      listZoneOffers: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
      retrievePlacedOrder: vi.fn(async () => terraceOrder()),
    });
    const id = c.store.id;

    emit(waitingList(el)!, "pay-waiting-order", { id: "wo-terrace" });
    await flush(el);

    expect(c.store.id).toBe(id);
    await startCounterBasket(el);
    expect(tenderPay(el).stage).toBe("order");
    expect(alert(el)!.textContent).toContain(t("waiting.pay_error"));
  });

  it("Pay on an order paid or gone meanwhile says it is no longer available and leaves the basket", async () => {
    const { el, c } = await counterWaiting({
      ...invoiceFirst,
      listCounterWaiting: vi.fn().mockResolvedValue([sentOrder]),
      retrievePlacedOrder: vi.fn().mockRejectedValue({ code: "working_order.not_found" }),
    });
    c.store.addProduct(coffee, "1");
    const id = c.store.id;
    await el.updateComplete;

    dispatchPay(c, c, "wo-sent");
    await discardBasketChanges(el);

    expect(c.store.id).toBe(id);
    expect(tenderPay(el).stage).toBe("order");
    expect(alert(el)!.textContent).toContain(t("held.stale"));
  });

  it("Pay does nothing while the basket's own order is being sent", async () => {
    const retrievePlacedOrder = vi.fn();
    const { el, c } = await counterWaiting({
      ...invoiceFirst,
      listCounterWaiting: vi.fn().mockResolvedValue([sentOrder]),
      retrievePlacedOrder,
      placeOrder: vi.fn(() => new Promise(() => {})),
    });
    c.store.addProduct(coffee, "1");
    const id = c.store.id;
    await el.updateComplete;
    emit(c, "place-order");
    await flush(el);

    dispatchPay(c, c, "wo-sent");
    await flush(el);

    expect(retrievePlacedOrder).not.toHaveBeenCalled();
    expect(c.store.id).toBe(id);
  });

  it("a hand over answered after the operator signed out says nothing and reads nothing", async () => {
    let refuse!: (error: unknown) => void;
    const listCounterWaiting = vi.fn().mockResolvedValue([paidOrder]);
    const { el, c } = await counterWaiting({
      listCounterWaiting,
      markCollected: vi.fn(() => new Promise<void>((_, reject) => (refuse = reject))),
    });
    emit(waitingList(el)!, "hand-over-order", { id: "wo-paid" });
    await flush(el);

    emit(c, "logout");
    await flush(el);
    refuse({ code: "working_order.already_collected" });
    await flush(el);

    expect(alert(el)).toBeNull();
    expect(listCounterWaiting).toHaveBeenCalledOnce();
  });

  it("reads the list again when an order is placed and when a paid order's sale is recorded", async () => {
    const listCounterWaiting = vi.fn().mockResolvedValue([]);
    const placed = await counterWaiting({ ...invoiceFirst, listCounterWaiting });
    placed.c.store.addProduct(coffee, "2");
    await placed.el.updateComplete;
    emit(placed.c, "place-order");
    await flush(placed.el);
    expect(listCounterWaiting).toHaveBeenCalledTimes(2);

    cleanupWidgets();
    const afterSale = vi.fn().mockResolvedValue([]);
    const paid = await counterWaiting({ listCounterWaiting: afterSale });
    paid.c.store.addProduct(coffee, "2");
    await paid.el.updateComplete;
    emit(paid.c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(paid.el);
    expect(afterSale).toHaveBeenCalledTimes(2);
  });

  it("a failed read of the list says so and offers to try again", async () => {
    const { el } = await counterWaiting({
      listCounterWaiting: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    const notice = el.shadowRoot!.querySelector<HTMLElement>('[data-refresh-notice="waiting"]')!;
    expect(notice.hasAttribute("data-active")).toBe(true);
    expect(notice.textContent).toContain(t("refresh.waiting"));
  });
});
