import { pastEarlyPress, usePressClock } from "../widgets/early-press.test-helpers.js";
import { chooseInvoiceFromTableMenu } from "./till-table-order-screen.bill-switcher.test-helpers.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { panelBackButton, cleanupWidgets } from "../widgets/test-helpers.js";
import type { TillTenderPay } from "../widgets/tender-pay.js";
import { DraftStore } from "../state/draft-sync.js";
import { setLocale, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";
import { beer, resized, showView } from "./till-table-order-screen.test-helpers.js";
import {
  footerBalance,
  footerBill,
  footerParty,
  mountFooter,
} from "./till-table-order-screen.panel-footer.test-helpers.js";
import {
  openPartyMenu,
  openTableMenu,
} from "./till-table-order-screen.bill-switcher.test-helpers.js";
import { pressOrder } from "../../test/order-refusal.js";
import { payUnsent } from "../widgets/refusal-box.test-helpers.js";

usePressClock();
beforeEach(async () => {
  setLocale("en");
  await page.viewport(1280, 1100);
});
afterEach(cleanupWidgets);

const q = (el: TillTableOrderScreen, selector: string) =>
  el.shadowRoot!.querySelector<HTMLElement>(selector);
function capture(el: TillTableOrderScreen, name: string) {
  const events: CustomEvent[] = [];
  el.addEventListener(name, (event) => events.push(event as CustomEvent));
  return events;
}

it.each([false, true])(
  "opens one shared Pay window with Whole bill on an untouched bill (handheld %s)",
  async (handheld) => {
    const { el } = await mountFooter({ handheld });
    await resized(el);
    const payments = capture(el, "bill-pay");
    expect(q(el, "till-tender-pay, [data-open-bill-pay], [data-pay-rest]")).toBeNull();
    expect(el.shadowRoot!.querySelectorAll("[data-pay-sheet]")).toHaveLength(1);
    await userEvent.click(q(el, "[data-pay-sheet]")!);
    expect(payments.map((event) => event.detail)).toEqual([
      {
        way: "whole",
        lines: [
          {
            lineNo: 1,
            lineId: "stored-dish",
            name: "Recorded dish",
            description: ["Recorded extra"],
            quantity: "2",
            total: "8.00",
            unitTotal: null,
          },
          {
            lineNo: 3,
            lineId: "stored-served",
            name: "Recorded served dish",
            quantity: "1",
            total: "2.00",
            unitTotal: null,
          },
        ],
      },
    ]);
  },
);

it("keeps one Pay entry while the bill list is unread", async () => {
  const { el } = await mountFooter({ bills: [] });
  expect(q(el, "till-tender-pay, [data-open-bill-pay]")).toBeNull();
  expect(el.shadowRoot!.querySelectorAll("[data-pay-sheet]")).toHaveLength(1);
});

it("keeps zero-total completion on the whole-sale path", async () => {
  const { el } = await mountFooter({
    revision: footerBill.revision,
    bills: [{ ...footerBill, total: "0.00", outstanding: "0.00" }],
  });
  const tender = el.shadowRoot!.querySelector<TillTenderPay>("till-tender-pay")!;
  expect(tender).not.toBeNull();
  expect(q(el, "[data-pay-sheet]")).toBeNull();
  const whole = capture(el, "pay-tab");
  const parts = capture(el, "bill-pay");
  tender.dispatchEvent(
    new CustomEvent("confirm-payment", {
      detail: { method: "cash", amount: "0.00" },
      bubbles: true,
      composed: true,
    }),
  );
  expect(whole.map((event) => event.detail)).toEqual([{ method: "cash", amount: "0.00" }]);
  expect(parts).toEqual([]);
});

describe("the bill actions below Sent and New order", () => {
  it.each([true, false])(
    "offers payment in the foot and Discount in the ⋮, without opening the drawer (draft %s)",
    async (editable) => {
      const { el } = await mountFooter({ draftStore: editable ? new DraftStore() : null });
      await resized(el);
      const footer = q(el, "[data-bill-actions]");
      expect(footer).not.toBeNull();
      expect(footer!.checkVisibility()).toBe(true);
      expect(q(el, "[data-drawer]")).toBeNull();
      const pay = q(el, "[data-pay-sheet]")!;
      expect(pay.closest("[data-order-dock]")).not.toBeNull();
      expect(pay.textContent).toContain("€10.00");
      expect(pay.checkVisibility()).toBe(true);
      expect(footer!.querySelector("[data-discount-bill]")).toBeNull();
      await openTableMenu(el);
      const discount = q(el, "[data-table-menu] [data-discount-bill]")!;
      expect(discount).not.toBeNull();
      expect(discount.checkVisibility()).toBe(true);
      expect(el.shadowRoot!.querySelectorAll("[data-pay-sheet]")).toHaveLength(1);
      expect(q(el, "[data-order-amount]")).toBeNull();
    },
  );

  it("keeps the saved bill amount in Discount while the panel includes fresh unsent food", async () => {
    const draft = new DraftStore();
    draft.appendLines([{ product: beer, quantity: "2" }]);
    const { el } = await mountFooter({ draftStore: draft });
    await resized(el);
    expect(q(el, "[data-bill-actions]")).not.toBeNull();
    expect(q(el, "[data-pay-sheet] .foot-amount")!.textContent!.trim()).toBe("€16.00");
    const events = capture(el, "adjust");
    await openTableMenu(el);
    await userEvent.click(q(el, "[data-table-menu] [data-discount-bill]")!);
    expect(events.map((event) => event.detail)).toEqual([
      {
        kind: "discount",
        target: {
          lineId: null,
          name: "4 · Bill 1",
          quantity: null,
          total: "10.00",
          unitTotal: null,
        },
        refocus: expect.any(Function),
      },
    ]);
    expect(events[0]!.bubbles && events[0]!.composed).toBe(true);
  });

  it("offers no payment when this device cannot settle, while retaining Discount and the amount to pay", async () => {
    const { el } = await mountFooter({ canSettle: false });
    await resized(el);
    expect(q(el, "[data-bill-actions]")).not.toBeNull();
    expect(q(el, "till-tender-pay, .pay, [data-open-bill-pay]")).toBeNull();
    await openTableMenu(el);
    expect(q(el, "[data-table-menu] [data-discount-bill]")!.checkVisibility()).toBe(true);
    expect(q(el, "[data-pay-sheet]")).toBeNull();
    const amount = q(el, "[data-order-amount]")!;
    expect(amount.textContent!.trim()).toBe("€10.00");
    expect(amount.checkVisibility()).toBe(true);
    expect(amount.closest(".total-row")!.textContent).toContain(t("bill_pay.quiet_amount"));
  });

  it("shows what a part-paid bill still owes, not its total, when this device cannot settle", async () => {
    const { el } = await mountFooter({
      canSettle: false,
      bills: [{ ...footerBill, total: "20.00", hasPayments: true, outstanding: "8.00" }],
    });
    await resized(el);
    expect(q(el, "[data-pay-sheet]")).toBeNull();
    expect(q(el, "[data-order-amount]")!.textContent!.trim()).toBe("€8.00");
  });

  it("leaves out the zero amount on an empty bill when this device cannot settle", async () => {
    const { el } = await mountFooter({
      canSettle: false,
      revision: 7,
      bills: [{ ...footerBill, total: "0.00", outstanding: "0.00" }],
      lines: [],
    });
    await resized(el);
    expect(q(el, "[data-order-amount]")).toBeNull();
  });

  it("keeps the zero amount on a bill with dishes when this device cannot settle", async () => {
    const { el } = await mountFooter({
      canSettle: false,
      revision: 7,
      bills: [{ ...footerBill, total: "0.00", outstanding: "0.00" }],
    });
    await resized(el);
    expect(q(el, "[data-order-amount]")?.textContent?.trim()).toBe("€0.00");
  });

  it("adds the bill's unsent dishes to the amount to pay when this device cannot settle", async () => {
    const draft = new DraftStore();
    draft.appendLines([{ product: beer, quantity: "2" }]);
    const { el } = await mountFooter({ canSettle: false, draftStore: draft });
    await resized(el);
    expect(q(el, "[data-pay-sheet]")).toBeNull();
    expect(q(el, "[data-order-amount]")!.textContent!.trim()).toBe("€16.00");
  });

  it("shows one amount including unsent dishes when this device cannot settle", async () => {
    const draft = new DraftStore();
    draft.appendLines([{ product: beer, quantity: "2" }]);
    const { el } = await mountFooter({
      canSettle: false,
      draftStore: draft,
      bills: [{ ...footerBill, hasPayments: true, outstanding: "8.00" }],
      billBalance: footerBalance,
    });
    await resized(el);
    expect(q(el, "[data-bill-totals] [data-last] dd")!.textContent).toBe("€14.00");
    expect(q(el, "[data-order-amount]")).toBeNull();
  });

  it.each(["settled", "abandoned"] as const)(
    "offers no new payment or Discount on a %s bill",
    async (status) => {
      const { el } = await mountFooter({
        bills: [
          {
            ...footerBill,
            billNumber: status === "abandoned" ? null : 1,
            status,
            outstanding: "0.00",
          },
        ],
      });
      expect(q(el, "[data-bill-actions]")).not.toBeNull();
      expect(q(el, "till-tender-pay, .pay, [data-discount-bill], [data-open-bill-pay]")).toBeNull();
    },
  );

  it("keeps one Pay entry when a step of the table menu opens and closes", async () => {
    const { el } = await mountFooter();
    await resized(el);
    const pay = q(el, "[data-pay-sheet]")!;
    for (const open of [true, false]) {
      if (open) {
        await openPartyMenu(el);
        await userEvent.click(q(el, '[data-party-menu] [data-action="move"]')!);
      } else {
        const panel = q(el, "[data-action-panel]")!;
        const closed = new Promise<void>((resolve) =>
          panel.addEventListener("wt-close", () => resolve(), { once: true }),
        );
        await userEvent.click(
          panelBackButton(panel.querySelector<HTMLElement>("[data-action-back]")!),
        );
        await closed;
      }
      await el.updateComplete;
      expect(q(el, "[data-action-panel]") !== null).toBe(open);
      expect(el.shadowRoot!.querySelectorAll("[data-pay-sheet]")).toHaveLength(1);
      expect(q(el, "[data-pay-sheet]")).toBe(pay);
      expect(
        q(el, "[data-action-panel] [data-discount-bill], [data-action-panel] .pay"),
      ).toBeNull();
    }
  });

  it("offers the existing partial-payment path below the total, with the received and remaining amounts", async () => {
    const { el } = await mountFooter({
      bills: [{ ...footerBill, hasPayments: true, outstanding: "8.00" }],
      billBalance: footerBalance,
      fullInvoices: true,
    });
    await resized(el);
    expect(q(el, "[data-bill-actions]")).not.toBeNull();
    expect(q(el, "till-tender-pay")).toBeNull();
    expect(q(el, "[data-bill-totals]")!.checkVisibility()).toBe(true);
    expect(q(el, "[data-bill-totals] [data-last] dd")!.textContent).toBe("€8.00");
    expect(q(el, "[data-bill-received]")!.textContent).toContain("€2.00");
    const payments = capture(el, "bill-pay");
    const invoices = capture(el, "choose-bill-invoice");
    await userEvent.click(q(el, "[data-pay-sheet]")!);
    expect(payments.map((event) => event.detail)).toEqual([
      {
        way: "whole",
        lines: [
          {
            lineNo: 1,
            lineId: "stored-dish",
            name: "Recorded dish",
            description: ["Recorded extra"],
            quantity: "2",
            total: "8.00",
            unitTotal: null,
          },
          {
            lineNo: 3,
            lineId: "stored-served",
            name: "Recorded served dish",
            quantity: "1",
            total: "2.00",
            unitTotal: null,
          },
        ],
      },
    ]);
    await chooseInvoiceFromTableMenu(el);
    expect(invoices.map((event) => event.detail)).toEqual([
      { workingOrderId: "wo-4", revision: 7 },
    ]);
  });

  it("keeps a retained payment confirmation available when the latest bill is fully paid", async () => {
    const confirmation = {
      tender: { method: "cash" as const, amount: "12.00" },
      outstanding: "10.00",
    };
    const { el } = await mountFooter({
      bills: [{ ...footerBill, status: "settled", outstanding: "0.00" }],
      paymentConfirmation: confirmation,
    });
    expect(q(el, "[data-bill-actions]")).not.toBeNull();
    const tender = el.shadowRoot!.querySelector<TillTenderPay>("till-tender-pay")!;
    expect(tender.confirmation).toBe(confirmation);
    expect(q(el, "[data-open-bill-pay]")).toBeNull();
  });

  it("uses the selected bill's settlement state after switching bills", async () => {
    const { el } = await mountFooter({
      bills: [
        footerBill,
        {
          ...footerBill,
          workingOrderId: "paid",
          billNumber: 2,
          status: "settled",
          outstanding: "0.00",
        },
      ],
    });
    expect(q(el, "[data-bill-actions]")).not.toBeNull();
    expect(q(el, "[data-pay-sheet]")).not.toBeNull();
    el.orderId = "paid";
    await el.updateComplete;
    expect(q(el, "till-tender-pay, [data-discount-bill]")).toBeNull();
    el.orderId = "wo-4";
    await el.updateComplete;
    expect(q(el, "[data-pay-sheet]")).not.toBeNull();
    await openTableMenu(el);
    expect(
      q(el, "[data-table-menu] [data-discount-bill] wt-menu-row")!.getAttribute("label"),
    ).toContain(t("table.discount_bill"));
  });
});

describe("A803 no tab panel", () => {
  const twoBills = {
    party: { ...footerParty, outstanding: "38.50", billCount: 2 },
    bills: [
      footerBill,
      {
        ...footerBill,
        workingOrderId: "wo-5",
        billNumber: 2,
        total: "28.50",
        outstanding: "28.50",
      },
    ],
  };

  it.each([
    [1280, 1100],
    [1024, 768],
    [390, 844],
  ])("draws no Tab button or drawer at %ix%i", async (width, height) => {
    await page.viewport(width, height);
    const { el } = await mountFooter(twoBills);
    await resized(el);
    const head = [
      ...el.shadowRoot!.querySelectorAll<HTMLElement>(
        "[data-order-top-bar] > [data-bill-switcher], [data-order-top-bar] > [data-table-menu], .order-lead > *",
      ),
    ];
    const bar = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-top-bar"]>(
      "wt-top-bar[data-order-top-bar]",
    )!;
    el.returnRoom = { id: "z1", name: "Dining room" };
    await el.updateComplete;
    expect(bar.backLabel).toBe("Back to Dining room");
    const arrow = bar.shadowRoot!.querySelector("wt-button")!;
    expect(arrow.getBoundingClientRect().width).toBeGreaterThanOrEqual(44);
    expect(arrow.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    expect(q(el, "[data-draft-pane] [data-order-top-bar]")).toBeNull();
    expect(
      head.map((node) =>
        node.hasAttribute("data-bill-switcher")
          ? "switcher"
          : node.hasAttribute("data-table-menu")
            ? "menu"
            : node.localName,
      ),
    ).toEqual(["switcher", "menu"]);
    expect(head.map((node) => node.textContent!.replace(/\s+/g, " ").trim())).not.toContain("Tab");
    expect(q(el, ".drawer-handle, .badge, [data-drawer]")).toBeNull();
  });

  it("disables the room arrow during payment and Send", async () => {
    const { el } = await mountFooter(twoBills);
    const arrow = () =>
      el
        .shadowRoot!.querySelector("wt-top-bar[data-order-top-bar]")!
        .shadowRoot!.querySelector("wt-button")!;
    expect(arrow().disabled).toBe(false);
    el.sendingTender = "pay";
    await el.updateComplete;
    expect(arrow().disabled).toBe(true);
    el.sendingTender = null;
    el.sendPending = true;
    await el.updateComplete;
    expect(arrow().disabled).toBe(true);
  });

  it("keeps the table balance with the order footer above Pay", async () => {
    const { el } = await mountFooter(twoBills);
    await resized(el);
    const total = q(el, "[data-pay-sheet] .foot-amount")!;
    const still = q(el, "[data-party-outstanding]")!;
    expect(total.textContent!.trim()).toBe("€10.00");
    expect(still.checkVisibility()).toBe(true);
    expect(still.textContent!.trim()).toBe("€38.50");
    expect(q(el, "[data-party-outstanding-row]")!.textContent).toContain(t("table.still_to_pay"));
    const dock = q(el, "[data-order-dock]")!;
    expect(dock.contains(still)).toBe(true);
    expect(still.compareDocumentPosition(total) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(getComputedStyle(still).fontSize).toBe(getComputedStyle(dock).fontSize);
  });

  it("uses the same Spanish wording for the bill and table amounts still to pay", async () => {
    setLocale("es");
    const { el } = await mountFooter({
      ...twoBills,
      bills: [{ ...footerBill, hasPayments: true, outstanding: "8.00" }, twoBills.bills[1]!],
      billBalance: footerBalance,
    });
    await resized(el);
    const bill = q(el, "[data-bill-totals] [data-last] dt")!.textContent!.trim();
    const table = q(el, "[data-party-outstanding-row] .label")!.textContent!.trim();
    expect(bill).toBe(t("bill_pay.outstanding"));
    expect(table.startsWith(`${bill} `)).toBe(true);
  });

  // After a failed lines read, the bills read is all the till has of this bill's total.
  it.each([
    ["presented", { status: "placed", outstanding: "7.80" }, "€7.80"],
    ["paid", { status: "settled", outstanding: "0.00" }, null],
  ] as const)(
    "shows a %s bill's own amount on Pay, read with no lines, and no table still-to-pay for one bill",
    async (_, state, pay) => {
      const { el } = await mountFooter({
        party: { ...footerParty, outstanding: "7.80" },
        bills: [{ ...footerBill, ...state, total: "7.80" }],
        lines: [],
      });
      await resized(el);
      expect(q(el, "[data-pay-sheet] .foot-amount")?.textContent?.trim() ?? null).toBe(pay);
      expect(q(el, "[data-party-outstanding]")).toBeNull();
    },
  );

  it("shows no table still-to-pay for an order that belongs to no party", async () => {
    const { el } = await mountFooter({ party: null, bills: [] });
    await resized(el);
    expect(q(el, "[data-pay-sheet] .foot-amount")).not.toBeNull();
    expect(q(el, "[data-party-outstanding]")).toBeNull();
  });

  it.each([
    [1024, 768],
    [390, 844],
  ])(
    "shows Finish table's refusal above the foot at %ix%i, where the ⋮'s Finish table was tapped",
    async (width, height) => {
      await page.viewport(width, height);
      const { el } = await mountFooter(twoBills);
      await resized(el);
      el.addEventListener("finish-table", () => {
        el.finishRefused = true;
      });
      const payments = capture(el, "take-payment");
      await openPartyMenu(el);
      await userEvent.click(q(el, "[data-party-menu] [data-finish-table]")!);
      await el.updateComplete;

      const refusal = q(el, "[data-finish-refusal]")!;
      expect(refusal).not.toBeNull();
      expect(refusal.checkVisibility()).toBe(true);
      expect(refusal.querySelector(".form-message")?.getAttribute("role")).toBe("alert");
      expect(refusal.textContent).toContain(codeMessage("party.bill_outstanding"));
      await expect
        .poll(() => {
          const box = refusal.getBoundingClientRect();
          return box.top >= 0 && box.bottom <= innerHeight;
        })
        .toBe(true);
      const dock = q(el, "[data-order-dock]")!;
      expect(dock.contains(refusal)).toBe(true);
      expect(refusal.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        dock.querySelector("wt-foot-button-bar")!.getBoundingClientRect().top,
      );
      expect(
        refusal.compareDocumentPosition(q(el, "[data-order-summary]")!) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      const take = q(el, "[data-finish-refusal] [data-take-payment]")!;
      const line = refusal.querySelector(".form-message")!;
      expect(getComputedStyle(refusal).borderTopWidth).toBe("1px");
      expect(
        line.getBoundingClientRect().top - refusal.getBoundingClientRect().top - refusal.clientTop,
      ).toBe(16);
      expect(take.getBoundingClientRect().top - line.getBoundingClientRect().bottom).toBe(8);
      expect(take.getAttribute("size")).toBe("md");
      expect(refusal.querySelector(".finish-refusal-actions span")).toBeNull();
      expect(take.checkVisibility()).toBe(true);
      const departures = capture(el, "close-without-paying");
      await openTableMenu(el);
      const record = q(el, '[data-table-menu] [data-action="close-without-paying"]')!;
      expect(record.checkVisibility()).toBe(true);
      await userEvent.click(record);
      expect(departures.map((event) => event.detail)).toEqual([
        { workingOrderId: footerBill.workingOrderId },
      ]);
      await userEvent.click(take);
      expect(payments.map((event) => event.detail)).toEqual([{ workingOrderId: "wo-5" }]);
    },
  );

  it("shows Move guests' table picker in the side column, and Back closes it", async () => {
    const { el } = await mountFooter(twoBills);
    await resized(el);
    expect(q(el, "[data-action-panel]")).toBeNull();
    await openPartyMenu(el);
    await userEvent.click(q(el, '[data-party-menu] [data-action="move"]')!);
    await el.updateComplete;
    const panel = q(el, "[data-action-panel]")!;
    expect(panel.parentElement!.classList.contains("layout")).toBe(true);
    expect(panel.querySelector("[data-target-picker]")!.checkVisibility()).toBe(true);
    const closed = new Promise<void>((resolve) =>
      panel.addEventListener("wt-close", () => resolve(), { once: true }),
    );
    await userEvent.click(panelBackButton(panel.querySelector<HTMLElement>("[data-action-back]")!));
    await closed;
    await el.updateComplete;
    expect(q(el, "[data-action-panel]")).toBeNull();
  });
});

describe("A803 pay scope", () => {
  const twoBills = {
    party: { ...footerParty, outstanding: "38.50", billCount: 2 },
    bills: [
      footerBill,
      {
        ...footerBill,
        workingOrderId: "wo-5",
        billNumber: 2,
        total: "28.50",
        outstanding: "28.50",
      },
    ],
    fullInvoices: true,
  };
  const partPaid = {
    ...twoBills,
    bills: [{ ...footerBill, hasPayments: true, outstanding: "8.00" }, twoBills.bills[1]!],
    billBalance: footerBalance,
  };
  const unsentDraft = (billId: string) => ({
    billId,
    billNumber: billId === "wo-4" ? 1 : 2,
    ownerId: "p-ana",
    ownerName: "Ana",
    lineCount: 1,
    savedAt: "2026-10-31T10:00:00.000Z",
  });
  const withUnsent = () => {
    const draft = new DraftStore();
    draft.appendLines([{ product: beer, quantity: "1" }]);
    return draft;
  };

  /** What the pay section and the foot's Pay draw, in screen order, outside the ⋮; the pay card's own buttons by class. */
  async function footParts(el: TillTableOrderScreen): Promise<string[]> {
    const tender = el.shadowRoot!.querySelector<TillTenderPay>("till-tender-pay");
    await tender?.updateComplete;
    const nodes = el.shadowRoot!.querySelectorAll<HTMLElement>(
      "[data-party-outstanding-row], [data-bill-payments] > .amount, [data-bill-totals] [data-last], [data-bill-actions] till-tender-pay, [data-bill-actions] wt-button, [data-order-foot-bar] [data-pay-sheet]",
    );
    return [...nodes].flatMap((node) => {
      if (node.matches("[data-order-foot-bar] *")) return ["foot pay"];
      if (node.matches("[data-party-outstanding-row]")) return ["table still to pay"];
      if (node.matches(".amount, [data-last]")) return ["bill still to pay"];
      if (node.localName === "till-tender-pay")
        return [...node.shadowRoot!.querySelectorAll<HTMLElement>("wt-button")].map(
          (button) =>
            `tender ${button.className || button.getAttributeNames().find((name) => name.startsWith("data-"))}`,
        );
      if (node.closest("till-tender-pay")) return [];
      const hook = node.getAttributeNames().find((name) => name.startsWith("data-"))!;
      const value = node.getAttribute(hook);
      return [value ? `${hook}=${value}` : hook];
    });
  }

  it("draws, for an open owing bill, what the table still owes before Pay", async () => {
    const { el } = await mountFooter(twoBills);
    await resized(el);
    expect(await footParts(el)).toEqual(["table still to pay", "foot pay"]);
    expect(q(el, "[data-discount-bill]:not([data-table-menu] *)")).toBeNull();
  });

  it("draws the part-paid bill's balance in the order and the table balance above Pay", async () => {
    const { el } = await mountFooter(partPaid);
    await resized(el);
    expect(await footParts(el)).toEqual(["bill still to pay", "table still to pay", "foot pay"]);
    const [whole, , remaining] = el.shadowRoot!.querySelectorAll("[data-bill-totals] dd");
    expect(remaining?.textContent?.trim()).toBe("€8.00");
    expect(getComputedStyle(whole!).fontSize).toBe("14px");
    expect(getComputedStyle(remaining!).fontSize).toBe("22px");
  });

  it.each([
    [390, 8],
    [720, 24],
    [1280, 0],
  ])(
    "at %i px with a %i px page inset, the bill and table amounts line up 20 px in",
    async (width, inset) => {
      await page.viewport(width, 844);
      const { el, host } = await mountFooter(partPaid);
      host.style.width = `${width}px`;
      host.style.boxSizing = "border-box";
      host.style.paddingInline = `${inset}px`;
      host.style.setProperty("--wt-screen-edge", `${inset}px`);
      await resized(el);
      await showView(el, "order", { ifShown: true });
      const dock = q(el, "[data-order-dock]")!;
      const bounds = dock.getBoundingClientRect();
      const contentLeft = bounds.left + parseFloat(getComputedStyle(dock).borderInlineStartWidth);
      for (const [label, amount] of [
        ["[data-bill-totals] dt", "[data-bill-totals] dd"],
        ["[data-party-outstanding-row] .label", "[data-party-outstanding]"],
      ] as const) {
        expect(q(el, label)!.getBoundingClientRect().left - contentLeft).toBeCloseTo(20, 0);
        expect(bounds.right - q(el, amount)!.getBoundingClientRect().right).toBeCloseTo(20, 0);
      }
    },
  );

  it("draws, on a handheld, what the table still owes and one Pay", async () => {
    const { el } = await mountFooter({ ...twoBills, handheld: true });
    await resized(el);
    expect(await footParts(el)).toEqual(["table still to pay", "foot pay"]);
  });

  it("offers one Full invoice in the bill menu, and none for a presented bill with an invoice number", async () => {
    const { el } = await mountFooter(twoBills);
    await resized(el);
    expect(
      el.shadowRoot!.querySelectorAll("[data-table-menu] [data-choose-bill-invoice]"),
    ).toHaveLength(1);
    expect(q(el, "till-tender-pay")).toBeNull();

    el.bills = [{ ...footerBill, status: "placed", invoiceNumber: "F-0001" }, twoBills.bills[1]!];
    await el.updateComplete;
    expect(q(el, "[data-choose-bill-invoice]")).toBeNull();
    expect(q(el, "[data-pay-sheet]")).not.toBeNull();
  });

  it("keeps Pay for a printed bill not yet paid, whose ⋮ offers Print the receipt and not Print the bill", async () => {
    const printed = {
      ...footerBill,
      status: "placed" as const,
      invoiceNumber: "F-0001",
      receiptAvailable: true,
    };
    const { el } = await mountFooter({ ...twoBills, bills: [printed, twoBills.bills[1]!] });
    await resized(el);

    expect(q(el, "[data-pay-sheet]")).not.toBeNull();
    expect(q(el, "[data-table-menu] [data-bill-receipt]")).not.toBeNull();
    expect(q(el, '[data-table-menu] [data-action="print-bill"]')).toBeNull();
    expect(q(el, "[data-bill-receipt]:not([data-table-menu] *)")).toBeNull();
  });

  it("offers Print the bill in the ⋮ of an open owing bill, never in its foot", async () => {
    const { el } = await mountFooter(twoBills);
    await resized(el);

    expect(q(el, '[data-table-menu] [data-action="print-bill"]')).not.toBeNull();
    expect(q(el, '[data-action="print-bill"]:not([data-table-menu] *)')).toBeNull();
  });

  describe("quiet Pay while this bill has unsent dishes", () => {
    const sentence = "This bill cannot be paid while it has unsent dishes.";
    const othersDraft = (lines = withUnsent().lines) => ({
      id: "d-ana",
      revision: 1,
      ownerName: "Ana",
      takenFromYou: false,
      lines,
    });

    beforeEach(async () => {
      await page.viewport(1024, 768);
    });

    /** The foot, which a narrow screen with a New order shows on its Order view. */
    async function showFoot(el: TillTableOrderScreen): Promise<void> {
      await resized(el);
      await showView(el, "order", { ifShown: true });
    }

    const frame = () => new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));

    /** Gives the screen the window's height, as the till's shell gives it the height of its body. */
    async function asTillBody(el: TillTableOrderScreen): Promise<void> {
      Object.assign(el.parentElement!.style, { position: "fixed", inset: "0" });
      await resized(el);
    }

    /** With the screen laid out as the page, each control stays where it was while the line shows
     * and after a press ends it. */
    async function expectQuiet(
      el: TillTableOrderScreen,
      controls: () => HTMLElement[],
      text = sentence,
    ): Promise<void> {
      await asTillBody(el);
      const started = ["pay-tab", "bill-pay", "pay-presented", "confirm-payment"].map((name) =>
        capture(el, name),
      );
      const shown = controls();
      expect(shown.length).toBeGreaterThan(0);
      for (const [index, control] of shown.entries()) {
        expect(control.getAttribute("variant")).toBe("secondary");
        expect(control.hasAttribute("unavailable")).toBe(true);
        expect(control.hasAttribute("disabled")).toBe(false);
        expect((control as HTMLElement & { disabled?: boolean }).disabled ?? false).toBe(false);
        // Tapped at the window's bottom edge, as after scrolling down a long bill.
        controls()[index]!.scrollIntoView({ block: "end" });
        await frame();
        const at = () => JSON.stringify(controls()[index]!.getBoundingClientRect());
        const before = at();
        pastEarlyPress();
        await userEvent.click(controls()[index]!);
        await el.updateComplete;
        await frame();
        const alert = (await payUnsent())!;
        expect(alert.getAttribute("role")).toBe("alert");
        await expect.poll(() => alert.firstElementChild!.checkVisibility()).toBe(true);
        const box = alert.getBoundingClientRect();
        expect(box.top).toBeGreaterThanOrEqual(0);
        expect(Math.floor(box.bottom)).toBeLessThanOrEqual(innerHeight);
        expect(alert.textContent!.trim()).toBe(text);
        expect(at()).toBe(before);
        await pressOrder(el);
        await expect.poll(() => payUnsent()).toBeNull();
        expect(at()).toBe(before);
        const tender = el.shadowRoot!.querySelector<TillTenderPay>("till-tender-pay");
        await tender?.updateComplete;
        if (tender) expect(tender.shadowRoot!.querySelector(".pay-card")).not.toBeNull();
      }
      expect(started.flat()).toEqual([]);
      const tender = el.shadowRoot!.querySelector<TillTenderPay>("till-tender-pay");
      expect(tender?.shadowRoot!.querySelector(".tendered") ?? null).toBeNull();
    }

    async function payButtons(el: TillTableOrderScreen): Promise<() => HTMLElement[]> {
      return () => [q(el, "[data-pay-sheet]")!];
    }

    it.each([
      [1024, 768],
      [390, 844],
    ])(
      "keeps Pay quiet but tappable for a dish in this bill's New order (%i×%i)",
      async (width, height) => {
        await page.viewport(width, height);
        const { el } = await mountFooter({ ...twoBills, draftStore: withUnsent() });
        await showFoot(el);
        expect(await payUnsent()).toBeNull();
        await expectQuiet(el, await payButtons(el));
        expect(el.shadowRoot!.querySelectorAll("[data-pay-sheet]")).toHaveLength(1);
      },
    );

    it("keeps Cash and Card quiet but tappable on a wide till's new bill with nothing sent yet", async () => {
      await page.viewport(1280, 800);
      const { el } = await mountFooter({
        party: { ...footerParty, outstanding: "0.00" },
        bills: [{ ...footerBill, total: "0.00", outstanding: "0.00" }],
        lines: [],
        draftStore: withUnsent(),
      });
      await resized(el);
      const tender = el.shadowRoot!.querySelector<TillTenderPay>("till-tender-pay")!;
      await tender.updateComplete;
      expect(tender.store.lineCount).toBe(0);
      await expectQuiet(el, () =>
        [".pay", ".pay-card"].map((selector) =>
          tender.shadowRoot!.querySelector<HTMLElement>(selector)!,
        ),
      );
    });

    it("keeps Pay the rest quiet on a part-paid bill", async () => {
      const { el } = await mountFooter({ ...partPaid, draftStore: withUnsent() });
      await resized(el);
      await expectQuiet(el, () => [q(el, "[data-pay-sheet]")!]);
    });

    it("keeps Pay the rest quiet on a part-paid bill that the Pay sheet does not take", async () => {
      const { el } = await mountFooter({
        ...partPaid,
        lines: [],
        bills: [
          { ...footerBill, total: "0.00", hasPayments: true, outstanding: "8.00" },
          twoBills.bills[1]!,
        ],
        draftStore: withUnsent(),
      });
      await resized(el);
      const rest = () => q(el, "[data-pay-rest]");
      expect(rest()).not.toBeNull();
      await expectQuiet(el, () => [rest()!]);
    });

    it("A2037 shows the line in the dock, leaving the dock's bottom and Pay the rest where they were", async () => {
      const { el } = await mountFooter({
        ...partPaid,
        lines: [],
        bills: [
          { ...footerBill, total: "0.00", hasPayments: true, outstanding: "8.00" },
          twoBills.bills[1]!,
        ],
        draftStore: withUnsent(),
      });
      await asTillBody(el);
      const kept = () =>
        JSON.stringify([
          q(el, "[data-pay-rest]")!.getBoundingClientRect(),
          q(el, "[data-order-dock]")!.getBoundingClientRect().bottom,
        ]);
      const before = kept();
      await userEvent.click(q(el, "[data-pay-rest]")!);
      const alert = (await payUnsent())!;
      await expect.poll(() => alert.checkVisibility()).toBe(true);
      expect(kept()).toBe(before);
      await pressOrder(el);
      await expect.poll(() => payUnsent()).toBeNull();
      expect(kept()).toBe(before);
    });

    it("keeps a handheld's Pay quiet", async () => {
      await page.viewport(390, 844);
      const { el } = await mountFooter({ ...twoBills, handheld: true, draftStore: withUnsent() });
      await showFoot(el);
      await expectQuiet(el, () => [q(el, "[data-pay-sheet]")!]);
    });

    it("is quiet for another person's unsent dishes on this bill, and offers their Take over", async () => {
      const { el } = await mountFooter({
        ...twoBills,
        party: { ...twoBills.party, unsentDrafts: [unsentDraft("wo-4")] },
        otherDrafts: [othersDraft()],
      });
      await resized(el);
      await expectQuiet(el, await payButtons(el));
      expect(q(el, '[data-take-over="d-ana"]')!.checkVisibility()).toBe(true);
    });

    it("starts a payment from Pay when the unsent dishes are on Bill 2 only", async () => {
      const { el } = await mountFooter({
        ...twoBills,
        party: { ...twoBills.party, unsentDrafts: [unsentDraft("wo-5")] },
      });
      await resized(el);
      const pay = q(el, "[data-pay-sheet]")!;
      expect(pay.getAttribute("variant")).toBe("primary");
      const payments = capture(el, "bill-pay");
      await userEvent.click(pay);
      expect(payments).toHaveLength(1);
      expect(await payUnsent()).toBeNull();
    });

    it("lets a handheld's Pay reopen its unanswered whole payment of a presented bill, with no send-first sentence", async () => {
      const { el } = await mountFooter({
        ...twoBills,
        handheld: true,
        party: { ...twoBills.party, unsentDrafts: [unsentDraft("wo-4")] },
        otherDrafts: [othersDraft()],
        bills: [{ ...footerBill, status: "placed" }, twoBills.bills[1]!],
        paymentConfirmation: {
          tender: { method: "cash" as const, amount: "12.00" },
          outstanding: "10.00",
        },
      });
      await resized(el);
      const presented = capture(el, "pay-presented");
      const pay = q(el, "[data-pay-sheet]")!;
      expect(pay.getAttribute("variant")).toBe("secondary");
      await userEvent.click(pay);
      expect(presented.map((event) => event.detail)).toEqual([{ workingOrderId: "wo-4" }]);
      expect(await payUnsent()).toBeNull();
    });

    it("lets the pay ways reopen a bill payment held on this bill, while Cash and Card stay quiet", async () => {
      const { el } = await mountFooter({
        ...twoBills,
        draftStore: withUnsent(),
        billPaymentHeld: true,
      });
      await resized(el);
      const payments = capture(el, "bill-pay");
      await userEvent.click(q(el, "[data-pay-sheet]")!);
      expect(q(el, "[data-pay-sheet]")!.getAttribute("variant")).toBe("secondary");
      expect(q(el, "[data-pay-sheet]")!.hasAttribute("unavailable")).toBe(false);
      expect(await payUnsent()).toBeNull();
      expect(payments.map((event) => event.detail.way)).toEqual(["whole"]);
    });

    it("lets Pay the rest reopen a bill payment held on a part-paid bill", async () => {
      const { el } = await mountFooter({
        ...partPaid,
        draftStore: withUnsent(),
        billPaymentHeld: true,
      });
      await resized(el);
      const payments = capture(el, "bill-pay");
      const rest = q(el, "[data-pay-sheet]")!;
      expect(rest.getAttribute("variant")).toBe("secondary");
      await userEvent.click(rest);
      await el.updateComplete;
      expect(payments.map((event) => [event.detail.way, event.detail.amount])).toEqual([
        ["whole", undefined],
      ]);
      expect(await payUnsent()).toBeNull();
    });

    it.each([
      ["an open", "open", "bill-pay"],
      ["a presented", "placed", "pay-presented"],
    ] as const)(
      "lets a handheld's Pay on %s bill reopen a bill payment held on it",
      async (_bill, status, event) => {
        await page.viewport(390, 844);
        const { el } = await mountFooter({
          ...twoBills,
          handheld: true,
          bills: [{ ...footerBill, status }, twoBills.bills[1]!],
          draftStore: withUnsent(),
          billPaymentHeld: true,
        });
        await showFoot(el);
        const sent = capture(el, event);
        const pay = q(el, "[data-pay-sheet]")!;
        expect(pay.getAttribute("variant")).toBe("secondary");
        await userEvent.click(pay);
        await el.updateComplete;
        expect(sent).toHaveLength(1);
        expect(await payUnsent()).toBeNull();
      },
    );

    it("draws no Pay that starts a bill payment on a handheld's open bill while a whole payment of it has no answer", async () => {
      await page.viewport(390, 844);
      const { el } = await mountFooter({
        ...twoBills,
        handheld: true,
        draftStore: withUnsent(),
        paymentConfirmation: {
          tender: { method: "cash" as const, amount: "12.00" },
          outstanding: "10.00",
        },
      });
      await showFoot(el);
      expect(q(el, "[data-pay-sheet]")).toBeNull();
      expect(q(el, "[data-open-bill-pay]")).toBeNull();
      expect(q(el, "[data-pay-rest]")).toBeNull();
      const tender = el.shadowRoot!.querySelector<TillTenderPay>("till-tender-pay")!;
      await tender.updateComplete;
      expect(tender.shadowRoot!.querySelector(".pay")).toBeNull();
      expect(tender.shadowRoot!.querySelector(".pay-card")).toBeNull();
      expect(tender.shadowRoot!.querySelector(".confirm")).not.toBeNull();
    });

    async function expectPayable(el: TillTableOrderScreen): Promise<void> {
      const pay = q(el, "[data-pay-sheet]")!;
      expect(pay.getAttribute("variant")).toBe("primary");
      const payments = capture(el, "bill-pay");
      await userEvent.click(pay);
      await el.updateComplete;
      expect(payments).toHaveLength(1);
      expect(await payUnsent()).toBeNull();
    }

    it("starts a payment from Pay for an unsent-draft entry of this bill when no draft of it with dishes is on the screen", async () => {
      const { el } = await mountFooter({
        ...twoBills,
        party: { ...twoBills.party, unsentDrafts: [unsentDraft("wo-4")] },
        otherDrafts: [othersDraft([])],
      });
      await resized(el);
      await expectPayable(el);
    });

    it("clears the sentence, and Pay starts a payment, when the other person's draft is read again without dishes", async () => {
      const { el } = await mountFooter({ ...twoBills, otherDrafts: [othersDraft()] });
      await resized(el);
      await userEvent.click((await payButtons(el))()[0]!);
      await el.updateComplete;
      expect(await payUnsent()).not.toBeNull();
      el.otherDrafts = [];
      await el.updateComplete;
      expect(await payUnsent()).toBeNull();
      pastEarlyPress();
      await expectPayable(el);
    });

    it("starts a payment from Pay while the bill's draft could not be read, as no unsent dish is on the screen to act on", async () => {
      const { el } = await mountFooter({
        ...twoBills,
        draftStore: null,
        party: { ...twoBills.party, unsentDrafts: [unsentDraft("wo-4")] },
        otherDrafts: [othersDraft()],
      });
      await resized(el);
      expect(q(el, "[data-take-over]")).toBeNull();
      await expectPayable(el);
    });

    it("says it in Spanish", async () => {
      setLocale("es");
      try {
        const { el } = await mountFooter({ ...twoBills, draftStore: withUnsent() });
        await resized(el);
        await expectQuiet(
          el,
          await payButtons(el),
          "Esta cuenta no se puede cobrar mientras tenga platos sin enviar.",
        );
      } finally {
        setLocale("en");
      }
    });

    it("clears the sentence when another bill is shown, and when this bill's dishes are sent", async () => {
      const draft = withUnsent();
      const { el } = await mountFooter({ ...twoBills, draftStore: draft });
      await resized(el);
      await userEvent.click((await payButtons(el))()[0]!);
      await el.updateComplete;
      expect(await payUnsent()).not.toBeNull();
      el.orderId = "wo-5";
      await el.updateComplete;
      expect(await payUnsent()).toBeNull();
      el.orderId = "wo-4";
      await el.updateComplete;
      expect(await payUnsent()).toBeNull();

      await userEvent.click((await payButtons(el))()[0]!);
      await el.updateComplete;
      expect(await payUnsent()).not.toBeNull();
      draft.clear();
      await el.updateComplete;
      expect(await payUnsent()).toBeNull();
      expect(q(el, "[data-pay-sheet]")!.getAttribute("variant")).toBe("primary");
    });
  });
});
