import { MONEY_SCALE, compareDecimal, decimal, toScale } from "@waitron/shared";
import type { TillApi } from "../api/client.js";
import type {
  RefundableTender,
  TenderRefundRequest,
  TenderRefundView,
} from "../api/tender-refund-types.js";
import { parseDecimalInput } from "@waitron/ui";
import { REASON_MAX, moneyPlus, refusalOf } from "./bill-payment.js";

export interface TenderRefundScope {
  deviceId: string;
  personId: string;
}
type TenderRefundAsk = Omit<TenderRefundRequest, "submissionId" | "override">;
export interface SavedTenderRefund {
  saleId: string;
  request: Omit<TenderRefundRequest, "override">;
  refundId: string | null;
  /** The sale whose refund address the request is sent to and which the box records it against,
   * when its payment is a deposit's `saleId` took off rather than `saleId`'s own. */
  paidOn?: string;
}
/** The card company's answer about a refund asked about again, and the card it goes back to. */
export type RefundAskedAgain = TenderRefundView & Pick<RefundableTender, "last4">;
type RefundApi = Pick<TillApi, "refundTransaction" | "getTenderRefund" | "retryTenderRefund">;

export class TenderRefundAttemptError extends Error {
  constructor(readonly kind: "storage" | "locked" | "mismatch" | "busy" | "missing" | "invalid") {
    super(`Tender refund ${kind}`);
  }
}

const PREFIX = "waitron.tender-refund:";
export const fail = (kind: TenderRefundAttemptError["kind"]): never => {
  throw new TenderRefundAttemptError(kind);
};
/** Every journal entry of `scope` starts with this, so `clear` wipes them all. */
export const scopePrefix = (scope: TenderRefundScope) =>
  `${PREFIX}${JSON.stringify([scope.deviceId, scope.personId])}:`;
const keyFor = (scope: TenderRefundScope, saleId: string) =>
  `${scopePrefix(scope)}${JSON.stringify(saleId)}`;

/** Whether money can go back to this payment's method: `other` is a booking's payment, which goes
 * back in cash or outside Waitron. */
export const refundableMethod = ({ method }: Pick<RefundableTender, "method">): boolean =>
  method === "cash" || method === "card" || method === "other";

/** Whether a device with `capabilities` may give money back to this payment's method. */
export function refundMethodAllowed(
  row: Pick<RefundableTender, "method" | "manual">,
  capabilities: readonly string[],
): boolean {
  return (
    row.method === "other" ||
    row.method === "outside_waitron" ||
    (refundableMethod(row) &&
      capabilities.includes(
        row.method !== "card"
          ? "take-cash"
          : row.manual
            ? "hand-keyed-card-payment"
            : "integrated-card-payment",
      ))
  );
}

export function tenderRefundAmount(value: string): string | null {
  const parsed = typeof value === "string" ? parseDecimalInput(value) : null;
  return parsed !== null && /^\d{1,12}(\.\d{1,2})?$/.test(parsed)
    ? toScale(decimal(parsed.replace(/^0+(?=\d)/, "")), MONEY_SCALE)
    : null;
}

export function withJournalStorage<T>(
  storage: Storage | undefined,
  work: (storage: Storage) => T,
): T {
  try {
    return work(storage ?? localStorage);
  } catch {
    return fail("storage");
  }
}

/** Refuses `storage` when the entry does not read back as written, so nothing is sent unsaved. */
export function writeVerified(storage: Storage, key: string, value: string): void {
  storage.setItem(key, value);
  if (storage.getItem(key) !== value) fail("storage");
}

/** Refusals saying the server ended this person's sign-in. */
export const SIGN_IN_ENDED = new Set(["session.required", "session.not_open"]);

/** Whether what is saved is still the request `id` names, whose answer came: signing out may have
 * cleared it since, and a newer press saved its own. An unreadable entry is left: keeping it costs
 * a replay under the same id, never a second payment. */
export function stillSaved(savedId: () => string | undefined, id: string | undefined): boolean {
  try {
    return savedId() === id;
  } catch {
    return false;
  }
}

