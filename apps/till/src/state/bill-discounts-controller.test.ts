import type { AdjustmentPreview } from "../api/payments-api.js";
import { describe, expect, it, vi } from "vitest";
import type { PendingDiscountView } from "@waitron/shared";
import { fill, setLocale, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import type { TabLine } from "../api/kitchen-api.js";
import { line } from "../../test/bill-pay-app.js";
import {
  BillDiscountsController,
  type BillDiscountsPorts,
  type DiscountRemoval,
} from "./bill-discounts-controller.js";

const tenPercent: PendingDiscountView = {
  id: "d-10",
  lines: [],
  target: { kind: "bill" },
  action: "discount_percent",
  percentBp: 1000,
  amount: null,
  takes: "1.20",
  holds: "yes",
  origin: "given",
  reasonName: "Regular",
};
const edit = { billId: "wo-42", editorVersion: 1, draftId: null, draftRevision: null };

function setUp(
  over: Omit<Partial<DiscountRemoval>, "api"> & { api?: Partial<DiscountRemoval["api"]> } = {},
  bill: { held?: PendingDiscountView[]; lines?: TabLine[] } = {},
) {
  setLocale("en");
  const host = Object.assign(new EventTarget(), {
    addController: vi.fn(),
    removeController: vi.fn(),
    requestUpdate: vi.fn(),
    updateComplete: Promise.resolve(true),
  });
  const { api, ...rest } = over;
  const removal: DiscountRemoval = {
    orderId: "wo-42",
    revision: 2,
    expectedEdit: edit,
    current: () => true,
    reread: vi.fn().mockResolvedValue(undefined),
    ...rest,
    api: {
      removeDiscount: vi.fn().mockResolvedValue({ revision: 3, party: null }),
      listApprovers: vi.fn().mockResolvedValue([]),
      ...api,
    },
  };
  const ports = {
    removal: vi.fn(() => removal),
    send: vi.fn<BillDiscountsPorts["send"]>((write, signal) => write(signal)),
    noteParty: vi.fn(),
    removed: vi.fn(),
    refused: vi.fn(),
    held: vi.fn(() => bill.held ?? []),
    lines: vi.fn(() => bill.lines ?? []),
    openComp: vi.fn(),
  };
  const controller = new BillDiscountsController(host, ports);
  return { host, removal, ports, controller };
}

describe("BillDiscountsController", () => {
  it("sends the discount's id with the bill's revision, reads the bill again, then says what went", async () => {
    const { removal, ports, controller } = setUp();
    const order: string[] = [];
    vi.mocked(removal.reread).mockImplementation(async () => void order.push("reread"));
    ports.removed.mockImplementation(() => void order.push("removed"));

    const done = controller.remove({ discountId: "d-10", removed: "10% removed", counter: true });
    expect(controller.removing).toBe("d-10");
    await done;

    expect(ports.removal).toHaveBeenCalledWith(true);
    expect(removal.api.removeDiscount).toHaveBeenCalledWith(
      "wo-42",
      "d-10",
      { expectedRevision: 2, expectedEdit: edit, submissionId: expect.any(String) },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(order).toEqual(["reread", "removed"]);
    expect(ports.removed).toHaveBeenCalledWith("10% removed");
    expect(ports.refused).not.toHaveBeenCalled();
    expect(controller.removing).toBeNull();
  });

  it("sends through the till's write path, under the request's limit, and notes the party the box answered", async () => {
    const party = { id: "v1", revision: 5 };
    const { removal, ports, controller } = setUp({
      api: { removeDiscount: vi.fn().mockResolvedValue({ revision: 3, party }) },
    });
    const order: string[] = [];
    ports.noteParty.mockImplementation(() => void order.push("party"));
    vi.mocked(removal.reread).mockImplementation(async () => void order.push("reread"));

    await controller.remove({ discountId: "d-10", removed: "10% removed", counter: false });

    expect(ports.send).toHaveBeenCalledExactlyOnceWith(
      expect.any(Function),
      expect.any(AbortSignal),
      removal.current,
    );
    const [, sentUnder] = ports.send.mock.calls[0]!;
    expect(vi.mocked(removal.api.removeDiscount).mock.calls[0]![3]).toEqual({ signal: sentUnder });
    expect(ports.noteParty).toHaveBeenCalledExactlyOnceWith(party);
    expect(order).toEqual(["party", "reread"]);
  });

  it("sends nothing more while one Remove is out", async () => {
    let answer!: () => void;
    const { removal, controller } = setUp({
      api: {
        removeDiscount: vi.fn(
          () =>
            new Promise<{ revision: number; party: null }>(
              (resolve) => (answer = () => resolve({ revision: 3, party: null })),
            ),
        ),
      },
    });

    const first = controller.remove({ discountId: "d-10", removed: "10% removed", counter: false });
    await controller.remove({
      discountId: "d-eur",
      removed: "Discount €10.00 removed",
      counter: false,
    });
    answer();
    await first;

    expect(removal.api.removeDiscount).toHaveBeenCalledOnce();
  });

  it("a refusal reads the bill again and says the code's words; nothing says it was removed", async () => {
    const { removal, ports, controller } = setUp({
      api: {
        removeDiscount: vi.fn().mockRejectedValue({ code: "working_order.out_of_date" }),
      },
    });

    await controller.remove({ discountId: "d-10", removed: "10% removed", counter: false });

    expect(removal.reread).toHaveBeenCalledOnce();
    expect(ports.refused).toHaveBeenCalledWith({ code: "working_order.out_of_date" });
    expect(ports.removed).not.toHaveBeenCalled();
    expect(controller.removing).toBeNull();
  });

  it("no answer from the box reads the bill again and asks the person to check it", async () => {
    const { ports, controller } = setUp({
      api: { removeDiscount: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")) },
    });

    await controller.remove({ discountId: "d-10", removed: "10% removed", counter: false });

    expect(ports.refused).toHaveBeenCalledWith("adjust.unconfirmed");
  });

  it.each([
    [{ code: "working_order.out_of_date" }, () => codeMessage("working_order.out_of_date")],
    [new TypeError("Failed to fetch"), () => t("adjust.unconfirmed")],
  ])(
    "a refusal given its own place is worded there, after the bill is read again, and not on the bill (%o)",
    async (failure, words) => {
      const { removal, ports, controller } = setUp({
        api: { removeDiscount: vi.fn().mockRejectedValue(failure) },
      });
      const refused = vi.fn(() => expect(removal.reread).toHaveBeenCalledOnce());

      await controller.remove(
        { discountId: "d-10", removed: "10% removed", counter: false },
        refused,
      );

      expect(refused).toHaveBeenCalledExactlyOnceWith(words());
      expect(ports.refused).not.toHaveBeenCalled();
      expect(ports.removed).not.toHaveBeenCalled();
    },
  );

  it("an answer for a bill the person has left changes nothing", async () => {
    let here = true;
    const { removal, ports, controller } = setUp({ current: () => here });
    vi.mocked(removal.api.removeDiscount).mockImplementation(async () => {
      here = false;
      return { revision: 3, party: null };
    });

    await controller.remove({ discountId: "d-10", removed: "10% removed", counter: false });

    expect(removal.reread).not.toHaveBeenCalled();
    expect(ports.noteParty).not.toHaveBeenCalled();
    expect(ports.removed).not.toHaveBeenCalled();
    expect(controller.removing).toBeNull();
  });

  it.each(["before", "during"] as const)(
    "a Remove refusal says nothing after the person leaves %s the bill reread",
    async (when) => {
      let here = true;
      const { removal, ports, controller } = setUp({ current: () => here });
      vi.mocked(removal.api.removeDiscount).mockImplementation(async () => {
        if (when === "before") here = false;
        throw { code: "working_order.out_of_date" };
      });
      vi.mocked(removal.reread).mockImplementation(async () => {
        here = false;
      });

      expect(
        await controller.remove({ discountId: "d-10", removed: "10% removed", counter: false }),
      ).toBe(false);

      expect(removal.reread).toHaveBeenCalledTimes(when === "before" ? 0 : 1);
      expect(ports.refused).not.toHaveBeenCalled();
      expect(ports.removed).not.toHaveBeenCalled();
    },
  );

  it("keeps the counter order's discounts for that order only", () => {
    const { controller } = setUp();

    controller.noteCounter({ id: "wo-42", revision: 3, discounts: [tenPercent] });

    expect(controller.counterFor("wo-42")).toEqual([tenPercent]);
    expect(controller.counterFor("wo-43")).toEqual([]);
    expect(controller.counterFor("wo-43")).toBe(controller.counterFor("wo-44"));
    expect(controller.counterRead("wo-42")).toEqual({
      orderId: "wo-42",
      revision: 3,
      discounts: [tenPercent],
    });
    expect(controller.counterRead("wo-43")).toBeUndefined();
  });

  it("hears a Remove from any screen inside its host", async () => {
    const { host, removal } = setUp();

    host.dispatchEvent(
      new CustomEvent("remove-discount", {
        detail: { discountId: "d-10", removed: "10% removed", counter: false },
      }),
    );
    await vi.waitFor(() => expect(removal.api.removeDiscount).toHaveBeenCalledOnce());
  });
});

const menuGone = {
  discountId: "d-50",
  why: "set_menu_gone",
  on: { kind: "set_menu", targetName: "Set lunch" },
  action: "discount_percent",
  percentBp: 5000,
  amount: null,
} as const;
const tooBig = {
  discountId: "d-eur",
  why: "cut_down",
  on: { kind: "bill", targetName: null },
  action: "discount_amount",
  percentBp: null,
  amount: "10.00",
} as const;
const heldTooBig: PendingDiscountView = {
  ...tenPercent,
  id: "d-eur",
  action: "discount_amount",
  percentBp: null,
  amount: "10.00",
  takes: "7.80",
  holds: "cut_down",
};
const refusal = (...discounts: object[]) => ({
  code: "adjustment.no_longer_applies",
  workingOrderId: "wo-42",
  discounts,
});

describe("BillDiscountsController: the Check the discount sheet", () => {
  it("takes a no-longer-applies refusal, and only that one, as the sheet's question", async () => {
    const { controller, host } = setUp({}, { held: [heldTooBig] });

    expect(controller.ask({ code: "bill.paid" }, { counter: false })).toBe(false);
    expect(controller.ask(refusal(), { counter: false })).toBe(false);
    expect(
      controller.ask(refusal({ discountId: "d-1" }, { ...menuGone, why: "gone" }), {
        counter: false,
      }),
    ).toBe(false);
    expect(controller.check).toBeNull();
    await expect(controller.ask(refusal(menuGone, tooBig), { counter: false })).resolves.toBe(true);

    const check = controller.check!;
    expect(check.heading).toBe("Check 2 discounts");
    expect(check.back).toBe("Back to the bill");
    expect(check.items.map((item) => [item.discountId, item.cutDown, item.words.sentence])).toEqual(
      [
        [
          "d-50",
          false,
          "The 50% off the Set lunch no longer applies: that set menu is no longer on the bill.",
        ],
        ["d-eur", true, "The €10.00 off the bill is more than its dishes cost (€7.80)."],
      ],
    );
    expect(host.requestUpdate).toHaveBeenCalled();
  });

  it("names a Free by what the bill held takes off, on the sheet and in the bar after its Remove; one taking nothing stays Free", async () => {
    const gone = {
      why: "set_menu_gone",
      on: { kind: "dish", targetName: "Burger" },
      action: "comp",
      percentBp: null,
      amount: null,
    } as const;
    const heldFree = { ...tenPercent, action: "comp", percentBp: null, amount: null } as const;
    const { controller, host, ports } = setUp(
      {},
      {
        held: [
          { ...heldFree, id: "d-free", takes: "14.50" },
          { ...heldFree, id: "d-none", takes: "0.00" },
        ],
      },
    );
    void controller.ask(
      refusal({ ...gone, discountId: "d-free" }, { ...gone, discountId: "d-none" }),
      { counter: false },
    );

    expect(controller.check!.items.map((item) => item.words.sentence)).toEqual([
      "The €14.50 off the Burger no longer applies: its set menu is no longer on the bill.",
      "Free on the Burger no longer applies: its set menu is no longer on the bill.",
    ]);
    expect(controller.check!.items[0]!.words.removeName).toBe(
      "Remove it: the €14.50 off the Burger",
    );

    for (const discountId of ["d-none", "d-free"]) {
      host.dispatchEvent(new CustomEvent("discount-check-remove", { detail: { discountId } }));
      await vi.waitFor(() => expect(controller.removing).toBeNull());
    }
    await vi.waitFor(() => expect(controller.check).toBeNull());
    expect(ports.removed).toHaveBeenCalledExactlyOnceWith("€14.50 off the Burger removed");
  });

  it("names a Free in the bar after its Remove as the sheet last showed it, though the bill held changed since", async () => {
    const gone = {
      why: "set_menu_gone",
      on: { kind: "dish", targetName: "Set lunch" },
      action: "comp",
      percentBp: null,
      amount: null,
    } as const;
    const heldFree = { ...tenPercent, action: "comp", percentBp: null, amount: null } as const;
    const { controller, host, ports } = setUp(
      {},
      { held: [{ ...heldFree, id: "d-free", takes: "14.50" }] },
    );
    void controller.ask(refusal({ ...gone, discountId: "d-free" }), { counter: false });
    expect(controller.check!.items[0]!.words.removeName).toBe(
      "Remove it: the €14.50 off the Set lunch",
    );

    ports.held.mockReturnValue([{ ...heldFree, id: "d-free", takes: "0.00" }]);
    host.dispatchEvent(
      new CustomEvent("discount-check-remove", { detail: { discountId: "d-free" } }),
    );
    await vi.waitFor(() => expect(controller.removing).toBeNull());

    expect(ports.removed).toHaveBeenCalledExactlyOnceWith("€14.50 off the Set lunch removed");
  });

  it("names a Free in the bar by the bill held when Remove comes from a sheet asked again and not yet drawn, never by an earlier sheet's words", async () => {
    const gone = {
      why: "set_menu_gone",
      on: { kind: "dish", targetName: "Set lunch" },
      action: "comp",
      percentBp: null,
      amount: null,
      discountId: "d-free",
    } as const;
    const heldFree = { ...tenPercent, action: "comp", percentBp: null, amount: null } as const;
    const { controller, host, ports } = setUp(
      {},
      { held: [{ ...heldFree, id: "d-free", takes: "14.50" }] },
    );
    await controller.ask(refusal(gone), { counter: false });
    expect(controller.check!.items[0]!.words.removed).toBe("€14.50 off the Set lunch removed");
    host.dispatchEvent(new CustomEvent("discount-check-close"));

    ports.held.mockReturnValue([{ ...heldFree, id: "d-free", takes: "9.00" }]);
    await controller.ask(refusal(gone), { counter: false });
    host.dispatchEvent(
      new CustomEvent("discount-check-remove", { detail: { discountId: "d-free" } }),
    );
    await vi.waitFor(() => expect(controller.removing).toBeNull());

    expect(ports.removed).toHaveBeenCalledExactlyOnceWith("€9.00 off the Set lunch removed");
  });

  it("keeps the same view while what it shows is unchanged, and words it again once the bill read again changes", () => {
    let held = [heldTooBig];
    const { controller, ports } = setUp();
    ports.held.mockImplementation(() => held);
    void controller.ask(refusal(tooBig), { counter: false });

    const first = controller.check;
    expect(controller.check).toBe(first);
    held = [{ ...heldTooBig, takes: "6.00" }];
    const reread = controller.check!;
    expect(reread).not.toBe(first);
    expect(reread.items[0]!.words.sentence).toBe(
      "The €10.00 off the bill is more than its dishes cost (€6.00).",
    );
    setLocale("es");
    expect(controller.check).not.toBe(reread);
  });

  it("takes the heading and Back's words from the request it answers", () => {
    const { controller } = setUp();

    void controller.ask(refusal(menuGone), {
      counter: false,
      wording: { heading: (count) => `Not moved: ${count}`, back: "Back to Move dishes" },
    });

    expect(controller.check!.heading).toBe("Not moved: 1");
    expect(controller.check!.back).toBe("Back to Move dishes");
  });

  it("leaves a refusal naming a bill other than the one Remove would act on to its usual words", () => {
    const { controller } = setUp();
    const close = vi.fn();

    expect(
      controller.ask(
        { ...refusal(menuGone), workingOrderId: "wo-elsewhere" },
        {
          counter: false,
          close,
        },
      ),
    ).toBe(false);
    expect(controller.check).toBeNull();
    expect(close).not.toHaveBeenCalled();
  });

  it("closes the request's window and reads the bill again, settling once read", async () => {
    const { controller } = setUp();
    const order: string[] = [];
    let read!: () => void;
    const reread = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          read = resolve;
        }),
    );
    let settled = false;

    const checking = controller.ask(refusal(menuGone), {
      counter: false,
      close: () => order.push(controller.check === null ? "closed first" : "close"),
      reread: () => {
        order.push("reread");
        return reread();
      },
    });
    expect(checking).not.toBe(false);
    void (checking as Promise<true>).then(() => (settled = true));

    expect(order).toEqual(["close", "reread"]);
    await Promise.resolve();
    expect(settled).toBe(false);
    read();
    await vi.waitFor(() => expect(settled).toBe(true));
    expect(controller.check).not.toBeNull();
  });

  it("runs `closed` once the sheet closes by Back or by its last discount going, not when another refusal's sheet replaces it", async () => {
    const { controller, host } = setUp();
    const first = vi.fn();
    void controller.ask(refusal(menuGone), { counter: false, closed: first });
    const second = vi.fn();
    void controller.ask(refusal(menuGone), { counter: false, closed: second });
    expect(first).not.toHaveBeenCalled();

    host.dispatchEvent(new CustomEvent("discount-check-close"));
    expect(controller.check).toBeNull();
    expect(second).toHaveBeenCalledOnce();
    expect(first).not.toHaveBeenCalled();

    const third = vi.fn();
    void controller.ask(refusal(menuGone), { counter: false, closed: third });
    controller.replaced("d-50");
    expect(controller.check).toBeNull();
    expect(third).toHaveBeenCalledOnce();
  });

  it("Remove it sends that discount's Remove; its part goes, and with none left the sheet closes and the bar says what went", async () => {
    const { controller, host, removal, ports } = setUp();
    void controller.ask(refusal(menuGone, tooBig), { counter: true });

    host.dispatchEvent(
      new CustomEvent("discount-check-remove", { detail: { discountId: "d-50" } }),
    );
    await vi.waitFor(() => expect(controller.removing).toBeNull());

    expect(ports.removal).toHaveBeenCalledWith(true);
    expect(removal.api.removeDiscount).toHaveBeenLastCalledWith(
      "wo-42",
      "d-50",
      { expectedRevision: 2, expectedEdit: edit, submissionId: expect.any(String) },
      expect.anything(),
    );
    expect(controller.check!.items.map((item) => item.discountId)).toEqual(["d-eur"]);
    expect(controller.check!.heading).toBe("Check the discount");
    expect(ports.removed).not.toHaveBeenCalled();

    host.dispatchEvent(
      new CustomEvent("discount-check-remove", { detail: { discountId: "d-eur" } }),
    );
    await vi.waitFor(() => expect(controller.check).toBeNull());
    expect(ports.removed).toHaveBeenCalledExactlyOnceWith("€10.00 off the bill removed");
  });

  it("a refused Remove leaves its part on the sheet and says why beside it, not on the bill behind", async () => {
    const heldMenu = { ...tenPercent, id: "d-50", holds: "set_menu_gone" as const };
    const { controller, host, ports, removal } = setUp(
      { api: { removeDiscount: vi.fn().mockRejectedValue({ code: "bill.payment_in_flight" }) } },
      { held: [heldMenu, heldTooBig] },
    );
    void controller.ask(refusal(menuGone, tooBig), { counter: false });

    host.dispatchEvent(
      new CustomEvent("discount-check-remove", { detail: { discountId: "d-50" } }),
    );
    await vi.waitFor(() => expect(controller.removing).toBeNull());

    expect(removal.reread).toHaveBeenCalledOnce();
    expect(controller.check!.items.map((item) => item.discountId)).toEqual(["d-50", "d-eur"]);
    expect(controller.check!.refused).toEqual({
      discountId: "d-50",
      said: codeMessage("bill.payment_in_flight"),
    });
    expect(ports.refused).not.toHaveBeenCalled();
    expect(ports.removed).not.toHaveBeenCalled();

    host.dispatchEvent(
      new CustomEvent("discount-check-replace", { detail: { discountId: "d-eur" } }),
    );
    expect(controller.check!.refused).toBeUndefined();
  });

  it("no answer to a Remove from the sheet says so beside it", async () => {
    const { controller, host } = setUp(
      { api: { removeDiscount: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")) } },
      { held: [{ ...tenPercent, id: "d-50" }] },
    );
    void controller.ask(refusal(menuGone), { counter: false });

    host.dispatchEvent(
      new CustomEvent("discount-check-remove", { detail: { discountId: "d-50" } }),
    );
    await vi.waitFor(() => expect(controller.removing).toBeNull());

    expect(controller.check!.refused).toEqual({
      discountId: "d-50",
      said: t("adjust.unconfirmed"),
    });
  });

  it("after a refused Remove the sheet keeps only what the bill read again still holds; with nothing left it closes and the bill says why", async () => {
    let held: PendingDiscountView[] = [{ ...tenPercent, id: "d-50" }, heldTooBig];
    const { controller, host, ports, removal } = setUp({
      api: { removeDiscount: vi.fn().mockRejectedValue({ code: "working_order.out_of_date" }) },
    });
    ports.held.mockImplementation(() => held);
    vi.mocked(removal.reread).mockImplementation(async () => {
      held = [heldTooBig];
    });
    void controller.ask(refusal(menuGone, tooBig), { counter: false });

    host.dispatchEvent(
      new CustomEvent("discount-check-remove", { detail: { discountId: "d-50" } }),
    );
    await vi.waitFor(() => expect(controller.removing).toBeNull());

    expect(controller.check!.items.map((item) => item.discountId)).toEqual(["d-eur"]);
    expect(controller.check!.refused).toBeUndefined();
    expect(ports.refused).not.toHaveBeenCalled();

    vi.mocked(removal.reread).mockImplementation(async () => {
      held = [];
    });
    host.dispatchEvent(
      new CustomEvent("discount-check-remove", { detail: { discountId: "d-eur" } }),
    );
    await vi.waitFor(() => expect(controller.removing).toBeNull());

    expect(controller.check).toBeNull();
    expect(ports.refused).toHaveBeenCalledExactlyOnceWith({ code: "working_order.out_of_date" });
    expect(ports.removed).not.toHaveBeenCalled();
  });

  it("Back closes the sheet and sends nothing", () => {
    const { controller, host, removal, ports } = setUp();
    void controller.ask(refusal(menuGone), { counter: false });

    host.dispatchEvent(new CustomEvent("discount-check-close"));

    expect(controller.check).toBeNull();
    expect(removal.api.removeDiscount).not.toHaveBeenCalled();
    expect(ports.openComp).not.toHaveBeenCalled();
  });

  it("Give a different discount opens a discount on the bill, a dish or a set menu, naming what it replaces", () => {
    const burger = line({ id: "l-burger", lineNo: 1, name: "Burger", unitPriceGross: "12.00" });
    const menu = line({ id: "l-menu", lineNo: 2, name: "Set lunch", unitPriceGross: "14.00" });
    const onBurger: PendingDiscountView = {
      ...tenPercent,
      id: "d-burger",
      target: { kind: "line", lineId: "l-burger" },
      lines: [{ lineId: "l-burger", takes: "1.20" }],
    };
    const onMenu: PendingDiscountView = {
      ...tenPercent,
      id: "d-50",
      target: { kind: "set_menu", lineId: "l-menu" },
    };
    const { controller, host, ports } = setUp(
      {},
      { held: [heldTooBig, onBurger, onMenu], lines: [burger, menu] },
    );
    const burgerAsked = {
      ...menuGone,
      discountId: "d-burger",
      why: "cut_down",
      on: { kind: "dish", targetName: "Burger" },
    };
    void controller.ask(refusal(menuGone, tooBig, burgerAsked), { counter: false });
    const press = (discountId: string) =>
      host.dispatchEvent(new CustomEvent("discount-check-replace", { detail: { discountId } }));

    press("d-eur");
    press("d-burger");
    press("d-50");

    expect(ports.openComp.mock.calls.map(([detail]) => detail)).toEqual([
      {
        kind: "discount",
        target: {
          lineId: null,
          name: "The whole bill",
          quantity: null,
          total: "26.00",
          unitTotal: null,
        },
        replacesDiscountId: "d-eur",
        refocus: expect.any(Function),
      },
      {
        kind: "comp",
        target: expect.objectContaining({ lineId: "l-burger", name: "Burger", total: "12.00" }),
        replacesDiscountId: "d-burger",
        refocus: expect.any(Function),
      },
      {
        kind: "comp",
        target: expect.objectContaining({ lineId: "l-menu", name: "Set lunch" }),
        replacesDiscountId: "d-50",
        refocus: expect.any(Function),
      },
    ]);
    const [, onDish, onSetMenu] = ports.openComp.mock.calls.map(([detail]) => detail.target);
    expect(onDish!.setMenu, "a dish keeps its count").toBeUndefined();
    expect(onSetMenu!.setMenu, "a set menu is named bare").toBe(true);
  });

  it("a dish or set menu the till no longer finds is given its new discount on the bill", () => {
    const { controller, host, ports } = setUp(
      {},
      {
        held: [{ ...tenPercent, id: "d-50", target: { kind: "set_menu", lineId: null } }],
        lines: [line({ id: "l-soup", lineNo: 1, name: "Soup", unitPriceGross: "6.00" })],
      },
    );
    void controller.ask(refusal(menuGone), { counter: false });

    host.dispatchEvent(
      new CustomEvent("discount-check-replace", { detail: { discountId: "d-50" } }),
    );

    expect(ports.openComp).toHaveBeenCalledExactlyOnceWith({
      kind: "discount",
      target: expect.objectContaining({ lineId: null, total: "6.00" }),
      replacesDiscountId: "d-50",
      refocus: expect.any(Function),
    });
  });

  it("puts focus back on the Give a different discount used once its sheet is dismissed, and on the sheet when that discount is gone", () => {
    const { controller, host, ports } = setUp();
    void controller.ask(refusal(menuGone, tooBig), { counter: false });
    const press = (discountId: string) => {
      host.dispatchEvent(new CustomEvent("discount-check-replace", { detail: { discountId } }));
      return ports.openComp.mock.lastCall![0].refocus!;
    };
    expect(controller.check!.focusReplace).toBeUndefined();

    press("d-50")();
    expect(controller.check!.focusReplace).toBe("d-50");
    press("d-eur");
    expect(controller.check!.focusReplace, "a new sheet forgets the last one").toBeUndefined();

    const dismissed = press("d-50");
    controller.replaced("d-50");
    dismissed();
    expect(controller.check!.items.map(({ discountId }) => discountId)).toEqual(["d-eur"]);
    expect(controller.check!.focusReplace).toBeUndefined();
  });

  it("reset closes the sheet, even with a refused Remove on it, without running `closed`", async () => {
    const closed = vi.fn();
    const { controller, host, removal } = setUp({}, { held: [heldTooBig] });
    vi.mocked(removal.api.removeDiscount).mockRejectedValueOnce({
      code: "working_order.out_of_date",
    });
    void controller.ask(refusal(menuGone, tooBig), { counter: false, closed });

    host.dispatchEvent(
      new CustomEvent("discount-check-remove", { detail: { discountId: "d-eur" } }),
    );
    await vi.waitFor(() => expect(controller.check?.refused?.discountId).toBe("d-eur"));
    expect(controller.asking).toBe(true);

    controller.reset();

    expect(controller.check).toBeNull();
    expect(controller.asking).toBe(false);
    expect(closed).not.toHaveBeenCalled();
  });

  it("closes at the host's next update once the bill it asks about is left, without running `closed`", () => {
    let onBill = true;
    const closed = vi.fn();
    const { controller } = setUp({ current: () => onBill });
    void controller.ask(refusal(menuGone), { counter: false, closed });

    controller.hostUpdate();
    expect(controller.check).not.toBeNull();
    onBill = false;
    controller.hostUpdate();

    expect(controller.check).toBeNull();
    expect(controller.asking).toBe(false);
    expect(closed).not.toHaveBeenCalled();
  });

  it("a saved different discount takes its part off the sheet, closing it when none is left", () => {
    const { controller, ports } = setUp();
    void controller.ask(refusal(menuGone, tooBig), { counter: false });

    controller.replaced("d-50");
    expect(controller.check!.items.map((item) => item.discountId)).toEqual(["d-eur"]);
    controller.replaced("d-other");
    expect(controller.check!.items).toHaveLength(1);
    controller.replaced("d-eur");

    expect(controller.check).toBeNull();
    expect(ports.removed).not.toHaveBeenCalled();
  });

  describe("a Remove that would take another discount past its limit", () => {
    const pastLimit = (over: string | null) =>
      Object.assign(new Error("refused"), {
        code: "adjustment.approval_required",
        approval: "limit",
        discounts: [{ discountId: "d-50", reasonId: "r-complaint", takes: "50.00", over }],
      });
    const martha = { personId: "p-m", displayName: "Martha" };
    const complaint: PendingDiscountView = {
      ...tenPercent,
      id: "d-50",
      percentBp: 5000,
      takes: "5.00",
      reasonName: "Guest complaint",
    };

    function refusedOnce(over: string | null = "20.00", held = [tenPercent, complaint]) {
      return setUp(
        {
          api: {
            removeDiscount: vi
              .fn()
              .mockRejectedValueOnce(pastLimit(over))
              .mockResolvedValue({ revision: 3, party: null }),
            listApprovers: vi.fn().mockResolvedValue([martha]),
          },
        },
        { held },
      );
    }

    it("says why removal stopped when the box cannot list approvers", async () => {
      const { removal, ports, controller } = refusedOnce();
      vi.mocked(removal.api.listApprovers).mockRejectedValueOnce({ code: "connection.failed" });
      const removed = await controller.remove({
        discountId: "d-10",
        removed: "10% removed",
        counter: false,
      });

      expect(removed).toBe(false);
      expect(ports.refused).toHaveBeenCalledExactlyOnceWith({ code: "connection.failed" });
      expect(ports.removed).not.toHaveBeenCalled();
      expect(controller.approval).toBeNull();
      expect(controller.removing).toBeNull();
      expect(removal.api.removeDiscount).toHaveBeenCalledTimes(1);
    });

    it("does not ask for a PIN when the approver list answers after leaving the bill", async () => {
      let here = true;
      const { removal, ports, controller } = refusedOnce();
      removal.current = () => here;
      vi.mocked(removal.api.listApprovers).mockImplementation(async () => {
        here = false;
        return [martha];
      });

      const done = controller.remove({
        discountId: "d-10",
        removed: "10% removed",
        counter: false,
      });
      try {
        await expect.poll(() => controller.removing).toBeNull();
        expect(await done).toBe(false);
        expect(controller.approval).toBeNull();
        expect(ports.removed).not.toHaveBeenCalled();
        expect(ports.refused).not.toHaveBeenCalled();
        expect(removal.api.removeDiscount).toHaveBeenCalledOnce();
      } finally {
        controller.reset();
      }
    });

    it("asks someone who can approve discounts for their PIN, saying which discount would go over and by how much, then sends the Remove again with it", async () => {
      const { removal, ports, controller } = refusedOnce();
      const detail = { discountId: "d-10", removed: "10% removed", counter: false };

      const done = controller.remove(detail);
      await vi.waitFor(() => expect(controller.approval).not.toBeNull());

      expect(removal.api.listApprovers).toHaveBeenCalledWith("adjustment.approve", {
        signal: expect.any(AbortSignal),
      });
      expect(controller.approval).toEqual({
        authorizers: [martha],
        error: null,
        prompt: "Removing this makes Guest complaint discounts take €50.00, €20.00 over its limit.",
      });
      expect(ports.refused).not.toHaveBeenCalled();
      expect(ports.removed).not.toHaveBeenCalled();

      await controller.approve({ personId: "p-m", pin: "7777" });

      expect(await done).toBe(true);
      const calls = vi.mocked(removal.api.removeDiscount).mock.calls;
      expect(calls).toHaveLength(2);
      expect(calls[1]![2]).toEqual({
        expectedRevision: 2,
        expectedEdit: edit,
        submissionId: expect.any(String),
        approver: { personId: "p-m", pin: "7777" },
      });
      expect(ports.removed).toHaveBeenCalledExactlyOnceWith("10% removed");
      expect(controller.approval).toBeNull();
    });

    it("says so in the till's language, and without a figure when only a dish's floor is passed", async () => {
      const { controller } = refusedOnce(null);

      void controller.remove({ discountId: "d-10", removed: "10% removed", counter: false });
      await vi.waitFor(() => expect(controller.approval).not.toBeNull());
      const english = controller.approval!.prompt;
      setLocale("es");
      const spanish = controller.approval!.prompt;
      setLocale("en");

      expect(english).toBe("Removing this takes Guest complaint discounts past its limit.");
      expect(spanish).not.toBe(english);
      setLocale("es");
      expect(spanish).toBe(fill(t("bill_discount.approval_past"), { reason: "Guest complaint" }));
      setLocale("en");
    });

    it("names the bill's limit, in its own words, beside the reason's when both are passed, and alone when only it is", async () => {
      const both = refusedOnce();
      vi.mocked(both.removal.api.removeDiscount)
        .mockReset()
        .mockRejectedValueOnce(Object.assign(pastLimit("20.00"), { billLimit: "40.00" }));
      void both.controller.remove({ discountId: "d-10", removed: "10% removed", counter: false });
      await vi.waitFor(() => expect(both.controller.approval).not.toBeNull());

      const billOnly = refusedOnce();
      vi.mocked(billOnly.removal.api.removeDiscount)
        .mockReset()
        .mockRejectedValueOnce(
          Object.assign(new Error("refused"), {
            code: "adjustment.approval_required",
            approval: "limit",
            billLimit: "40.00",
          }),
        );
      void billOnly.controller.remove({
        discountId: "d-10",
        removed: "10% removed",
        counter: false,
      });
      await vi.waitFor(() => expect(billOnly.controller.approval).not.toBeNull());

      expect(both.controller.approval!.prompt).toBe(
        "Removing this makes Guest complaint discounts take €50.00, €20.00 over its limit. This is past the bill's discount limit of €40.00.",
      );
      expect(billOnly.controller.approval!.prompt).toBe(
        "This is past the bill's discount limit of €40.00.",
      );
    });

    it("words a Give a different discount's step for the discount given, from what its preview names", () => {
      const { controller } = refusedOnce();

      const preview = (pastLimits?: AdjustmentPreview["pastLimits"]): AdjustmentPreview => ({
        reduction: "1.00",
        nominalValue: "100.00",
        needsApproval: null,
        billTotal: { before: "5.00", after: "49.50" },
        lines: [],
        ...(pastLimits === undefined ? {} : { pastLimits }),
      });
      const past = { discountId: "d-50", reasonId: "r-complaint", takes: "49.50", over: "19.50" };

      expect(controller.givingWords(preview({ discounts: [past] }), false)).toBe(
        "With this discount, Guest complaint discounts take €49.50, €19.50 over its limit.",
      );
      expect(controller.givingWords(preview(), false)).toBeUndefined();
    });

    it("keeps the PIN step open when the approver's PIN is refused as one who may not approve, saying so", async () => {
      const { removal, ports, controller } = refusedOnce();
      vi.mocked(removal.api.removeDiscount).mockRejectedValueOnce(pastLimit("25.00"));

      const done = controller.remove({
        discountId: "d-10",
        removed: "10% removed",
        counter: false,
      });
      await vi.waitFor(() => expect(controller.approval).not.toBeNull());
      await controller.approve({ personId: "p-m", pin: "7777" });

      expect(controller.approval).toEqual({
        authorizers: [martha],
        error: { code: "authorization.not_permitted", personId: "p-m" },
        prompt: "Removing this makes Guest complaint discounts take €50.00, €25.00 over its limit.",
      });
      expect(ports.refused).not.toHaveBeenCalled();
      await controller.approve({ personId: "p-m", pin: "7777" });
      expect(await done).toBe(true);
    });

    it("asks in general words for a discount the bill read again no longer shows", async () => {
      const { controller } = refusedOnce("20.00", [tenPercent]);

      void controller.remove({ discountId: "d-10", removed: "10% removed", counter: false });
      await vi.waitFor(() => expect(controller.approval).not.toBeNull());

      expect(controller.approval!.prompt).toBe("This needs the PIN of someone who can approve it.");
    });

    it("keeps the PIN step open naming a wrong PIN, and removes nothing when it is cancelled", async () => {
      const { removal, ports, controller } = refusedOnce();
      vi.mocked(removal.api.removeDiscount).mockRejectedValueOnce(
        Object.assign(new Error("refused"), { code: "pin.invalid" }),
      );

      const done = controller.remove({ discountId: "d-10", removed: "10% removed", counter: true });
      await vi.waitFor(() => expect(controller.approval).not.toBeNull());
      await controller.approve({ personId: "p-m", pin: "0000" });

      expect(controller.approval?.error).toEqual({ code: "pin.invalid", personId: "p-m" });
      controller.cancelApproval();

      expect(await done).toBe(false);
      expect(controller.approval).toBeNull();
      expect(ports.removed).not.toHaveBeenCalled();
      expect(ports.refused).not.toHaveBeenCalled();
    });

    it("closes the PIN step, removing nothing, when the person signs out or leaves the bill", async () => {
      const signedOut = refusedOnce();
      const outDone = signedOut.controller.remove({
        discountId: "d-10",
        removed: "10% removed",
        counter: false,
      });
      await vi.waitFor(() => expect(signedOut.controller.approval).not.toBeNull());
      signedOut.controller.reset();
      expect(await outDone).toBe(false);
      expect(signedOut.controller.approval).toBeNull();

      let onBill = true;
      const left = refusedOnce();
      left.removal.current = () => onBill;
      const leftDone = left.controller.remove({
        discountId: "d-10",
        removed: "10% removed",
        counter: false,
      });
      await vi.waitFor(() => expect(left.controller.approval).not.toBeNull());
      onBill = false;
      left.controller.hostUpdate();
      expect(await leftDone).toBe(false);
      expect(left.controller.approval).toBeNull();
      expect(left.removal.api.removeDiscount).toHaveBeenCalledTimes(1);
    });

    it("sends the PIN with the revision the refusal it shows was answered for, not the bill's newer one", async () => {
      const { removal, ports, controller } = refusedOnce();
      const done = controller.remove({
        discountId: "d-10",
        removed: "10% removed",
        counter: false,
      });
      await vi.waitFor(() => expect(controller.approval?.prompt).toContain("€20.00 over"));
      ports.removal.mockReturnValue({ ...removal, revision: 3 });

      await controller.approve({ personId: "p-m", pin: "7777" });

      expect(await done).toBe(true);
      expect(vi.mocked(removal.api.removeDiscount).mock.calls[1]![2]).toMatchObject({
        expectedRevision: 2,
        approver: { personId: "p-m", pin: "7777" },
      });
    });

    it("once the box says the bill moved under the PIN step, asks again without the PIN and shows the new figures before taking one", async () => {
      const { removal, ports, controller } = refusedOnce();
      vi.mocked(removal.api.removeDiscount)
        .mockRejectedValueOnce(
          Object.assign(new Error("refused"), { code: "working_order.out_of_date", revision: 3 }),
        )
        .mockRejectedValueOnce(pastLimit("32.50"));
      const done = controller.remove({
        discountId: "d-10",
        removed: "10% removed",
        counter: false,
      });
      await vi.waitFor(() => expect(controller.approval).not.toBeNull());
      ports.removal.mockReturnValue({ ...removal, revision: 3 });
      let settled = false;
      void done.then(() => (settled = true));

      await controller.approve({ personId: "p-m", pin: "7777" });

      const calls = vi.mocked(removal.api.removeDiscount).mock.calls;
      expect(calls).toHaveLength(3);
      expect(calls[1]![2]).toMatchObject({ expectedRevision: 2, approver: { personId: "p-m" } });
      expect(calls[2]![2]).toEqual({
        expectedRevision: 3,
        expectedEdit: edit,
        submissionId: expect.any(String),
      });
      expect(controller.approval).toEqual({
        authorizers: [martha],
        error: null,
        prompt: `${t("bill_discount.approval_changed")} Removing this makes Guest complaint discounts take €50.00, €32.50 over its limit.`,
      });
      expect(settled).toBe(false);
      expect(ports.refused).not.toHaveBeenCalled();

      await controller.approve({ personId: "p-m", pin: "7777" });

      expect(await done).toBe(true);
      expect(calls).toHaveLength(4);
      expect(calls[3]![2]).toMatchObject({ expectedRevision: 3, approver: { personId: "p-m" } });
      expect(ports.removed).toHaveBeenCalledExactlyOnceWith("10% removed");
    });

    it.each(["removed", "refused"])(
      "settles Remove when its fresh request without the PIN is %s",
      async (result) => {
        const { removal, ports, controller } = refusedOnce();
        const removeDiscount = vi.mocked(removal.api.removeDiscount);
        removeDiscount.mockRejectedValueOnce({ code: "working_order.out_of_date", revision: 3 });
        if (result === "refused")
          removeDiscount.mockRejectedValueOnce({ code: "working_order.out_of_date", revision: 4 });
        const done = controller.remove({
          discountId: "d-10",
          removed: "10% removed",
          counter: false,
        });
        await vi.waitFor(() => expect(controller.approval).not.toBeNull());
        ports.removal.mockReturnValue({ ...removal, revision: 3 });

        await controller.approve({ personId: "p-m", pin: "7777" });

        expect(removeDiscount).toHaveBeenCalledTimes(3);
        expect(removeDiscount.mock.calls[2]![2]).toEqual({
          expectedRevision: 3,
          expectedEdit: edit,
          submissionId: expect.any(String),
        });
        expect(controller.approval).toBeNull();
        expect(controller.removing).toBeNull();
        expect(await done).toBe(result === "removed");
        if (result === "removed") {
          expect(ports.removed).toHaveBeenCalledExactlyOnceWith("10% removed");
          expect(ports.refused).not.toHaveBeenCalled();
        } else {
          expect(ports.removed).not.toHaveBeenCalled();
          expect(ports.refused).toHaveBeenCalledExactlyOnceWith({
            code: "working_order.out_of_date",
          });
        }
      },
    );

    it("keeps one Remove out from the first tap until its PIN step settles, so another tap meanwhile sends nothing", async () => {
      const { removal, controller } = refusedOnce();
      let list!: (people: (typeof martha)[]) => void;
      vi.mocked(removal.api.listApprovers).mockReturnValue(new Promise((done) => (list = done)));
      const first = controller.remove({
        discountId: "d-10",
        removed: "10% removed",
        counter: false,
      });
      await vi.waitFor(() => expect(removal.api.listApprovers).toHaveBeenCalledOnce());

      expect(controller.removing).toBe("d-10");
      expect(await controller.remove({ discountId: "d-50", removed: "50%", counter: false })).toBe(
        false,
      );
      list([martha]);
      await vi.waitFor(() => expect(controller.approval).not.toBeNull());
      expect(controller.removing).toBe("d-10");
      expect(await controller.remove({ discountId: "d-50", removed: "50%", counter: false })).toBe(
        false,
      );
      await controller.approve({ personId: "p-m", pin: "7777" });

      expect(await first).toBe(true);
      expect(controller.removing).toBeNull();
      const calls = vi.mocked(removal.api.removeDiscount).mock.calls;
      expect(calls.map((call) => call[1])).toEqual(["d-10", "d-10"]);
    });

    it("a PIN step dismissed after its PIN was sent takes the box's answer: removed when the box removed it, cancelled when it refused the PIN", async () => {
      const removed = refusedOnce();
      let answer!: (said: { revision: number; party: null }) => void;
      vi.mocked(removed.removal.api.removeDiscount).mockReturnValueOnce(
        new Promise((done) => (answer = done)),
      );
      const done = removed.controller.remove({
        discountId: "d-10",
        removed: "10% removed",
        counter: false,
      });
      await vi.waitFor(() => expect(removed.controller.approval).not.toBeNull());
      const sending = removed.controller.approve({ personId: "p-m", pin: "7777" });
      await vi.waitFor(() => expect(removed.removal.api.removeDiscount).toHaveBeenCalledTimes(2));
      removed.controller.cancelApproval();
      expect(removed.controller.approval).toBeNull();
      expect(removed.controller.removing).toBe("d-10");
      answer({ revision: 3, party: null });
      await sending;

      expect(await done).toBe(true);
      expect(removed.ports.removed).toHaveBeenCalledExactlyOnceWith("10% removed");

      const wrong = refusedOnce();
      let refuse!: (error: unknown) => void;
      vi.mocked(wrong.removal.api.removeDiscount).mockReturnValueOnce(
        new Promise((_, fail) => (refuse = fail)),
      );
      const wrongDone = wrong.controller.remove({
        discountId: "d-10",
        removed: "10% removed",
        counter: false,
      });
      await vi.waitFor(() => expect(wrong.controller.approval).not.toBeNull());
      const wrongSending = wrong.controller.approve({ personId: "p-m", pin: "0000" });
      await vi.waitFor(() => expect(wrong.removal.api.removeDiscount).toHaveBeenCalledTimes(2));
      wrong.controller.cancelApproval();
      refuse(Object.assign(new Error("refused"), { code: "pin.invalid" }));
      await wrongSending;

      expect(await wrongDone).toBe(false);
      expect(wrong.controller.approval).toBeNull();
      expect(wrong.ports.refused).not.toHaveBeenCalled();
      expect(wrong.controller.removing).toBeNull();
    });

    it("once the box says the bill moved under the PIN step and the bill read again no longer holds the discount, sends nothing more and says nothing", async () => {
      const { removal, ports, controller } = refusedOnce();
      vi.mocked(removal.api.removeDiscount)
        .mockRejectedValueOnce(
          Object.assign(new Error("refused"), { code: "working_order.out_of_date", revision: 3 }),
        )
        .mockRejectedValueOnce(
          Object.assign(new Error("refused"), { code: "management.request_invalid" }),
        );
      const done = controller.remove({
        discountId: "d-10",
        removed: "10% removed",
        counter: false,
      });
      await vi.waitFor(() => expect(controller.approval).not.toBeNull());
      ports.held.mockReturnValue([complaint]);

      await controller.approve({ personId: "p-m", pin: "7777" });

      expect(await done).toBe(false);
      expect(removal.api.removeDiscount).toHaveBeenCalledTimes(2);
      expect(ports.refused).not.toHaveBeenCalled();
      expect(ports.removed).not.toHaveBeenCalled();
      expect(controller.approval).toBeNull();
      expect(controller.removing).toBeNull();
    });

    it("a Remove from the sheet whose PIN step finds the discount gone from the bill read again takes it off the sheet, closing it when none is left", async () => {
      const outOfDate = () =>
        Object.assign(new Error("refused"), { code: "working_order.out_of_date", revision: 3 });
      const { removal, ports, controller, host } = refusedOnce("20.00", [complaint, heldTooBig]);
      vi.mocked(removal.api.removeDiscount).mockRejectedValueOnce(outOfDate());
      const closed = vi.fn();
      void controller.ask(refusal(menuGone, tooBig), { counter: false, closed });
      const removeOnSheet = async (discountId: string, held: PendingDiscountView[]) => {
        host.dispatchEvent(new CustomEvent("discount-check-remove", { detail: { discountId } }));
        await vi.waitFor(() => expect(controller.approval).not.toBeNull());
        ports.held.mockReturnValue(held);
        await controller.approve({ personId: "p-m", pin: "7777" });
        await vi.waitFor(() => expect(controller.removing).toBeNull());
      };

      await removeOnSheet("d-50", [heldTooBig]);

      expect(controller.check!.items.map((item) => item.discountId)).toEqual(["d-eur"]);
      expect(controller.check!.refused).toBeUndefined();
      expect(closed).not.toHaveBeenCalled();

      vi.mocked(removal.api.removeDiscount)
        .mockRejectedValueOnce(pastLimit("20.00"))
        .mockRejectedValueOnce(outOfDate());
      await removeOnSheet("d-eur", []);

      expect(controller.check).toBeNull();
      expect(closed).toHaveBeenCalledOnce();
      expect(removal.api.removeDiscount).toHaveBeenCalledTimes(4);
      expect(ports.refused).not.toHaveBeenCalled();
      expect(ports.removed).not.toHaveBeenCalled();
    });

    it.each([
      [Object.assign(new Error("refused"), { code: "working_order.out_of_date" }), null],
      [new TypeError("Failed to fetch"), "adjust.unconfirmed"],
    ])(
      "a PIN step dismissed after its PIN was sent settles quietly when the bill moved, and still says a lost answer was not confirmed (%o)",
      async (failure, said) => {
        const { removal, ports, controller } = refusedOnce();
        let fail!: (error: unknown) => void;
        vi.mocked(removal.api.removeDiscount).mockReturnValueOnce(
          new Promise((_, refuse) => (fail = refuse)),
        );
        const done = controller.remove({
          discountId: "d-10",
          removed: "10% removed",
          counter: false,
        });
        await vi.waitFor(() => expect(controller.approval).not.toBeNull());
        const sending = controller.approve({ personId: "p-m", pin: "7777" });
        await vi.waitFor(() => expect(removal.api.removeDiscount).toHaveBeenCalledTimes(2));
        controller.cancelApproval();
        fail(failure);
        await sending;

        expect(await done).toBe(false);
        expect(removal.api.removeDiscount).toHaveBeenCalledTimes(2);
        if (said === null) expect(ports.refused).not.toHaveBeenCalled();
        else expect(ports.refused).toHaveBeenCalledExactlyOnceWith(said);
        expect(controller.approval).toBeNull();
        expect(controller.removing).toBeNull();
      },
    );
  });
});
