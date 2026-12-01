import { compareDecimal, decimal } from "@waitron/shared";
import type { TillApi } from "../api/client.js";
import type { BillEditExpected } from "../api/order-types.js";
import { saveReceiptInstead } from "./pay-invoice-choice.js";
import type { storedInvoiceOf } from "./bill-state.js";
import type { WorkingOrderStore } from "./working-order.js";
import { definitelyRefused } from "./write-answer.js";

/** What the Counter's payment at 0.00 reads and changes in the till, for the order in the basket. */
export interface CounterNothingToPay {
  api: TillApi;
  placed: boolean;
  store: Pick<WorkingOrderStore, "id" | "lineCount" | "total" | "revision" | "markChoiceSaved">;
  choice: { orderId: string; saved?: true } | undefined;
  dropChoice: () => void;
  storedFullInvoice: () => boolean;
  stored: () => ReturnType<typeof storedInvoiceOf> | undefined;
  setStored: (stored: ReturnType<typeof storedInvoiceOf>) => void;
  hasLeft: () => boolean;
  expectedEdit: () => BillEditExpected | null;
  failed: () => void;
  reloadChangedOrder: () => Promise<void>;
}

/** The box refuses a full invoice on a payment that carries the basket (A555), which is how Cash
 * and Card pay an unsent basket at 0.00, so a choice held for it is let go. A placed order pays
 * without its basket and keeps its choice, and a set menu pays through Pay. True when the box
 * holds the choice saved: the payment puts it back to a receipt first. */
export function dropChoiceOnNothingToPay(app: CounterNothingToPay): boolean {
  const { store } = app;
  if (app.placed || store.lineCount === 0 || compareDecimal(store.total, decimal("0")) > 0)
    return false;
  if (app.choice?.orderId === store.id && app.choice.saved === true) return true;
  app.dropChoice();
  return app.storedFullInvoice();
}

function receiptSaved(app: CounterNothingToPay, id: string, revision: number): void {
  app.store.markChoiceSaved(revision);
  app.dropChoice();
  const stored = app.stored();
  if (stored?.orderId === id) app.setStored({ ...stored, invoiceType: "F2" });
}

/** False, paying nothing, unless the box answered that it saved the receipt. A lost answer, or a
 * refusal naming another revision, reads the order to learn whether it landed; the basket's unsaved
 * lines stay unless another device changed the order. Other refusals throw. */
export async function saveReceiptForNothing(app: CounterNothingToPay): Promise<boolean> {
  const id = app.store.id;
  const revision = app.store.revision;
  try {
    const saved = await saveReceiptInstead(app.api, id, revision, app.expectedEdit());
    if (app.hasLeft()) return false;
    receiptSaved(app, id, saved.revision);
    return true;
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (definitelyRefused(error) && code !== "working_order.out_of_date") throw error;
    if (app.hasLeft()) return false;
    app.failed();
    const order = await app.api.retrieveWorkingOrder(id).catch(() => undefined);
    if (order === undefined || app.hasLeft()) return false;
    if (order.revision === revision + 1 && order.invoiceType !== "F1")
      receiptSaved(app, id, order.revision);
    else if (order.revision !== revision) await app.reloadChangedOrder();
    return false;
  }
}
