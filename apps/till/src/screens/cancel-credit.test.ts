import { render } from "lit";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { TillApi } from "../api/client.js";
import type { PartyBill, TableParty } from "../api/floor-api.js";
import type { TillSaleResult } from "../api/payments-api.js";
import { fill, t } from "../i18n/t.js";
import type { ReopenedPaymentWay } from "../state/till-app-types.js";
import { CancelCredit, type CancelCreditHost } from "./cancel-credit.js";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

const party = { id: "p1", revision: 3 } as TableParty;
const printed = {
  workingOrderId: "w1",
  invoiceNumber: "F-1",
  status: "invoiced",
} as unknown as PartyBill;
const share: ReopenedPaymentWay = { way: "share", agreed: { kind: "percent", percent: 10 } };
const reopened = { workingOrderId: "w2", status: "open", reopenedFrom: "w1" } as PartyBill;

const containers: HTMLElement[] = [];
afterEach(() => {
  for (const container of containers.splice(0)) container.remove();
});

type FakeHost = { -readonly [K in keyof CancelCreditHost]: CancelCreditHost[K] };

function setUp(api: Partial<TillApi> = {}, partyBills: PartyBill[] = [printed]) {
  let left = false;
  const host = {
    api: api as TillApi,
    orderParty: party,
    partyBills,
    activeTabId: "w1",
    capabilities: [],
    shadowRoot: null,
    copiedBills: { refused: () => false },
    cancelCrediting: null,
    cancelCreditApprovers: undefined,
    cancelCreditApproverError: null,
    errorKey: undefined,
    closePayForBill: vi.fn(),
    payPanelInset: () => 0,
    sentNow: () => ({ session: 1, opens: 1 }),
    hasLeftParty: vi.fn(() => left),
    switchToBill: vi.fn(async (billId: string) => {
      host.activeTabId = billId;
      return true;
    }),
    retakePartyFromFloor: vi.fn(async () => true),
    loadPartyBills: vi.fn(async () => ({ read: 1, partyId: "p1", bills: [printed, reopened] })),
    tabLinesSettled: false,
    loadTabLines: vi.fn(async () => true),
    loadBillBalance: vi.fn(async () => true),
    partyRequest: vi.fn(
      async (_party, _revision, request) => (await request({} as never)).revision,
    ),
  } as FakeHost;
  const continuePayment = vi.fn<(billId: string, way: ReopenedPaymentWay) => Promise<void>>(
    async () => {},
  );
  const credit = new CancelCredit(host, continuePayment);
  const container = document.createElement("div");
  document.body.append(container);
  containers.push(container);
  /** Draws the dialog as the till does and sends `name` from the element `selector` finds. */
  const fire = (name: string, detail: unknown, selector = "till-cancel-credit-dialog") => {
    render(credit.render(), container);
    container.querySelector(selector)!.dispatchEvent(new CustomEvent(name, { detail }));
  };
  const leave = () => {
    left = true;
  };
  /** The result the dialog shows, drawn as the till draws it. */
  const result = async () => {
    render(credit.render(), container);
    const dialog = container.querySelector("till-cancel-credit-dialog")!;
    await dialog.updateComplete;
    return dialog.shadowRoot!.querySelector("[data-cancel-credit-done]")?.textContent;
  };
  return { host, credit, continuePayment, fire, leave, result };
}

const opened = (credit: CancelCredit, mode: "cancel" | "split") =>
  credit.open(new CustomEvent("x", { detail: { workingOrderId: "w1" } }), mode);

describe("CancelCredit opening", () => {
  it("keeps the dialog already open when a second bill's Nothing was served is chosen", () => {
    const { host, credit } = setUp({}, [printed, { workingOrderId: "w9" } as PartyBill]);
    opened(credit, "cancel");
    const first = host.cancelCrediting;

    credit.open(new CustomEvent("x", { detail: { workingOrderId: "w9" } }), "split");

    expect(host.cancelCrediting).toBe(first);
    expect(host.cancelCrediting?.workingOrderId).toBe("w1");
  });

  it("opens nothing for a bill the party no longer shows", () => {
    const { host, credit } = setUp();
    credit.open(new CustomEvent("x", { detail: { workingOrderId: "gone" } }), "cancel");
    expect(host.cancelCrediting).toBeNull();
  });
});

