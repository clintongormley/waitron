import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  cashFrom,
  readRefundDrawer,
  rememberRefundDrawer,
} from "@waitron/ui/src/bill-money/cash-from.js";
import { wayLines, wayLinesStyles } from "@waitron/ui/src/bill-money/way-lines.js";
import { billMoneyWords } from "@waitron/ui/src/i18n/bill-money-strings.js";
import "@waitron/ui/src/components/wt-input.js";
import { FirstListRead } from "@waitron/ui/src/first-list-read.js";
import { firstReadNotice, firstReadNoticeStyles } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import "@waitron/ui/src/components/wt-placeholder.js";
import { baseStyles, submitOnEnter } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import {
  capitaliseFirst,
  compareDecimal,
  conjunctionList,
  decimal,
  formatMoney,
  sumDecimals,
  type Decimal,
} from "@waitron/shared";
import {
  codeMessage,
  codeOf,
  currentLocale,
  readFailure,
  refusedPermission,
  signInInPlace,
  type DashboardPermissionContinuation,
} from "@waitron/dashboard-kit";
import { t, tf } from "./strings.js";
import type {
  Booking,
  BookingApi,
  BookingPayment,
  CloseAnswer,
  ConfirmedPayment,
  PaymentDeliveryWays,
} from "./client.js";

export type CloseAction = "no_show" | "cancel";

export type ClosingBooking =
  | { booking: Booking; action: CloseAction }
  | { booking: Booking; action: "refund"; payment: BookingPayment };

/** The correctives a close could not email, by their own numbers, for the guest `name`. */
export interface NotSent {
  documents: { kind: BookingPayment["kind"]; number: string }[];
  name: string;
}

/** `reread` when the list has not been read since the refusal. */
export interface BookingDroppedDetail {
  code: string;
  reread: boolean;
}

export interface BookingClosedDetail {
  notice: NotSent | null;
  date: string;
}

/** The words for `notSent` in the person's language, such as "Corrected receipt R/7 for Acme SL:
 * not sent". */
export function notSentText(notSent: NotSent): string {
  const locale = currentLocale();
  const documents = notSent.documents.map(({ kind, number }) =>
    tf(`payment.not_sent_${kind}`, { number }),
  );
  return capitaliseFirst(
    tf("payment.not_sent", { documents: conjunctionList(documents, locale), name: notSent.name }),
    locale,
  );
}

const FROM: Record<ClosingBooking["action"], readonly Booking["status"][]> = {
  no_show: ["booked"],
  cancel: ["booked", "seated"],
  refund: ["booked", "seated", "completed", "no_show", "cancelled"],
};

/** No-show and Cancel ask first only when they would file a corrective. */
export function asksBeforeClosing(booking: Booking): boolean {
  return booking.payments.some((payment) => payment.waiting);
}

type Method = "" | "cash" | "outside_waitron";
type Choice = "keep" | "give_back";

function close(
  api: BookingApi,
  action: CloseAction,
  id: string,
  req: { payments: ConfirmedPayment[]; deposit?: Choice; place?: string; note?: string },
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
  closing: ClosingBooking,
  choice: Choice,
  booking: Booking,
  waiting: readonly BookingPayment[],
  place: string,
  note: string,
): Promise<CloseAnswer> {
  const refund = {
    place,
    ...(place === "outside_waitron" && note.trim() ? { note: note.trim() } : {}),
  };
  if (closing.action !== "refund")
    return close(api, closing.action, booking.id, {
      payments: namedPayments(booking),
      deposit: choice,
      ...(choice === "give_back" ? refund : {}),
    });
  const [{ saleId, left, invoiceNumber }] = waiting as [BookingPayment];
  return api.refundBookingPayment(booking.id, saleId, { amount: left!, invoiceNumber, ...refund });
}

/** A signed-in account change redraws the screen, so the refused choice crosses it as a hand-over. */
const CARRIED_CHOICE = "bookings.close-choice";

