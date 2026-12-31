import type { CancellationBill } from "../state/bill-windows.js";
import type { ReopenedBillSession } from "../state/reopened-bill-session.js";
import type { ItemCancellationHost } from "./item-cancellation.js";

type Host = ItemCancellationHost;

/** `host`, but while a reopened bill's own screen is open, its bill stands in the table's place. */
export function withOwnBill(host: Host, session: () => ReopenedBillSession | undefined): Host {
  const reading = <K extends keyof Host>(key: K, own: (on: ReopenedBillSession) => Host[K]) => ({
    [key]: {
      get: () => {
        const on = session();
        return on ? own(on) : host[key];
      },
    },
  });
  const shows = ({ expectedEdits: [asked] }: CancellationBill) => {
    const now = session()?.change?.expectedEdit;
    return (
      asked !== undefined &&
      now?.billId === asked.billId &&
      now.editorVersion === asked.editorVersion &&
      now.draftId === asked.draftId &&
      now.draftRevision === asked.draftRevision
    );
  };
  return Object.create(host, {
    ...reading("orderParty", ({ bill }) => {
      const id = bill?.bill.partyId;
      return id == null ? null : { id };
    }),
    ...reading("activeTabId", ({ billId }) => billId),
    ...reading("tabLines", ({ bill }) => bill?.tab.lines ?? []),
    ...reading("partyBills", ({ bill }) => (bill ? [bill.bill] : [])),
    ...reading("currentOrders", () => null),
    ...reading("currentOrdersUnread", () => true),
    ...reading("hasLeftOrder", (on) => (billId) => on.ended || on.billId !== billId),
    ...reading("billComposition", (on) => () => {
      const edit = on.change?.expectedEdit;
      const partyId = on.bill?.bill.partyId;
      if (!edit || partyId === undefined) return null;
      if (partyId === null) return { partyId, billId: on.billId, expectedEdits: [edit] };
      return {
        api: host.api,
        session: host.operatorSession,
        visit: host.orderVisit,
        sync: undefined,
        sent: { session: host.operatorSession, opens: 0 },
        partyId,
        billId: on.billId,
        revisions: {},
        expectedEdits: [edit],
      };
    }),
    ...reading(
      "billCompositionCurrent",
      (on) =>
        ({ billId }) =>
          !on.ended && on.billId === billId,
    ),
    ...reading("billCompositionUnchanged", () => shows),
    ...reading("rereadAmounts", (on) => () => on.read()),
    ...reading("refreshBillDraft", (on) => () => on.read()),
    ...reading("showChangedBill", () => async () => {}),
  }) as Host;
}
