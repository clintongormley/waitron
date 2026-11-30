/** What the run reads from a payment just taken: `paymentId` names it when the answer did; a card
 * still at the reader holds `pending`; `settled` marks a card the balance already included. */
export interface ShareTaken {
  paymentId?: string;
  pending?: string;
  settled?: true;
}

export interface PaidShare {
  /** What the share applied to the bill, tip left out. */
  readonly amount: string;
  readonly method: "card" | "cash";
  readonly tip: string;
  readonly state: "received" | "card";
  /** The bill's payment it is, when the answer named it. */
  readonly paymentId?: string;
  /** The guest asked for a receipt of their own. */
  readonly ownReceipt?: true;
}

type Paid = { -readonly [K in keyof PaidShare]: PaidShare[K] };

/** The equal shares paid in a row in one opening of Pay: `of` is the count the
 * first was split among. A card still in progress counts as paid; one later declined ends the run,
 * since it may leave its share owing. */
export class ShareRun {
  #of: number | null = null;
  #paid: Paid[] = [];
  #cards = new Map<ShareTaken, Paid>();
  #sending: {
    of: number;
    applied: string;
    method: "card" | "cash";
    tip: string;
    ownReceipt: boolean;
  } | null = null;

  get of(): number | null {
    return this.#of;
  }

  get paidCount(): number {
    return this.#paid.length;
  }

  /** The guests still to pay in the run, 0 outside one. */
  get left(): number {
    return this.#of === null ? 0 : this.#of - this.#paid.length;
  }

  get paid(): readonly PaidShare[] {
    return this.#paid.map((share) => ({ ...share }));
  }

  get cardInProgress(): boolean {
    return this.#cards.size > 0;
  }

  /** Whether `taken` is a card the run counted while it was still in progress. */
  counts(taken: ShareTaken): boolean {
    return this.#cards.has(taken);
  }

  /** The payment about to be sent: a share split among `shareOf`, or null for any other. */
  sending(
    shareOf: number | null,
    applied: string,
    method: "card" | "cash",
    tip: string,
    ownReceipt: boolean,
  ): void {
    this.#sending = shareOf === null ? null : { of: shareOf, applied, method, tip, ownReceipt };
  }

  /** Only the payment answered after `sending` counts, so an earlier answer counts nothing. */
  taken(taken: ShareTaken): void {
    const sent = this.#sending;
    this.#sending = null;
    if (taken.settled === true) return;
    if (sent === null) return this.end();
    if (this.#of === null || this.left !== sent.of) {
      this.end();
      this.#of = sent.of;
    }
    const entry: Paid = {
      amount: sent.applied,
      method: sent.method,
      tip: sent.tip,
      state: taken.pending === undefined ? "received" : "card",
      ...(taken.paymentId === undefined ? {} : { paymentId: taken.paymentId }),
      ...(sent.ownReceipt ? { ownReceipt: true as const } : {}),
    };
    this.#paid.push(entry);
    if (taken.pending !== undefined) this.#cards.set(taken, entry);
  }

  /** A card the run counted while in progress was charged. */
  received(taken: ShareTaken): void {
    const entry = this.#cards.get(taken);
    if (entry === undefined) return;
    entry.state = "received";
    this.#cards.delete(taken);
  }

  /** The run's count chosen again, its guests paid kept; outside a run, nothing. */
  regroup(of: number): void {
    if (this.#of !== null) this.#of = of;
  }

  /** Ends the run; a payment being sent then counts nothing when it is answered. */
  end(): void {
    this.#sending = null;
    this.#of = null;
    this.#paid = [];
    this.#cards.clear();
  }
}
