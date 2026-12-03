import { afterEach, describe, expect, it, vi } from "vitest";
import type { PendingDiscountView } from "@waitron/shared";
import { setLocale } from "../i18n/t.js";
import { ChangedDishQuestion, type ChangedDish } from "./changed-dish-question.js";

const burger: ChangedDish = {
  discountId: "d-burger",
  amount: "2.00",
  from: { name: "Burger", variantName: null },
  to: { name: "Burger", variantName: "Large" },
};
const soup: ChangedDish = {
  discountId: "d-soup",
  amount: "3.00",
  from: { name: "Soup", variantName: null },
  to: { name: "Soup", variantName: null },
};
const smallTreat: PendingDiscountView = {
  id: "d-half",
  target: { kind: "bill" },
  action: "discount_percent",
  percentBp: 5000,
  amount: null,
  takes: "7.00",
  holds: "yes",
  origin: "given",
  reasonName: "Small treat",
};
const martha = { personId: "p-m", displayName: "Martha" };
const refusal = (...discounts: ChangedDish[]) => ({
  code: "adjustment.amount_on_changed_dish",
  workingOrderId: "wo-1",
  discounts,
});

/** The box's refusal of answers that change discounts from someone who may not. */
const notPermitted = { code: "authorization.not_permitted", permission: "adjustment.apply" };
/** The box's refusal of a discount approver: a wrong PIN, or someone who may not approve. */
const notApproved = { code: "authorization.not_permitted", permission: "adjustment.approve" };

function setUp(locale: "en" | "es" = "en") {
  setLocale(locale);
  const host = Object.assign(new EventTarget(), {
    addController: vi.fn(),
    removeController: vi.fn(),
    requestUpdate: vi.fn(),
    updateComplete: Promise.resolve(true),
    api: { listApprovers: vi.fn().mockResolvedValue([martha]) },
  });
  const question = new ChangedDishQuestion(host);
  const sent: unknown[] = [];
  const approvers: unknown[] = [];
  const resend = vi.fn(() => {
    const { changedDishDiscounts, discountApprover } = question.taken();
    sent.push(changedDishDiscounts);
    approvers.push(discountApprover);
  });
  let current = true;
  const request = (kind: "save" | "pay" | "change" = "save") => ({
    request: kind,
    resend,
    current: () => current,
    held: () => [smallTreat],
  });
  const fire = (type: string, detail?: unknown) =>
    host.dispatchEvent(new CustomEvent(type, { detail }));
  return {
    host,
    question,
    sent,
    approvers,
    resend,
    request,
    fire,
    leave: () => (current = false),
  };
}

afterEach(() => setLocale("en"));

