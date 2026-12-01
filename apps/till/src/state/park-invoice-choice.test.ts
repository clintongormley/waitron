import { describe, expect, it, vi } from "vitest";
import type { TillApi } from "../api/client.js";
import { OverLimitChoice, overLimitError, withoutOverLimit } from "./park-invoice-choice.js";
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
  store.simplifiedInvoiceLimit = "20.00";
  store.allowFullInvoiceFor(store.id);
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
    const parks = new OverLimitChoice(store, () => ({ choice, limit: "20.00" }));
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

  it("carries no choice, and marks none, at or below the limit", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(lunch, "1");
    const choice = choiceFor(store, "Guest");
    const parks = new OverLimitChoice(store, () => ({ choice, limit: "30.00" }));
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
    const parks = new OverLimitChoice(store, () => ({ choice, limit: "20.00" }));

    expect(
      await parks.saveFirst(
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
    const parks = new OverLimitChoice(store, () => ({ choice, limit: "20.00" }));

    expect(await parks.saveFirst(store.id, save, () => false)).toBe(true);
    expect(save).not.toHaveBeenCalled();
  });
});

describe("the over-limit refusal", () => {
  it("offers Full invoice only on an empty basket with full invoices on", () => {
    const empty = new WorkingOrderStore();
    const holding = overLimitBasket();
    expect(overLimitError("20.00", empty, true)).toEqual({ overLimit: "20.00", fullInvoice: true });
    expect(overLimitError("20.00", empty, false)).toEqual({ overLimit: "20.00" });
    expect(overLimitError("20.00", holding, true)).toEqual({ overLimit: "20.00" });
  });

  it("is cleared by a chosen full invoice; other messages are kept", () => {
    expect(withoutOverLimit({ overLimit: "20.00", fullInvoice: true })).toBeUndefined();
    expect(withoutOverLimit("place.error")).toBe("place.error");
    expect(withoutOverLimit(undefined)).toBeUndefined();
  });
});
