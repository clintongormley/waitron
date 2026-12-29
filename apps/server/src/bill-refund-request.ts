import { invalid } from "./bill-allocation.js";
import { parseRefundSource, type BillRefundRequest } from "./bill-refunds.js";
import {
  moneyField,
  parseOutsideNote,
  parseOverrideField,
  parseReason,
  submissionIdOf,
} from "./till-request-fields.js";

export function parseRefund(body: Record<string, unknown>): BillRefundRequest {
  const submissionId = submissionIdOf(body);
  const appliedAmount = moneyField(body.appliedAmount, "appliedAmount");
  const tipAmount = moneyField(body.tipAmount, "tipAmount");
  if (!/[1-9]/.test(appliedAmount) && !/[1-9]/.test(tipAmount)) throw invalid("appliedAmount");
  const reason = parseReason(body.reason);
  const override = parseOverrideField(body.override);
  if (body.manualConfirmed !== undefined && typeof body.manualConfirmed !== "boolean") {
    throw invalid("manualConfirmed");
  }
  if (body.cashInstead !== undefined && typeof body.cashInstead !== "boolean")
    throw invalid("cashInstead");
  if (body.outside !== undefined && body.outside !== true) throw invalid("outside");
  if (body.split !== undefined && body.split !== true) throw invalid("split");
  if (body.keptTip !== undefined && body.keptTip !== true) throw invalid("keptTip");
  if (body.overpaid !== undefined && body.overpaid !== true) throw invalid("overpaid");
  return parseRefundSource(body, {
    submissionId,
    appliedAmount,
    tipAmount,
    reason,
    ...(override === undefined ? {} : { override }),
    ...(body.manualConfirmed === undefined ? {} : { manualConfirmed: body.manualConfirmed }),
    ...(body.cashInstead === true ? { cashInstead: true } : {}),
    ...(body.outside === true ? { outside: true } : {}),
    ...parseOutsideNote(body, body.outside === true),
    ...(body.keptTip === true ? { keptTip: true } : {}),
    ...(body.overpaid === true ? { overpaid: true } : {}),
  });
}