describe("CancelCredit sending", () => {
  it("sends one cancel however often Continue is pressed while the box has not answered", async () => {
    const answer = deferred<{ filed: "cancellation" }>();
    const cancelOrder = vi.fn(() => answer.promise);
    const { host, credit, fire } = setUp({ cancelOrder } as Partial<TillApi>);
    opened(credit, "cancel");

    fire("cancel-credit-continue", { reason: "wrong table" });
    fire("cancel-credit-continue", { reason: "wrong table" });

    expect(cancelOrder).toHaveBeenCalledTimes(1);
    expect(host.cancelCrediting?.busy).toBe(true);
    answer.resolve({ filed: "cancellation" });
    await vi.waitFor(() => expect(host.cancelCrediting?.done?.filed).toBe("cancellation"));
  });

  it("closes the dialog without sending when the till has moved to another party", () => {
    const cancelOrder = vi.fn();
    const { host, credit, fire } = setUp({ cancelOrder } as Partial<TillApi>);
    opened(credit, "cancel");
    host.orderParty = { id: "p2", revision: 1 } as TableParty;

    fire("cancel-credit-continue", { reason: "wrong table" });

    expect(cancelOrder).not.toHaveBeenCalled();
    expect(host.cancelCrediting).toBeNull();
  });

  it("shows a cancel's result but reads nothing more once the person has left the party", async () => {
    const cancelOrder = vi.fn(async () => {
      leave();
      return { filed: "cancellation" as const };
    });
    const { host, credit, fire, leave } = setUp({ cancelOrder } as Partial<TillApi>);
    opened(credit, "cancel");

    fire("cancel-credit-continue", { reason: "wrong table" });

    await vi.waitFor(() => expect(host.cancelCrediting?.done?.filed).toBe("cancellation"));
    expect(host.retakePartyFromFloor).not.toHaveBeenCalled();
    expect(host.loadPartyBills).not.toHaveBeenCalled();
  });

  it("shows a reopen's corrective but reads nothing more once the person has left the party", async () => {
    const splitAfterPrint = vi.fn(async () => {
      leave();
      return { billId: "w2", correctiveNumber: "R-1" };
    });
    const { host, credit, fire, leave } = setUp({ splitAfterPrint } as Partial<TillApi>);
    opened(credit, "split");

    fire("cancel-credit-continue", { reason: "" });

    await vi.waitFor(() => expect(host.cancelCrediting?.done?.corrective).toBe("R-1"));
    expect(host.switchToBill).not.toHaveBeenCalled();
    expect(host.retakePartyFromFloor).not.toHaveBeenCalled();
  });

  it.each([
    ["still to pay", "open", null, () => t("split.done")],
    ["already paid", "settled", null, () => t("split.done_paid")],
    [
      "already paid, on a full invoice",
      "settled",
      "Acme SL",
      () => fill(t("split.done_paid_full"), { customer: "Acme SL" }),
    ],
  ] as const)("says where a reopened bill stands: %s", async (_, status, customer, words) => {
    const splitAfterPrint = vi.fn(async () => ({
      billId: "w2",
      correctiveNumber: "R-1",
      ...(status === "settled" ? { invoice: {} as TillSaleResult } : {}),
    }));
    const { host, credit, fire, result } = setUp({ splitAfterPrint } as Partial<TillApi>, [
      { ...printed, latestCustomer: customer } as PartyBill,
    ]);
    const bill = { ...reopened, status, billNumber: 2, billName: null } as PartyBill;
    host.loadPartyBills = vi.fn(async () => ({ read: 1, partyId: "p1", bills: [printed, bill] }));
    opened(credit, "split");

    fire("cancel-credit-continue", { reason: "" });

    await vi.waitFor(() => expect(host.loadBillBalance).toHaveBeenCalled());
    expect(await result()).toBe(words());
  });
});

