import { describe, expect, it, vi } from "vitest";
import { TillApi } from "./client.js";
import type { ChangedDishAnswer, DiscountApprover } from "./order-types.js";

const answers: ChangedDishAnswer[] = [
  { discountId: "d-keep", choice: "keep" },
  { discountId: "d-edit", choice: "edit", amount: "1.50" },
];

const refusal = () =>
  Response.json(
    {
      error: {
        code: "adjustment.amount_on_changed_dish",
        params: { workingOrderId: "wo1", discounts: [] },
      },
    },
    { status: 409 },
  );

const bodies = (fetch: ReturnType<typeof vi.fn>) =>
  fetch.mock.calls.map(([, init]) => JSON.parse((init as RequestInit).body as string));

const cashPay = (
  api: TillApi,
  changedDishDiscounts?: ChangedDishAnswer[],
  discountApprover?: DiscountApprover,
) =>
  api.recordSale(
    [{ menuItemId: "mi-p", quantity: "1" }],
    { method: "cash", amount: "5.00" },
    "wo1",
    undefined,
    undefined,
    undefined,
    undefined,
    null,
    "eat_in",
    null,
    undefined,
    {
      revision: 4,
      ...(changedDishDiscounts === undefined ? {} : { changedDishDiscounts }),
      ...(discountApprover === undefined ? {} : { discountApprover }),
    },
  );

const martha: DiscountApprover = { personId: "p-m", pin: "7777" };

