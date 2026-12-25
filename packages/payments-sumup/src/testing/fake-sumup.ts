import type { Decimal } from "@waitron/shared";
import type {
  CreateCheckoutOutcome,
  SumUpClient,
  SumUpRefundEvent,
  SumUpTransaction,
  TransactionQuery,
} from "../client.js";

let seq = 0;
const nextId = (prefix: string): string => `${prefix}_${String(++seq).padStart(8, "0")}`;
let eventSeq = 11_000_000_000;

/** What the next `sendRefund` does: answer `httpStatus` having made nothing, or make a refund
 * event in `made` and answer `httpStatus` (201 by default) or reject. */
export type SendRefundScript =
  | { httpStatus: number; made?: undefined }
  | { made: string; httpStatus?: number; throws?: boolean };

/** The card facts a transaction carries, mirroring `SumUpTransaction`'s optional card fields. */
interface CardFacts {
  card?: { last4: string; type: string };
  entryMode?: string;
  authCode?: string | null;
}

/** A VISA contactless block matching the live control run (docs/research SumUp Solo experiments);
 * every created/held transaction carries it unless a test overrides with `cardNext`. */
const DEFAULT_CARD: CardFacts = {
  card: { last4: "5838", type: "VISA" },
  entryMode: "contactless",
  authCode: "328600",
};

/** A reader paired (or pairing) via `pairReader`. Distinct from `Held` (a transaction). */
interface HeldReader {
  id: string;
  name: string;
  status: string;
}

interface Held extends CardFacts {
  id: string;
  clientTransactionId: string;
  foreignTransactionId: string;
  status: SumUpTransaction["status"];
  amount: Decimal;
  /** SumUp's `timestamp`: when the checkout began, not the tap. */
  timestamp?: string;
  refundEvents?: SumUpRefundEvent[];
  /** When set, the FIRST `findTransaction` that locates this checkout rewrites its status to this
   * value, then clears the field — models a checkout that resolves the moment the adapter first
   * polls it (`resolveOnFirstFind`). */
  onFirstFind?: SumUpTransaction["status"];
}

/** A deterministic in-memory `SumUpClient`. NOT barrel-exported. The `…Next` controls are one-shot;
 * each shapes the next call of its kind (create, find or refund). `invisibleUntilSettled` models a
 * reader that has not started the checkout (a 404 until it resolves). `pairReader` inserts a reader
 * as `processing`, because the device confirms asynchronously; `setReaderStatus` stands in for that
 * confirmation. */
export class FakeSumUp implements SumUpClient {
  lastCreate: Parameters<SumUpClient["createCheckout"]>[0] | undefined;
  lastRefund: { transactionId: string; amount?: Decimal } | undefined;
  /** Every `sendRefund` call, in order. */
  readonly sendRefundCalls: { transactionId: string; amount: Decimal }[] = [];
  /** Stamps the refund events `sendRefund` makes, as SumUp's own clock would. */
  eventClock: () => Date = () => new Date();
  private readonly sendRefundScripts: SendRefundScript[] = [];
  private next: "SUCCESSFUL" | "FAILED" | "CANCELLED" | "PENDING" = "SUCCESSFUL";
  private nextCreateRefused = false;
  private nextCreateThrows = false;
  private nextFindThrows = false;
  private nextRefundRefuses = false;
  private hideUntilSettled = false;
  private nextResolveOnFirstFind: SumUpTransaction["status"] | undefined;
  private nextCard: CardFacts | undefined;
  private readonly held: Held[] = [];
  private readonly readers: HeldReader[] = [];
  /** Mirrors the live account's one seeded merchant (docs/research/2026-09-10-sumup-solo-experiments
   * §0.3); override with `setMemberships` for a multi-merchant seat test. */
  private membershipsList: { merchantCode: string; name: string }[] = [
    { merchantCode: "MY2NPHDW", name: "Test restaurant" },
  ];

