import { appRefusal } from "../test/order-refusal.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import type { TillApp } from "./till-app.js";
import "./till-app.js";
import type { TillCounterScreen } from "./screens/till-counter-screen.js";
import type { TillApi } from "./api/client.js";
import type { TillProduct, ZoneOffers } from "./api/menu-api.js";
import { cleanupWidgets, mountWidget } from "./widgets/test-helpers.js";
import { currentLocale, setLocale, t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import { answeredPartyAllergy } from "../test/answered-party-allergy.js";
import {
  billOf,
  emit,
  flush,
  invoiceOf,
  lock,
  offers,
  openTable,
  resetBillPayDrafts,
  stubApi,
  tableOrder,
} from "../test/bill-pay-app.js";

const tillChoice: ZoneOffers = {
  ...offers,
  context: { ...offers.context, dining: { policy: "till_choice", startsAs: "eat_in" } },
};

const cola: TillProduct = {
  id: "cola",
  menuItemId: "offer-cola",
  menuId: "cat-default",
  name: "Cola",
  pricingUnit: "each",
  unitPrice: "1.80",
  category: null,
  allergens: null,
};

let previous = currentLocale();
beforeEach(() => {
  previous = currentLocale();
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(() => {
  cleanupWidgets();
  setLocale(previous);
});

const banner = (el: TillApp) => appRefusal(el);
function segmented(screen: Element) {
  return screen.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-segmented-control"]>(
    "wt-segmented-control[name='dining']",
  );
}

/** A switch the server takes, answering the next revision. */
const switching = () =>
  vi.fn(async (_id: string, _dining: string, revision: number) => ({ revision: revision + 1 }));

describe("the counter's way of selling (A1522)", () => {
  async function counterApp(overrides: Record<string, unknown> = {}) {
    const api = stubApi({
      askSaleDeadEnds: vi.fn().mockResolvedValue({
        sends: true,
        needsPreparation: true,
        numbered: true,
        deadEnds: [],
        stations: [],
      }),
      listDefaultZoneOffers: vi.fn().mockResolvedValue(tillChoice),
      recordSale: vi.fn().mockResolvedValue(invoiceOf("1.80")),
      switchDining: switching(),
      ...overrides,
    });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    await flush(el);
    emit(lock(el), "logged-in", { personId: "p1", displayName: "Alex", permissions: [] });
    await flush(el);
    const counter = () => el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!;
    return { el, api, counter };
  }

  async function takeAway(el: TillApp, screen: TillCounterScreen) {
    expect(segmented(screen)).toBeNull();
    emit(screen.shadowRoot!.querySelector("till-tender-pay")!, "check-before-tender", {
      resolve: vi.fn(),
    });
    await flush(el);
    expect(el.shadowRoot!.querySelector("till-late-send-dialog")).not.toBeNull();
    const sheet = el.shadowRoot!.querySelector("till-late-send-dialog")!.shadowRoot!;
    const choices = sheet.querySelectorAll("wt-choice-tile");
    expect([...choices].map((tile) => tile.label)).toEqual(["Eat here", "Take away"]);
    expect(choices[0]!.selected).toBe(true);
    await userEvent.click(choices[1]!);
    await userEvent.click(sheet.querySelector<HTMLElement>("[data-confirm]")!);
    await flush(el);
  }

  const payCash = async (el: TillApp, counter: TillCounterScreen) => {
    emit(counter, "confirm-payment", { method: "cash", amount: "20" });
    await flush(el);
  };

  const savedOrder = (diningChoice: "open" | "locked", revision = 2) => ({
    zoneId: null,
    id: "wo-1",
    orderNumber: 5,
    revision,
    label: null,
    expectedEdit: null,
    invoiceType: "F2",
    dining: "eat_in",
    diningChoice,
    kitchenNote: { scope: { workingOrderId: "wo-1" }, note: null, revision: 0, ownerRevision: 0 },
    discounts: [],
    lines: [
      { workingOrderLineId: "l-1", menuItemId: "offer-cola", quantity: "1.000", product: cola },
    ],
  });

  it.each([false, true])(
    "Take away on a draft reaches the sale (needs preparation: %s)",
    async (needsPreparation) => {
      const { el, api, counter } = await counterApp({
        askSaleDeadEnds: vi.fn().mockResolvedValue({
          sends: needsPreparation,
          needsPreparation,
          numbered: true,
          deadEnds: [],
          stations: [],
        }),
      });
      counter().store.addProduct(cola, "1");
      await flush(el);

      await takeAway(el, counter());

      expect(api.switchDining).not.toHaveBeenCalled();
      expect(counter().store.dining).toBe("takeaway");
      await payCash(el, counter());
      expect(vi.mocked(api.recordSale).mock.calls[0]![8]).toBe("takeaway");
    },
  );

  it.each(["fixed", "locked"])(
    "continues to Pay without a dining question when %s",
    async (kind) => {
      const { el, counter } = await counterApp({
        retrieveWorkingOrder: vi.fn().mockResolvedValue(savedOrder("locked")),
      });
      if (kind === "locked") emit(counter(), "retrieve-order", { id: "wo-1" });
      else {
        counter().store.setDiningStart({ policy: "eat_in", startsAs: "eat_in" });
        counter().store.addProduct(cola, "1");
      }
      await flush(el);
      if (kind === "locked") expect(counter().diningChoice).toBe("locked");
      const resolve = vi.fn();
      emit(counter().shadowRoot!.querySelector("till-tender-pay")!, "check-before-tender", {
        resolve,
      });
      await flush(el);
      expect(resolve).toHaveBeenCalledWith(true);
      expect(el.shadowRoot!.querySelector("till-late-send-dialog")).toBeNull();
    },
  );

  it("Take away on a saved order switches it on the server and shows the way it now sells without reading prices again", async () => {
    const { el, api, counter } = await counterApp({
      retrieveWorkingOrder: vi
        .fn()
        .mockResolvedValueOnce(savedOrder("open"))
        .mockResolvedValue({ ...savedOrder("open", 3), dining: "takeaway" }),
    });
    emit(counter(), "retrieve-order", { id: "wo-1" });
    await flush(el);
    expect(counter().diningChoice).toBe("open");

    await takeAway(el, counter());

    expect(api.switchDining).toHaveBeenCalledExactlyOnceWith("wo-1", "takeaway", 2, null);
    expect(api.retrieveWorkingOrder).toHaveBeenCalledTimes(1);
    expect(counter().store.dining).toBe("takeaway");
    expect(counter().store.revision).toBe(3);
    expect(segmented(counter())).toBeNull();
    expect(banner(el)).toBeNull();
  });

  it("Take away on a saved order with unsaved edits keeps the edits, reading nothing", async () => {
    const retrieveWorkingOrder = vi.fn().mockResolvedValue(savedOrder("open"));
    const { el, counter } = await counterApp({ retrieveWorkingOrder });
    emit(counter(), "retrieve-order", { id: "wo-1" });
    await flush(el);
    counter().store.addProduct(cola, "1");
    await flush(el);

    await takeAway(el, counter());
    await flush(el);

    expect(retrieveWorkingOrder).toHaveBeenCalledTimes(1);
    expect(counter().store.total.toString()).toBe("3.60");
    expect(counter().store.dining).toBe("takeaway");
  });

  it("a switch refused as locked is worded, and the order read again shows the stored way", async () => {
    const retrieveWorkingOrder = vi
      .fn()
      .mockResolvedValueOnce(savedOrder("open"))
      .mockResolvedValue(savedOrder("locked", 3));
    const { el, counter } = await counterApp({
      retrieveWorkingOrder,
      switchDining: vi.fn().mockRejectedValue({ code: "order.dining_locked", reason: "sent" }),
    });
    emit(counter(), "retrieve-order", { id: "wo-1" });
    await flush(el);

    await takeAway(el, counter());
    await flush(el);

    expect(banner(el)?.textContent).toContain(codeMessage("order.dining_locked"));
    expect(retrieveWorkingOrder).toHaveBeenCalledTimes(2);
    expect(counter().store.dining).toBe("eat_in");
    expect(segmented(counter())).toBeNull();
    expect(counter().diningChoice).toBe("locked");
    expect(counter().shadowRoot!.querySelector("[data-dining-label]")).toBeNull();
  });

  it("a switch refused as out of date reloads the order and says it was changed elsewhere", async () => {
    const retrieveWorkingOrder = vi.fn().mockResolvedValue(savedOrder("open"));
    const { el, counter } = await counterApp({
      retrieveWorkingOrder,
      switchDining: vi.fn().mockRejectedValue({
        code: "working_order.out_of_date",
        workingOrderId: "wo-1",
        revision: 3,
      }),
    });
    emit(counter(), "retrieve-order", { id: "wo-1" });
    await flush(el);

    await takeAway(el, counter());
    await flush(el);

    expect(banner(el)?.textContent?.trim()).toBe(t("held.changed_elsewhere"));
    expect(retrieveWorkingOrder).toHaveBeenCalledTimes(2);
    expect(counter().store.dining).toBe("eat_in");
    expect(counter().diningChoice).toBe("open");
  });

  it("a switch refused as fixed names the way, and the order read again drops the switch", async () => {
    const retrieveWorkingOrder = vi
      .fn()
      .mockResolvedValueOnce(savedOrder("open"))
      .mockResolvedValue({ ...savedOrder("open", 2), diningChoice: "none" });
    const { el, counter } = await counterApp({
      retrieveWorkingOrder,
      switchDining: vi.fn().mockRejectedValue({ code: "order.dining_fixed", dining: "eat_in" }),
    });
    emit(counter(), "retrieve-order", { id: "wo-1" });
    await flush(el);

    await takeAway(el, counter());
    await flush(el);

    expect(banner(el)?.textContent).toContain(
      codeMessage("order.dining_fixed", undefined, { dining: "eat_in" }),
    );
    expect(retrieveWorkingOrder).toHaveBeenCalledTimes(2);
    expect(segmented(counter())).toBeNull();
    expect(counter().diningChoice).toBe("none");
  });

  it("a second choice while a switch is out sends nothing more", async () => {
    const reply = deferred<{ revision: number }>();
    const { el, api, counter } = await counterApp({
      retrieveWorkingOrder: vi
        .fn()
        .mockResolvedValueOnce(savedOrder("open"))
        .mockResolvedValue({ ...savedOrder("open", 3), dining: "takeaway" }),
      switchDining: vi.fn(() => reply.promise),
    });
    emit(counter(), "retrieve-order", { id: "wo-1" });
    await flush(el);

    emit(counter(), "dining-change", { dining: "takeaway" });
    emit(counter(), "dining-change", { dining: "eat_in" });
    reply.resolve({ revision: 3 });
    await flush(el);

    expect(api.switchDining).toHaveBeenCalledExactlyOnceWith("wo-1", "takeaway", 2, null);
    expect(counter().store.dining).toBe("takeaway");
  });

  it("a refusal arriving after the basket was cleared says nothing and reads nothing", async () => {
    const reply = deferred<{ revision: number }>();
    const retrieveWorkingOrder = vi.fn().mockResolvedValue(savedOrder("open"));
    const { el, counter } = await counterApp({
      retrieveWorkingOrder,
      switchDining: vi.fn(() => reply.promise),
    });
    emit(counter(), "retrieve-order", { id: "wo-1" });
    await flush(el);

    emit(counter(), "dining-change", { dining: "takeaway" });
    counter().store.clear();
    reply.reject({ code: "order.dining_locked", reason: "sent" });
    await flush(el);

    expect(banner(el)).toBeNull();
    expect(retrieveWorkingOrder).toHaveBeenCalledOnce();
  });

  it.each(["order.dining_fixed"])("a sale refused %s says so in its own words", async (code) => {
    const { el, counter } = await counterApp({
      recordSale: vi.fn().mockRejectedValue({ code, canSwitch: false, dining: "eat_in" }),
    });
    counter().store.addProduct(cola, "1");
    await flush(el);

    await payCash(el, counter());

    expect(banner(el)?.textContent).toContain(codeMessage(code, undefined, { dining: "eat_in" }));
    expect(banner(el)?.textContent).not.toContain(codeMessage("server.internal"));
  });
});

describe("a table bill's way of selling (A1522)", () => {
  async function tableApp(
    overrides: Record<string, unknown> = {},
    dining: "eat_in" | "takeaway" = "eat_in",
  ) {
    const getPartyBills = vi
      .fn()
      .mockResolvedValue([billOf({ dining, diningChoice: "open", revision: 5 })]);
    const api = stubApi({
      listZoneOffers: vi.fn().mockResolvedValue(tillChoice),
      getPartyBills,
      switchDining: vi.fn(async (_id: string, dining: string, revision: number) => {
        getPartyBills.mockResolvedValue([
          billOf({ dining: dining as "takeaway", diningChoice: "open", revision: revision + 1 }),
        ]);
        return { revision: revision + 1 };
      }),
      ...overrides,
    });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    Object.assign(api, answeredPartyAllergy(el));
    await openTable(el);
    await flush(el);
    return { el, api: api as TillApi & Record<string, ReturnType<typeof vi.fn>>, getPartyBills };
  }

  it.each(["eat_in", "takeaway"] as const)(
    "never switches a saved %s bill even with a Counter choice",
    async (dining) => {
      const { el } = await tableApp({}, dining);
      const screen = tableOrder(el);
      expect(segmented(screen)).toBeNull();
      expect(screen.dining).toBe(dining);
      if (dining === "takeaway")
        expect(screen.shadowRoot!.querySelector("[data-dining-label]")?.textContent?.trim()).toBe(
          "Take away",
        );
    },
  );

  it("dishes moved to a bill sold the other way are refused in their own words", async () => {
    const { el } = await tableApp({
      getPartyBills: vi.fn().mockResolvedValue([
        billOf({ diningChoice: "open", revision: 5 }),
        billOf({
          workingOrderId: "wo-5",
          billNumber: 2,
          dining: "takeaway",
          diningChoice: "open",
        }),
      ]),
      moveDishes: vi.fn().mockRejectedValue({
        code: "order.dining_differs",
        fromOrderId: "wo-4",
        toOrderId: "wo-5",
      }),
    });

    emit(tableOrder(el), "move-dishes", { lineIds: ["l-1"], toBillId: "wo-5" });
    await flush(el);

    expect(banner(el)?.textContent).toContain(codeMessage("order.dining_differs"));
  });
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