function normalized(ask: TenderRefundAsk): TenderRefundAsk {
  if (typeof ask.tenderId !== "string" || ask.tenderId === "") return fail("invalid");
  if (typeof ask.reason !== "string" || ask.reason.trim() === "" || ask.reason.length > REASON_MAX)
    return fail("invalid");
  if (ask.manualConfirmed !== undefined && typeof ask.manualConfirmed !== "boolean")
    return fail("invalid");
  const correctionId = ask.invoiceCorrectionId;
  if (correctionId !== undefined && (typeof correctionId !== "string" || correctionId === ""))
    return fail("invalid");
  const appliedAmount = tenderRefundAmount(ask.appliedAmount) ?? fail("invalid");
  const tipAmount = tenderRefundAmount(ask.tipAmount) ?? fail("invalid");
  const total = moneyPlus(appliedAmount, tipAmount);
  if (
    compareDecimal(total, decimal("0")) <= 0 ||
    compareDecimal(total, decimal("999999999999.99")) > 0
  )
    return fail("invalid");
  return {
    tenderId: ask.tenderId.toLowerCase(),
    appliedAmount,
    tipAmount,
    reason: ask.reason.trim(),
    manualConfirmed: ask.manualConfirmed === true,
    ...(correctionId === undefined ? {} : { invoiceCorrectionId: correctionId.toLowerCase() }),
  };
}

function fingerprint(ask: TenderRefundAsk): string {
  return JSON.stringify(normalized(ask));
}

/** Unknown outcomes keep the original request; a PIN exists only on the outgoing call. */
export class TenderRefundAttempts {
  constructor(private readonly storage?: Storage) {}

  #storage<T>(work: (storage: Storage) => T): T {
    return withJournalStorage(this.storage, work);
  }

  read(scope: TenderRefundScope, saleId: string): SavedTenderRefund | null {
    return this.#storage((storage) => {
      const raw = storage.getItem(keyFor(scope, saleId));
      if (raw === null) return null;
      const saved = JSON.parse(raw) as {
        version: unknown;
        saleId: unknown;
        request: TenderRefundRequest;
        refundId: unknown;
        paidOn?: unknown;
      };
      if (
        saved.version !== 1 ||
        !(
          saved.paidOn === undefined ||
          (typeof saved.paidOn === "string" && saved.paidOn !== "")
        ) ||
        saved.saleId !== saleId ||
        typeof saved.request.submissionId !== "string" ||
        saved.request.submissionId === "" ||
        !(saved.refundId === null || (typeof saved.refundId === "string" && saved.refundId !== ""))
      )
        return fail("storage");
      return {
        saleId,
        request: { ...normalized(saved.request), submissionId: saved.request.submissionId },
        refundId: saved.refundId,
        ...(saved.paidOn === undefined ? {} : { paidOn: saved.paidOn }),
      };
    });
  }

  /** The saved request for the refund `refundId` on a payment of the sale `paidOn`, under whichever
   * sale it was given back from: a deposit's refund is saved under the bill that took it off. An
   * entry that cannot be read is passed over. */
  holding(scope: TenderRefundScope, refundId: string, paidOn: string): SavedTenderRefund | null {
    const prefix = scopePrefix(scope);
    const sales = this.#storage((storage) =>
      Array.from({ length: storage.length }, (_, index) => storage.key(index))
        .filter((key): key is string => key?.startsWith(prefix) === true)
        .map((key) => key.slice(prefix.length)),
    );
    for (const sale of sales) {
      let saved: SavedTenderRefund | null;
      try {
        saved = this.read(scope, JSON.parse(sale) as string);
      } catch {
        continue;
      }
      if (saved?.refundId === refundId && (saved.paidOn ?? saved.saleId) === paidOn) return saved;
    }
    return null;
  }

  #write(scope: TenderRefundScope, sent: SavedTenderRefund): void {
    this.#storage((storage) =>
      writeVerified(storage, keyFor(scope, sent.saleId), JSON.stringify({ version: 1, ...sent })),
    );
  }

  prepare(
    scope: TenderRefundScope,
    saleId: string,
    ask: TenderRefundAsk,
    onCreated?: () => void,
    paidOn?: string,
  ): SavedTenderRefund {
    const body = normalized(ask);
    const saved = this.read(scope, saleId);
    if (saved !== null) {
      if (fingerprint(saved.request) !== fingerprint(body)) return fail("locked");
      return saved;
    }
    const sent = {
      saleId,
      request: { ...body, submissionId: crypto.randomUUID() },
      refundId: null,
      ...(paidOn === undefined ? {} : { paidOn }),
    };
    this.#write(scope, sent);
    onCreated?.();
    return sent;
  }

  answer(scope: TenderRefundScope, sent: SavedTenderRefund, result: TenderRefundView): void {
    const current = this.read(scope, sent.saleId);
    if (current === null || current.request.submissionId !== sent.request.submissionId) return;
    if (
      result.saleId !== (current.paidOn ?? sent.saleId) ||
      result.tenderId !== sent.request.tenderId ||
      result.appliedAmount !== sent.request.appliedAmount ||
      result.tipAmount !== sent.request.tipAmount ||
      !result.id ||
      (current.refundId !== null && current.refundId !== result.id) ||
      !["pending", "completed", "failed"].includes(result.state)
    )
      return fail("mismatch");
    if (result.state === "pending") this.#write(scope, { ...current, refundId: result.id });
    else this.#storage((storage) => storage.removeItem(keyFor(scope, sent.saleId)));
  }

  refused(scope: TenderRefundScope, sent: SavedTenderRefund): void {
    const current = this.read(scope, sent.saleId);
    if (current?.request.submissionId === sent.request.submissionId && current.refundId === null)
      this.#storage((storage) => storage.removeItem(keyFor(scope, sent.saleId)));
  }

  clear(scope: TenderRefundScope): void {
    this.#storage((storage) => {
      const prefix = scopePrefix(scope);
      const keys = Array.from({ length: storage.length }, (_, index) => storage.key(index));
      for (const key of keys) if (key?.startsWith(prefix)) storage.removeItem(key);
    });
  }
}

