import type { TableAllergy } from "../screens/table-allergy.js";
import type { PaymentHost } from "./bill-payment-results.js";
import type { BillPaying } from "./table-pay-quote.js";
import type { PendingBillPayment } from "./till-app-types.js";

export async function answerPaymentAllergy(
  app: PaymentHost,
  open: BillPaying,
  submission: PendingBillPayment,
  refusal: unknown,
  connected: () => boolean,
) {
  const { partyId } = refusal as { partyId?: unknown };
  const current = () => connected() && app.billPayingNow(open.id) !== null;
  if (!current()) return false;
  const allergy = app.allergy();
  const { choice } = submission.shown.asked;
  const picks = choice.kind === "items" ? choice.picks : undefined;
  try {
    const revision = await saveAnswer(
      allergy,
      partyId,
      open.billId,
      picks?.map((pick) => pick.lineNo) ?? [],
      current,
      refusal,
    );
    if (revision === null) return false;
    if (submission.request.items) submission.request.items.expectedPartyRevision = revision;
    return true;
  } catch (error) {
    if (current()) await app.paymentChecks().onBillPayRefused(open.id, error, open.asked!, "take");
    return false;
  } finally {
    const now = app.billPayingNow(open.id);
    if (now && connected() && now.busy) app.billPaying = { ...now, busy: false };
  }
}

async function saveAnswer(
  allergy: TableAllergy,
  partyId: unknown,
  billId: string,
  lineNos: number[],
  current: () => boolean,
  refusal: unknown,
) {
  if (typeof partyId !== "string") throw refusal;
  const prepared = await allergy.prepare(
    partyId,
    { kind: "lines", orderId: billId, lineNos: lineNos },
    current,
    undefined,
    undefined,
    true,
  );
  if (!prepared || !prepared.current()) return null;
  let revision = prepared.revision;
  if (prepared.patch) {
    const saved = await allergy.write(prepared, (command, signal) => {
      const answer = { ...command, paymentOrderId: billId };
      return prepared.api.savePartyAllergy(partyId, answer, { signal });
    });
    if (!saved || !prepared.current()) return null;
    revision = saved.value.snapshot.revision;
  } else if (prepared.read()?.snapshot.answer === null) throw refusal;

  return revision;
}

export async function payWholeAfterAnswer<T>(
  allergy: TableAllergy,
  billId: string,
  current: () => boolean,
  send: () => Promise<T>,
): Promise<T | null> {
  try {
    return await send();
  } catch (error) {
    const refusal = error as { code?: unknown; partyId?: unknown } | null;
    if (refusal?.code !== "allergy.unanswered" || !current()) throw error;
    if (
      (await saveAnswer(allergy, refusal.partyId, billId, [], current, error)) === null ||
      !current()
    )
      return null;
    return send();
  }
}
