import { rememberRefundDrawer } from "@waitron/ui";
import { compareDecimal, decimal, sumDecimals } from "@waitron/shared";
import type { TillApi } from "../api/client.js";
import type {
  GiveBackAsk,
  GiveBackOutcome,
  GiveBackPreview,
  GiveBackRequest,
  GiveBackRight,
  GiveBackSubmissionIds,
  GiveBackWrite,
} from "../api/give-back-types.js";
import type { TenderRefundView } from "../api/tender-refund-types.js";
import {
  TenderRefundAttemptError,
  fail,
  scopePrefix,
  stillSaved,
  withJournalStorage,
  writeVerified,
  type TenderRefundScope,
} from "./tender-refund.js";

export interface GiveBackSent extends GiveBackAsk {
  submissionIds: GiveBackSubmissionIds;
  /** The rights the preview said an approver must hold, asked for again on a resend. */
  needs: GiveBackRight[];
  /** No write is possible yet under these ids. A confirmed terminal payout still needs recording. */
  firstSendRefused: boolean;
  /** The server's last refusal of this press, when it answered with one. */
  refusal: { code: string; params: Record<string, unknown> } | null;
}
/** A card refund waiting for the card company (`waitFor`), the part of the press still to send
 * (`request`), or both. */
export interface GiveBackRest {
  request: GiveBackRequest | null;
  reasonId: string;
  note: string | null;
  waitFor?: string;
  /** What waits for the card company, and the payment it goes back to. */
  amount: string;
  /** What the press never sent beside what waits, when anything: it does not go back. */
  left?: string;
  way: string;
  /** What this refund had already given back, to the same payment; absent when nothing. */
  given?: string;
  /** The refunds its press had seen, and those the press made. */
  refundsSeen: string[];
}
export interface SavedGiveBack {
  saleId: string;
  /** The press whose outcome is not known yet; sent again under the same ids. */
  sent: GiveBackSent | null;
  rest: GiveBackRest | null;
}
/** What went back before `sent`, when it sends the rest saved beside it: a rest is sent only once the
 * card refund it waited for is through. */
export function givenBefore({ sent, rest }: SavedGiveBack): string | undefined {
  if (rest === null || JSON.stringify(sent?.request) !== JSON.stringify(rest.request))
    return undefined;
  return sumDecimals([decimal(rest.given ?? "0.00"), decimal(rest.amount)]);
}
type RefundAnswer = Pick<TenderRefundView, "refusalReason" | "returned"> & { state: string };
export type RestCheck =
  | { state: "pending" }
  | (RefundAnswer & { state: "failed" })
  | { state: "completed"; preview: GiveBackPreview | null };

type GiveBackApi = Pick<TillApi, "giveBack" | "previewGiveBack"> & {
  getTenderRefund(refundId: string, options: object): Promise<RefundAnswer>;
  retryTenderRefund(refundId: string, override?: GiveBackWrite["override"]): Promise<RefundAnswer>;
};

/**
 * These refusals prove no money went back under this press. A newly found return can leave
 * a failed attempt and a discarded correction under the press's ids.
 * `venue.time_zone_not_ready` is in no set here: a card reader's first part commits its refund
 * before `requireEconomicWrite` can raise it (apps/server/src/tender-refund-sends.ts).
 */
const PROVES_NOTHING = new Set([
  "drawer.assignment_changed",
  "give_back.changed",
  "sale.correction_not_admitted",
  "fiscal.taxpayer_domicile_missing",
  "invoice_correction.already_open",
  "invoice_correction.refund_pending",
  "tender.refund_in_progress",
  "tender.refund_of_advance",
  "tender.refunded_elsewhere",
  "advance.taken_off_final_invoice",
  "clock.unconfirmed",
  "sif.allocation_invalid",
]);
/** Whether a refusal proves it on any send. One about a cancellation's order is raised only when
 * nothing is stored under the press's ids. */
export const provesNothing = (code: string, field: unknown) =>
  PROVES_NOTHING.has(code) || field === "cancelCollectionId";
/** These prove it only on a first send, where the server raises them before it writes. */
const FIRST_SEND_PROVES_NOTHING = new Set([
  "bill.refund_in_progress",
  "bill.refund_confirmed",
  "bill.refund_not_sent",
  "invoice_delivery.printer_invalid",
  "invoice_delivery.email_unavailable",
  "management.request_invalid",
]);
/** Refusals a resend can meet too; on a first send they prove nothing, as the PIN and rights are
 * checked before anything is written. */
const FIRST_SEND_REFUSALS = new Set([
  "authorization.not_permitted",
  "pin.invalid",
  "pin.throttled",
]);

