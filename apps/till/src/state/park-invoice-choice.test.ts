import { describe, expect, it, vi } from "vitest";
import { decimal } from "@waitron/shared";
import type { TillApi } from "../api/client.js";
import {
  OverLimitChoice,
  boxOverLimitRefusal,
  overLimitRefusal,
  savesWithoutRaise,
  unlessWithinLimit,
  withinLimit,
  withoutOverLimit,
} from "./park-invoice-choice.js";
import type { HeldInvoiceChoice } from "./park-invoice-choice.js";
import { WorkingOrderStore } from "./working-order.js";

const lunch = {
  id: "meal",
  menuItemId: "offer-meal",
  menuId: "m",
  name: "Lunch",
  pricingUnit: "each" as const,
  unitPrice: "30.00",
  category: null,
  allergens: null,
};

function choiceFor(store: WorkingOrderStore, legalName: string): HeldInvoiceChoice {
  return {
    orderId: store.id,
    invoice: {
      invoiceType: "F1",
      recipient: { taxId: "12345678Z", legalName, address: "1 Main Street", countryCode: "ES" },
    },
  };
}

function overLimitBasket() {
  const store = new WorkingOrderStore();
  store.addProduct(lunch, "1");
  return store;
}

const request = (store: WorkingOrderStore) => ({
  id: store.id,
  lines: [],
  dining: "eat_in" as const,
});