describe("TillApi: answers about an amount off a dish whose price changed", () => {
  it("updateWorkingOrder sends the answers, and no field when none are given", async () => {
    const fetch = vi.fn(async () => Response.json({ revision: 3 }));
    const api = new TillApi("", fetch);
    const save = { lines: [], revision: 2, expectedEdit: null, dining: "eat_in" as const };

    await api.updateWorkingOrder("wo1", save);
    await api.updateWorkingOrder("wo1", { ...save, changedDishDiscounts: answers });

    const [without, withAnswers] = bodies(fetch);
    expect(without).not.toHaveProperty("changedDishDiscounts");
    expect(withAnswers.changedDishDiscounts).toEqual(answers);
  });

  it("updateOrderLine sends the answers, and no field when none are given", async () => {
    const fetch = vi.fn(async () =>
      Response.json({ revision: 8, party: { id: "p", revision: 1 } }),
    );
    const api = new TillApi("", fetch);
    const patch = { portionLineNos: [], variantId: "v-large" };

    await api.updateOrderLine("wo1", 3, patch, 7, null);
    await api.updateOrderLine("wo1", 3, patch, 7, null, undefined, undefined, {
      changedDishDiscounts: answers,
    });

    const [without, withAnswers] = bodies(fetch);
    expect(without).not.toHaveProperty("changedDishDiscounts");
    expect(withAnswers.changedDishDiscounts).toEqual(answers);
  });

  it("updateOrderLine sends an approver with the answers, and no field without one", async () => {
    const fetch = vi.fn(async () =>
      Response.json({ revision: 8, party: { id: "p", revision: 1 } }),
    );
    const api = new TillApi("", fetch);
    const patch = { portionLineNos: [], variantId: "v-large" };

    await api.updateOrderLine("wo1", 3, patch, 7, null, undefined, undefined, {
      changedDishDiscounts: answers,
    });
    await api.updateOrderLine("wo1", 3, patch, 7, null, undefined, undefined, {
      changedDishDiscounts: answers,
      discountApprover: martha,
    });

    const [without, withApprover] = bodies(fetch);
    expect(without).not.toHaveProperty("discountApprover");
    expect(withApprover).toMatchObject({ changedDishDiscounts: answers, discountApprover: martha });
  });

  it("a counter payment sends its approver in the basket, and one whose send got no answer is repeated, approver and all, by a send without it", async () => {
    const ticket = { invoiceNumber: "A/1", tender: { method: "cash", change: "0.00" } };
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(refusal())
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(Response.json({ outcome: "received", invoice: ticket }));
    const api = new TillApi("", fetch);

    await expect(cashPay(api)).rejects.toMatchObject({ code: "adjustment.amount_on_changed_dish" });
    await expect(cashPay(api, answers, martha)).rejects.toBeInstanceOf(TypeError);
    await expect(cashPay(api, answers)).resolves.toEqual(ticket);

    const [, approved, again] = bodies(fetch);
    expect(approved.basket.discountApprover).toEqual(martha);
    expect(again).toEqual(approved);
  });

  it("a counter payment sends the answers in its basket under a new submission, not as a replay of the refused one", async () => {
    const ticket = { invoiceNumber: "A/1", tender: { method: "cash", change: "0.00" } };
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(refusal())
      .mockResolvedValueOnce(Response.json({ outcome: "received", invoice: ticket }));
    const api = new TillApi("", fetch);
    const pay = (changedDishDiscounts?: ChangedDishAnswer[]) =>
      api.recordSale(
        [{ menuItemId: "mi-p", quantity: "1" }],
        { method: "cash", amount: "5.00" },
        "wo1",
        undefined,
        undefined,
        undefined,
        undefined,
        null,
        "eat_in",
        null,
        undefined,
        { revision: 4, ...(changedDishDiscounts === undefined ? {} : { changedDishDiscounts }) },
      );

    await expect(pay()).rejects.toMatchObject({ code: "adjustment.amount_on_changed_dish" });
    await expect(pay(answers)).resolves.toEqual(ticket);

    const [refused, answered] = bodies(fetch);
    expect(refused.basket).not.toHaveProperty("changedDishDiscounts");
    expect(answered.basket.changedDishDiscounts).toEqual(answers);
    expect(answered.submissionId).not.toBe(refused.submissionId);
  });

  it("a counter payment whose answered send got no answer is repeated, answers and all, by a send without them", async () => {
    const ticket = { invoiceNumber: "A/1", tender: { method: "cash", change: "0.00" } };
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(refusal())
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(Response.json({ outcome: "received", invoice: ticket }));
    const api = new TillApi("", fetch);

    await expect(cashPay(api)).rejects.toMatchObject({ code: "adjustment.amount_on_changed_dish" });
    await expect(cashPay(api, answers)).rejects.toBeInstanceOf(TypeError);
    await expect(cashPay(api)).resolves.toEqual(ticket);

    const [, answered, again] = bodies(fetch);
    expect(again).toEqual(answered);
  });

  it("a counter payment whose answered send got no answer is repeated by a send carrying the same answers in another order", async () => {
    const ticket = { invoiceNumber: "A/1", tender: { method: "cash", change: "0.00" } };
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(refusal())
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(Response.json({ outcome: "received", invoice: ticket }));
    const api = new TillApi("", fetch);
    const reordered: ChangedDishAnswer[] = [
      { amount: "1.50", choice: "edit", discountId: "d-edit" },
      { choice: "keep", discountId: "d-keep" },
    ];

    await expect(cashPay(api)).rejects.toMatchObject({ code: "adjustment.amount_on_changed_dish" });
    await expect(cashPay(api, answers)).rejects.toBeInstanceOf(TypeError);
    await expect(cashPay(api, reordered)).resolves.toEqual(ticket);

    const [, answered, again] = bodies(fetch);
    expect(again).toEqual(answered);
  });

  it("a counter payment whose answered send got no answer is not repeated by a send with a different answer", async () => {
    const ticket = { invoiceNumber: "A/1", tender: { method: "cash", change: "0.00" } };
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(refusal())
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(Response.json({ outcome: "received", invoice: ticket }));
    const api = new TillApi("", fetch);
    const changed: ChangedDishAnswer[] = [
      { discountId: "d-edit", choice: "remove" },
      { discountId: "d-keep", choice: "keep" },
    ];

    await expect(cashPay(api)).rejects.toMatchObject({ code: "adjustment.amount_on_changed_dish" });
    await expect(cashPay(api, answers)).rejects.toBeInstanceOf(TypeError);
    await expect(cashPay(api, changed)).resolves.toEqual(ticket);

    const [, answered, fresh] = bodies(fetch);
    expect(fresh.basket.changedDishDiscounts).toEqual(changed);
    expect(fresh.submissionId).not.toBe(answered.submissionId);
  });

  it("a counter payment whose answered send was refused is not repeated by a send without the answers", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(refusal())
      .mockResolvedValueOnce(
        Response.json({ error: { code: "sale.refused", params: {} } }, { status: 409 }),
      )
      .mockResolvedValueOnce(refusal());
    const api = new TillApi("", fetch);

    await expect(cashPay(api)).rejects.toMatchObject({ code: "adjustment.amount_on_changed_dish" });
    await expect(cashPay(api, answers)).rejects.toMatchObject({ code: "sale.refused" });
    await expect(cashPay(api)).rejects.toMatchObject({ code: "adjustment.amount_on_changed_dish" });

    const [, answered, fresh] = bodies(fetch);
    expect(fresh.basket).not.toHaveProperty("changedDishDiscounts");
    expect(fresh.submissionId).not.toBe(answered.submissionId);
  });

  it("a card-reader payment sends the answers in its basket under a new submission", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(refusal())
      .mockResolvedValueOnce(
        Response.json({ outcome: "received", balance: { status: "open" }, invoice: { a: 1 } }),
      );
    const api = new TillApi("", fetch);
    const pay = (changedDishDiscounts?: ChangedDishAnswer[]) =>
      api.pay({
        id: "wo1",
        expectedEdit: null,
        lines: [{ menuItemId: "mi-p", quantity: "1" }],
        dining: "eat_in",
        shownInvoice: null,
        edit: {
          revision: 4,
          ...(changedDishDiscounts === undefined ? {} : { changedDishDiscounts }),
        },
      });

    await expect(pay()).rejects.toMatchObject({ code: "adjustment.amount_on_changed_dish" });
    await pay(answers);

    const [refused, answered] = bodies(fetch);
    expect(refused.basket).not.toHaveProperty("changedDishDiscounts");
    expect(answered.basket.changedDishDiscounts).toEqual(answers);
    expect(answered.submissionId).not.toBe(refused.submissionId);
  });
});