describe("CancelCredit refusals", () => {
  it("drops a refusal that comes back after the dialog was closed", async () => {
    const answer = deferred<never>();
    const { host, credit, fire } = setUp({ cancelOrder: () => answer.promise } as Partial<TillApi>);
    opened(credit, "cancel");
    fire("cancel-credit-continue", { reason: "wrong table" });

    credit.close();
    answer.reject({ code: "bill.already_paid" });

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(host.cancelCrediting).toBeNull();
    expect(host.loadPartyBills).not.toHaveBeenCalled();
  });

  it("shows a refusal but reads the bills no more once the person has left the party", async () => {
    const cancelOrder = vi.fn(async () => {
      leave();
      throw { code: "bill.already_paid" };
    });
    const { host, credit, fire, leave } = setUp({ cancelOrder } as Partial<TillApi>);
    opened(credit, "cancel");

    fire("cancel-credit-continue", { reason: "wrong table" });

    await vi.waitFor(() => expect(host.cancelCrediting?.refusal?.code).toBe("bill.already_paid"));
    expect(host.loadPartyBills).not.toHaveBeenCalled();
  });

  it("does not show the approvers when the dialog was closed before they were read", async () => {
    const approvers = deferred<{ id: string }[]>();
    const { host, credit, fire } = setUp({
      cancelOrder: async () => {
        throw { code: "authorization.not_permitted", permission: "sale.rectify" };
      },
      listCancelCreditAuthorizers: () => approvers.promise,
    } as unknown as Partial<TillApi>);
    opened(credit, "cancel");
    fire("cancel-credit-continue", { reason: "wrong table" });
    await vi.waitFor(() => expect(host.cancelCrediting?.busy).toBe(true));

    credit.close();
    approvers.resolve([{ id: "s1" }]);

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(host.cancelCreditApprovers).toBeUndefined();
    expect(host.cancelCrediting).toBeNull();
  });

  it("sends one approved cancel however often the approver's PIN is confirmed while it is out", async () => {
    const approved = deferred<{ filed: "cancellation" }>();
    const cancelOrder = vi
      .fn()
      .mockRejectedValueOnce({ code: "authorization.not_permitted", permission: "sale.rectify" })
      .mockReturnValueOnce(approved.promise);
    const { host, credit, fire } = setUp({
      cancelOrder,
      listCancelCreditAuthorizers: async () => [{ id: "s1", name: "Ana" }],
    } as unknown as Partial<TillApi>);
    opened(credit, "cancel");
    fire("cancel-credit-continue", { reason: "wrong table" });
    await vi.waitFor(() => expect(host.cancelCreditApprovers).toHaveLength(1));

    const pin = { personId: "s1", pin: "1234" };
    fire("override-confirm", pin, "[data-cancel-credit-approval]");
    fire("override-confirm", pin, "[data-cancel-credit-approval]");

    expect(cancelOrder).toHaveBeenCalledTimes(2);
    approved.resolve({ filed: "cancellation" });
    await vi.waitFor(() => expect(host.cancelCrediting?.done?.filed).toBe("cancellation"));
    expect(host.cancelCreditApprovers).toBeUndefined();
  });

  it("opens no Pay after a lost reopen whose new bill the read lists as paid", async () => {
    const splitAfterPrint = vi.fn(async () => {
      throw new TypeError("network");
    });
    const { host, credit, continuePayment, fire } = setUp({ splitAfterPrint } as Partial<TillApi>);
    const paid = { ...reopened, status: "settled" } as PartyBill;
    host.loadPartyBills = vi.fn(async () => ({ read: 1, partyId: "p1", bills: [printed, paid] }));
    credit.openForPayment("w1", "share");

    fire("cancel-credit-continue", { reason: "" });

    await vi.waitFor(() => expect(host.loadTabLines).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect([host.activeTabId, host.cancelCrediting]).toEqual(["w2", null]);
    expect(continuePayment).not.toHaveBeenCalled();
  });

  it("says the bill is paid after a lost reopen whose new bill the read lists as paid", async () => {
    const splitAfterPrint = vi.fn(async () => {
      throw new TypeError("network");
    });
    const { host, credit, fire, result } = setUp({ splitAfterPrint } as Partial<TillApi>);
    const bills = [
      { ...printed, status: "abandoned" },
      { ...reopened, status: "settled" },
    ] as PartyBill[];
    host.loadPartyBills = vi.fn(async () => ({ read: 1, partyId: "p1", bills }));
    opened(credit, "split");

    fire("cancel-credit-continue", { reason: "" });

    await vi.waitFor(() => expect(host.cancelCrediting?.done).toBeTruthy());
    expect(await result()).toBe(t("split.done_paid"));
  });

  it("does not pay when the dialog is closed while a lost reopen is looked for", async () => {
    const bills = deferred<{ read: number; partyId: string; bills: PartyBill[] }>();
    const splitAfterPrint = vi.fn(async () => {
      throw new TypeError("network");
    });
    const { host, credit, continuePayment } = setUp({ splitAfterPrint } as Partial<TillApi>);
    host.loadPartyBills = vi.fn(() => bills.promise);
    credit.openForPayment("w1", share);
    const container = document.createElement("div");
    document.body.append(container);
    containers.push(container);
    render(credit.render(), container);
    container
      .querySelector("till-cancel-credit-dialog")!
      .dispatchEvent(new CustomEvent("cancel-credit-continue", { detail: { reason: "" } }));
    await vi.waitFor(() => expect(host.loadPartyBills).toHaveBeenCalledWith(undefined, false));

    credit.close();
    bills.resolve({ read: 1, partyId: "p1", bills: [printed, reopened] });

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(host.closePayForBill).not.toHaveBeenCalled();
    expect(continuePayment).not.toHaveBeenCalled();
    expect(host.cancelCrediting).toBeNull();
  });
});

describe("CancelCredit paying after a reopen", () => {
  /** Reopens the printed bill to pay its share; `during` runs as the step it names is answered. */
  async function reopenToPay(
    during: (host: FakeHost, credit: CancelCredit, leave: () => void) => void,
    invoice?: TillSaleResult,
  ) {
    const splitAfterPrint = vi.fn(async () => ({
      billId: "w2",
      correctiveNumber: "R-1",
      ...(invoice === undefined ? {} : { invoice }),
    }));
    const set = setUp({ splitAfterPrint } as Partial<TillApi>);
    during(set.host, set.credit, set.leave);
    set.credit.openForPayment("w1", share);
    set.fire("cancel-credit-continue", { reason: "" });
    await vi.waitFor(() => expect(splitAfterPrint).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));
    return set;
  }

  it("pays the reopened bill once it is shown and read", async () => {
    const { host, continuePayment } = await reopenToPay(() => {});
    expect(host.closePayForBill).toHaveBeenCalledWith("w1");
    expect(continuePayment).toHaveBeenCalledWith("w2", share);
    expect(host.cancelCrediting).toBeNull();
  });

  it("shows the reopened bill and opens no Pay when the reopen answers it already paid", async () => {
    // The read lists the bill as open, so only the answer says it is paid.
    const { host, continuePayment } = await reopenToPay(() => {}, {} as TillSaleResult);
    expect(host.loadTabLines).toHaveBeenCalled();
    expect([host.activeTabId, host.cancelCrediting, host.errorKey]).toEqual([
      "w2",
      null,
      undefined,
    ]);
    expect(continuePayment).not.toHaveBeenCalled();
  });

  it("does not touch the pay panel once the person has left the party", async () => {
    const { host, continuePayment } = await reopenToPay((_host, _credit, leave) => leave());
    expect(host.closePayForBill).not.toHaveBeenCalled();
    expect(continuePayment).not.toHaveBeenCalled();
  });

  it("closes the dialog without paying when another bill is on screen", async () => {
    const { host, continuePayment } = await reopenToPay((host) => {
      host.activeTabId = "w7";
    });
    expect(host.switchToBill).not.toHaveBeenCalled();
    expect(host.retakePartyFromFloor).not.toHaveBeenCalled();
    expect(host.cancelCrediting).toBeNull();
    expect(continuePayment).not.toHaveBeenCalled();
  });

  it("reads no bills when the dialog is closed while the table is taken again", async () => {
    const { host, continuePayment } = await reopenToPay((host, credit) => {
      host.retakePartyFromFloor = vi.fn(async () => {
        credit.close();
        return true;
      });
    });
    expect(host.loadPartyBills).not.toHaveBeenCalled();
    expect(continuePayment).not.toHaveBeenCalled();
  });

  it("reads no lines when the dialog is closed while the bills are read", async () => {
    const { host, continuePayment } = await reopenToPay((host, credit) => {
      host.loadPartyBills = vi.fn(async () => {
        credit.close();
        return { read: 1, partyId: "p1", bills: [printed, reopened] };
      });
    });
    expect(host.loadTabLines).not.toHaveBeenCalled();
    expect(continuePayment).not.toHaveBeenCalled();
  });

  it("closes the dialog without paying when another bill is opened while the bills are read", async () => {
    const { host, continuePayment } = await reopenToPay((host) => {
      host.loadPartyBills = vi.fn(async () => {
        host.activeTabId = "w7";
        return { read: 1, partyId: "p1", bills: [printed, reopened] };
      });
    });
    expect(host.loadTabLines).not.toHaveBeenCalled();
    expect(host.cancelCrediting).toBeNull();
    expect(continuePayment).not.toHaveBeenCalled();
  });

  it("does not pay when the dialog is closed while the reopened bill's lines are read", async () => {
    const { host, continuePayment } = await reopenToPay((host, credit) => {
      host.loadTabLines = vi.fn(async () => {
        credit.close();
        return true;
      });
    });
    expect(host.loadBillBalance).toHaveBeenCalled();
    expect(continuePayment).not.toHaveBeenCalled();
  });

  it("closes the dialog without paying when another bill is opened while its lines are read", async () => {
    const { host, continuePayment } = await reopenToPay((host) => {
      host.loadTabLines = vi.fn(async () => {
        host.activeTabId = "w7";
        return true;
      });
    });
    expect(host.cancelCrediting).toBeNull();
    expect(host.errorKey).toBeUndefined();
    expect(continuePayment).not.toHaveBeenCalled();
  });

  it.each([
    ["the bills are read again", [printed, reopened], false, undefined],
    ["the bills cannot be read again", null, false, "table.reread_failed"],
    ["the person leaves as the bills are read again", null, true, undefined],
  ] as const)(
    "does not pay a reopened bill paid elsewhere as its lines are read: %s",
    async (_case, bills, leaves, error) => {
      const { host, continuePayment } = await reopenToPay((host, _credit, leave) => {
        host.loadTabLines = vi.fn(async () => {
          host.tabLinesSettled = true;
          host.loadPartyBills = vi.fn(async () => {
            if (leaves) leave();
            return { read: 2, partyId: "p1", bills: bills && [...bills] };
          });
          return true;
        });
      });
      expect(host.loadPartyBills).toHaveBeenCalledOnce();
      expect(host.cancelCrediting).toBeNull();
      expect(host.errorKey).toBe(error);
      expect(continuePayment).not.toHaveBeenCalled();
    },
  );
});

