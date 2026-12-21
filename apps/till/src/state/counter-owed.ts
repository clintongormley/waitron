import { currentLocale, earlierCardDeclined } from "../i18n/t.js";
import type { WorkingOrderStore } from "./working-order.js";
import { compareDecimal, decimal, formatMoney, type Decimal } from "@waitron/shared";
import type { TillApi } from "../api/client.js";
import type { BillBalance, Tender } from "../api/payments-api.js";
import type { StringKey } from "../i18n/strings.js";
import { reservedOf } from "./bill-state.js";
import { TABLE_REQUEST_LIMIT_MS, limited } from "./draft-sync.js";

export type OwedReader = (orderId: string) => Promise<BillBalance>;

/** What a press of Cash or the hand-keyed card may take: what is still owed, or why it opens
 * nothing. */
export type Owed =
  | { amount: Decimal }
  | { refusal: "tender.owed_read_failed" | "tender.nothing_owed" | "sale.payment_in_flight" };

/** Cash and the hand-keyed card read what is owed only to collect a placed order with a total,
 * outside prepay and the Pay window; checked at the press and again at the answer. */
export function readsOwed(form: {
  readOwed?: OwedReader;
  mode: string;
  stage: string;
  paymentWindow: boolean;
  store: { total: Decimal };
}): boolean {
  return (
    form.readOwed !== undefined &&
    form.mode !== "prepay" &&
    form.stage === "collect" &&
    !form.paymentWindow &&
    compareDecimal(form.store.total, decimal("0")) > 0
  );
}

export function amountOf(owed: Owed | undefined): Decimal | undefined {
  return owed !== undefined && "amount" in owed ? owed.amount : undefined;
}

/** A read with no answer within a request's time limit counts as failed. */
export function owedReader(api: Pick<TillApi, "getBillBalance">): OwedReader {
  return async (orderId) => {
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    try {
      return await api.getBillBalance(orderId, { signal: limit.signal });
    } finally {
      limit.done();
    }
  };
}

export function owedOf(balance: BillBalance): Owed {
  const outstanding = decimal(balance.outstanding);
  const held = reservedOf(balance) !== null;
  if (
    held
      ? compareDecimal(outstanding, decimal("0")) <= 0
      : balance.payments.some((p) => p.state === "pending" && p.readerChoice !== "replace")
  )
    return { refusal: "sale.payment_in_flight" };
  return balance.status === "placed" && compareDecimal(outstanding, decimal("0")) > 0
    ? { amount: outstanding }
    : { refusal: "tender.nothing_owed" };
}

/** Never rejects: a failed read, or an answer the till cannot read, is a refusal. */
export function owedFrom(read: OwedReader, orderId: string): Promise<Owed> {
  return read(orderId)
    .then(owedOf)
    .catch(() => ({ refusal: "tender.owed_read_failed" as const }));
}

/** What is said of a payment not recorded because the bill owes another amount. */
export function owedChangedWords(tender: Pick<Tender, "method">): StringKey {
  return tender.method === "card" ? "tender.owed_changed_manual_card" : "tender.owed_changed";
}

/** The bill owes another amount than when the payment was pressed. */
export function owedChangedRefusal(error: unknown, tender: Tender): StringKey | undefined {
  if ((error as { code?: unknown } | undefined)?.code !== "bill.allocation_changed")
    return undefined;
  return owedChangedWords(tender);
}

/** A tap or a payment supersedes the read made when the order opened. */
export class DirectCounterBalance {
  #visit?: number;
  #id?: string;
  #latest = 0;
  #balance?: BillBalance;

  constructor(
    private readonly host: {
      api: Pick<TillApi, "getBillBalance">;
      store: { id: string; loadGeneration: number; total: Decimal };
      stage: string;
      orderFlow: string;
      paymentWindow: boolean;
      requestUpdate(): void;
    },
  ) {}

  forOrder(hasSetMenus: boolean) {
    const { store, stage, orderFlow: mode, paymentWindow } = this.host;
    const { id, loadGeneration: visit } = store;
    if (hasSetMenus || !readsOwed({ store, stage, mode, paymentWindow, readOwed: this.read })) {
      this.clear();
    } else if (this.#visit !== visit || this.#id !== id) {
      this.clear();
      this.#visit = visit;
      this.#id = id;
      // A failed preview leaves the total visible. Each press reads again before opening.
      void this.read(id).catch(() => undefined);
    }
    return this.#balance;
  }

  get balance() {
    return this.#balance;
  }

  clear() {
    this.#latest++;
    this.#visit = undefined;
    this.#id = undefined;
    this.#balance = undefined;
  }

  readonly read: OwedReader = async (id) => {
    const request = ++this.#latest;
    const balance = await owedReader(this.host.api)(id);
    if (balance.workingOrderId !== id) throw new Error("Unexpected bill");
    if (request === this.#latest) this.accept(balance);
    return balance;
  };

  readonly accept = (balance: BillBalance, refresh = true) => {
    if (balance.workingOrderId !== this.#id) return;
    this.#latest++;
    this.#balance = balance;
    if (refresh) this.host.requestUpdate();
  };
}

// The same basket can load another bill or reopen this one after a payment.
const failedCards = new WeakMap<WorkingOrderStore, { id: string; amount: string; debt: string }>();

export function rememberFailedCard(
  store: WorkingOrderStore,
  amount: string | undefined,
  debt: string,
) {
  if (amount) failedCards.set(store, { id: store.id, amount, debt });
  else failedCards.delete(store);
}

export function counterFailedCard(store: WorkingOrderStore, balance?: BillBalance | null) {
  const card = failedCards.get(store);
  if (card?.id === store.id && (!balance || balance.workingOrderId === store.id))
    return failedCard(card.amount, balance?.outstanding ?? card.debt);
}

export function failedCard(amount?: string, debt?: string) {
  if (!amount || !debt || compareDecimal(decimal(debt), decimal("0")) <= 0) return null;
  return earlierCardDeclined(
    formatMoney(amount, currentLocale()),
    compareDecimal(decimal(amount), decimal(debt)) === 0
      ? undefined
      : formatMoney(debt, currentLocale()),
  );
}
