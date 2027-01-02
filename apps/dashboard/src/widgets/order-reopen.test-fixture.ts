import { LiveData, type DashboardPermissionContinuation } from "@waitron/dashboard-kit";
import { expect, vi } from "vitest";
import type { DashboardApi } from "../api/client.js";
import { dashboardQuery } from "../api/live-queries.js";
import { setLocale } from "../i18n/t.js";
import "./order-detail-dialog.js";
import type { OrderDetailDialog } from "./order-detail-dialog.js";
import { paidOrder } from "./order-detail-dialog.test-fixture.js";
import { mountWidget } from "./test-helpers.js";

export const OWES = { overpaid: "0.00", outstanding: "2.00", refundDestinations: undefined };

interface Answer {
  resolve(): void;
  reject(error: unknown): void;
}

/** A box holding one bill, and the window open on it. `open` starts it reopened. */
export async function shown(
  money: object = OWES,
  { open = false, may = ["payment.take", "sale.rectify"] as string[] } = {},
) {
  setLocale("en");
  const box = { open, revision: open ? 8 : 7, money };
  const reads = { order: 0, money: 0, list: 0 };
  const answers: Answer[] = [];
  const sent: [string, string, unknown][] = [];
  const send = (change: string) => (id: string, body: unknown) => {
    sent.push([change, id, body]);
    return new Promise<void>((resolve, reject) => {
      answers.push({
        resolve: () => {
          if (change === "reopen" || change === "close") box.open = change === "reopen";
          box.revision += 1;
          resolve();
        },
        reject,
      });
    });
  };
  const api = {
    liveData: new LiveData(),
    getOrder: async (id: string) => {
      reads.order += 1;
      const { detail } = paidOrder();
      const status = box.open && id === "bill-1" ? "open" : "paid";
      return { ...detail, row: { ...detail.row, id, status, saleId: "sale-1" } };
    },
    getOrderMoney: async (id: string) => {
      reads.money += 1;
      return {
        ...paidOrder().balance,
        revision: box.revision,
        mayReopen: !box.open || id !== "bill-1",
        ...box.money,
      };
    },
    listOrdersPage: async () => {
      reads.list += 1;
      return {};
    },
    reopenOrder: send("reopen"),
    closeReopenedOrder: send("close"),
    payOrderInCash: send("cash"),
    payOrderFromTip: send("tip"),
  } as unknown as DashboardApi;
  api.liveData.observe(dashboardQuery(api, "listOrdersPage", [{} as never]), () => {});
  let permissions = may;
  let handedOver: unknown;
  const signIn = vi.fn(async (asked: { permission: string; handOver: { value: unknown } }) => {
    permissions = [...permissions, asked.permission];
    handedOver = asked.handOver.value;
    return "signed-in";
  });
  const permissionContinuation = {
    snapshot: () => ({ permissions }),
    signIn,
    takeHandOver: () => {
      const value = handedOver;
      handedOver = undefined;
      return value;
    },
  } as unknown as DashboardPermissionContinuation;
  const mount = async () => {
    const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
      api,
      orderId: "bill-1",
      permissionContinuation,
    });
    await expect.poll(() => el.shadowRoot!.querySelector(".payments")).not.toBeNull();
    return el;
  };
  const el = await mount();
  const root = el.shadowRoot!;
  const button = (words: string) =>
    [...root.querySelectorAll("wt-button")].find((b) => b.textContent!.trim() === words);
  return {
    el,
    root,
    box,
    reads,
    sent,
    answers,
    signIn,
    mount,
    button,
    /** The words of the buttons under the payments, in order. */
    buttons: () =>
      [...root.querySelectorAll(".payments > wt-button")].map((b) => b.textContent!.trim()),
    line: () => root.querySelector("wt-form-actions")!.error,
    press: async (words: string) => {
      button(words)!.click();
      await el.updateComplete;
    },
  };
}

export const answered = (answers: Answer[], count = 1) =>
  expect.poll(() => answers.length, { message: "requests sent" }).toBe(count);