describe("OverLimitChoice.park", () => {
  it("marks a later park's choice saved after an earlier park was refused outright, which opened nothing", async () => {
    const store = overLimitBasket();
    let choice = choiceFor(store, "First");
    const parks = new OverLimitChoice(store, () => ({ choice, limit: "20.00", stored: undefined }));
    const parkOrder = vi
      .fn()
      .mockRejectedValueOnce({ code: "invoice.recipient_invalid", status: 400 })
      .mockResolvedValueOnce({ id: store.id, orderNumber: 1, serviceMode: "prepay" });
    const api = { parkOrder } as unknown as TillApi;

    await expect(parks.park(api, request(store))).rejects.toMatchObject({
      code: "invoice.recipient_invalid",
    });
    choice = choiceFor(store, "Second");
    await parks.park(api, request(store));

    expect(parkOrder.mock.calls[1]![0]).toMatchObject({
      invoiceChoice: { recipient: { legalName: "Second" } },
    });
    expect(choice.saved).toBe(true);
  });

  it("marks the carried choice saved, so Pay does not send it again, when the box opened the order with it", async () => {
    const store = overLimitBasket();
    const choice = choiceFor(store, "Guest");
    const parks = new OverLimitChoice(store, () => ({ choice, limit: "20.00", stored: undefined }));
    const parkOrder = vi.fn().mockResolvedValue({ id: store.id, orderNumber: 1 });

    await parks.park({ parkOrder } as unknown as TillApi, request(store));

    expect(parkOrder.mock.calls[0]![0]).toMatchObject({ invoiceChoice: choice.invoice });
    expect(choice.saved).toBe(true);
    expect(parks.carried(choice)).toBe(true);
  });

  it("leaves the carried choice unsaved when the box replays an earlier park, so Pay's own save sends it", async () => {
    const store = overLimitBasket();
    const choice = choiceFor(store, "Second");
    const parks = new OverLimitChoice(store, () => ({ choice, limit: "20.00", stored: undefined }));
    const parkOrder = vi.fn().mockResolvedValue({ id: store.id, orderNumber: 1, replayed: true });

    await parks.park({ parkOrder } as unknown as TillApi, request(store));

    expect(parkOrder.mock.calls[0]![0]).toMatchObject({ invoiceChoice: choice.invoice });
    expect(choice.saved).toBeUndefined();
    expect(parks.carried(choice)).toBe(false);
  });

  it("says a replay is behind the basket when its lines differ from the park that may have opened the order", async () => {
    const store = overLimitBasket();
    const parks = new OverLimitChoice(store, () => ({
      choice: undefined,
      limit: null,
      stored: undefined,
    }));
    const parkOrder = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValue({ id: store.id, orderNumber: 1, replayed: true });
    const api = { parkOrder } as unknown as TillApi;
    const first = request(store);
    const more = { ...first, lines: [{ menuItemId: "offer-tea", quantity: "1" }] };

    await expect(parks.park(api, first)).rejects.toBeInstanceOf(TypeError);
    const allergy = { party: { answer: "none" as const, guests: [] }, ticks: [] };
    expect((await parks.park(api, { ...first, allergy })).behind).toBe(true);
    expect((await parks.park(api, more)).behind).toBe(true);
    expect((await parks.park(api, first)).behind).toBe(false);
  });

  it("says a replay is behind when no park it knows of may have opened the order, and a refused one did not", async () => {
    const store = overLimitBasket();
    const parks = new OverLimitChoice(store, () => ({
      choice: undefined,
      limit: null,
      stored: undefined,
    }));
    const parkOrder = vi
      .fn()
      .mockRejectedValueOnce({ code: "sale.total_exceeds_simplified_limit", status: 409 })
      .mockResolvedValue({ id: store.id, orderNumber: 1, replayed: true });
    const api = { parkOrder } as unknown as TillApi;

    await expect(parks.park(api, request(store))).rejects.toMatchObject({ status: 409 });
    expect((await parks.park(api, request(store))).behind).toBe(true);
  });

  it("takes the box's kitchen note as a park left it only when never written, or written once with the note of a park that may have opened the order", async () => {
    const store = overLimitBasket();
    const parks = new OverLimitChoice(store, () => ({
      choice: undefined,
      limit: null,
      stored: undefined,
    }));
    const lost = new TypeError("Failed to fetch");
    const api = { parkOrder: vi.fn().mockRejectedValue(lost) } as unknown as TillApi;
    expect(parks.keptOpeningNote(store.id, { note: null, revision: 0 })).toBe(true);
    expect(parks.keptOpeningNote(store.id, { note: "First", revision: 1 })).toBe(false);

    await expect(parks.park(api, { ...request(store), kitchenNote: "First" })).rejects.toBe(lost);
    await expect(parks.park(api, { ...request(store), kitchenNote: "Second" })).rejects.toBe(lost);

    expect(parks.keptOpeningNote(store.id, { note: "First", revision: 1 })).toBe(true);
    expect(parks.keptOpeningNote(store.id, { note: "Second", revision: 1 })).toBe(true);
    expect(parks.keptOpeningNote(store.id, { note: "Another", revision: 1 })).toBe(false);
    expect(parks.keptOpeningNote(store.id, { note: null, revision: 1 })).toBe(false);
    expect(parks.keptOpeningNote(store.id, { note: "First", revision: 2 })).toBe(false);
    expect(parks.keptOpeningNote("another-order", { note: "First", revision: 1 })).toBe(false);
  });

  it("takes no note from a park refused outright, which opened nothing", async () => {
    const store = overLimitBasket();
    const parks = new OverLimitChoice(store, () => ({
      choice: undefined,
      limit: null,
      stored: undefined,
    }));
    const parkOrder = vi.fn().mockRejectedValue({ code: "kitchen_note.too_long", status: 400 });

    await expect(
      parks.park({ parkOrder } as unknown as TillApi, { ...request(store), kitchenNote: "First" }),
    ).rejects.toMatchObject({ status: 400 });

    expect(parks.keptOpeningNote(store.id, { note: "First", revision: 1 })).toBe(false);
  });

  it("carries no choice, and marks none, at or below the limit", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(lunch, "1");
    const choice = choiceFor(store, "Guest");
    const parks = new OverLimitChoice(store, () => ({ choice, limit: "30.00", stored: undefined }));
    const parkOrder = vi.fn().mockResolvedValue({ id: store.id, orderNumber: 1 });

    await parks.park({ parkOrder } as unknown as TillApi, request(store));

    expect(parkOrder.mock.calls[0]![0]).not.toHaveProperty("invoiceChoice");
    expect(choice.saved).toBeUndefined();
  });
});

