import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import { compareDecimal, decimal, formatMoney, sumDecimals, type Decimal } from "@waitron/shared";
import {
  codeMessage,
  codeOf,
  currentLocale,
  refusedPermission,
  signInInPlace,
  type DashboardPermissionContinuation,
} from "@waitron/dashboard-kit";
import { t, tf, type BookingsKey } from "./strings.js";
import type {
  Booking,
  BookingApi,
  BookingPayment,
  CloseAnswer,
  ConfirmedPayment,
} from "./client.js";

export type CloseAction = "no_show" | "cancel";

export interface ClosingBooking {
  booking: Booking;
  action: CloseAction;
}

export interface BookingClosedDetail {
  notice: BookingsKey | null;
  date: string;
}

const FROM: Record<CloseAction, readonly Booking["status"][]> = {
  no_show: ["booked"],
  cancel: ["booked", "seated"],
};

/** No-show and Cancel ask first only when they would file a corrective. */
export function asksBeforeClosing(booking: Booking): boolean {
  return booking.payments.some((payment) => payment.waiting);
}

/** Keep, or Cash refund: the same answer on No-show and Cancel. */
type Choice = "keep" | "give_back";

function close(
  api: BookingApi,
  action: CloseAction,
  id: string,
  req: { payments: ConfirmedPayment[]; deposit?: Choice },
): Promise<CloseAnswer> {
  return action === "no_show" ? api.markNoShow(id, req) : api.cancelBooking(id, req);
}

/** No-show or Cancel when nothing was asked, so no payment is named. */
export async function closeBooking(
  api: BookingApi,
  action: CloseAction,
  id: string,
): Promise<void> {
  await close(api, action, id, { payments: [] });
}

/** Each waiting payment the confirmation names, as the server checks it. */
function namedPayments(booking: Booking): ConfirmedPayment[] {
  return booking.payments.flatMap(({ saleId, waiting, left, invoiceNumber }) =>
    waiting ? [{ saleId, amount: left!, invoiceNumber }] : [],
  );
}

function sendChoice(
  api: BookingApi,
  action: CloseAction,
  choice: Choice,
  booking: Booking,
): Promise<CloseAnswer> {
  return close(api, action, booking.id, { payments: namedPayments(booking), deposit: choice });
}

/** A signed-in account change redraws the screen, so the refused choice crosses it as a hand-over. */
const CARRIED_CHOICE = "bookings.close-choice";

interface CarriedChoice {
  closing: ClosingBooking;
  choice: Choice;
}

function sumOf(amounts: readonly string[]): Decimal {
  return sumDecimals(amounts.map((a) => decimal(a)));
}

/** What the waiting payments still hold together, in the venue's money format. */
function heldMoney(payments: readonly BookingPayment[]): string {
  return formatMoney(sumOf(payments.map((p) => p.left!)), currentLocale());
}

/**
 * What the guest paid, named once by its kind; both kinds together name none. After a partial
 * correction it names what the documents read and what is left of it.
 */
function paidLine(payments: readonly BookingPayment[], name: string): string {
  const kinds = new Set(payments.map((p) => p.purpose));
  const kind = kinds.size > 1 ? "mixed" : kinds.has("advance") ? "advance" : "deposit";
  const left = sumOf(payments.map((p) => p.left!));
  const paid = sumOf(payments.map((p) => p.total));
  const locale = currentLocale();
  if (compareDecimal(left, paid) < 0)
    return tf(`payment.paid_${kind}_left`, {
      name,
      paid: formatMoney(paid, locale),
      left: formatMoney(left, locale),
    });
  return tf(`payment.paid_${kind}`, { name, amount: formatMoney(left, locale) });
}

/** Which corrected documents the payments make: receipts, invoices, or both. */
function documentsKind(payments: readonly BookingPayment[]): "ticket" | "full" | "both" {
  const kinds = new Set(payments.map((p) => p.kind));
  return kinds.size > 1 ? "both" : kinds.has("full") ? "full" : "ticket";
}

/** Whether the confirmation says the corrected documents are emailed: only when every one is. */
function promisesEmail(payments: readonly BookingPayment[]): boolean {
  return payments.every((p) => p.correctiveGoes === "email");
}

