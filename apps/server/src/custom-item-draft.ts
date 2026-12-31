import type { DeviceRequestConfig } from "./trading-context.js";
import { workingOrders, type Transaction } from "@waitron/db";
import { customItemProduct, readVenueVatRates } from "@waitron/menu";
import { centsToDecimal } from "@waitron/shared";
import { eq } from "drizzle-orm";
import { afterStaffChange } from "./after-staff-change.js";
import {
  recordCustomLinesAdded,
  screenCustomLine,
  type CustomItemConfirmation,
} from "./custom-item.js";
import { saveDraft, type BillEditExpected } from "./order-drafts.js";
import { requireBillOfParty, runServiceCommand } from "./parties.js";
import { refuseEarlierDaysDish } from "./reopened-party-guard.js";
import type { TillApiDeps } from "./till-api-deps.js";
import type { TillSaleDeps } from "./working-order-context.js";

export async function addCustomItem(
  tx: Transaction,
  cfg: DeviceRequestConfig,
  fiscal: TillSaleDeps,
  attendance: TillApiDeps["attendance"],
  submissionId: string,
  confirmation: CustomItemConfirmation,
  input: {
    partyId: string;
    billId: string;
    operatorId: string;
    expectedEdit: BillEditExpected;
    custom: unknown;
    makeAt: unknown;
  },
) {
  const { partyId, billId, operatorId, expectedEdit } = input;
  return runServiceCommand(
    tx,
    { kind: "party", partyId },
    submissionId,
    "draft.custom_item",
    input,
    async () => {
      await requireBillOfParty(tx, partyId, billId);
      await refuseEarlierDaysDish(tx, cfg, billId);
      const authorizedBy = await confirmation.confirm(tx);
      const [order] = await tx
        .select({ dining: workingOrders.dining })
        .from(workingOrders)
        .where(eq(workingOrders.id, billId));
      const { name, cents, takeawayRateBp, makeAt } = screenCustomLine(
        { custom: input.custom, makeAt: input.makeAt, quantity: "1" },
        order!.dining,
      );
      const productId = await customItemProduct(
        tx,
        takeawayRateBp,
        takeawayRateBp === null ? undefined : await readVenueVatRates(tx),
      );
      const unitPriceGross = centsToDecimal(cents);
      const saved = await saveDraft(
        tx,
        partyId,
        operatorId,
        {
          billId,
          expectedEdit,
          draftId: expectedEdit.draftId,
          revision: expectedEdit.draftRevision ?? 0,
          lines: [{ menuItemId: "", quantity: "1", makeAt }],
        },
        attendance,
        true,
        { name, unitPriceGross, productId },
      );
      await recordCustomLinesAdded(tx, billId, operatorId, {
        authorizedBy,
        lines: [{ lineId: saved.draft!.lines.at(-1)!.id, unitPriceGross }],
      });
      await afterStaffChange(tx, fiscal, cfg, billId);
      return saved;
    },
    cfg.madeHereSink,
  );
}
