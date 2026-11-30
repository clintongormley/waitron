import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import type { TillApp } from "./till-app.js";
import { cleanupWidgets, partyBillOf } from "./widgets/test-helpers.js";
import { setLocale } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import { showView } from "./screens/till-table-order-screen.test-helpers.js";
import {
  addDish,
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

describe("discarding unsent dishes, refused because a discount no longer applies", () => {
  async function discard(over: Record<string, unknown>) {
    const { el } = await mountApp({ getPartyBills: billHolding(), ...over });
    const order = await openTable(el);
    await addDish(el);
    await showView(order, "order", { ifShown: true });
    await userEvent.click(order.shadowRoot!.querySelector<HTMLElement>("[data-discard-draft]")!);
    await flush(el, 6);
    return el;
  }

  it("asks Check the discount, saying nothing was discarded, not the code's words", async () => {
    const el = await discard({ discardDraft: vi.fn().mockRejectedValue(refused(menuGone)) });

    expect(api.discardDraft).toHaveBeenCalledOnce();
    expect(heading(el)).toBe("Not discarded: check the discount");
    expect(back(el)).toBe("Back to the bill");
    expect(sentences(el)).toEqual([menuGoneSaid]);
    expect(banner(el)?.textContent ?? "").not.toContain(
      codeMessage("adjustment.no_longer_applies"),
    );
  });

  it("Remove it, then Discard again, sends the discard", async () => {
    const discardDraft = vi
      .fn()
      .mockRejectedValueOnce(refused(menuGone))
      .mockResolvedValue({
        draftId: "d",
        billId: "wo-4",
        revision: 2,
        adjustmentIds: [],
        party: { id: "v1", revision: 4 },
      });
    const el = await discard({ discardDraft, removeDiscount: vi.fn().mockResolvedValue(removed) });

    await removeOnSheet(el);
    expect(api.removeDiscount).toHaveBeenCalledOnce();
    expect(api.removeDiscount!.mock.calls[0]!.slice(0, 2)).toEqual(["wo-4", "d-50"]);
    expect(sheet(el)).toBeNull();
    await userEvent.click(
      tableOrder(el)!.shadowRoot!.querySelector<HTMLElement>("[data-discard-draft]")!,
    );
    await flush(el, 6);

    expect(discardDraft).toHaveBeenCalledTimes(2);
  });

  it("Back to the bill sends nothing and keeps the unsent dish", async () => {
    const el = await discard({
      discardDraft: vi.fn().mockRejectedValue(refused(menuGone)),
      removeDiscount: vi.fn(),
    });
    await backOnSheet(el);

    expect(api.removeDiscount).not.toHaveBeenCalled();
    expect(api.discardDraft).toHaveBeenCalledOnce();
    expect(tableOrder(el)!.draftStore!.lineCount).toBe(1);
  });

  it("any other refusal keeps its own words, with no sheet", async () => {
    const el = await discard({
      discardDraft: vi.fn().mockRejectedValue({ code: "bill.paid", status: 409 }),
    });

    expect(sheet(el)).toBeNull();
    expect(banner(el)?.textContent ?? "").toContain(codeMessage("bill.paid"));
  });
});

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
    expect(heading(el)).toBe("Not moved: check the discount");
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
    emit(tableOrder(el)!, "keep-as-tip", { overpaid: "2.00" });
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
    expect(heading(el)).toBe("Tip not kept: check the discount");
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
    emit(tableOrder(el)!, "keep-as-tip", { overpaid: "2.00" });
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
    expect(heading(el)).toBe("Not moved: check the discount");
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
