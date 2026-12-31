import { expect, it } from "vitest";
import type { TillApi } from "../api/client.js";
import { checkBill } from "../../test/party-app-fixture.js";
import { settled } from "../../test/find-bill-fixtures.js";
import { readBalances } from "./finish-paid-bills.js";

it("closes a bill holding only a tip as empty only when its dishes were read as they stand", async () => {
  const tabs: Record<string, () => Promise<unknown>> = {
    empty: async () => ({ revision: 4, lines: [] }),
    changed: async () => ({ revision: 5, lines: [] }),
    unread: () => Promise.reject(new TypeError("Failed to fetch")),
  };
  const tip = { ...settled, status: "open", revision: 4, total: "0.00", received: "0.00" };
  const api = {
    getBillBalance: async (workingOrderId: string) => ({ ...tip, workingOrderId, tips: "3.00" }),
    getTabLines: (id: string) => tabs[id]!(),
  } as unknown as TillApi;
  const bills = Object.keys(tabs).map((workingOrderId) => ({ ...checkBill, workingOrderId }));
  const balances = await readBalances(api, bills);
  expect(balances.get("empty")).toMatchObject({ emptyAfterPayment: true });
  expect(balances.get("changed")).toBeUndefined();
  expect(balances.get("unread")).toBeUndefined();
});
