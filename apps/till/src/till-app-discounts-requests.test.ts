import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import type { TillApp } from "./till-app.js";
import { cleanupWidgets, partyBillOf } from "./widgets/test-helpers.js";
import { setLocale } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import {
  api,
  emit,
  flush,
  mountApp,
  openTable,
  resetAllergyFixture,
  shell,
  signIn,
  table,
  tableOrder,
} from "../test/allergy-app-fixture.js";
import {
  heldMenu,
  inSheet,
  menuGone,
  refused,
  sentences,
  sheet,
} from "./till-app-discounts.test-helpers.js";

beforeEach(() => {
  setLocale("en");
  resetAllergyFixture();
});
afterEach(cleanupWidgets);

const menuGoneSaid =
  "The 50% off the Set lunch no longer applies: that set menu is no longer on the bill.";
const heading = (el: TillApp) => inSheet(el, "[data-check-heading]")[0]?.textContent?.trim();
const back = (el: TillApp) => inSheet(el, "[data-check-back]")[0]?.textContent?.trim();
const banner = (el: TillApp) => el.shadowRoot!.querySelector<HTMLElement>(".error");
const removed = { revision: 1, party: { id: "v1", revision: 4 } };
const billHolding = () =>
  vi
    .fn()
    .mockResolvedValue([
      partyBillOf("v1", "wo-4", 1, { outstanding: "12.00", discounts: [heldMenu] }),
    ]);

async function removeOnSheet(el: TillApp): Promise<void> {
  inSheet(el, "[data-check-remove]")[0]!.click();
  await flush(el, 6);
}

async function backOnSheet(el: TillApp): Promise<void> {
  inSheet(el, "[data-check-back]")[0]!.click();
  await vi.waitFor(() => expect(sheet(el)).toBeNull());
  await flush(el, 6);
}

describe("moving a whole bill, refused because a discount no longer applies", () => {
  async function move(over: Record<string, unknown>) {
    const { el } = await mountApp({ getPartyBills: billHolding(), ...over });
    await openTable(el);
    emit(tableOrder(el)!, "move-bill", { to: { counter: true } });
    await flush(el, 6);
    return el;
  }

  it("asks Check the discount, saying the bill was not moved", async () => {
    const el = await move({ moveBill: vi.fn().mockRejectedValue(refused(menuGone)) });

    expect(api.moveBill).toHaveBeenCalledOnce();
    expect(heading(el)).toBe("Move blocked by a discount");
    expect(back(el)).toBe("Back to the bill");
    expect(sentences(el)).toEqual([menuGoneSaid]);
    expect(banner(el)?.textContent ?? "").not.toContain(
      codeMessage("adjustment.no_longer_applies"),
    );
  });

  it("Remove it, then Move again, moves the bill", async () => {
    const moveBill = vi
      .fn()
      .mockRejectedValueOnce(refused(menuGone))
      .mockResolvedValue({ partyId: null, billId: "wo-4" });
    const el = await move({ moveBill, removeDiscount: vi.fn().mockResolvedValue(removed) });

    await removeOnSheet(el);
    expect(api.removeDiscount).toHaveBeenCalledOnce();
    expect(sheet(el)).toBeNull();
    emit(tableOrder(el)!, "move-bill", { to: { counter: true } });
    await flush(el, 6);

    expect(moveBill).toHaveBeenCalledTimes(2);
  });

  it("Back to the bill sends nothing and the bill stays on screen", async () => {
    const el = await move({
      moveBill: vi.fn().mockRejectedValue(refused(menuGone)),
      removeDiscount: vi.fn(),
    });
    await backOnSheet(el);

    expect(api.removeDiscount).not.toHaveBeenCalled();
    expect(api.moveBill).toHaveBeenCalledOnce();
    expect(tableOrder(el)).not.toBeNull();
  });
});

