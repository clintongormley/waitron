import type { TillApi } from "../api/client.js";
import type { BillEditExpected } from "../api/order-types.js";
import { resendUnanswered } from "../state/draft-sync.js";

import type { CardBill } from "../widgets/station-queue.js";

export interface MoveBill extends CardBill {
  expectedEdit: BillEditExpected | null;
}

export async function observeBill(
  api: TillApi,
  bill: CardBill,
  signal: AbortSignal,
): Promise<MoveBill> {
  const { partyId, edit } = await api.getFindBill(bill.workingOrderId, { signal });
  if (partyId == null || edit == null) return { ...bill, expectedEdit: null };
  const { billId, editorVersion, draftId, draftRevision } = edit;
  return { ...bill, expectedEdit: { billId, editorVersion, draftId, draftRevision } };
}

export async function moveCard(
  open: { api: TillApi; deviceMode: boolean; bills: MoveBill[] },
  stationId: string,
  limit: AbortSignal,
  live: () => boolean,
): Promise<void> {
  for (const { workingOrderId, lineIds, expectedEdit } of open.bills) {
    if (!live()) return;
    const body = { submissionId: crypto.randomUUID(), lineIds, stationId };
    await resendUnanswered(
      (signal) =>
        open.deviceMode
          ? open.api.deviceMoveDishStation(workingOrderId, body, { signal })
          : open.api.moveDishStation(workingOrderId, { ...body, expectedEdit }, { signal }),
      limit,
      live,
    );
    // A retry in the open dialog must not send bills that already moved.
    open.bills = open.bills.slice(1);
  }
}