  declineNext(): void {
    this.next = "FAILED";
  }
  cancelNext(): void {
    this.next = "CANCELLED";
  }
  stallNext(): void {
    this.next = "PENDING";
  }
  refuseNext(): void {
    this.nextCreateRefused = true;
  }
  throwOnCreateNext(): void {
    this.nextCreateThrows = true;
  }
  throwOnFindNext(): void {
    this.nextFindThrows = true;
  }
  invisibleUntilSettled(): void {
    this.hideUntilSettled = true;
  }
  refundRefusesNext(): void {
    this.nextRefundRefuses = true;
  }
  resolveOnFirstFind(status: SumUpTransaction["status"]): void {
    this.nextResolveOnFirstFind = status;
  }
  /** Give the next `createCheckout` call these card facts, or `null` for a transaction that carries NO
   * card object (a SUCCESSFUL sale SumUp returned without card fields). One-shot; the default
   * otherwise is the VISA contactless block. */
  cardNext(facts: CardFacts | null): void {
    this.nextCard = facts === null ? {} : facts;
  }

  /** Queued, one per `sendRefund`; unscripted, a send answers 201 and makes a `REFUNDED` event. */
  scriptNextSendRefund(script: SendRefundScript): void {
    this.sendRefundScripts.push(script);
  }

  /** A refund event on a transaction, as if SumUp had recorded one this fake did not make. */
  addRefundEvent(transactionId: string, event: SumUpRefundEvent): void {
    const h = this.held.find((x) => x.id === transactionId);
    if (h === undefined) throw new Error(`FakeSumUp: no transaction ${transactionId}`);
    (h.refundEvents ??= []).push(event);
  }

  sendRefund(params: { transactionId: string; amount: Decimal }): Promise<{ httpStatus: number }> {
    this.sendRefundCalls.push(params);
    const script = this.sendRefundScripts.shift() ?? { made: "REFUNDED" };
    if (script.made !== undefined) {
      const h = this.held.find((x) => x.id === params.transactionId);
      if (h !== undefined) {
        (h.refundEvents ??= []).push({
          id: String(++eventSeq),
          status: script.made,
          amount: params.amount,
          timestamp: this.eventClock().toISOString(),
        });
      }
      if (script.throws === true) return Promise.reject(new Error("sumup unreachable"));
    }
    return Promise.resolve({ httpStatus: script.httpStatus ?? 201 });
  }

  /** Resolve a stalled checkout by its client transaction id. */
  settle(clientTransactionId: string): void {
    this.setStatus(clientTransactionId, "SUCCESSFUL");
  }
  decline(clientTransactionId: string): void {
    this.setStatus(clientTransactionId, "FAILED");
  }
  setStatus(clientTransactionId: string, status: SumUpTransaction["status"]): void {
    const h = this.held.find((x) => x.clientTransactionId === clientTransactionId);
    if (h === undefined) throw new Error(`FakeSumUp: no checkout ${clientTransactionId}`);
    h.status = status;
  }
  /** Register a transaction the adapter never created through this fake (a crash-before-stamp row
   * the sweep must find by OUR key) — `foreignTransactionId` is the adapter's payment_ref. */
  hold(
    t: {
      foreignTransactionId: string;
      status: SumUpTransaction["status"];
      amount: Decimal;
      timestamp?: string;
      refundEvents?: SumUpRefundEvent[];
    } & CardFacts,
  ): string {
    const clientTransactionId = nextId("ctx");
    this.held.push({ id: nextId("txn"), clientTransactionId, ...DEFAULT_CARD, ...t });
    return clientTransactionId;
  }

  createCheckout(
    params: Parameters<SumUpClient["createCheckout"]>[0],
  ): Promise<CreateCheckoutOutcome> {
    this.lastCreate = params;
    const status = this.next;
    const card = this.nextCard ?? DEFAULT_CARD;
    const onFirstFind = this.nextResolveOnFirstFind;
    const throws = this.nextCreateThrows;
    const refused = this.nextCreateRefused;
    this.next = "SUCCESSFUL";
    this.nextResolveOnFirstFind = undefined;
    this.nextCard = undefined;
    this.nextCreateThrows = false;
    this.nextCreateRefused = false;
    if (throws) return Promise.reject(new Error("sumup unreachable"));
    if (refused) return Promise.resolve({ accepted: false, reason: "Unprocessable Entity" });
    const clientTransactionId = nextId("ctx");
    this.held.push({
      id: nextId("txn"),
      clientTransactionId,
      foreignTransactionId: params.foreignTransactionId,
      status,
      amount: params.amount,
      timestamp: this.eventClock().toISOString(),
      ...card,
      ...(onFirstFind === undefined ? {} : { onFirstFind }),
    });
    return Promise.resolve({ accepted: true, checkoutId: nextId("chk"), clientTransactionId });
  }