describe("keeping an overpayment as tip on a table's bill, refused because a discount no longer applies", () => {
  async function keep(over: Record<string, unknown>) {
    const { el } = await mountApp({ getPartyBills: billHolding(), ...over });
    await openTable(el);
    emit(tableOrder(el)!, "keep-as-tip", { overpaid: "2.00", tip: "2.00" });
    await flush(el, 6);
    return el;
  }
  const openBalance = {
    workingOrderId: "wo-4",
    status: "open",
    total: "12.00",
    received: "10.00",
    reserved: "0.00",
    outstanding: "2.00",
    tips: "0.00",
    payments: [],
  };

  it("asks Check the discount, saying the tip was not kept", async () => {
    const el = await keep({ keepOverpaidAsTip: vi.fn().mockRejectedValue(refused(menuGone)) });

    expect(api.keepOverpaidAsTip).toHaveBeenCalledOnce();
    expect(heading(el)).toBe("Tip not kept because of a discount");
    expect(back(el)).toBe("Back to the bill");
    expect(sentences(el)).toEqual([menuGoneSaid]);
    expect(banner(el)?.textContent ?? "").not.toContain(
      codeMessage("adjustment.no_longer_applies"),
    );
  });

  it("Remove it, then Keep as tip again, sends it", async () => {
    const keepOverpaidAsTip = vi
      .fn()
      .mockRejectedValueOnce(refused(menuGone))
      .mockResolvedValue(openBalance);
    const el = await keep({
      keepOverpaidAsTip,
      removeDiscount: vi.fn().mockResolvedValue(removed),
    });

    await removeOnSheet(el);
    expect(api.removeDiscount).toHaveBeenCalledOnce();
    expect(sheet(el)).toBeNull();
    emit(tableOrder(el)!, "keep-as-tip", { overpaid: "2.00", tip: "2.00" });
    await flush(el, 6);

    expect(keepOverpaidAsTip).toHaveBeenCalledTimes(2);
  });

  it("Back to the bill sends nothing", async () => {
    const el = await keep({
      keepOverpaidAsTip: vi.fn().mockRejectedValue(refused(menuGone)),
      removeDiscount: vi.fn(),
    });
    await backOnSheet(el);

    expect(api.removeDiscount).not.toHaveBeenCalled();
    expect(api.keepOverpaidAsTip).toHaveBeenCalledOnce();
  });
});

describe("moving a held Counter order to a table, refused because a discount no longer applies", () => {
  const free = table("t9", "9", null);
  const waiting = {
    zoneId: "zc",
    kitchenNote: { scope: { workingOrderId: "wo-4" }, note: null, revision: 0, ownerRevision: 2 },
    id: "wo-4",
    orderNumber: 4,
    label: null,
    revision: 2,
    expectedEdit: null,
    total: "5.00",
    discounts: [heldMenu],
    lines: [
      {
        workingOrderLineId: "l-beer",
        menuItemId: "offer-beer",
        productId: "product-offer-beer",
        quantity: "1.000",
      },
    ],
  };

  async function move(over: Record<string, unknown>) {
    const { el } = await mountApp({
      retrieveWorkingOrder: vi.fn().mockResolvedValue(waiting),
      getTablesState: vi.fn().mockResolvedValue([free]),
      getFindBill: vi.fn().mockResolvedValue({
        workingOrderId: "wo-4",
        partyId: null,
        edit: {
          billId: "wo-4",
          editorId: null,
          editorName: null,
          editorVersion: 1,
          draftId: null,
          draftRevision: null,
        },
      }),
      previewBillMoveAllergy: vi.fn().mockResolvedValue({
        billId: "wo-4",
        tableId: "t9",
        partyId: null,
        snapshot: null,
        dishes: [],
      }),
      ...over,
    });
    await flush(el);
    await signIn(el);
    emit(shell(el), "screen-select", { screen: "counter" });
    await flush(el);
    const counter = el.shadowRoot!.querySelector("till-counter-screen")!;
    emit(counter, "retrieve-order", { id: "wo-4" });
    await flush(el, 6);
    emit(counter, "move-held-order", { orderId: "wo-4", tableId: "t9", seated: null });
    await flush(el, 6);
    const asked = el.shadowRoot!.querySelector("till-party-allergy-dialog");
    if (asked !== null) {
      await asked.updateComplete;
      await userEvent.click(asked.shadowRoot!.querySelector<HTMLElement>("[data-none]")!);
      await flush(el, 6);
    }
    return el;
  }

  it("asks Check the discount, saying the order was not moved, not the code's words", async () => {
    const el = await move({ moveBill: vi.fn().mockRejectedValue(refused(menuGone)) });

    expect(api.moveBill).toHaveBeenCalledOnce();
    expect(heading(el)).toBe("Move blocked by a discount");
    expect(sentences(el)).toEqual([menuGoneSaid]);
    expect(banner(el)?.textContent ?? "").not.toContain(
      codeMessage("adjustment.no_longer_applies"),
    );
  });

  it("Remove it takes the discount off that order", async () => {
    const el = await move({
      moveBill: vi.fn().mockRejectedValue(refused(menuGone)),
      removeDiscount: vi.fn().mockResolvedValue({ revision: 3, party: null }),
    });

    await removeOnSheet(el);

    expect(api.removeDiscount).toHaveBeenCalledOnce();
    expect(api.removeDiscount!.mock.calls[0]!.slice(0, 2)).toEqual(["wo-4", "d-50"]);
  });
});
