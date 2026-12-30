import type { FiscalBackend } from "@waitron/fiscal";
import type { ConfirmedAdvance, CreditBookingAdvancesRequest } from "@waitron/module";
import { bookingAdvanceServices } from "../booking-advance.js";
import type { TradingAdmission } from "../trading-admission.js";
import { inTx, type BillVenue } from "./bill-venue.js";
import { testTradingAdmission } from "./trading-admission.js";

/** A booking's payments credited from the dashboard on `venue()`, under `adminSession()`'s
 * management session unless told another. */
export function bookingPaymentCredit(venue: () => BillVenue, adminSession: () => string) {
  function services(
    opts: { backend?: FiscalBackend; email?: boolean; admission?: TradingAdmission } = {},
  ) {
    return bookingAdvanceServices(venue().cfg, {
      db: venue().db,
      refundProviderFor: async (name) =>
        name === venue().card.provider ? venue().card : undefined,
      admission: opts.admission ?? testTradingAdmission(),
      backend: opts.backend ?? venue().backend,
      clock: venue().clock,
      invoiceEmailAvailable: () => Promise.resolve(opts.email ?? true),
    });
  }

  /** What the dashboard's confirmation names for `saleIds`: each payment waiting now. */
  async function shownFor(saleIds: string[]): Promise<ConfirmedAdvance[]> {
    const described = await inTx(venue(), (tx) => services().describeAdvances(tx, saleIds));
    return described.flatMap(({ saleId, left, invoiceNumber }) =>
      left === null ? [] : [{ saleId, amount: left, invoiceNumber }],
    );
  }

  /**
   * Credits `saleIds` from the dashboard under the administrator's session, unless given others,
   * confirming what waits now unless given `payments`.
   */
  async function credit(
    saleIds: string[],
    opts: Partial<Pick<CreditBookingAdvancesRequest, "outcome" | "personId" | "payments">> & {
      session?: string;
      backend?: FiscalBackend;
      email?: boolean;
      admission?: TradingAdmission;
    } = {},
  ) {
    const core = services(opts);
    const payments = opts.payments ?? (await shownFor(saleIds));
    return core.withIssuance(venue().db, (tx) =>
      core.creditBookingAdvances(tx, {
        saleIds,
        payments,
        outcome: opts.outcome ?? "kept",
        place: "outside_waitron",
        authz: { managementSessionId: opts.session ?? adminSession() },
        personId: opts.personId ?? venue().adminId,
      }),
    );
  }

  return { services, shownFor, credit };
}
