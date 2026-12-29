import { html, type LitElement, type TemplateResult } from "lit";
import "@waitron/ui/src/components/wt-button.js";
import { formatMoney } from "@waitron/shared";
import type { BookingKeep } from "../api/payments-api.js";
import { currentLocale } from "../i18n/t.js";
import { BillRefundWays } from "./bill-refund-ways.js";
import { RefundDrawer, refundText, type DrawerRead } from "./refund-payout.js";

const PAID = { id: "booking", method: "booking_advance" } as const;

/** Refund the difference's own parts of the Take off step: how it goes back, the drawer its cash
 * comes from, and its press. */
export class BookingDifferenceRefund {
  readonly #view: ConstructorParameters<typeof BillRefundWays<typeof PAID>>[0];
  readonly #ways: BillRefundWays<typeof PAID>;
  readonly #drawer: RefundDrawer;
  #drawerApi?: DrawerRead;
  /** After a refund that got no answer, the way, drawer and note it was sent with stay. */
  locked = false;

  constructor(host: LitElement, chosen: () => void) {
    this.#view = {
      payment: PAID,
      overpaid: { payments: [PAID] },
      takesCash: true,
      busy: false,
      requestUpdate: () => host.requestUpdate(),
    };
    this.#ways = new BillRefundWays(this.#view, () => null, chosen);
    this.#drawer = new RefundDrawer(host);
  }

  open(takesCash: boolean, drawerApi?: DrawerRead): void {
    this.#view.takesCash = takesCash;
    this.#drawerApi = takesCash ? drawerApi : undefined;
    this.locked = false;
    this.#ways.reset();
    this.readDrawers();
  }

  /** `changed`: the box refused the drawer it was asked for, or the till's own. */
  readDrawers(changed = false): void {
    void this.#drawer.load(this.#drawerApi, changed);
  }

  render(amount: string, takesCash: boolean, noDrawer: boolean, busy: boolean): TemplateResult {
    const fixed = busy || this.locked;
    Object.assign(this.#view, { busy: fixed, ...(!fixed && { takesCash, noDrawer }) });
    return this.#ways.render(amount, this.#drawer.field(fixed));
  }

  get #way(): NonNullable<BookingKeep["refundDifference"]> {
    return this.#ways.way === "outside_waitron" ? "outside_waitron" : "cash";
  }

  get ask(): Pick<BookingKeep, "refundDifference" | "drawer" | "outsideNote"> {
    const way = this.#way;
    const drawer = way === "cash" && this.#drawer.request;
    return { refundDifference: way, ...drawer, ...this.#ways.outsideNote };
  }

  get error(): string {
    return this.#way === "cash" ? this.#drawer.error : "";
  }

  button(amount: string, busy: boolean, press: () => void): TemplateResult {
    const cash = this.#way === "cash";
    return html`<wt-button
      variant="primary"
      data-take-off-refund
      .loading=${busy || (cash && this.#drawer.loading)}
      .disabled=${busy || (cash && this.#drawer.blocked())}
      @click=${() => (!cash || this.#drawer.valid(this.#drawerApi)) && press()}
      >${refundText(formatMoney(amount, currentLocale()), this.#way)}</wt-button
    >`;
  }
}
