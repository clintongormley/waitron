import { resendUnanswered } from "../state/draft-sync.js";
import type { BillComposition } from "../state/bill-windows.js";
import type { TableRelocation } from "../state/till-app-types.js";
import { closedZoneQuestionOf } from "../state/late-send.js";
import { isPartyOutOfDate } from "../state/refusal-errors.js";
import { TABLE_REFUSALS } from "../state/table-refusals.js";
import { otherBillRefused } from "../state/table-action-checks.js";
import { writeWithClosedZone } from "../widgets/late-send-prompts.js";
import { otherPartyRead } from "../widgets/table-targets.js";
import type { TableBillActionsHost } from "./table-bill-actions.js";
import type { TableBillConflicts } from "./table-bill-conflicts.js";
import type { MoveDishesDetail } from "./till-table-order-screen.js";

export async function moveDraft(
  host: TableBillActionsHost,
  conflicts: TableBillConflicts,
  asked: BillComposition,
  lines: NonNullable<MoveDishesDetail["draftLines"]>,
  { toBillId, toTableId, review }: MoveDishesDetail,
  relocation?: TableRelocation,
) {
  const { sync, partyId, api, billId } = asked;
  const live = () => host.billCompositionCurrent(asked) && !host.hasLeftOrder(billId, asked.visit);
  if (!sync) return;
  const destinationEdit = toBillId === null ? undefined : sync.expectedEditFor(toBillId);
  if (destinationEdit === null) return;
  host.errorKey = undefined;
  let refusal: unknown;
  let command: Parameters<typeof api.splitDraft>[2] | undefined;
  const write = async (closedZoneId?: string) => {
    refusal = undefined;
    const result = await sync.runCommand(async ({ draftId, expectedEdit }, { signal }) => {
      if (!live() || !draftId) throw { code: "draft.out_of_date" };
      if (!command) {
        const positions = lines.map((line) => sync.store.lines.indexOf(line));
        const lineIds = sync.lineIds(positions);
        if (!lineIds || positions.includes(-1)) throw { code: "draft.out_of_date" };
        command = {
          expectedEdit,
          ...(relocation
            ? {
                toTableId,
                ...otherPartyRead(relocation.target, partyId),
                expectedEdits: relocation.destination,
              }
            : { destinationEdit }),
          lineIds,
          submissionId: crypto.randomUUID(),
          expectedPartyRevision: asked.revisions.expectedPartyRevision!,
        };
      }
      const request = { ...command, closedZoneId };
      try {
        return await resendUnanswered(
          (abort) => api.splitDraft(partyId, draftId, request, { signal: abort }),
          signal,
          live,
        );
      } catch (error) {
        refusal = error;
        throw error;
      }
    });
    if (relocation && closedZoneId === undefined && closedZoneQuestionOf(refusal)) throw refusal;
    return result;
  };
  const outcome = relocation
    ? await writeWithClosedZone(write, host.presentLateSend, live)
    : await write();
  if (!live() || outcome === undefined) return;
  if (typeof outcome === "object" && "applied" in outcome) {
    const { source, billId: target } = outcome.applied;
    if (toBillId === null && !relocation) host.chooseBill(target);
    if (source.invoice) {
      host.result = source.invoice;
      host.showTicket(billId, true, { surface: "table", cashChange: null });
    }
  } else if (typeof outcome === "object") {
    if (conflicts.offerBillEditConflicts(refusal, asked, relocation, review)) return;
    if (relocation && isPartyOutOfDate(refusal)) return host.onTableRefusal(refusal, live);
    if (relocation && TABLE_REFUSALS.has(outcome.refused)) {
      await host.onTableRefusal(refusal, live);
      if (!live()) return;
    } else {
      const bill = otherBillRefused(refusal, billId, host.partyBills, {
        among: toBillId === null ? [] : [toBillId],
      });
      host.errorKey =
        outcome.refused === "tab.not_open"
          ? "table.move_bill_gone"
          : { code: outcome.refused, ...(bill === undefined ? {} : { bill }) };
    }
  } else {
    host.errorKey ??= "table.error";
    return;
  }
  await host.reloadOrder();
  await host.refreshFloor();
}
