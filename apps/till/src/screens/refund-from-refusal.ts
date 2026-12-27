import type { PartyBill } from "../api/floor-api.js";
import { billNumberLabel } from "../state/bill-state.js";
import type { CounterError } from "../state/counter-error.js";

export interface BillRefundRefusal {
  excess: string;
  billId?: string;
  bill?: string;
  split?: true;
}

interface BillRefundRefusalHost {
  readonly activeTabId: string | undefined;
  readonly partyBills: readonly PartyBill[];
  set errorKey(value: CounterError | undefined);
  requestLeave(proceed: () => void | Promise<void>): void;
  switchBill(billId: string): Promise<void>;
  refund(excess: string): Promise<true | void>;
}

export function refundFromRefusal(
  host: BillRefundRefusalHost,
  { excess, billId, bill, split }: BillRefundRefusal,
): void {
  if (billId === undefined || billId === host.activeTabId) {
    void host.refund(excess);
    return;
  }
  if (!host.partyBills.some((listed) => listed.workingOrderId === billId)) {
    const label = bill ?? billNumberLabel({ billNumber: null });
    host.errorKey = split === true ? { splitGone: label } : { refundGone: label };
    return;
  }
  host.requestLeave(async () => {
    await host.switchBill(billId);
    if (host.activeTabId === billId) await host.refund(excess);
  });
}
