import type { TillApi } from "../api/client.js";
import type { DeadEndAnswer } from "../api/drafts-api.js";
import type { BillEditExpected } from "../api/order-types.js";
import type { DeadEndsDecision } from "../widgets/dead-ends-dialog.js";
import { limited, pause } from "./draft-request.js";

export interface StoredDeadEndsAsk {
  api: TillApi;
  expectedEdit: BillEditExpected | null;
  current: () => boolean;
}

export async function askStoredDeadEnds(
  open: (answer: DeadEndAnswer, allowRemove: boolean) => Promise<DeadEndsDecision | null>,
  workingOrderId: string,
  asked: StoredDeadEndsAsk,
  toZoneId?: string,
): Promise<boolean> {
  if (!asked.current()) return false;
  const question = limited(3_000);
  let answer: DeadEndAnswer | undefined;
  try {
    answer = await Promise.race([
      asked.api.askOrderDeadEnds(workingOrderId, toZoneId),
      pause(question.signal).then(() => undefined),
    ]);
  } catch {
    return asked.current();
  } finally {
    question.done();
  }
  if (!asked.current()) return false;
  if (!answer?.sends || answer.deadEnds.length === 0) return true;
  const decision = await open(answer, false);
  if (decision === null || !asked.current()) return false;
  try {
    await asked.api.setMakeAt(
      workingOrderId,
      answer.revision!,
      decision.choices,
      asked.expectedEdit,
    );
    return asked.current();
  } catch (error) {
    if ((error as { code?: string }).code === "route.station_inactive")
      return askStoredDeadEnds(open, workingOrderId, asked, toZoneId);
    throw error;
  }
}