/** The payments whose corrective prints on a venue printer, and the rest. */
function splitPrinting(payments: readonly BookingPayment[]): {
  printing: { kind: BookingPayment["kind"]; printer: string }[];
  rest: BookingPayment[];
} {
  const printing: { kind: BookingPayment["kind"]; printer: string }[] = [];
  const rest: BookingPayment[] = [];
  for (const payment of payments) {
    const goes = payment.correctiveGoes;
    if (typeof goes === "object" && goes !== null)
      printing.push({ kind: payment.kind, printer: goes.printer });
    else rest.push(payment);
  }
  return { printing, rest };
}

/** How the corrected documents reach the guest: one line per venue printer and kind of document
 * printed there, then, for the rest, emailed only when every one of them is. */
function quietLines(payments: readonly BookingPayment[]): string[] {
  const { printing, rest } = splitPrinting(payments);
  const printers = new Map<string, Set<BookingPayment["kind"]>>();
  for (const { kind, printer } of printing)
    printers.set(printer, (printers.get(printer) ?? new Set()).add(kind));
  const lines = [...printers].flatMap(([printer, kinds]) =>
    (["ticket", "full"] as const)
      .filter((kind) => kinds.has(kind))
      .map((kind) => tf(`payment.quiet_prints_${kind}`, { printer })),
  );
  if (rest.length === 0) return lines;
  const kind = documentsKind(rest);
  if (promisesEmail(rest)) return [...lines, t(`payment.quiet_emailed_${kind}`)];
  return [...lines, t(`payment.quiet_find_bill_${kind}`)];
}

/** The words for the correctives `answer` says could not be emailed, among those the confirmation
 * showing `waiting` said are emailed; null otherwise. */
function notSentKey(
  waiting: readonly BookingPayment[],
  answer: CloseAnswer,
): `payment.not_sent_${"ticket" | "full" | "both"}` | null {
  const { rest } = splitPrinting(waiting);
  if (rest.length === 0 || !promisesEmail(rest)) return null;
  const notEmailed = new Set(answer.correctives.flatMap((c) => (c.emailed ? [] : [c.saleId])));
  const notSent = rest.filter((p) => notEmailed.has(p.saleId));
  return notSent.length === 0 ? null : `payment.not_sent_${documentsKind(notSent)}`;
}

/**
 * The confirmation No-show and Cancel open on a booking holding a waiting payment. It sends the
 * request itself and answers with one of these events:
 * - `booking-closed` when the close went through, carrying `notice` (the words for a corrective
 *   it said is emailed that could not go, or null) and `date` (the day the screen showed when
 *   the close opened or was resumed);
 * - `booking-close-refused` with the error, while it stays open;
 * - `booking-close-dropped` with the refusal's code, before closing itself because no payment is
 *   left to confirm;
 * - `wt-close` when the person stops or it closes itself.
 */