function fingerprint(ask: GiveBackAsk): string {
  const { request } = ask;
  const allocationKey = (allocation: GiveBackRequest["allocation"]) =>
    allocation === undefined
      ? null
      : Object.keys(allocation)
          .sort()
          .map((id) => [id, allocation[id]!.count, allocation[id]!.cents]);
  return JSON.stringify([
    {
      ...request,
      lineIds: request.lineIds === undefined ? null : [...request.lineIds].sort(),
      ...(request.portionCounts === undefined
        ? {}
        : {
            portionCounts: Object.entries(request.portionCounts).sort(([a], [b]) =>
              a.localeCompare(b),
            ),
          }),
      ...(request.allocation === undefined
        ? {}
        : { allocation: allocationKey(request.allocation) }),
    },
    ask.drawer,
    ask.reasonId,
    ask.note,
    ask.expected.map((part) =>
      part.kind === "correction" && part.allocation !== undefined
        ? { ...part, lineIds: [...part.lineIds].sort(), allocation: allocationKey(part.allocation) }
        : part,
    ),
    ask.manualConfirmed === true,
    ask.manualConfirmed && ask.leftUnderWay,
    ask.outsideNote,
  ]);
}
const freshIds = (): GiveBackSubmissionIds => ({
  refund: crypto.randomUUID(),
  extra: crypto.randomUUID(),
  correction: crypto.randomUUID(),
  leg: crypto.randomUUID(),
});
const confirmedPress = (ask: GiveBackAsk, needs: GiveBackRight[]): GiveBackSent => ({
  ...ask,
  needs,
  manualConfirmed: true,
  submissionIds: freshIds(),
  firstSendRefused: true,
  refusal: null,
});
const refusalOf = (error: unknown) => {
  if (error === null || typeof error !== "object" || !("code" in error)) return null;
  const { code, ...params } = error as Record<string, unknown>;
  delete params.status;
  return typeof code === "string" ? { code, params } : null;
};
const waitingKinds = new Set(["refund", "extra"]);
export const sameIds = (a: GiveBackSubmissionIds, b: GiveBackSubmissionIds) =>
  a.refund === b.refund && a.extra === b.extra && a.correction === b.correction && a.leg === b.leg;

/**
 * Give money back's saved attempt, in the refund journal so signing out clears it with the rest:
 * each press is saved with its ids before it is sent, so a lost answer is sent again under them and
 * the server answers it from what it stored. A rest, the part of a card reader's press not yet
 * sent, is saved whether or not a card refund still waits, and gets ids of its own when first sent.
 * One send at a time on each receipt.
 */
export class GiveBackSession {
  /** The receipts with a send out: one at a time on each. */
  readonly #busy = new Set<string>();
  /** How each receipt's last press ended once it is no longer saved, under that press's ids, so a
   * window opened on its Send again before the answer came shows that answer instead of sending. */
  readonly #settled = new Map<
    string,
    { ids: GiveBackSubmissionIds } & ({ answer: GiveBackOutcome } | { error: unknown })
  >();
  constructor(
    private readonly scope: TenderRefundScope,
    private readonly api: GiveBackApi,
    private readonly storage?: Storage,
  ) {}