export class TenderRefundSession {
  #busy = false;
  readonly #settled = new Map<string, TenderRefundView>();
  readonly #refused = new Set<string>();
  constructor(
    private readonly scope: TenderRefundScope,
    private readonly api: RefundApi,
    private readonly attempts = new TenderRefundAttempts(),
  ) {}

  read(saleId: string): SavedTenderRefund | null {
    return this.attempts.read(this.scope, saleId);
  }

  async #run<T>(work: () => Promise<T>): Promise<T> {
    if (this.#busy) return fail("busy");
    this.#busy = true;
    try {
      return await work();
    } finally {
      this.#busy = false;
    }
  }

  async #send(
    sent: SavedTenderRefund,
    override?: TenderRefundRequest["override"],
    fresh = false,
    ended = false,
  ): Promise<TenderRefundView> {
    const id = sent.request.submissionId;
    const knownRefused = fresh || this.#refused.has(id);
    let result: TenderRefundView;
    try {
      result = await this.api.refundTransaction(sent.paidOn ?? sent.saleId, {
        ...sent.request,
        ...(override === undefined ? {} : { override }),
      });
    } catch (error) {
      const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
      this.#refused.delete(id);
      // The server refuses these only after it looks for this submission id, so such a refusal
      // proves no refund was made under it.
      if (
        typeof code === "string" &&
        (code.startsWith("invoice_correction.") ||
          (ended && code.startsWith("tender.refund")) ||
          code === "tender.refund_needs_correction" ||
          code === "tender.refund_of_advance" ||
          code === "advance.taken_off_final_invoice" ||
          code === "sale.correction_not_admitted")
      )
        this.attempts.refused(this.scope, sent);
      // A later refusal cannot establish what an earlier unknown call returned.
      else if (knownRefused) {
        if (
          code === "tender.refund_exceeds_payment" ||
          code === "tender.refund_in_progress" ||
          code === "bill.refund_in_progress" ||
          code === "bill.refund_confirmed" ||
          code === "bill.refund_not_sent" ||
          code === "give_back.changed"
        )
          this.attempts.refused(this.scope, sent);
        else if (
          code === "authorization.not_permitted" ||
          code === "tender.refund_exceeds_cancelled" ||
          code === "pin.invalid"
        )
          this.#refused.add(id);
      }
      throw error;
    }
    this.#refused.delete(id);
    this.#answer(sent, result);
    return result;
  }

  #answer(sent: SavedTenderRefund, result: TenderRefundView): void {
    const retained = this.read(sent.saleId)?.request.submissionId === sent.request.submissionId;
    this.attempts.answer(this.scope, sent, result);
    if (!retained) return;
    if (result.state === "pending") this.#settled.delete(sent.saleId);
    else this.#settled.set(sent.saleId, result);
  }

  /** `paidOn`: the deposit's sale, when `ask`'s payment is a deposit `saleId` took off. */
  submit(
    saleId: string,
    ask: TenderRefundAsk,
    override?: TenderRefundRequest["override"],
    paidOn?: string,
  ): Promise<TenderRefundView> {
    return this.#run(() => {
      let fresh = false;
      const sent = this.attempts.prepare(
        this.scope,
        saleId,
        ask,
        () => {
          fresh = true;
        },
        paidOn,
      );
      return this.#send(sent, override, fresh);
    });
  }

  /** Whether the saved request for this sale has had only refusals as answers, so nothing moved
   * under it. Known only to the session that sent it. */
  refusedOnly(saleId: string): boolean {
    const saved = this.read(saleId);
    return saved?.refundId === null && this.#refused.has(saved.request.submissionId);
  }

  /** Forgets a saved request that only refusals have answered, so nothing moved under it. A
   * request with an answer ever lost, or one being sent, is kept. */
  abandon(saleId: string): void {
    if (this.#busy) return;
    const saved = this.read(saleId);
    if (saved?.refundId !== null || !this.#refused.has(saved.request.submissionId)) return;
    this.#refused.delete(saved.request.submissionId);
    this.attempts.refused(this.scope, saved);
  }

  resume(saleId: string): Promise<TenderRefundView> {
    return this.#run(async () => {
      const sent = this.read(saleId);
      if (sent === null) return this.#settled.get(saleId) ?? fail("missing");
      if (sent.refundId === null) return this.#send(sent);
      const result = await this.api.getTenderRefund(sent.refundId);
      this.#answer(sent, result);
      return result;
    });
  }

  /** `ended`: the saved request names a correction that has ended, so a refusal of the
   * payment settles it too: nothing more can be refunded under it. */
  retry(
    saleId: string,
    override?: TenderRefundRequest["override"],
    ended = false,
  ): Promise<TenderRefundView> {
    return this.#run(async () => {
      const sent = this.read(saleId);
      if (sent === null) return this.#settled.get(saleId) ?? fail("missing");
      if (sent.refundId === null) return this.#send(sent, override, false, ended);
      const result = await this.api.retryTenderRefund(sent.refundId, override);
      this.#answer(sent, result);
      return result;
    });
  }

  /** Has the box ask the card company again about each refund of `rows` still waiting for it, on the
   * payments a device with `capabilities` may refund: under the refund's own id, so nothing goes back
   * twice, and none once the window is no longer `open`. An outcome already had is answered even when
   * a later refund's asking fails, unless the sign-in ended. */
  askAgain(
    rows: readonly RefundableTender[],
    capabilities: readonly string[],
    override?: TenderRefundRequest["override"],
    open = () => true,
  ): Promise<RefundAskedAgain[]> {
    return this.#run(async () => {
      const answers: RefundAskedAgain[] = [];
      for (const row of rows) {
        if (row.pendingRefundId === null || !refundMethodAllowed(row, capabilities)) continue;
        if (!open()) break;
        try {
          const result = await this.api.retryTenderRefund(row.pendingRefundId, override);
          this.#settleSaved(result);
          answers.push({ ...result, last4: row.last4 });
        } catch (error) {
          if (
            SIGN_IN_ENDED.has(refusalOf(error).code) ||
            answers.every((answer) => answer.state === "pending")
          )
            throw error;
          break;
        }
      }
      return answers;
    });
  }

  /** Settles the request this device saved for the refund, if it saved one it can read. */
  #settleSaved(result: TenderRefundView): void {
    try {
      const saved = this.attempts.holding(this.scope, result.id, result.saleId);
      if (saved !== null) this.#answer(saved, result);
    } catch (error) {
      if (!(error instanceof TenderRefundAttemptError && error.kind === "storage")) throw error;
    }
  }
}