@customElement("dashboard-booking-payment-actions")
export class BookingPaymentActions extends LitElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        --wt-modal-compact-width: calc(var(--wt-space-6) * 15);
      }
      p {
        margin: 0 0 var(--wt-space-2);
      }
      p.quiet {
        color: var(--wt-color-text-muted);
      }
      .answers {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-2);
        margin-block-start: var(--wt-space-4);
      }
    `,
  ];

  @property({ attribute: false }) api!: BookingApi;
  @property({ attribute: false }) closing: ClosingBooking | null = null;
  /** The screen's list, read again after a refusal that the payments changed. */
  @property({ attribute: false }) bookings: readonly Booking[] = [];
  @property({ attribute: false }) permissionContinuation?: DashboardPermissionContinuation;
  @property({ attribute: false }) date = "";
  @state() private sending: Choice | null = null;
  @state() private error = "";
  /** The permission a refusal named, which the next press signs in for before it sends. */
  @state() private refused: string | null = null;
  @state() private signingIn: Choice | null = null;
  /** Opened by a hand-over after a sign-in, while the screen has nothing open. */
  @state() private resumed: ClosingBooking | null = null;
  /** The booking as read again after a refusal that its payments changed. */
  @state() private reread: Booking | null = null;
  /** Drawn while the dialog closes, after `closing` is cleared. */
  #shown: ClosingBooking | null = null;
  #paymentsChanged = false;
  /** The day the screen showed when this close opened or was resumed. */
  #from = "";

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("closing")) {
      this.error = "";
      this.refused = null;
      this.reread = null;
      this.#paymentsChanged = false;
      if (this.closing) {
        this.#shown = this.closing;
        this.#from = this.date;
      }
    }
    if (changed.has("bookings") && this.#paymentsChanged) this.#takeReread();
    if (changed.has("permissionContinuation") && this.permissionContinuation)
      this.#resume(this.permissionContinuation.takeHandOver(CARRIED_CHOICE));
  }

  get #active(): ClosingBooking | null {
    return this.closing ?? this.resumed;
  }

  /**
   * Where the booking still allows the action, shows its payments now waiting, or closes when none
   * is left to confirm, so the row's action then asks nothing.
   */
  #takeReread(): void {
    const active = this.#active;
    const found = this.bookings.find((b) => b.id === active?.booking.id);
    this.#paymentsChanged = false;
    if (!active || !found || !FROM[active.action].includes(found.status)) return;
    if (asksBeforeClosing(found)) this.reread = found;
    else
      queueMicrotask(() => {
        if (this.sending !== null) return;
        this.#emit("booking-close-dropped", "booking.payments_changed");
        this.#stop();
      });
  }

  #emit(type: string, detail?: unknown): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  async #send(choice: Choice): Promise<void> {
    const active = this.#active;
    if (this.sending !== null || active === null) return;
    this.sending = choice;
    this.error = "";
    this.refused = null;
    try {
      const booking = this.reread ?? active.booking;
      const answer = await sendChoice(this.api, active.action, choice, booking);
      this.resumed = this.reread = null;
      const closed: BookingClosedDetail = {
        notice: notSentKey(
          booking.payments.filter((p) => p.waiting),
          answer,
        ),
        date: this.#from,
      };
      this.#emit("booking-closed", closed);
    } catch (error) {
      this.error = codeMessage(codeOf(error));
      this.#paymentsChanged = codeOf(error) === "booking.payments_changed";
      const permission = refusedPermission(error);
      if (permission !== undefined && this.permissionContinuation) this.refused = permission;
      this.#emit("booking-close-refused", error);
    } finally {
      this.sending = null;
    }
  }

  #press(choice: Choice): void {
    void (this.refused === null ? this.#send(choice) : this.#signIn(choice));
  }

  async #signIn(choice: Choice): Promise<void> {
    const continuation = this.permissionContinuation;
    const active = this.#active;
    if (!continuation || this.refused === null || active === null || this.signingIn !== null)
      return;
    this.signingIn = choice;
    const closing = { ...active, booking: this.reread ?? active.booking };
    const value: CarriedChoice = { closing, choice };
    await signInInPlace(continuation, this.refused, { key: CARRIED_CHOICE, value });
    this.signingIn = null;
    if (this.isConnected) this.#resume(continuation.takeHandOver(CARRIED_CHOICE));
  }

  #resume(carried: unknown): void {
    if (carried === undefined) return;
    const { closing, choice } = carried as CarriedChoice;
    if (this.closing === null) {
      this.#shown = this.resumed = closing;
      this.#from = this.date;
    }
    void this.#send(choice);
  }

  #stop(): void {
    if (this.sending !== null || this.signingIn !== null) return;
    this.resumed = this.reread = null;
    this.#emit("wt-close", {});
  }

  #choice(choice: Choice, label: string): TemplateResult {
    const busy = this.sending ?? this.signingIn;
    return html`<wt-button
      variant="secondary"
      ?loading=${busy === choice}
      ?disabled=${busy !== null && busy !== choice}
      @click=${() => this.#press(choice)}
      >${label}</wt-button
    >`;
  }

  override render(): TemplateResult | typeof nothing {
    const shown = this.#shown;
    if (shown === null) return nothing;
    const name = shown.booking.contactName;
    const waiting = (this.reread ?? shown.booking).payments.filter((payment) => payment.waiting);
    const amount = heldMoney(waiting);
    return html`<wt-modal
      size="compact"
      .open=${this.#active !== null}
      .dismissible=${this.sending === null && this.signingIn === null}
      heading=${tf(
        shown.action === "no_show" ? "payment.no_show_heading" : "payment.cancel_heading",
        {
          name,
        },
      )}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        this.#stop();
      }}
    >
      <p>${paidLine(waiting, name)}</p>
      ${quietLines(waiting).map((line) => html`<p class="quiet">${line}</p>`)}
      <div class="answers">
        ${this.#choice("keep", tf("payment.keep", { amount }))}
        ${this.#choice("give_back", tf("payment.cash_refund", { amount }))}
      </div>
      <wt-form-actions slot="footer" .error=${this.error}>
        <wt-button
          slot="cancel"
          variant="secondary"
          ?disabled=${this.sending !== null || this.signingIn !== null}
          @click=${() => this.#stop()}
          >${t("action.back")}</wt-button
        >
      </wt-form-actions>
    </wt-modal>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-booking-payment-actions": BookingPaymentActions;
  }
}