describe("OverLimitChoice.saveFirst", () => {
  it("answers false, and leaves the revision, when the basket moved on during the save", async () => {
    const store = overLimitBasket();
    const choice = choiceFor(store, "Guest");
    const parks = new OverLimitChoice(store, () => ({ choice, limit: "20.00", stored: undefined }));

    expect(
      await parks.saveFirst(
        {} as TillApi,
        store.id,
        async () => 4,
        () => true,
      ),
    ).toBe(false);
    expect(store.revision).toBe(0);
  });

  it("saves nothing for a choice the box already holds", async () => {
    const store = overLimitBasket();
    const choice: HeldInvoiceChoice = { ...choiceFor(store, "Guest"), saved: true };
    const save = vi.fn();
    const parks = new OverLimitChoice(store, () => ({ choice, limit: "20.00", stored: undefined }));

    expect(await parks.saveFirst({} as TillApi, store.id, save, () => false)).toBe(true);
    expect(save).not.toHaveBeenCalled();
  });
});

describe("OverLimitChoice.saveFirst after a save whose answer may have been lost", () => {
  const lost = new TypeError("Failed to fetch");
  const outOfDate = { code: "working_order.out_of_date", status: 409 };

  function savedAt3(legalName = "Guest") {
    const store = overLimitBasket();
    store.markSaved(3);
    const choice = choiceFor(store, legalName);
    return { store, choice };
  }

  it.each([
    ["no answer came", lost],
    ["the box answered that the order had moved on", outOfDate],
  ])(
    "carries on at the box's revision when %s and the box holds this customer one revision on",
    async (_, refusal) => {
      const { store, choice } = savedAt3();
      const parks = new OverLimitChoice(store, () => ({
        choice,
        limit: "20.00",
        stored: { orderId: store.id, invoiceType: "F2" as const },
      }));
      const retrieveWorkingOrder = vi
        .fn()
        .mockResolvedValue({ revision: 4, invoiceType: "F1", recipient: choice.invoice.recipient });

      const answer = await parks.saveFirst(
        { retrieveWorkingOrder } as unknown as TillApi,
        store.id,
        () => Promise.reject(refusal),
        () => false,
      );

      expect(answer).toBe(true);
      expect(store.revision).toBe(4);
      expect(choice.saved).toBeUndefined();
      expect(parks.carried(choice)).toBe(false);
    },
  );

  const email = (recipient: string) => ({ medium: "email" as const, recipient });

  it("carries on when the box holds the choice's delivery under the device the box writes", async () => {
    const { store, choice } = savedAt3();
    choice.invoice.delivery = { medium: "a4", pagePrinterId: "page-1", deviceId: "till-2" };
    const parks = new OverLimitChoice(store, () => ({
      choice,
      limit: "20.00",
      stored: { orderId: store.id, invoiceType: "F2" as const },
    }));
    const retrieveWorkingOrder = vi.fn().mockResolvedValue({
      revision: 4,
      invoiceType: "F1",
      recipient: choice.invoice.recipient,
      invoiceDelivery: { medium: "a4", pagePrinterId: "page-1", deviceId: "till-1" },
    });

    expect(
      await parks.saveFirst(
        { retrieveWorkingOrder } as unknown as TillApi,
        store.id,
        () => Promise.reject(lost),
        () => false,
      ),
    ).toBe(true);
    expect(store.revision).toBe(4);
  });

  it.each([
    ["the box is two revisions on", { revision: 5 }, undefined, undefined],
    ["the box holds another customer", { recipient: { legalName: "Other" } }, undefined, undefined],
    ["the box holds a simplified invoice", { invoiceType: "F2" }, undefined, undefined],
    [
      "the box holds another tax number under this name",
      { recipient: { taxId: "87654321X" } },
      undefined,
      undefined,
    ],
    [
      "the box holds another address under this name",
      { recipient: { address: "2 Main Street" } },
      undefined,
      undefined,
    ],
    [
      "the box holds another country under this name",
      { recipient: { countryCode: "PT" } },
      undefined,
      undefined,
    ],
    [
      "the box holds an identity document under this tax number",
      { recipient: { identifierType: "passport" } },
      undefined,
      undefined,
    ],
    [
      "the box holds a document country under this tax number",
      { recipient: { identifierCountryCode: "FR" } },
      undefined,
      undefined,
    ],
    [
      "the box holds a delivery the choice does not set",
      { invoiceDelivery: email("other@example.com") },
      undefined,
      undefined,
    ],
    [
      "the box holds another delivery than the choice's",
      { invoiceDelivery: email("other@example.com") },
      undefined,
      email("guest@example.com"),
    ],
    [
      "the box holds no delivery where the choice sets one",
      {},
      undefined,
      email("guest@example.com"),
    ],
    ["the box held this customer already when last read", {}, "Guest", undefined],
  ])("throws the save's error, revision unchanged, when %s", async (_, read, storedName, sends) => {
    const { store, choice } = savedAt3();
    if (sends !== undefined) choice.invoice.delivery = sends;
    const parks = new OverLimitChoice(store, () => ({
      choice,
      limit: "20.00",
      stored: {
        orderId: store.id,
        invoiceType: storedName === undefined ? ("F2" as const) : ("F1" as const),
        ...(storedName === undefined
          ? {}
          : { recipient: { ...choice.invoice.recipient, legalName: storedName } }),
      },
    }));
    const order = { revision: 4, invoiceType: "F1", recipient: choice.invoice.recipient };
    const retrieveWorkingOrder = vi.fn().mockResolvedValue({
      ...order,
      ...read,
      recipient: { ...order.recipient, ...(read as { recipient?: object }).recipient },
    });

    await expect(
      parks.saveFirst(
        { retrieveWorkingOrder } as unknown as TillApi,
        store.id,
        () => Promise.reject(lost),
        () => false,
      ),
    ).rejects.toBe(lost);
    expect(store.revision).toBe(3);
  });

  it("throws the save's error when the box cannot be read, and reads nothing after a plain refusal", async () => {
    const { store, choice } = savedAt3();
    const parks = new OverLimitChoice(store, () => ({ choice, limit: "20.00", stored: undefined }));
    const retrieveWorkingOrder = vi.fn().mockRejectedValue(lost);
    const api = { retrieveWorkingOrder } as unknown as TillApi;
    const refused = { code: "invoice.recipient_invalid", status: 400 };

    await expect(
      parks.saveFirst(
        api,
        store.id,
        () => Promise.reject(outOfDate),
        () => false,
      ),
    ).rejects.toBe(outOfDate);
    retrieveWorkingOrder.mockClear();
    await expect(
      parks.saveFirst(
        api,
        store.id,
        () => Promise.reject(refused),
        () => false,
      ),
    ).rejects.toBe(refused);
    expect(retrieveWorkingOrder).not.toHaveBeenCalled();
    expect(store.revision).toBe(3);
  });

  it("answers false, revision unchanged, when the basket moved on while the box was read", async () => {
    const { store, choice } = savedAt3();
    const parks = new OverLimitChoice(store, () => ({
      choice,
      limit: "20.00",
      stored: { orderId: store.id, invoiceType: "F2" as const },
    }));
    const retrieveWorkingOrder = vi
      .fn()
      .mockResolvedValue({ revision: 4, invoiceType: "F1", recipient: choice.invoice.recipient });

    expect(
      await parks.saveFirst(
        { retrieveWorkingOrder } as unknown as TillApi,
        store.id,
        () => Promise.reject(lost),
        () => true,
      ),
    ).toBe(false);
    expect(store.revision).toBe(3);
  });
});