describe("the question about an amount off a dish whose price changed", () => {
  it("asks with the dish before and after, and says what was not done", () => {
    const { question, request } = setUp();

    expect(question.ask(refusal(burger), request("pay"))).toBe(true);

    const view = question.view!;
    expect(view.heading).toBe("Not paid: check the discount");
    expect(view.back).toBe("Back to the bill");
    expect(view.items.map((item) => item.sentence)).toEqual([
      "The Burger had €2.00 off. It is now the Burger (Large): keep the €2.00 off, change it or remove it?",
    ]);
    expect(view.confirm).toBe(false);
  });

  it("says the price changed when only the dish's extras did", () => {
    const { question, request } = setUp();
    question.ask(refusal(soup), request());

    expect(question.view!.heading).toBe("Not saved: check the discount");
    expect(question.view!.items[0]!.sentence).toBe(
      "The Soup's price has changed. It has €3.00 off: keep it, change it or remove it?",
    );
  });

  it("leaves any other refusal to its usual words", () => {
    const { question, request } = setUp();
    expect(question.ask({ code: "working_order.out_of_date" }, request())).toBe(false);
    expect(question.ask({ code: "adjustment.exceeds_amount" }, request())).toBe(false);
    expect(question.view).toBeNull();
  });

  it.each([
    ["keep", { discountId: "d-burger", choice: "keep" }],
    ["remove", { discountId: "d-burger", choice: "remove" }],
  ] as const)(
    "with one discount, %s sends the request again at once with that answer",
    (choice, answer) => {
      const { question, request, sent, fire } = setUp();
      question.ask(refusal(burger), request());

      fire("changed-dish-choose", { discountId: "d-burger", choice });

      expect(sent).toEqual([[answer]]);
      expect(question.view).toBeNull();
      expect(question.take()).toBeUndefined();
    },
  );

  it("Change amount sends the new total once it is above zero and no more than the discount", () => {
    const { question, request, sent, fire } = setUp();
    question.ask(refusal(burger), request());
    fire("changed-dish-choose", { discountId: "d-burger", choice: "edit" });
    expect(question.view!.confirm).toBe(true);
    expect(question.view!.ready).toBe(false);

    for (const typed of ["0", "0.00", "2.01", "abc"]) {
      fire("changed-dish-amount", { discountId: "d-burger", value: typed });
      expect(question.view!.items[0]!.error, typed).toBe(
        "Enter an amount above zero and no more than €2.00",
      );
      expect(question.view!.ready).toBe(false);
      fire("changed-dish-confirm");
      expect(sent).toEqual([]);
    }

    fire("changed-dish-amount", { discountId: "d-burger", value: "1.5" });
    expect(question.view!.items[0]!.error).toBeNull();
    fire("changed-dish-confirm");

    expect(sent).toEqual([[{ discountId: "d-burger", choice: "edit", amount: "1.50" }]]);
  });

  it("with several, each takes its own choice and one Confirm sends them all", () => {
    const { question, request, sent, fire } = setUp();
    question.ask(refusal(burger, soup), request());
    expect(question.view!.confirm).toBe(true);

    fire("changed-dish-choose", { discountId: "d-soup", choice: "remove" });
    expect(sent).toEqual([]);
    expect(question.view!.ready).toBe(false);
    fire("changed-dish-choose", { discountId: "d-burger", choice: "keep" });
    fire("changed-dish-confirm");

    expect(sent).toEqual([
      [
        { discountId: "d-burger", choice: "keep" },
        { discountId: "d-soup", choice: "remove" },
      ],
    ]);
  });

  it("Back closes it and sends nothing, and leaves no answer for a later request", () => {
    const { question, request, sent, fire } = setUp();
    question.ask(refusal(burger), request());
    fire("changed-dish-choose", { discountId: "d-burger", choice: "edit" });

    fire("changed-dish-close");

    expect(question.view).toBeNull();
    expect(sent).toEqual([]);
    expect(question.take()).toBeUndefined();
  });

  it("asks again with the refusal beside the amount when the box says it is more than the discount", () => {
    const { question, request, fire } = setUp();
    question.ask(refusal(burger), request());
    fire("changed-dish-choose", { discountId: "d-burger", choice: "edit" });
    fire("changed-dish-amount", { discountId: "d-burger", value: "1.90" });
    fire("changed-dish-confirm");

    expect(
      question.ask(
        { code: "adjustment.exceeds_amount", requested: "1.90", available: "1.50" },
        request(),
      ),
    ).toBe(true);

    const item = question.view!.items[0]!;
    expect(item.value).toBe("1.90");
    expect(item.error).toBe("Enter an amount above zero and no more than €1.50");
  });

  it("holds the box's limit on the amount it refused, and keeps Confirm off until that amount is within it", () => {
    const { question, request, sent, fire } = setUp();
    question.ask(refusal(burger, soup), request());
    fire("changed-dish-choose", { discountId: "d-burger", choice: "edit" });
    fire("changed-dish-amount", { discountId: "d-burger", value: "1.90" });
    fire("changed-dish-choose", { discountId: "d-soup", choice: "edit" });
    fire("changed-dish-amount", { discountId: "d-soup", value: "0.50" });
    fire("changed-dish-confirm");
    question.ask(
      { code: "adjustment.exceeds_amount", requested: "1.90", available: "1.00" },
      request(),
    );

    expect(question.view!.items.map((item) => item.error)).toEqual([
      "Enter an amount above zero and no more than €1.00",
      null,
    ]);
    expect(question.view!.refusal).toBeNull();
    expect(question.view!.ready).toBe(false);
    fire("changed-dish-confirm");
    expect(sent).toHaveLength(1);

    fire("changed-dish-amount", { discountId: "d-burger", value: "1.50" });
    expect(question.view!.items[0]!.error).toBe(
      "Enter an amount above zero and no more than €1.00",
    );
    expect(question.view!.ready).toBe(false);

    fire("changed-dish-amount", { discountId: "d-burger", value: "1.00" });
    expect(question.view!.items[0]!.error).toBeNull();
    expect(question.view!.ready).toBe(true);
    fire("changed-dish-confirm");
    expect(sent.at(-1)).toEqual([
      { discountId: "d-burger", choice: "edit", amount: "1.00" },
      { discountId: "d-soup", choice: "edit", amount: "0.50" },
    ]);
  });

  it.each([
    ["two new amounts both match the one it names", "1.50", "1.50", "1.50"],
    ["no new amount matches the one it names", "1.50", "0.50", "1.80"],
  ])(
    "says once that the box refused a new amount, marking no field, when %s",
    (_case, burgerTyped, soupTyped, requested) => {
      const { question, request, sent, fire } = setUp();
      question.ask(refusal(burger, soup), request());
      fire("changed-dish-choose", { discountId: "d-burger", choice: "edit" });
      fire("changed-dish-amount", { discountId: "d-burger", value: burgerTyped });
      fire("changed-dish-choose", { discountId: "d-soup", choice: "edit" });
      fire("changed-dish-amount", { discountId: "d-soup", value: soupTyped });
      fire("changed-dish-confirm");
      question.ask({ code: "adjustment.exceeds_amount", requested, available: "1.00" }, request());

      const view = question.view!;
      expect(view.items.map((item) => item.error)).toEqual([null, null]);
      expect(view.refusal).toBe(
        "A new amount is more than its discount now takes: enter a smaller one. Keep it to carry on, or go back.",
      );
      // A request's refusal alone never disables the action (design-system.md → Forms).
      expect(view.ready).toBe(true);
      fire("changed-dish-amount", { discountId: "d-burger", value: "1.00" });
      expect(question.view!.refusal).not.toBeNull();
      fire("changed-dish-confirm");
      expect(sent).toHaveLength(2);
    },
  );

  it("asks again saying Keep is still possible when the person may not change discounts", () => {
    const { question, request, sent, fire } = setUp();
    question.ask(refusal(burger), request());
    fire("changed-dish-choose", { discountId: "d-burger", choice: "remove" });

    expect(question.ask(notPermitted, request())).toBe(true);
    expect(question.view!.refusal).toBe(
      "You may not change or remove discounts. Ask someone who can approve it, keep it to carry on, or go back.",
    );

    fire("changed-dish-choose", { discountId: "d-burger", choice: "keep" });
    expect(sent.at(-1)).toEqual([{ discountId: "d-burger", choice: "keep" }]);
  });

  const pastReason = (over: string | null) => ({
    discounts: [{ discountId: "d-half", reasonId: "r-small", takes: "7.00", over }],
  });
  it.each([
    [
      "en",
      "a reason's limit",
      pastReason("1.00"),
      "Removing or changing it makes Small treat discounts take €7.00, €1.00 over its limit. Ask someone who can approve it, keep it to carry on, or go back.",
    ],
    [
      "en",
      "a reason's limit by no stated amount",
      pastReason(null),
      "Removing or changing it takes Small treat discounts past its limit. Ask someone who can approve it, keep it to carry on, or go back.",
    ],
    [
      "en",
      "the bill's limit",
      { billLimit: "6.00" },
      "Removing or changing it takes the bill's discounts past their €6.00 limit. Ask someone who can approve it, keep it to carry on, or go back.",
    ],
    [
      "en",
      "a limit it does not name",
      {},
      "Removing or changing it takes the bill's discounts past their limit. Ask someone who can approve it, keep it to carry on, or go back.",
    ],
  ] as const)(
    "asks again, keeping the answers, when the box says they take discounts past %s (%s)",
    (locale, _, past, words) => {
      const { question, request, sent, fire } = setUp(locale);
      question.ask(refusal(burger, soup), request());
      fire("changed-dish-choose", { discountId: "d-burger", choice: "remove" });
      fire("changed-dish-choose", { discountId: "d-soup", choice: "edit" });
      fire("changed-dish-amount", { discountId: "d-soup", value: "1.00" });
      fire("changed-dish-confirm");

      expect(
        question.ask(
          { code: "adjustment.approval_required", approval: "limit", ...past },
          request(),
        ),
      ).toBe(true);
      const view = question.view!;
      expect(view.refusal).toBe(words);
      expect(view.items.map(({ choice, value }) => [choice, value])).toEqual([
        ["remove", ""],
        ["edit", "1.00"],
      ]);

      fire("changed-dish-choose", { discountId: "d-burger", choice: "keep" });
      fire("changed-dish-confirm");
      expect(sent.at(-1)).toEqual([
        { discountId: "d-burger", choice: "keep" },
        { discountId: "d-soup", choice: "edit", amount: "1.00" },
      ]);
    },
  );

  it("does not ask again about a refusal of a request that carried no answers", () => {
    const { question, request, fire } = setUp();
    question.ask(refusal(burger), request());
    fire("changed-dish-choose", { discountId: "d-burger", choice: "keep" });
    question.done();

    expect(question.ask({ code: "authorization.not_permitted" }, request())).toBe(false);
  });

  it("closes once the person has left the bill", () => {
    const { question, request, leave } = setUp();
    question.ask(refusal(burger), request());

    leave();
    question.hostUpdate();

    expect(question.view).toBeNull();
  });

  it.each([
    [
      "the person may not change discounts",
      notPermitted,
      "You may not change or remove discounts. Ask someone who can approve it, keep it to carry on, or go back.",
    ],
    [
      "the answers take discounts past a limit",
      { code: "adjustment.approval_required", approval: "limit", billLimit: "6.00" },
      "Removing or changing it takes the bill's discounts past their €6.00 limit. Ask someone who can approve it, keep it to carry on, or go back.",
    ],
  ] as const)(
    "offers an approver's PIN when %s, and sends the same answers again with the approver",
    async (_, refused, words) => {
      const { host, question, request, sent, approvers, resend, fire } = setUp();
      question.ask(refusal(burger), request());
      fire("changed-dish-choose", { discountId: "d-burger", choice: "remove" });
      question.ask(refused, request());
      expect(question.view!.refusal).toBe(words);
      expect(question.view!.approve).toBe("Ask for approval");
      expect(question.view!.approval).toBeNull();

      fire("changed-dish-approve");
      await vi.waitFor(() => expect(question.view!.approval).not.toBeNull());

      expect(host.api.listApprovers).toHaveBeenCalledWith("adjustment.approve", expect.anything());
      expect(question.view!.approval).toEqual({
        authorizers: [martha],
        error: null,
        prompt: words.slice(0, words.indexOf(" Ask someone")),
      });
      expect(resend).toHaveBeenCalledTimes(1);

      fire("changed-dish-pin", { personId: "p-m", pin: "7777" });

      expect(sent.at(-1)).toEqual([{ discountId: "d-burger", choice: "remove" }]);
      expect(approvers.at(-1)).toEqual({ personId: "p-m", pin: "7777" });
      expect(question.view).toBeNull();
    },
  );

  it("shows a refused PIN on the approver's step and sends nothing more, and a later request carries no approver", async () => {
    const { question, request, sent, approvers, resend, fire } = setUp();
    question.ask(refusal(burger), request());
    fire("changed-dish-choose", { discountId: "d-burger", choice: "remove" });
    question.ask(notPermitted, request());
    fire("changed-dish-approve");
    await vi.waitFor(() => expect(question.view!.approval).not.toBeNull());
    fire("changed-dish-pin", { personId: "p-m", pin: "0000" });

    expect(question.ask(notApproved, request())).toBe(true);

    expect(question.view!.approval).toMatchObject({
      authorizers: [martha],
      error: { code: "authorization.not_permitted", personId: "p-m" },
    });
    expect(resend).toHaveBeenCalledTimes(2);

    fire("changed-dish-pin-cancel");
    expect(question.view!.approval).toBeNull();
    fire("changed-dish-choose", { discountId: "d-burger", choice: "keep" });
    expect(sent.at(-1)).toEqual([{ discountId: "d-burger", choice: "keep" }]);
    expect(approvers.at(-1)).toBeUndefined();
  });

  it("offers another approver read after a failure without sending the discount again", async () => {
    const { host, question, request, sent, approvers, fire } = setUp();
    host.api.listApprovers.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    question.ask(refusal(burger), request());
    fire("changed-dish-choose", { discountId: "d-burger", choice: "remove" });
    question.ask(notPermitted, request());

    fire("changed-dish-approve");
    await expect
      .poll(() => question.view?.refusal)
      .toContain("Could not read who can approve this.");
    expect(question.view?.approval).toBeNull();
    fire("changed-dish-pin", { personId: "p-m", pin: "7777" });
    expect(sent).toHaveLength(1);

    fire("changed-dish-approve");
    await expect.poll(() => question.view?.approval?.authorizers).toEqual([martha]);
    expect(sent).toHaveLength(1);
    fire("changed-dish-pin", { personId: "p-m", pin: "7777" });
    expect(sent).toEqual([
      [{ discountId: "d-burger", choice: "remove" }],
      [{ discountId: "d-burger", choice: "remove" }],
    ]);
    expect(approvers.at(-1)).toEqual({ personId: "p-m", pin: "7777" });
  });

  it("keeps the discount question closed when an approver read answers after Back", async () => {
    const { host, question, request, sent, fire } = setUp();
    let answer!: (staff: (typeof martha)[]) => void;
    const pending = new Promise<(typeof martha)[]>((resolve) => (answer = resolve));
    host.api.listApprovers.mockReturnValueOnce(pending);
    question.ask(refusal(burger), request());
    fire("changed-dish-choose", { discountId: "d-burger", choice: "remove" });
    question.ask(notPermitted, request());

    fire("changed-dish-approve");
    expect(host.api.listApprovers).toHaveBeenCalledOnce();
    fire("changed-dish-close");
    expect(question.view).toBeNull();
    answer([martha]);
    await pending;

    expect(question.view).toBeNull();
    expect(sent).toHaveLength(1);
  });

  it.each([
    [
      "en",
      "That PIN was not accepted, or this person may not approve discounts. Try the PIN again or choose someone who can.",
    ],
    [
      "es",
      "No se ha aceptado ese PIN o esta persona no puede aprobar descuentos. Vuelve a escribir el PIN o elige a alguien que pueda.",
    ],
  ] as const)(
    "says on the approver's step that the PIN was not accepted or the person may not approve discounts (%s)",
    async (locale, words) => {
      const { question, request, fire } = setUp(locale);
      question.ask(refusal(burger), request());
      fire("changed-dish-choose", { discountId: "d-burger", choice: "remove" });
      question.ask(notPermitted, request());
      fire("changed-dish-approve");
      await vi.waitFor(() => expect(question.view!.approval).not.toBeNull());
      fire("changed-dish-pin", { personId: "p-m", pin: "0000" });

      expect(question.ask(notApproved, request())).toBe(true);

      expect(question.view!.approval!.error).toEqual({
        code: "authorization.not_permitted",
        personId: "p-m",
        message: words,
      });
    },
  );

  it.each([
    ["a late dish's wrong PIN", { code: "pin.invalid" }],
    [
      "a late dish's PIN held back after wrong tries",
      { code: "pin.throttled", retryAfterSeconds: 4 },
    ],
    [
      "a late dish's PIN from someone who may not confirm it",
      { code: "authorization.not_permitted", permission: "venue.configure" },
    ],
    [
      "a custom item's approver",
      { code: "authorization.not_permitted", permission: "order.custom_item" },
    ],
  ] as const)(
    "leaves %s to the request's own steps when the request carried a discount approver",
    async (_, refused) => {
      const { question, request, fire } = setUp();
      question.ask(refusal(burger), request());
      fire("changed-dish-choose", { discountId: "d-burger", choice: "remove" });
      question.ask(notPermitted, request());
      fire("changed-dish-approve");
      await vi.waitFor(() => expect(question.view!.approval).not.toBeNull());
      fire("changed-dish-pin", { personId: "p-m", pin: "7777" });

      expect(question.ask(refused, request())).toBe(false);
      expect(question.view).toBeNull();
    },
  );

  it("leaves a late dish's or a custom item's refusal of a request carrying answers to that request's own steps", () => {
    for (const permission of ["venue.configure", "order.custom_item"]) {
      const { question, request, fire } = setUp();
      question.ask(refusal(burger), request());
      fire("changed-dish-choose", { discountId: "d-burger", choice: "remove" });

      expect(
        question.ask({ code: "authorization.not_permitted", permission }, request()),
        permission,
      ).toBe(false);
      expect(question.view).toBeNull();
    }
  });

  it("offers no approver's PIN when the box says a new amount is more than the discount", () => {
    const { question, request, fire } = setUp();
    question.ask(refusal(burger, soup), request());
    fire("changed-dish-choose", { discountId: "d-burger", choice: "keep" });
    fire("changed-dish-choose", { discountId: "d-soup", choice: "edit" });
    fire("changed-dish-amount", { discountId: "d-soup", value: "1.00" });
    fire("changed-dish-confirm");

    question.ask({ code: "adjustment.exceeds_amount" }, request());

    expect(question.view!.refusal).toBe(
      "A new amount is more than its discount now takes: enter a smaller one. Keep it to carry on, or go back.",
    );
    expect(question.view!.approve).toBeNull();
  });
});