  findTransaction(query: TransactionQuery): Promise<SumUpTransaction | null> {
    if (this.nextFindThrows) {
      this.nextFindThrows = false;
      return Promise.reject(new Error("sumup unreachable"));
    }
    const h = this.held.find((x) =>
      "clientTransactionId" in query
        ? x.clientTransactionId === query.clientTransactionId
        : "foreignTransactionId" in query
          ? x.foreignTransactionId === query.foreignTransactionId
          : x.id === query.id,
    );
    if (h === undefined) return Promise.resolve(null);
    if (h.onFirstFind !== undefined) {
      h.status = h.onFirstFind;
      h.onFirstFind = undefined;
    }
    if (this.hideUntilSettled && h.status === "PENDING") return Promise.resolve(null);
    return Promise.resolve({
      id: h.id,
      status: h.status,
      amount: h.amount,
      ...(h.timestamp === undefined ? {} : { timestamp: h.timestamp }),
      ...(h.card === undefined ? {} : { card: h.card }),
      ...(h.entryMode === undefined ? {} : { entryMode: h.entryMode }),
      ...(h.authCode === undefined ? {} : { authCode: h.authCode }),
      ...(h.refundEvents === undefined
        ? {}
        : { refundEvents: h.refundEvents.map((event) => ({ ...event })) }),
    });
  }

  refund(params: {
    transactionId: string;
    amount?: Decimal;
  }): Promise<{ status: "accepted" | "refused" }> {
    this.lastRefund = params;
    if (this.nextRefundRefuses) {
      this.nextRefundRefuses = false;
      return Promise.resolve({ status: "refused" });
    }
    const h = this.held.find((x) => x.id === params.transactionId);
    if (h !== undefined && params.amount === undefined) h.status = "REFUNDED";
    return Promise.resolve({ status: "accepted" });
  }

  historyPage: SumUpClient["historyPage"] = () => Promise.resolve({ items: [], links: [] });

  listReaders(): Promise<{ id: string; name: string; status: string }[]> {
    return Promise.resolve(this.readers.map((r) => ({ id: r.id, name: r.name, status: r.status })));
  }

  pairReader(params: {
    pairingCode: string;
    name: string;
  }): Promise<{ id: string; status: string }> {
    const id = nextId("rdr");
    this.readers.push({ id, name: params.name, status: "processing" });
    return Promise.resolve({ id, status: "processing" });
  }

  getReader(readerId: string): Promise<{ id: string; status: string } | null> {
    const r = this.readers.find((x) => x.id === readerId);
    return Promise.resolve(r === undefined ? null : { id: r.id, status: r.status });
  }

  /** The test's stand-in for the device confirming pairing (or any other status transition).
   * Throws for an id `pairReader` never returned, mirroring `setStatus`'s unknown-id guard. */
  setReaderStatus(readerId: string, status: string): void {
    const r = this.readers.find((x) => x.id === readerId);
    if (r === undefined) throw new Error(`FakeSumUp: no reader ${readerId}`);
    r.status = status;
  }

  readerStatus(
    readerId: string,
  ): Promise<{ online: boolean; connection?: string; activity?: string }> {
    const r = this.readers.find((x) => x.id === readerId);
    if (r === undefined) return Promise.reject(new Error(`FakeSumUp: no reader ${readerId}`));
    return Promise.resolve(
      r.status === "paired"
        ? { online: true, connection: "Wi-Fi", activity: "IDLE" }
        : { online: false },
    );
  }

  terminateCheckout(): Promise<boolean> {
    return Promise.resolve(false);
  }

  deleteReader(readerId: string): Promise<void> {
    const i = this.readers.findIndex((x) => x.id === readerId);
    if (i !== -1) this.readers.splice(i, 1);
    return Promise.resolve();
  }

  /** Override the merchant list `memberships()` returns — default is the one seeded merchant. */
  setMemberships(list: { merchantCode: string; name: string }[]): void {
    this.membershipsList = list;
  }

  memberships(): Promise<{ merchantCode: string; name: string }[]> {
    return Promise.resolve(this.membershipsList);
  }
}