describe("the over-limit refusal", () => {
  it("refuses a total past the limit with no choice, offering Full invoice only with full invoices on", () => {
    const past = decimal("20.01");
    expect(overLimitRefusal("20.00", past, true, false)).toEqual({
      orderOverLimit: "20.00",
      fullInvoice: true,
    });
    expect(overLimitRefusal("20.00", past, false, false)).toEqual({ orderOverLimit: "20.00" });
  });

  it("refuses nothing at the limit, with no limit, or with a full invoice chosen", () => {
    expect(overLimitRefusal("20.00", decimal("20.00"), true, false)).toBeUndefined();
    expect(overLimitRefusal(null, decimal("9000.00"), true, false)).toBeUndefined();
    expect(overLimitRefusal("20.00", decimal("20.01"), true, true)).toBeUndefined();
  });

  it("gives the box's refusal of a save over the limit as its own, and nothing for other errors", () => {
    const over = { code: "sale.total_exceeds_simplified_limit", limit: "20.00", status: 409 };
    expect(boxOverLimitRefusal(over, true)).toEqual({
      orderOverLimit: "20.00",
      fullInvoice: true,
      byBox: true,
    });
    expect(boxOverLimitRefusal(over, false)).toEqual({ orderOverLimit: "20.00", byBox: true });
    expect(boxOverLimitRefusal({ code: "working_order.out_of_date" }, true)).toBeUndefined();
    expect(boxOverLimitRefusal(new TypeError("Failed to fetch"), true)).toBeUndefined();
  });

  it("is cleared once the basket is within its limit; other messages are kept", () => {
    const refusal = { orderOverLimit: "20.00", fullInvoice: true as const };
    const zero = decimal("0.00");
    expect(unlessWithinLimit(refusal, decimal("20.01"), zero)).toBe(refusal);
    expect(unlessWithinLimit(refusal, decimal("20.00"), decimal("30.00"))).toBeUndefined();
    expect(unlessWithinLimit({ overLimit: "20.00" }, zero, zero)).toEqual({
      overLimit: "20.00",
    });
    expect(unlessWithinLimit("place.error", zero, zero)).toBe("place.error");
    expect(unlessWithinLimit(undefined, zero, zero)).toBeUndefined();
  });

  it("clears the box's refusal by the basket's total, not the till's estimate", () => {
    const refusal = { orderOverLimit: "20.00", fullInvoice: true as const, byBox: true as const };
    expect(unlessWithinLimit(refusal, decimal("15.00"), decimal("30.00"))).toBe(refusal);
    expect(unlessWithinLimit(refusal, decimal("25.00"), decimal("20.00"))).toBeUndefined();
  });

  it("says the refusal is within its limit only where it would be cleared", () => {
    const refusal = { orderOverLimit: "20.00", fullInvoice: true as const };
    const totals = (expected: string, total: string) => ({
      expectedTotal: decimal(expected),
      total: decimal(total),
    });
    expect(withinLimit(refusal, totals("20.00", "30.00"))).toBe(true);
    expect(withinLimit(refusal, totals("20.01", "0.00"))).toBe(false);
    expect(withinLimit({ ...refusal, byBox: true }, totals("30.00", "20.00"))).toBe(true);
    expect(withinLimit("place.error", totals("0.00", "0.00"))).toBe(false);
    expect(withinLimit(undefined, totals("0.00", "0.00"))).toBe(false);
  });

  it("is cleared by a chosen full invoice, whether Pay's or the box's; other messages are kept", () => {
    expect(withoutOverLimit({ orderOverLimit: "20.00", fullInvoice: true })).toBeUndefined();
    expect(withoutOverLimit({ overLimit: "20.00" })).toBeUndefined();
    expect(withoutOverLimit("place.error")).toBe("place.error");
    expect(withoutOverLimit(undefined)).toBeUndefined();
  });
});

describe("a save of a saved order over the limit", () => {
  it("is taken unchanged or lowered from the total last saved, and refused raised or never saved", () => {
    const store = new WorkingOrderStore();
    expect(savesWithoutRaise(store)).toBe(false);
    store.addProduct(lunch, "1");
    store.addProduct({ ...lunch, id: "tea", menuItemId: "offer-tea", unitPrice: "5.00" }, "1");
    store.markPersisted(true);
    expect(store.savedSum).toBeUndefined();
    expect(savesWithoutRaise(store)).toBe(false);
    store.markSaved(1);
    expect(savesWithoutRaise(store)).toBe(true);
    store.removeLine(1);
    expect(savesWithoutRaise(store)).toBe(true);
    store.addProduct(lunch, "1");
    expect(savesWithoutRaise(store)).toBe(false);
    store.markPersisted();
    expect(savesWithoutRaise(store)).toBe(true);
  });
});