interface CarriedChoice {
  closing: ClosingBooking;
  choice: Choice;
  method: Method;
  note: string;
  drawer: string;
  drawers: PaymentDeliveryWays["drawers"] | null;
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

/** The correctives `answer` says could not be emailed, among those the confirmation showing
 * `waiting` said are emailed, for the guest `name`; null when there is none. */
function notSentOf(
  waiting: readonly BookingPayment[],
  answer: CloseAnswer,
  name: string,
): NotSent | null {
  const notEmailed = new Map(
    answer.correctives.flatMap((c) => (c.emailed ? [] : [[c.saleId, c.invoiceNumber] as const])),
  );
  const documents = waiting.flatMap((p) => {
    const number = notEmailed.get(p.saleId);
    return p.correctiveGoes === "email" && number !== undefined ? [{ kind: p.kind, number }] : [];
  });
  return documents.length === 0 ? null : { documents, name };
}

/**
 * The confirmation No-show and Cancel open on a booking holding a waiting payment, and Refund… on
 * one waiting payment. It sends the request itself and answers with one of these events:
 * - `booking-closed` when the close went through, carrying `notice` (the correctives it said are
 *   emailed that could not go, or null) and `date` (the day the screen showed when
 *   the close opened or was resumed);
 * - `booking-close-refused` with the error, while it stays open;
 * - `booking-close-dropped` with a {@link BookingDroppedDetail}, before closing itself because no
 *   payment is left to confirm;
 * - `wt-close` when the person stops or it closes itself.
 */
@customElement("dashboard-booking-payment-actions")
export class BookingPaymentActions extends LitElement {
  static override styles = [
    baseStyles,
    firstReadNoticeStyles,
    wayLinesStyles,
    css`
      :host {
        --wt-modal-compact-width: calc(var(--wt-space-6) * 15);
      }
      p {
        margin: 0 0 var(--wt-space-2);
      }
      wt-placeholder {
        block-size: var(--wt-field-height);
      }
      wt-placeholder,
      [data-first-read-failed],
      fieldset[data-how],
      p[data-way] {
        margin-block-start: var(--wt-space-4);
      }
      wt-placeholder + .first-read-notice[data-stage="waiting"],
      p[data-way] + wt-input {
        margin-block-start: var(--wt-space-2);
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
  @state() private drawers: PaymentDeliveryWays["drawers"] | null = null;
  @state() private method: Method = "";
  @state() private note = "";
  @state() private drawer = "";
  @state() private refunding = false;
  @state() private attempted = false;
  @state() private unavailable = false;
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
      this.refunding = false;
      this.error = "";
      this.refused = null;
      this.reread = null;
      this.#paymentsChanged = false;
      this.drawers = null;
      this.note = "";
      if (this.closing) {
        this.#shown = this.closing;
        if (this.closing.action === "refund") void this.#openRefund(this.closing);
        this.#from = this.date;
      }
    }
    if (changed.has("bookings") && this.#paymentsChanged) this.#takeReread();
    if (changed.has("permissionContinuation") && this.permissionContinuation)
      this.#resume(this.permissionContinuation.takeHandOver(CARRIED_CHOICE));
  }

  #drawerRead = 0;
  @state() private drawerFailure?: ReturnType<typeof readFailure>;
  readonly #loading = new FirstListRead(
    this,
    () => !!this.#active && this.refunding && !this.drawers && !this.drawerFailure,
    { locale: currentLocale },
  );

  #readNotice() {
    const copy = readStateCopy(currentLocale());
    if (this.drawerFailure) {
      const { message, unreachable } = this.drawerFailure;
      return firstReadNotice(
        unreachable ? "unreachable" : { failed: message },
        copy,
        () => this.#openRefund(this.#active!),
        true,
      );
    }
    const { view } = this.#loading;
    return html`${view === "quiet" ? nothing : html`<wt-placeholder></wt-placeholder>`}
    ${firstReadNotice(view, copy, undefined, true)}`;
  }

  async #openRefund(active: ClosingBooking): Promise<void> {
    const read = ++this.#drawerRead;
    if (!this.refused && !this.#paymentsChanged) this.error = "";
    this.refunding = true;
    if (this.drawers) {
      await this.updateComplete;
      this.#focusRefund();
      return;
    }
    this.drawer = "";
    this.attempted = this.unavailable = false;
    this.drawerFailure = undefined;
    this.drawers = null;
    try {
      const { drawers } = await this.api.readPaymentDelivery(active.booking.id);
      if (read !== this.#drawerRead || this.#active !== active || !this.refunding) return;
      this.drawers = drawers;
      const payments = this.#waiting(this.reread ?? active.booking, active);
      const cash = new Set(
        payments.flatMap(({ place }) => (place === "outside_waitron" ? [] : [place.id])),
      );
      const outside = payments.some(({ place }) => place === "outside_waitron");
      this.method = !drawers.length || !cash.size ? "outside_waitron" : outside ? "" : "cash";
      if (cash.size === 1) this.drawer = drawers.find(({ id }) => cash.has(id))?.id ?? "";
      else if (!cash.size)
        this.drawer = drawers.length === 1 ? drawers[0]!.id : (readRefundDrawer(drawers) ?? "");
      await this.updateComplete;
      this.#focusRefund();
    } catch (error) {
      if (read === this.#drawerRead && this.#active === active && this.refunding)
        this.drawerFailure = readFailure(error, t("payment.drawers_load_failed"));
    }
  }

  #focusRefund() {
    const row = this.renderRoot.querySelector(
      this.method ? '[data-how] [data-way="' + this.method + '"]' : "wt-choice-tile",
    );
    if (this.method === "cash" && this.attempted && !this.drawer)
      this.renderRoot.querySelector("wt-combobox")?.focus();
    else if (row) row.shadowRoot?.querySelector("button")?.focus();
    else this.renderRoot.querySelector("wt-input")?.focus();
  }

  get #missing() {
    return !this.method || (this.method === "cash" && !this.drawer);
  }

  #methods(drawers: PaymentDeliveryWays["drawers"]) {
    const locale = currentLocale();
    const words = billMoneyWords(locale);
    const busy = !!(this.sending || this.signingIn);
    const outside = {
      id: "outside_waitron",
      name: words["tender.outside_waitron"],
      choose: () => {
        this.method = "outside_waitron";
      },
      field:
        this.method === "outside_waitron"
          ? html`<wt-input
              name="note"
              @keydown=${(event: KeyboardEvent) =>
                submitOnEnter(
                  event,
                  this.renderRoot.querySelector<HTMLElement>("wt-button[variant=primary]"),
                )}
              label=${t("payment.note")}
              maxlength="200"
              .value=${this.note}
              .disabled=${busy}
              @wt-change=${(event: CustomEvent<{ value: string }>) => {
                event.stopPropagation();
                this.note = event.detail.value;
              }}
            ></wt-input>`
          : undefined,
    };
    const cash = {
      id: "cash",
      name: words["tender.cash"],
      choose: () => {
        this.method = "cash";
      },
      field:
        this.method === "cash"
          ? cashFrom({
              locale,
              drawers,
              value: this.drawer,
              drawerLabel: words["give_back.cash_from"],
              busy,
              attempted: this.attempted,
              unavailable: this.unavailable,
              choose: (id) => {
                this.drawer = id;
                this.unavailable = false;
              },
            })
          : undefined,
    };
    return wayLines(drawers.length ? [cash, outside] : [outside], this.method, locale, {
      busy,
      invalid: this.attempted && !this.method,
    });
  }

  async #back() {
    if (!this.refunding || this.#active?.action === "refund") return this.#stop();
    this.refunding = false;
    if (this.refused === "sale.refund") this.refused = null;
    if (!this.refused && !this.#paymentsChanged) this.error = "";
    await this.updateComplete;
    this.renderRoot.querySelector<HTMLElement>(".answers wt-button:last-child")?.focus();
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
    const refunding = active.action === "refund" ? active.payment.saleId : null;
    const stillAsks =
      refunding === null
        ? asksBeforeClosing(found)
        : found.payments.some((p) => p.saleId === refunding && p.waiting);
    if (stillAsks) {
      this.reread = found;
      if (refunding === null) {
        this.refunding = false;
        this.drawers = null;
        this.note = "";
      }
    } else
      this.#drop({
        code: refunding === null ? "booking.payments_changed" : "advance.not_waiting",
        reread: false,
      });
  }

  /** Closes the dialog once nothing is being sent, the list showing `code` in its red box. */
  #drop(detail: BookingDroppedDetail): void {
    queueMicrotask(() => {
      if (this.sending !== null) return;
      this.#emit("booking-close-dropped", detail);
      this.#stop();
    });
  }

  /**
   * The waiting payments of `booking` (for Refund…, only its payment) with the amounts the person
   * confirmed, each saying where its corrective goes as the latest list read says, since the
   * venue's printers can change while the dialog is open.
   */
  #waiting(booking: Booking, closing: ClosingBooking): BookingPayment[] {
    const latest = this.bookings.find((b) => b.id === booking.id)?.payments;
    const only = closing.action === "refund" ? closing.payment.saleId : null;
    return booking.payments.flatMap((payment) => {
      if (!payment.waiting || (only !== null && payment.saleId !== only)) return [];
      const now = latest?.find((p) => p.saleId === payment.saleId);
      return [now ? { ...payment, correctiveGoes: now.correctiveGoes } : payment];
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
      const waiting = this.#waiting(booking, active);
      const answer = await sendChoice(
        this.api,
        active,
        choice,
        booking,
        waiting,
        this.method === "cash" ? this.drawer : "outside_waitron",
        this.note,
      );
      if (choice === "give_back" && this.method === "cash") rememberRefundDrawer(this.drawer);
      this.resumed = this.reread = null;
      const closed: BookingClosedDetail = {
        notice: notSentOf(waiting, answer, booking.contactName),
        date: this.#from,
      };
      this.#emit("booking-closed", closed);
    } catch (error) {
      if (active.action === "refund" && codeOf(error) === "advance.not_waiting") {
        this.#drop({ code: "advance.not_waiting", reread: true });
        return;
      }
      if (codeOf(error) === "drawer.assignment_changed") {
        this.drawers = this.drawers!.filter(({ id }) => id !== this.drawer);
        this.drawer = "";
        this.attempted = this.unavailable = true;
        if (!this.drawers.length) {
          this.method = "outside_waitron";
          this.error = billMoneyWords(currentLocale())["give_back.drawer_unavailable"];
        }
        void this.updateComplete.then(() => this.#focusRefund());
        return;
      }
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
    if (choice === "give_back" && this.#active) {
      if (!this.refunding) {
        void this.#openRefund(this.#active);
        return;
      }
      if (this.#missing) {
        this.attempted = true;
        this.#focusRefund();
        return;
      }
    }
    void (this.refused === null ? this.#send(choice) : this.#signIn(choice));
  }

  async #signIn(choice: Choice): Promise<void> {
    const continuation = this.permissionContinuation;
    const active = this.#active;
    if (!continuation || this.refused === null || active === null || this.signingIn !== null)
      return;
    this.signingIn = choice;
    const closing = { ...active, booking: this.reread ?? active.booking };
    const value: CarriedChoice = {
      closing,
      choice,
      method: this.method,
      note: this.note,
      drawer: this.drawer,
      drawers: this.drawers,
    };
    const title =
      choice === "keep" ? "permission_sign_in.keep" : "permission_sign_in.refund_booking";
    await signInInPlace(continuation, this.refused, title, { key: CARRIED_CHOICE, value });
    this.signingIn = null;
    if (this.isConnected) this.#resume(continuation.takeHandOver(CARRIED_CHOICE));
  }

  #resume(carried: unknown): void {
    if (carried === undefined) return;
    const { closing, choice, method, note, drawer, drawers } = carried as CarriedChoice;
    this.refunding = choice === "give_back";
    this.method = method;
    this.note = note;
    this.drawer = drawer;
    this.drawers = drawers;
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

  #choice(choice: Choice, label: string, variant = "secondary"): TemplateResult {
    const busy = this.sending ?? this.signingIn;
    return html`<wt-button
      variant=${variant}
      ?loading=${busy === choice}
      ?disabled=${(busy !== null && busy !== choice) || (this.refunding && this.attempted && this.#missing)}
      @click=${() => this.#press(choice)}
      >${label}</wt-button
    >`;
  }

  override render(): TemplateResult | typeof nothing {
    const shown = this.#shown;
    if (shown === null) return nothing;
    const name = shown.booking.contactName;
    const waiting = this.#waiting(this.reread ?? shown.booking, shown);
    const amount = heldMoney(waiting);
    const refund = shown.action === "refund";
    const heading = refund
      ? t(`payment.refund_heading_${shown.payment.purpose}`)
      : tf(shown.action === "no_show" ? "payment.no_show_heading" : "payment.cancel_heading", {
          name,
        });
    return html`<wt-modal
      size="compact"
      .open=${this.#active !== null}
      .dismissible=${this.sending === null && this.signingIn === null}
      heading=${heading}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        this.#stop();
      }}
    >
      <p>
        ${this.refunding ? tf("payment.refund_to", { left: amount, name }) : paidLine(waiting, name)}
      </p>

      ${
        this.refunding
          ? !this.drawers
            ? this.#readNotice()
            : this.#methods(this.drawers)
          : html`<div class="answers">
              ${this.#choice("keep", tf("payment.keep", { amount }))}
              ${this.#choice("give_back", tf("payment.refund_choice", { amount }))}
            </div>`
      }
      <wt-form-actions slot="footer" .error=${this.error}>
        <wt-button
          slot="cancel"
          variant="secondary"
          ?disabled=${this.sending !== null || this.signingIn !== null}
          @click=${() => this.#back()}
          >${t("action.back")}</wt-button
        >
        ${
          this.refunding && this.drawers
            ? this.#choice(
                "give_back",
                tf(
                  `payment.${shown.action}_${this.method === "outside_waitron" ? "outside" : "drawer"}`,
                  {
                    amount,
                  },
                ),
                "primary",
              )
            : nothing
        }
      </wt-form-actions>
    </wt-modal>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-booking-payment-actions": BookingPaymentActions;
  }
}
