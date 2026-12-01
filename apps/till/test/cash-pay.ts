import type { TillApp } from "../src/till-app.js";
import { takeBillPaymentFromDialog, type } from "./bill-pay-app.js";

/** Takes cash in the open Pay window: `tendered` is what the guest hands over. */
export async function takeCash(el: TillApp, { tendered }: { tendered: string }): Promise<void> {
  await type(el, "tendered", tendered);
  await takeBillPaymentFromDialog(el);
}