describe("CancelCredit marking dishes served", () => {
  const items = [{ lineId: "l1" }];

  it("sends nothing while the reopen is already out", () => {
    const { host, credit, fire } = setUp({
      splitAfterPrint: () => new Promise(() => {}),
      markServed: vi.fn(),
    } as unknown as Partial<TillApi>);
    opened(credit, "split");
    fire("cancel-credit-continue", { reason: "" });

    fire("split-mark-served", { items });

    expect(host.partyRequest).not.toHaveBeenCalled();
  });

  it("sends the reopen again once the dishes are marked served", async () => {
    const splitAfterPrint = vi.fn(async () => ({ billId: "w2", correctiveNumber: "R-1" }));
    const markServed = vi.fn(async () => ({ revision: 4 }));
    const { host, credit, fire } = setUp({
      splitAfterPrint,
      markServed,
    } as unknown as Partial<TillApi>);
    opened(credit, "split");

    fire("split-mark-served", { items });

    await vi.waitFor(() => expect(host.cancelCrediting?.done?.corrective).toBe("R-1"));
    expect(markServed).toHaveBeenCalledWith("p1", items, expect.anything());
    expect(splitAfterPrint).toHaveBeenCalledTimes(1);
  });

  it("does not send the reopen when the dialog was closed before the dishes were marked", async () => {
    const marked = deferred<{ revision: number }>();
    const splitAfterPrint = vi.fn();
    const { credit, fire } = setUp({
      splitAfterPrint,
      markServed: () => marked.promise,
    } as unknown as Partial<TillApi>);
    opened(credit, "split");
    fire("split-mark-served", { items });

    credit.close();
    marked.resolve({ revision: 4 });

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(splitAfterPrint).not.toHaveBeenCalled();
  });
});
