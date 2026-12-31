import { expect, it } from "vitest";
import type { TillApi } from "./api/client.js";
import { readBillCustomer } from "./customer-change-flow-bill.js";

const changed = { code: "bill.changed" };
const notAdmitted = { code: "sale.reissue_not_admitted", reason: "too_old" };

it.each([
  ["has no receipt any more", { saleId: undefined }, async () => ({}), changed],
  ["was closed again", { saleId: "s-1" }, async () => ({ reopened: false }), changed],
  ["cannot have a full invoice", { saleId: "s-1" }, () => Promise.reject(notAdmitted), notAdmitted],
])("refuses Change customer on a bill that %s", async (_, row, preview, refusal) => {
  const api = {
    getFindBill: async () => row,
    readCustomerChange: async () => ({ customer: null }),
    previewFullInvoice: preview,
  } as unknown as TillApi;
  const read = readBillCustomer(api, "wo-1", new AbortController().signal);
  await expect(read).rejects.toEqual(refusal);
});
