import { AppError } from "@waitron/shared";
import type { CoreServices } from "@waitron/module";
import type { Transaction } from "@waitron/db";
import type { OriginConfig } from "./trading-context.js";
import { holderOf, partyRevision, seatTable } from "./parties.js";
import { joinTables } from "./table-actions.js";
import { joinMergeMembers } from "./floor-today-merges.js";
import { refuseHeld, refuseTakenOff } from "./floor-today-table.js";

export async function finishSeating(
  tx: Transaction,
  sendCfg: OriginConfig,
  seated: { partyId: string; tabId: string; revision: number },
  tableIds: readonly string[],
  personId: string,
) {
  for (const otherId of tableIds.slice(1)) {
    if ((await holderOf(tx, otherId)) === seated.partyId) continue;
    await joinTables(tx, sendCfg, seated.partyId, otherId, {
      expectedEdits: [
        { billId: seated.tabId, editorVersion: 0, draftId: null, draftRevision: null },
      ],
      expectedPartyRevision: await partyRevision(tx, seated.partyId),
      operatorId: personId,
      otherPartyId: null,
    });
    await joinMergeMembers(tx, sendCfg, seated.partyId, otherId, personId);
  }

  // The seat and join refusals take precedence over a table taken off today's plan.
  await refuseTakenOff(tx, tableIds);
  return tableIds.length === 1 ? seated.revision : await partyRevision(tx, seated.partyId);
}

export async function seatBookingTables(
  tx: Transaction,
  dashboard: OriginConfig,
  req: Parameters<CoreServices["seatTable"]>[1],
) {
  const { tableIds, ...party } = req;
  const tableId = tableIds[0];
  if (!tableId) throw new AppError("booking.table_required", {});
  if (tableIds.length > 1) await refuseHeld(tx, tableIds);
  const seated = await seatTable(tx, dashboard, { ...party, tableId });
  await finishSeating(tx, dashboard, seated, tableIds, req.operatorId);
  return seated;
}
