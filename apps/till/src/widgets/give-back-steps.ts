import { terminalStep as sharedTerminalStep } from "@waitron/ui";
import { html, nothing, type TemplateResult } from "lit";
import { decimal, negateDecimal, subtractDecimal } from "@waitron/shared";
import { currentLocale, elsewhereText, fill, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import { codeMessage, refusalForDisplay, giveBackReasonMessage } from "../i18n/codes.js";
import { documentWent } from "../state/document-went.js";
import { APPROVER_REFUSALS } from "../state/late-send.js";
import type { OverrideConfirmDetail } from "./supervisor-override-dialog.js";
import type {
  GiveBackAsk,
  GiveBackOutcome,
  GiveBackRight,
  GiveBackSubmissionIds,
  GiveBackView,
  GiveBackWaitReason,
  GiveBackWay,
  SentCorrective,
} from "../api/give-back-types.js";
import type { TenderRefundView } from "../api/tender-refund-types.js";
import {
  provesNothing,
  sameIds,
  givenBefore,
  type GiveBackSent,
  type RestCheck,
  type SavedGiveBack,
} from "../state/give-back.js";
import { recoveryLink, recoveryRefusalText, type RecoveryRefusal } from "./recovery-refusal.js";
import type { TillApi } from "../api/client.js";
import type { DeviceEquipment, RoleEquipment, StaffMember } from "../api/device-session-api.js";
import { filingReceiptNote } from "../screens/receipt-printer-note.js";
import type { HoldReloadDetail } from "../screens/till-station-screen.js";
import { limited, TABLE_REQUEST_LIMIT_MS } from "../state/draft-sync.js";
import { refusalOf } from "../state/bill-payment.js";
import { failedTillRead } from "../state/first-read.js";
import {
  SIGN_IN_ENDED,
  TenderRefundAttemptError,
  type RefundAskedAgain,
  type TenderRefundSession,
} from "../state/tender-refund.js";

import { positive } from "./give-back-draft.js";
import { cashPayoutRefusal } from "./refund-payout.js";
import {
  backToReceipt,
  cashToHandOver,
  endedFoot,
  money,
  refundResult,
  refundedHeading,
  refundedLines,
  refusalLines,
  resultTitle,
  sumOf,
  cancellationLines,
  type EarlierPress,
  type GivenBack,
  type RefundEnding,
  type RefundFoot,
} from "./give-back-result.js";
import { ignoreEarlyPress } from "./reason-steps.js";

export type Override = OverrideConfirmDetail;
/** One send: the rights an approver must hold before it goes, the rights to ask for if the write
 * then wants an approver, and the payment the outcome names. A `check` is a Check again: with no
 * answer it is only pressed again, where a press is sent again under its ids. */
export interface Sending {
  send: (override?: Override) => Promise<Sent>;
  rights: GiveBackRight[];
  needs: GiveBackRight[];
  way: string;
  check?: true;
  /** What earlier sends of the same refund gave back, to the same payment, when this one sends its
   * rest. */
  before?: string;
}
/** A `check` of the receipt: an approver is asked for only once the box refuses it without one. */
export const RECEIPT_CHECK = { rights: [], needs: [], way: "", check: true } satisfies Omit<
  Sending,
  "send"
>;
/** What the window shows once a send is answered, and a send that follows it. */
export interface Sent {
  step: Step | null;
  next?: Sending;
}
/** Who may approve, read under the till's request limit: a read that stalls is abandoned and
 * rejects, so the caller shows its refusal rather than waiting for ever. */
export async function readApprovers(
  api: Pick<TillApi, "listApprovers">,
  rights: GiveBackRight | readonly GiveBackRight[],
): Promise<StaffMember[]> {
  const limit = limited(TABLE_REQUEST_LIMIT_MS);
  try {
    return await api.listApprovers(rights, { signal: limit.signal });
  } finally {
    limit.done();
  }
}
/** Whether the receipt now has a refund that is not in `seen`; not when it cannot be read. */
export const refundedSince = (
  api: Pick<TillApi, "readGiveBack">,
  saleId: string,
  seen: readonly string[],
): Promise<boolean> =>
  api.readGiveBack(saleId, {}).then(
    ({ refundIds }) => refundIds.some((id) => !seen.includes(id)),
    () => false,
  );
/** Why a choice, a dish or a payment must wait, on a full invoice when `fullInvoice`. */
export const waitReasonText = (
  reason: GiveBackWaitReason,
  fullInvoice: boolean,
  view: GiveBackView | null,
): string =>
  recoveryText(reason) ??
  cashPayoutRefusal(reason.code) ??
  giveBackReasonMessage(reason.code, currentLocale(), {
    ...reason.params,
    ...(fullInvoice && { fullInvoice, extraOpen: view?.choices.extra.available }),
  });
/** A refusal's words, on a full invoice as Give money back words its waits when `fullInvoice`. */
export const refusalWords = (
  refusal: ReturnType<typeof refusalOf>,
  fullInvoice: boolean,
  view: GiveBackView | null,
): string => {
  if (refusal.field === "cancelCollectionId") {
    switch (refusal.reason) {
      case "collected":
        return codeMessage("working_order.already_collected", currentLocale());
      case "cancelled":
        return t("counter.collection_cancelled");
      case "pending":
        return t("counter.collection_pending");
      case "refunded":
        return t("counter.collection_refunded");
      default:
        return codeMessage("server.internal", currentLocale());
    }
  }
  return (
    recoveryText(refusal) ??
    cashPayoutRefusal(refusal.code) ??
    (fullInvoice
      ? giveBackReasonMessage(refusal.code, currentLocale(), {
          ...refusal,
          fullInvoice,
          extraOpen: view?.choices.extra.available,
        })
      : codeMessage(refusal.code, currentLocale(), refusal))
  );
};
/** What the form says of a preview refused or never answered. */
export const refusalText = (
  refusal: ReturnType<typeof refusalOf>,
  fullInvoice: boolean,
  view: GiveBackView | null,
): string =>
  refusal.code === "network"
    ? t("give_back.preview_failed")
    : refusalWords(refusal, fullInvoice, view);
/** The red lines under Refund method: `message`, or the amount's own error in its place, or under it
 * once the receipt `changed`; `amount` is whether the amount is what is wrong. */
export const methodRefusal = (
  message: string,
  ownAmountError: string | undefined,
  changed: boolean,
  amount: boolean,
): string[] =>
  refusalLines(
    changed ? [message, ownAmountError ?? ""] : (ownAmountError ?? message),
    amount && !(changed && ownAmountError) ? t("give_back.change_amount") : "",
  );
/** The receipt read again, or undefined when it cannot be. */
export type Reread = Promise<GiveBackView | undefined>;
/** What a refused press had seen, and whether staff had already refunded it on the separate
 * terminal. */
export type PressSent = Pick<GiveBackAsk, "refundsSeen" | "manualConfirmed">;
/** The press refused while the window was at `step`, on the receipt as `view` read it. */
export function pressOf(step: Step | null, view: GiveBackView | null): PressSent | undefined {
  if (step?.kind === "lost") return step.press;
  const manualConfirmed = step?.kind === "terminal" ? true : undefined;
  return view === null ? undefined : { refundsSeen: view.refundIds, manualConfirmed };
}
/** A press's refusal, with that press's `PressSent`. A `give_back.changed` says nothing while the
 * receipt is `reading` again; then `another` is whether that read lists a refund not yet seen. */
export type SendRefusal = ReturnType<typeof refusalOf> &
  Partial<PressSent> & { reading?: boolean; another?: boolean };
export const changedRefusal = (
  refusal: SendRefusal,
  now: GiveBackView | undefined,
): SendRefusal => ({
  ...refusal,
  another: now?.refundIds.some((id) => refusal.refundsSeen?.includes(id) === false),
});
/** What a press's refusal says. A fiscal conflict or a change thrown at a press proves nothing went
 * back under it (the server checks before writing, and a reader's later part answers it instead),
 * which is not said after an earlier part went back, `moved`, nor of a `manualConfirmed` one. */
export function sendRefusalText(
  refusal: SendRefusal,
  fullInvoice: boolean,
  view: GiveBackView | null,
  moved: boolean,
): string {
  const { code, manualConfirmed } = refusal;
  if (manualConfirmed && (code === "approvers" || code === "storage"))
    return t("give_back.not_recorded");
  if (code === "approvers") return t("give_back.approvers_failed");
  if (code === "storage" || code === "busy") return t(`give_back.${code}`);
  if (refusal.reading) return "";
  const text = refusal.another
    ? t("give_back.another_refund")
    : refusalText(refusal, fullInvoice, view);
  if (manualConfirmed && !["server.internal", "clock.unconfirmed"].includes(code))
    return `${text} ${t("give_back.not_recorded")}`;
  if (refusal.another) return `${text} ${t("give_back.another_not_made")}`;
  const conflict = code === "sif.allocation_invalid" && recoveryText(refusal) !== null;
  return !moved && (conflict || code === "give_back.changed")
    ? `${text} ${t("give_back.nothing_given")}`
    : text;
}
/** Runs `work`, keeping the till from reloading for a box update until it ends, also when the
 * device locks meanwhile and the window goes. */
export function holdingReload<T>(host: HTMLElement, work: () => Promise<T>): Promise<T> {
  const until = work();
  host.dispatchEvent(
    new CustomEvent<HoldReloadDetail>("hold-reload", {
      detail: { until },
      bubbles: true,
      composed: true,
    }),
  );
  return until;
}

/** Tells the till the server ended this person's sign-in, so it locks as any ended sign-in does;
 * true when `code` says so. */
export function signInEnded(host: HTMLElement, code: string): boolean {
  if (!SIGN_IN_ENDED.has(code)) return false;
  host.dispatchEvent(new CustomEvent("give-back-signed-out", { bubbles: true, composed: true }));
  return true;
}
/** The approver a press named was refused: a wrong or throttled PIN, or no right to approve. */
export const APPROVER_OR_RIGHT_REFUSALS = new Set([
  ...APPROVER_REFUSALS,
  "authorization.not_permitted",
]);
export const NEEDS_APPROVER = new Set(["authorization.not_permitted"]);

/** Where the window is once Give back is pressed. */
export type Step =
  | {
      kind: "terminal";
      ask: GiveBackAsk;
      needs: GiveBackRight[];
      confirmed: boolean;
      attempted: boolean;
    }
  | {
      kind: "lost";
      way: string;
      cashInstead?: true;
      needs: GiveBackRight[];
      /** What the server answered last, when it answered. */
      refusal: { code: string; params: Record<string, unknown> } | null;
      /** The press's ids, so Send again takes only that press's answer; null when unread. */
      ids: GiveBackSubmissionIds | null;
      /** Why Send again sent nothing or was refused, in place of `refusal`'s words. */
      said?: string;
      before?: string;
      /** What the press sends now, when this device saved it. */
      amount?: string;
      press?: PressSent;
    }
  | {
      kind: "done";
      outcome: GiveBackOutcome;
      withApprover?: boolean;
      way: string;
      /** Staff refunded on the separate terminal a press that then ended refused. */
      manualConfirmed?: boolean;
      /** Why the last Check again, or the rest it sent, failed, with the refusal when it was one. */
      notice: string | null;
      refused?: { code: string };
      /** The refunds on the receipt, read since the rest was refused as changed. */
      reread?: string[];
      /** The last Check again found no answer from the card company. */
      unanswered?: true;
      before?: string;
      /** The first receipt printer read once drawn; a later read leaves what was said. */
      printer?: RoleEquipment;
    };

type Done = Extract<Step, { kind: "done" }>;

type Refused = { code: string; params?: object | null } | null;
/** The recovery a refusal or a wait reason points to, read from the answer or from its params. */
export function recoveryOf(refused: Refused): RecoveryRefusal | null {
  if (refused === null) return null;
  const recovery = { ...refused.params, ...refused } as RecoveryRefusal;
  return recoveryRefusalText(recovery) === null ? null : recovery;
}
/** The recovery's sentence, which every refund window says first, or null when there is none. */
export const recoveryText = (refused: Refused): string | null => {
  const recovery = recoveryOf(refused);
  return recovery === null ? null : recoveryRefusalText(recovery);
};
export const recoveryLinkOf = (refused: Refused) => recoveryLink(recoveryOf(refused));

type SentNow = Pick<GiveBackAsk, "expected" | "leftUnderWay">;
/** What a press sends now: its parts, less what the preview left under way. */
export const sentNow = (ask: SentNow) =>
  subtractDecimal(
    decimal(sumOf(ask.expected.map((part) => part.amount))),
    decimal(ask.leftUnderWay ?? "0.00"),
  );

/** The separate terminal's step (picture g): staff give the money back there, then confirm. */
export function terminalStep(
  ask: SentNow,
  state: {
    confirmed: boolean;
    attempted: boolean;
    sending: boolean;
    needs: readonly GiveBackRight[];
  },
  on: { confirm: (checked: boolean) => void; back: () => void; record: () => void },
  cancelSlot?: "cancel",
): { body: TemplateResult; footer: RefundFoot } {
  return sharedTerminalStep({
    ...on,
    ...state,
    locale: currentLocale(),
    total: money(sentNow(ask)),
    backLabel: t("action.back"),
    pinHint: state.needs.length ? t("give_back.terminal_pin") : undefined,
    pressGuard: ignoreEarlyPress(),
    cancelSlot,
  });
}

export const refundCardDigits = (last4: string | null | undefined): string =>
  last4 ? `··${last4}` : "";

/** A payment as "Payment to refund" names it. */
export const wayName = (way: Pick<GiveBackWay, "way" | "manual" | "last4">): string =>
  way.way === "cash"
    ? t("give_back.method_cash")
    : way.manual
      ? t("give_back.method_terminal")
      : [t("give_back.method_card"), refundCardDigits(way.last4)].filter(Boolean).join(" ");

const cardBack = (amount: string, card: string) =>
  card === ""
    ? t("give_back.done_card_any").replace("{amount}", () => amount)
    : t("give_back.done_card")
        .replace("{amount}", () => amount)
        .replace("{card}", () => card);

const CORRECTIVE_WENT = {
  printed: "give_back.corrective_done_printed",
  printing: "give_back.corrective_done_printing",
  held: "give_back.corrective_done_held",
  emailed: "give_back.corrective_done_emailed",
  emailing: "give_back.corrective_done_emailing",
} as const satisfies Record<string, StringKey>;

const CANCELLATION_WENT = {
  printed: "give_back.cancellation_done_printed",
  printing: "give_back.cancellation_done_printing",
  held: "give_back.cancellation_done_held",
  emailed: "give_back.cancellation_done_emailed",
  emailing: "give_back.cancellation_done_emailing",
} as const satisfies Record<keyof typeof CORRECTIVE_WENT, StringKey>;

/** Where the box's answer says a filed corrective full invoice went, followed for a held office
 * print by Find a bill's words for that hold when the answer names the printer; empty when it names
 * no way to tell: nothing sent, a send that failed or ended unknown, or an address this device is
 * not shown. */
function correctiveWent(corrective: SentCorrective | undefined): string[] {
  const went = documentWent(corrective?.delivery ?? null);
  const customer = corrective?.customerName ?? null;
  if (went === null || went.way === "failed" || customer === null) return [];
  const line = t((corrective!.cancellation ? CANCELLATION_WENT : CORRECTIVE_WENT)[went.way])
    .replace("{customer}", () => customer)
    .replace("{amount}", () => money(negateDecimal(decimal(corrective!.amount))))
    .replace("{email}", () => ("email" in went ? went.email : ""));
  return went.way === "held" && went.hold !== null ? [line, went.hold] : [line];
}

const goingOut = (delivery: SentCorrective["delivery"] | undefined) =>
  delivery != null && delivery.status !== "failed" && delivery.status !== "unknown";

/** The receipt-printer line for a corrective whose filing queued it there instead of A4, while the
 * attempt its answer names is on a receipt printer, whichever one: `printedOnReceiptNotA4` is fixed
 * at filing. */
function onReceiptNotA4(corrective: SentCorrective | undefined): StringKey | null {
  const delivery = corrective?.delivery;
  if (corrective?.printedOnReceiptNotA4 !== true || delivery?.medium !== "receipt") return null;
  const cancelled = corrective.cancellation === true;
  if (delivery.status === "sent")
    return cancelled
      ? "give_back.cancellation_printed_on_receipt_not_a4"
      : "give_back.printed_on_receipt_not_a4";
  if (!goingOut(delivery)) return null;
  return cancelled
    ? "give_back.cancellation_printing_on_receipt_not_a4"
    : "give_back.printing_on_receipt_not_a4";
}

/** What filed correctives' lines say on an end screen: that they are in Find a bill when none is going out
 * (`printLater`, or no such line when null), where each went, and that one went on the receipt
 * printer instead of A4. */
function correctiveLines(
  correctives: readonly (SentCorrective | undefined)[],
  printLater: StringKey | null,
): string[] {
  const went = correctives.flatMap(correctiveWent);
  const receipt = correctives.map(onReceiptNotA4).find((key) => key !== null);
  return [
    ...(printLater === null || correctives.some((corrective) => goingOut(corrective?.delivery))
      ? []
      : [t(printLater)]),
    ...went,
    ...(receipt === undefined ? [] : [t(receipt)]),
  ];
}

const correctiveNumber = (corrective: SentCorrective, cancellation: boolean): string =>
  fill(t(cancellation ? "give_back.cancellation_number" : "give_back.corrective_number"), {
    number: corrective.invoiceNumber,
  });

export const sentCorrectiveLines = (corrective: SentCorrective): string[] => [
  correctiveNumber(corrective, corrective.cancellation === true),
  ...correctiveLines(
    [corrective],
    corrective.cancellation
      ? "give_back.print_later_cancellation_invoice"
      : "give_back.print_later_invoice",
  ),
];

/** The cash a press itself put in its correction. */
const correctionCash = ({ parts }: GiveBackOutcome) =>
  sumOf(parts.map((part) => part.cashGiven ?? "0.00"));

const endedUnfiled = (part: GiveBackOutcome["parts"][number]) =>
  part.kind === "correction" && part.state === "failed";

/** The parts whose `amount` is what went back. */
const partsDone = ({ parts }: GiveBackOutcome) =>
  parts.filter((part) => part.state === "completed" || endedUnfiled(part));

const partsBack = (outcome: GiveBackOutcome) =>
  sumOf(partsDone(outcome).map((part) => part.amount));

/** Whether a correction gave money back and ended without being recorded. */
const unrecorded = ({ parts }: GiveBackOutcome) =>
  parts.some((part) => endedUnfiled(part) && positive(part.amount));

/** What a press and the earlier sends of the same refund gave back together. */
export const givenSoFar = ({ outcome, before = "0.00" }: Done) =>
  sumOf([before, partsBack(outcome)]);

const fullyRefunded = (outcome: GiveBackOutcome) =>
  outcome.refusal === null &&
  outcome.rest === null &&
  outcome.underWay === null &&
  positive(partsBack(outcome)) &&
  partsDone(outcome).filter((part) => part.left === undefined).length === outcome.parts.length;

/** The window's title once a press is answered, or as the under-way view, when shown, says. */
export function panelResult(
  step: Step | null,
  underWay: boolean,
  ended: StringKey | undefined,
): StringKey | undefined {
  if (underWay) return ended;
  return step?.kind === "done" ? pressTitle(step).title : undefined;
}

/** What a device that may not print receipts has to print a receipt on. */
export const NO_RECEIPT_PRINTER: RoleEquipment = {
  role: "receipt",
  selection: "default",
  chosenId: null,
  resolved: null,
  chosen: null,
  default: null,
  choices: [],
};

/** This device's receipt printer, or undefined while its equipment is unread. */
export const receiptPrinterOf = (
  mayPrint: boolean,
  equipment: DeviceEquipment | null,
): RoleEquipment | undefined =>
  mayPrint ? equipment?.roles.find(({ role }) => role === "receipt") : NO_RECEIPT_PRINTER;

/** What a press gave back and how, with what earlier sends of the same refund gave: a rest goes to
 * the payment its first part went to. */
function givenBack(step: Done, way: GiveBackWay | undefined): GivenBack[] {
  const cash = step.way === "cash";
  // Another press may have finished a cash press's correction, and the answer does not say how.
  const elsewhere = partsDone(step.outcome)
    .filter((part) => cash && part.kind === "correction")
    .map((part) => subtractDecimal(decimal(part.amount), decimal(part.cashGiven ?? "0.00")));
  const given: GivenBack[] = [
    {
      amount: subtractDecimal(decimal(givenSoFar(step)), decimal(sumOf(elsewhere))),
      way: cash ? "cash" : way?.manual ? "terminal" : "card",
      card: cash || way?.manual ? "" : refundCardDigits(way?.last4),
    },
    { amount: sumOf(elsewhere), way: null },
  ];
  return given.filter(({ amount }) => positive(amount));
}

function pressTitle(step: Done) {
  const { outcome } = step;
  return resultTitle({
    back: positive(givenSoFar(step)),
    waiting: waitsForCard(outcome) || positive(atCard(outcome)),
    left: !fullyRefunded(outcome),
    unrecorded: unrecorded(outcome),
    confirmed: step.manualConfirmed,
  });
}

// An open correction's money is not with the card company: only refunds wait for it.
const atCard = ({ parts }: GiveBackOutcome) =>
  sumOf(
    parts
      .filter((part) => part.state === "pending" && part.kind !== "correction")
      .map((part) => part.amount),
  );
const restAmount = ({ rest }: GiveBackOutcome) =>
  rest === null ? "0.00" : sumOf([rest.amount, rest.extra]);
const pendingText = (amount: string) => fill(t("give_back.pending"), { amount: money(amount) });

/** Why a press, or a Check again on it, did not give everything back, for the foot's message. */
function pressRefusal(step: Done): Pick<RefundFoot, "error" | "recovery"> {
  const { outcome, notice, refused, withApprover } = step;
  const { refusal } = outcome;
  const said =
    refusal === null
      ? null
      : (recoveryText(refusal) ??
        codeMessage(
          refusalForDisplay(refusal.code, withApprover === true),
          currentLocale(),
          refusal.params,
        ));
  return {
    error: [
      said,
      said !== null && outcome.refusalReason === "provider_balance_unavailable"
        ? t("refund.provider_balance_unavailable")
        : null,
      notice,
    ]
      .filter((line) => line !== null)
      .join(" "),
    recovery: recoveryLinkOf(refusal ?? refused ?? null),
  };
}

const filedCorrections = ({ outcome }: Done) =>
  outcome.parts.filter((part) => part.kind === "correction" && part.state === "completed");

// An answer carries `corrective` only for a filed full invoice's corrective (`SentCorrective`),
// which a receipt made a full invoice gets although staff opened the receipt.
const filedAsInvoice = (corrected: ReturnType<typeof filedCorrections>, fullInvoice: boolean) =>
  fullInvoice || corrected.some((part) => part.corrective !== undefined);

/** What the red line says of the receipts the press's filings printed. */
const printerRefusal = (step: Done): string =>
  filedCorrections(step)
    .map((part) => filingReceiptNote(part.receiptPrint, step.printer))
    .find(Boolean) ?? "";

/** Where a press's filed full invoice correctives went: in Find a bill unless the box is sending
 * or has sent its corrective invoice. A full invoice's includes a receipt's correction filed
 * against the full invoice it was made into. */
function correctionLines(step: Done, fullInvoice: boolean) {
  const corrected = filedCorrections(step);
  if (corrected.length === 0) return [];
  const filedInvoice = filedAsInvoice(corrected, fullInvoice);
  const cancelled = corrected.every((part) => part.cancellation === true);
  return [
    ...corrected.flatMap(({ corrective, cancellation }) =>
      corrective === undefined ? [] : [correctiveNumber(corrective, cancellation === true)],
    ),
    ...correctiveLines(
      corrected.map((part) => part.corrective),
      filedInvoice
        ? cancelled
          ? "give_back.print_later_cancellation_invoice"
          : "give_back.print_later_invoice"
        : null,
    ),
  ];
}

const returnedOf = ({ refusal }: GiveBackOutcome) =>
  refusal?.code === "tender.refunded_elsewhere" ? String(refusal.params.money) : undefined;
/** How a press ended, for the result layout. */
function pressEnding(step: Done, way: GiveBackWay | undefined, fullInvoice: boolean): RefundEnding {
  const { outcome } = step;
  const title = pressTitle(step);
  const given = givenBack(step, way);
  const waiting = title.title === "give_back.result_waiting";
  const pending = atCard(outcome);
  const rest = restAmount(outcome);
  return {
    ...title,
    heading: waiting
      ? fill(t("give_back.waiting_amount"), { amount: money(sumOf([pending, rest])) })
      : refundedHeading(given, step.manualConfirmed, returnedOf(outcome)),
    now: [
      ...given.filter((part) => part.way === "cash").map((part) => cashToHandOver(part.amount)),
      ...(unrecorded(outcome) ? [t("give_back.not_recorded")] : []),
    ],
    details: [
      ...(waiting ? refundedLines(given) : []),
      ...(outcome.underWay === null
        ? []
        : [html`<p data-under-way>${t("give_back.under_way")}</p>`]),
      ...(positive(pending)
        ? [step.unanswered ? t("give_back.pending_unanswered") : pendingText(pending)]
        : []),
      ...(outcome.rest === null || restReady(outcome)
        ? []
        : [fill(t("give_back.rest"), { amount: money(rest) })]),
      ...correctionLines(step, fullInvoice),
    ],
  };
}

export const sendAgain = (sending: boolean, resend: () => void) =>
  html`<wt-button
    variant="primary"
    data-send-again
    ${ignoreEarlyPress()}
    .loading=${sending}
    .disabled=${sending}
    @click=${resend}
    >${t("give_back.send_again")}</wt-button
  >`;

/** A press whose answer was lost: sending it again reuses its ids, so nothing goes back twice. */
export function lostStep(
  step: Extract<Step, { kind: "lost" }>,
  way: GiveBackWay | undefined,
  sending: boolean,
  on: { close: () => void; resend: () => void },
  cancelSlot?: "cancel",
): { body: TemplateResult; footer: RefundFoot } {
  const said =
    step.said ??
    (step.refusal === null
      ? t("give_back.lost")
      : (recoveryText(step.refusal) ??
        codeMessage(step.refusal.code, currentLocale(), step.refusal.params)));
  const named = step.cashInstead ? t("give_back.method_cash") : way && wayName(way);
  return {
    body:
      step.amount === undefined
        ? html``
        : html`<div class="body-step" data-lost>
            <p class="total">${money(step.amount)}</p>
            ${named === undefined ? nothing : html`<p>${named}</p>`}
          </div>`,
    footer: {
      error: said,
      recovery: recoveryLinkOf(step.refusal),
      main: sendAgain(sending, on.resend),
      others: [
        html`<wt-button
          variant="secondary"
          slot=${cancelSlot ?? nothing}
          data-close
          @click=${on.close}
          >${t("action.cancel")}</wt-button
        >`,
      ],
    },
  };
}

/** A rest no card refund waits for any more: it goes when staff press for it. */
const restReady = (outcome: GiveBackOutcome) =>
  outcome.rest !== null &&
  !outcome.parts.some((part) => part.state === "pending" && part.kind !== "correction");

/** Whether a card refund in `outcome` still waits for the card company. */
export const waitsForCard = (outcome: GiveBackOutcome) =>
  outcome.refusal === null &&
  (outcome.rest !== null ||
    outcome.parts.some((part) => part.state === "pending" && part.kind !== "correction"));

/** How the press ended, or the under-way view, told what else the press did. That view brings its
 * own steps and, once its correction has ended, how the whole refund did. */
export function doneStep(
  step: Done,
  way: GiveBackWay | undefined,
  sending: boolean,
  on: { close: () => void; findBill: () => void; checkAgain: () => void },
  underWay: ((earlier: EarlierPress) => TemplateResult) | undefined,
  fullInvoice = false,
  receiptPrinter?: RoleEquipment,
  cancelCollectionId?: string,
): { body: TemplateResult; footer?: RefundFoot } {
  step.printer ??= receiptPrinter;
  const { outcome } = step;
  const cancelled =
    cancelCollectionId && outcome.parts.some((part) => part.refundId || part.correctionId);
  if (underWay !== undefined) {
    return {
      body: underWay({
        collectionCancelled: !!cancelled,
        given: givenBack(step, way),
        cash: correctionCash(outcome),
        foot: pressRefusal(step),
      }),
    };
  }
  const ending = pressEnding(step, way, fullInvoice);
  if (cancelled) {
    const owed = sumOf(
      outcome.parts
        .filter((part) => part.state === "failed")
        .map((part) => part.left ?? part.amount),
    );
    ending.now.unshift(...cancellationLines(owed, returnedOf(outcome)));
  }
  const body = refundResult(ending);
  const refused = pressRefusal(step);
  const said = {
    ...refused,
    error: refusalLines(refused.error, printerRefusal(step)).filter((l) => l !== ending.heading),
  };
  if (!waitsForCard(outcome)) return { body, footer: endedFoot(on, said, sending) };
  return {
    body,
    footer: {
      ...said,
      main: html`<wt-button
        variant="primary"
        data-check-again
        ${ignoreEarlyPress()}
        .loading=${sending}
        .disabled=${sending}
        @click=${on.checkAgain}
        >${t(restReady(outcome) ? "give_back.send_rest" : "give_back.check_again")}</wt-button
      >`,
      others: [backToReceipt(on.close, "secondary", { disabled: sending })],
    },
  };
}

const balanceReason = (reason: TenderRefundView["refusalReason"]) =>
  reason === undefined ? [] : [t(`refund.${reason}`)];

/** The outcome once Check again asked about the card refund it waits for: still waiting, failed (the
 * rest is dropped), or through. */
export function afterCheck(asked: Done, check: RestCheck): Done {
  const { outcome } = asked;
  const { state } = check;
  const step: Done = { ...asked, notice: null, refused: undefined, unanswered: undefined };
  if (state === "pending") return { ...step, unanswered: true };
  const parts = outcome.parts.map((part) =>
    part.state === "pending" && part.kind !== "correction"
      ? { ...part, state: state === "failed" ? ("failed" as const) : ("completed" as const) }
      : part,
  );
  if (state === "completed") return { ...step, outcome: { ...outcome, parts } };
  const refusal = { code: "tender.refunded_elsewhere", params: { money: check.returned } };
  if (check.returned) return { ...step, outcome: { ...outcome, parts, rest: null, refusal } };
  return {
    ...step,
    notice: [
      outcome.rest === null
        ? codeMessage("give_back.refund_failed", currentLocale())
        : t("give_back.rest_failed"),
      ...balanceReason(check.refusalReason),
    ].join(" "),
    outcome: { ...outcome, parts, rest: null },
  };
}

/** What is said when a Check again was refused or got no answer: asking again is always safe, and
 * the money it asks about may already be back. */
export function checkRefusalText(refusal: ReturnType<typeof refusalOf>): string {
  if (refusal.code === "approvers") return t("give_back.uw_approvers_failed");
  if (refusal.code === "busy") return t("give_back.busy");
  if (refusal.code === "network" || refusal.code === "storage") return t("give_back.uw_unknown");
  return recoveryText(refusal) ?? codeMessage(refusal.code, currentLocale(), refusal);
}

/** What the card company answered about a refund asked about again. */
export function askedAgainText(refund: RefundAskedAgain): string {
  if (refund.returned) return elsewhereText(refund.returned);
  if (refund.state === "failed")
    return [t("tender_refund.failed"), ...balanceReason(refund.refusalReason)].join(" ");
  const back = money(sumOf([refund.appliedAmount, refund.tipAmount]));
  return cardBack(back, refundCardDigits(refund.last4));
}

/** Check again on the choices: reads the receipt and, while a card refund on it waits and the window
 * is still `open`, has the box ask the card company again. Answers what to say, and the receipt as
 * last read. */
export async function checkReceipt(
  from: {
    api: Pick<TillApi, "readGiveBack" | "getRefundableTenders">;
    refunds: TenderRefundSession;
    saleId: string;
    capabilities: readonly string[];
  },
  open: () => boolean,
  override?: Override,
): Promise<{ view: GiveBackView | null; status: string }> {
  const read = () => from.api.readGiveBack(from.saleId, {});
  let view: GiveBackView;
  try {
    view = await read();
  } catch (error) {
    if (refusalOf(error).code !== "network") throw error;
    return { view: null, status: t("give_back.read_failed") };
  }
  if (!view.ways.some((way) => way.pending)) return { view, status: "" };
  const tenders = await from.api.getRefundableTenders(
    from.saleId,
    view.underWay === null ? {} : { invoiceCorrectionId: view.underWay.id },
  );
  const answers = await from.refunds.askAgain(tenders, from.capabilities, override, open);
  const said = answers.filter((refund) => refund.state !== "pending").map(askedAgainText);
  if (said.length > 0)
    try {
      view = await read();
    } catch {
      return { view, status: [...said, t("tender_refund.read_failed")].join(" ") };
    }
  if (view.ways.some((way) => way.pending)) said.push(t("give_back.pending_unanswered"));
  return { view, status: said.join(" ") };
}

/** The lost step for a press saved earlier, with what the server answered it last. */
const lostFor = (sent: GiveBackSent): Extract<Step, { kind: "lost" }> => ({
  kind: "lost",
  way: sent.request.cashInstead ? "cash" : sent.request.way,
  ...(sent.request.cashInstead && { cashInstead: true }),
  needs: sent.needs,
  refusal: sent.refusal,
  ids: sent.submissionIds,
  amount: sentNow(sent),
  press: { refundsSeen: sent.refundsSeen, manualConfirmed: sent.manualConfirmed },
});

/** `saved`, unless it is another press than the one `ids` name. */
const ownPress = (saved: GiveBackSent | null | undefined, ids: GiveBackSubmissionIds | null) =>
  saved && (ids === null || sameIds(saved.submissionIds, ids)) ? saved : null;

/** A press whose answer is not known: `saved`, the press this device holds, else the one `lost`
 * shows. */
export const lostAfter = (
  sending: Pick<Sending, "way" | "needs" | "before">,
  saved: GiveBackSent | null | undefined,
  lost: Extract<Step, { kind: "lost" }> | null = null,
): Extract<Step, { kind: "lost" }> => {
  const ids = lost?.ids ?? null;
  const own = ownPress(saved, ids);
  return {
    ...(own === null
      ? {
          kind: "lost",
          way: sending.way,
          ...(lost?.cashInstead && { cashInstead: true }),
          needs: sending.needs,
          refusal: null,
          ids,
          ...(lost?.amount !== undefined && { amount: lost.amount }),
          press: lost?.press,
        }
      : lostFor(own)),
    before: sending.before,
  };
};

/** Whether a refused Send again is answered by `resendRefused`, not back on the form. A confirmed
 * refund's change goes back, to say if there is another, unless the receipt is unread. */
export const resendEnds = (
  step: Extract<Step, { kind: "lost" }>,
  refusal: { code: string; field?: unknown },
  view: GiveBackView | null,
): boolean =>
  view === null ||
  (!!step.press?.manualConfirmed && !provesNothing(refusal.code, refusal.field)) ||
  (!(refusal.code === "give_back.changed" && step.press?.manualConfirmed) &&
    (view.underWay !== null || step.before !== undefined));

/** While the refused press may be written (it is still saved, or the refusal does not prove that
 * nothing went back) it stays the only thing to send, under its ids. Otherwise the rest it sent
 * waits to be sent again while this device keeps it, `notice` saying why, and any other press ends. */
export function resendRefused(
  step: Extract<Step, { kind: "lost" }>,
  refusal: ReturnType<typeof refusalOf>,
  saved: SavedGiveBack | null,
  notice: string,
): Step {
  const { code } = refusal;
  if (ownPress(saved?.sent, step.ids) !== null || !provesNothing(code, refusal.field))
    return { ...lostAfter(step, saved?.sent, step), said: checkRefusalText(refusal) };
  const { way, before } = step;
  const rest = (before !== undefined && saved?.rest?.request) || null;
  return {
    kind: "done",
    way,
    before,
    manualConfirmed: step.press?.manualConfirmed,
    ...(rest === null ? { notice: null } : { notice, refused: refusal }),
    outcome: {
      parts: [],
      refusal: rest === null ? { code, params: { ...refusal } } : null,
      underWay: null,
      rest,
    },
  };
}

/** A send's refusal: this device's own when its saved attempt stopped it (storage that cannot be
 * used, or a send already out on the receipt), otherwise the server's. */
export const sendRefusalOf = (error: unknown) =>
  error instanceof TenderRefundAttemptError
    ? { code: error.kind === "storage" || error.kind === "busy" ? error.kind : "network" }
    : refusalOf(error);

/** Why the receipt could not be read. */
export const readRefusalOf = (error: unknown): ReturnType<typeof refusalOf> =>
  failedTillRead(error, "give_back.read_failed") === "box-unreachable"
    ? { code: "network" }
    : refusalOf(error, false);

/** What the window opens on for what this device saved: the press whose answer is not known, or the
 * card refund a rest waits for, if any, and the rest; null when nothing is saved. */
export function savedStep(saved: SavedGiveBack | null): Step | null {
  if (saved?.sent) return { ...lostFor(saved.sent), before: givenBefore(saved) };
  if (!saved?.rest) return null;
  const { way, amount, waitFor, given: before, request, left } = saved.rest;
  return {
    kind: "done",
    way,
    before,
    notice: null,
    outcome: {
      parts:
        waitFor === undefined
          ? []
          : [
              {
                kind: "refund",
                amount,
                state: "pending",
                refundId: waitFor,
                ...(left !== undefined && { left }),
              },
            ],
      refusal: null,
      underWay: null,
      rest: request,
    },
  };
}

/** An answer whose every part is still to start: the press's first send is still writing, so
 * nothing is known yet. */
export const stillStarting = (outcome: GiveBackOutcome) =>
  outcome.rest === null &&
  outcome.refusal === null &&
  outcome.parts.every((part) => part.state === "not_started");

export const approvalPrompt = (
  cashInstead: boolean,
  rights: readonly GiveBackRight[] = [],
): StringKey =>
  cashInstead && rights.length === 1 && rights[0] === "sale.refund"
    ? "refund_payout.pin"
    : "give_back.approval_prompt";
/** The rights an approver must hold for a send refused for one: those the preview named, and the
 * one the refusal names. */
export function approverRights(
  needs: readonly GiveBackRight[],
  permission: unknown,
): GiveBackRight[] {
  const named: GiveBackRight[] =
    permission === "payment.take" || permission === "sale.refund" || permission === "sale.rectify"
      ? [permission]
      : [];
  const rights = [...new Set([...needs, ...named])];
  return rights.length > 0 ? rights : ["sale.refund"];
}