  #key(saleId: string): string {
    return `${scopePrefix(this.scope)}${JSON.stringify(["give-back", saleId])}`;
  }

  read(saleId: string): SavedGiveBack | null {
    return withJournalStorage(this.storage, (storage) => {
      const raw = storage.getItem(this.#key(saleId));
      if (raw === null) return null;
      const saved = JSON.parse(raw) as { version: unknown } & SavedGiveBack;
      if (saved.version !== 1 || saved.saleId !== saleId) return fail("storage");
      return { saleId, sent: saved.sent, rest: saved.rest };
    });
  }

  #write(saved: SavedGiveBack | null, saleId: string): void {
    withJournalStorage(this.storage, (storage) => {
      if (saved === null) storage.removeItem(this.#key(saleId));
      else writeVerified(storage, this.#key(saleId), JSON.stringify({ version: 1, ...saved }));
    });
  }

  async #run<T>(saleId: string, work: () => Promise<T>): Promise<T> {
    if (this.#busy.has(saleId)) return fail("busy");
    this.#busy.add(saleId);
    try {
      return await work();
    } finally {
      this.#busy.delete(saleId);
    }
  }

  async #send(
    saleId: string,
    saved: SavedGiveBack,
    override: GiveBackWrite["override"],
    fresh: boolean,
  ): Promise<GiveBackOutcome> {
    const sent = saved.sent!;
    const firstSend = fresh || sent.firstSendRefused;
    const { request, reasonId, note, expected, refundsSeen, manualConfirmed, submissionIds } = sent;
    const { outsideNote } = sent;
    // Once out, the press may be written, so until its answer it is not one to forget.
    if (sent.firstSendRefused)
      this.#write({ ...saved, sent: { ...sent, firstSendRefused: false, refusal: null } }, saleId);
    let answer: GiveBackOutcome;
    try {
      answer = await this.api.giveBack(saleId, {
        request,
        ...(sent.drawer && { drawer: sent.drawer }),
        reasonId,
        note,
        ...(outsideNote && { outsideNote }),
        expected,
        ...(sent.returned && { returned: sent.returned }),
        refundsSeen,
        ...(manualConfirmed && { leftUnderWay: sent.leftUnderWay }),
        ...(manualConfirmed === undefined ? {} : { manualConfirmed }),
        submissionIds,
        ...(override === undefined ? {} : { override }),
      });
    } catch (error) {
      const refusal = refusalOf(error);
      const code = refusal?.code ?? "";
      const proves =
        provesNothing(code, refusal?.params.field) ||
        (firstSend && FIRST_SEND_PROVES_NOTHING.has(code));
      const firstSendRefused = firstSend && FIRST_SEND_REFUSALS.has(code);
      if (proves && sent.manualConfirmed) {
        this.#settle(saleId, submissionIds.refund, {
          ...saved,
          sent: confirmedPress(sent, sent.needs),
        });
        throw error;
      }
      const left = { ...saved, sent: proves ? null : { ...sent, firstSendRefused, refusal } };
      this.#settle(saleId, submissionIds.refund, proves && saved.rest === null ? null : left);
      if (proves) this.#settled.set(saleId, { ids: submissionIds, error });
      throw error;
    }
    if (sent.drawer && answer.parts.some((part) => part.state === "completed"))
      rememberRefundDrawer(sent.drawer);
    this.#settled.set(saleId, { ids: submissionIds, answer });
    this.#keep(saved, sent, answer);
    return answer;
  }

  /** Saves what an answer leaves, while the press or rest saved is still the one `id` names. The
   * answer is what staff must see: one that cannot be saved leaves the entry to be asked again. */
  #settle(saleId: string, id: string | undefined, left: SavedGiveBack | null): void {
    const idOf = (saved: SavedGiveBack | null) =>
      saved?.sent?.submissionIds.refund ?? saved?.rest?.waitFor;
    if (!stillSaved(() => idOf(this.read(saleId)), id)) return;
    try {
      this.#write(left, saleId);
    } catch {
      // The entry stays.
    }
  }

  /** What to keep once the server answered: a card refund still waiting, a rest, or a press whose
   * first send is still writing on the card reader (every part not started). */
  #keep(saved: SavedGiveBack, sent: GiveBackSent, answer: GiveBackOutcome): void {
    const { saleId } = saved;
    if (
      answer.rest === null &&
      answer.refusal === null &&
      answer.parts.every((part) => part.state === "not_started")
    )
      return;
    const waiting = answer.parts.filter(
      (part) => part.state === "pending" && waitingKinds.has(part.kind),
    );
    const waitFor = waiting.find((part) => part.refundId !== undefined)?.refundId;
    const given = sumDecimals([
      decimal(givenBefore(saved) ?? "0.00"),
      ...answer.parts
        .filter((part) => part.state === "completed")
        .map((part) => decimal(part.amount)),
    ]);
    this.#settle(
      saleId,
      sent.submissionIds.refund,
      answer.refusal !== null || (waitFor === undefined && answer.rest === null)
        ? null
        : {
            saleId,
            sent: null,
            rest: {
              request: answer.rest,
              reasonId: sent.reasonId,
              note: sent.note,
              ...(waitFor === undefined ? {} : { waitFor }),
              amount: sumDecimals(waiting.map((part) => decimal(part.amount))),
              ...(waiting.some((part) => part.left !== undefined) && {
                left: sumDecimals(waiting.map((part) => decimal(part.left ?? "0.00"))),
              }),
              way: sent.request.way,
              refundsSeen: [
                ...sent.refundsSeen,
                ...answer.parts.flatMap(({ refundId, moreRefundIds = [] }) =>
                  refundId === undefined ? [] : [refundId, ...moreRefundIds],
                ),
              ],
              ...(compareDecimal(given, decimal("0")) > 0 && { given }),
            },
          },
    );
  }

  /** Sends `ask`, or, while an earlier press of the same `ask` got no answer, sends that again. */
  submit(
    saleId: string,
    ask: GiveBackAsk,
    override?: GiveBackWrite["override"],
    needs: GiveBackRight[] = [],
  ): Promise<GiveBackOutcome> {
    this.#settled.delete(saleId);
    return this.#run(saleId, () => {
      const saved = this.read(saleId);
      if (saved?.sent) {
        if (fingerprint(saved.sent) === fingerprint(ask))
          return this.#send(saleId, saved, override, false);
        if (saved.sent.manualConfirmed || !saved.sent.firstSendRefused) return fail("locked");
      }
      const next: SavedGiveBack = {
        saleId,
        sent: { ...ask, submissionIds: freshIds(), needs, firstSendRefused: false, refusal: null },
        rest: saved?.rest ?? null,
      };
      this.#write(next, saleId);
      return this.#send(saleId, next, override, true);
    });
  }

  /** Sends the press whose answer was lost again, under its ids. With `ids`, only the press they
   * name is sent; once its answer has come and it is no longer saved, answers as that answer did,
   * sending nothing. */
  resend(
    saleId: string,
    override?: GiveBackWrite["override"],
    ids: GiveBackSubmissionIds | null = null,
  ): Promise<GiveBackOutcome> {
    return this.#run(saleId, async () => {
      const saved = this.read(saleId);
      if (!saved?.sent || (ids !== null && !sameIds(saved.sent.submissionIds, ids))) {
        const settled = this.#settled.get(saleId);
        if (settled === undefined || ids === null || !sameIds(settled.ids, ids))
          return fail("missing");
        if ("error" in settled) throw settled.error;
        return settled.answer;
      }
      return this.#send(saleId, saved, override, false);
    });
  }

  keepTerminal(
    saleId: string,
    { ask, needs }: { ask: GiveBackAsk; needs: GiveBackRight[] },
    confirmed = true,
  ): void {
    try {
      const saved = this.read(saleId);
      if (!confirmed) {
        if (
          saved?.sent?.firstSendRefused &&
          saved.sent.manualConfirmed &&
          fingerprint(saved.sent) === fingerprint({ ...ask, manualConfirmed: true })
        )
          this.#write(saved.rest === null ? null : { ...saved, sent: null }, saleId);
      } else if (!saved?.sent)
        this.#write(
          { saleId, rest: saved?.rest ?? null, sent: confirmedPress(ask, needs) },
          saleId,
        );
    } catch {
      // The window still holds the confirmed request if storage is unavailable.
    }
  }

  /** Forgets a press only a first send's refusal for a right or a PIN answered, which wrote
   * nothing; any other saved press is kept. */
  abandon(saleId: string): void {
    const saved = this.read(saleId);
    if (saved?.sent?.firstSendRefused && !saved.sent.manualConfirmed)
      this.#write(saved.rest === null ? null : { ...saved, sent: null }, saleId);
  }

  /** The refund's state. While it waits and the window is still `open`, the box asks the card
   * company again under the refund's own id, so nothing goes back twice. */
  async #askAgain(
    refundId: string,
    override: GiveBackWrite["override"],
    open: () => boolean,
  ): Promise<RefundAnswer> {
    const known = await this.api.getTenderRefund(refundId, {});
    return known.state === "pending" && open()
      ? this.api.retryTenderRefund(refundId, override)
      : known;
  }

  /** Whether the waiting card refund, if any, is done, asking the card company again while it is
   * not, and, once it is, what any rest would do. A settled refund with nothing to follow is
   * forgotten. */
  checkRest(
    saleId: string,
    override?: GiveBackWrite["override"],
    open = () => true,
  ): Promise<RestCheck> {
    return this.#run(saleId, async () => {
      const rest = this.read(saleId)?.rest ?? fail("missing");
      const { state, ...why }: RefundAnswer =
        rest.waitFor === undefined
          ? { state: "completed" }
          : await this.#askAgain(rest.waitFor, override, open);
      if (state === "pending") return { state };
      if (state === "failed" || rest.request === null) this.#settle(saleId, rest.waitFor, null);
      if (state === "failed") return { state, ...why };
      return {
        state: "completed",
        preview:
          rest.request === null ? null : await this.api.previewGiveBack(saleId, rest.request),
      };
    });
  }

  /** Sends the rest as `preview` showed it, under ids of its own. `reread`: the refunds on the receipt
   * as read again since a send of this rest was refused as changed. */
  sendRest(
    saleId: string,
    preview: GiveBackPreview,
    reread?: string[],
    override?: GiveBackWrite["override"],
  ): Promise<GiveBackOutcome> {
    const rest = this.read(saleId)?.rest;
    if (!rest?.request) return Promise.reject(new TenderRefundAttemptError("missing"));
    // Only a card reader's press leaves a rest: a hand-keyed or cash press writes every part at once.
    const { request, reasonId, note } = rest;
    return this.submit(
      saleId,
      {
        request,
        reasonId,
        note,
        expected: preview.parts,
        ...(preview.returned && { returned: preview.returned }),
        refundsSeen: reread ?? rest.refundsSeen,
        leftUnderWay: preview.leftUnderWay,
      },
      override,
      preview.needs,
    );
  }
}
