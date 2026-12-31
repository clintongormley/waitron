import { isTimeSearch } from "./find-bill-time.js";
import { readOpenPage } from "./find-bill-page.js";
import { holds, readPersonAuthority } from "@waitron/identity";
import type { Hono } from "hono";
import { sql } from "drizzle-orm";
import { readVenueClock, withTransaction, type Transaction } from "@waitron/db";
import { profileAllows } from "@waitron/layouts";
import { AppError, isUuid } from "@waitron/shared";
import { readBillEditState } from "./bill-editing.js";
import { readDeferredCloseOffer } from "./deferred-close.js";
import { readFindBill, readFindBills } from "./find-bill-bills.js";
import {
  amountSearchCents,
  findTransactionsRelation,
  keptTipRelation,
  readFindTransactions,
} from "./find-bill-transactions.js";
import { withBookingPayments } from "./find-bill-bookings.js";
import { readNamedTable, salesFound } from "./find-bill-word-search.js";
import { readHeld, receivedHoldsMoney } from "./bill-payment-rows.js";
import { parseBillsQuery, parseTransactionsQuery } from "./find-bill-query.js";
import type { FindBillOptions } from "./find-bill-types.js";
import { bookingAdvanceServices } from "./booking-advance.js";
import { readUpcoming } from "./find-bill-upcoming.js";
import type { Logger } from "./logger.js";
import { leftUnservedByDayClose } from "./left-by-day-close.js";
import { partyRevision } from "./parties.js";
import { markCorrectionsDue } from "./reopened-bill-read.js";
import { requestCfg } from "./request-config.js";
import type { Run } from "./till-api-errors.js";
import type { TillApiDeps } from "./till-api-deps.js";
import { requireSession } from "./till-session.js";
import { readOrderRevision, saleDepsOf } from "./working-order-context.js";
import { VENUE_SERVICE } from "./modules.js";
import {
  checkZones,
  inScope,
  readZoneScope,
  orderZoneCondition,
  type OrderZoneCondition,
} from "./zone-access.js";
import "./errors.js";

export async function readFindBillOptions(
  tx: Transaction,
  inZones?: OrderZoneCondition,
): Promise<FindBillOptions> {
  const { rows: transactionStaff } = await tx.execute<{ id: string; name: string }>(
    sql`select id, display_name as name from persons where id in (
        ${findTransactionsRelation(inZones, { columns: ["operator_id"] })}
        select distinct operator_id from transactions
        union select bp.requested_by from bill_payments bp
          where ${inZones?.(sql`bp.working_order_id`) ?? sql`1`}
      ) or id in (${keptTipRelation(inZones)}
        select kept_by from shares where working_order_id in (select working_order_id from transactions)
      ) order by name,id`,
  );
  const { timeZone } = await readVenueClock(tx);
  return { timeZone, transactionStaff };
}

/** A bill's close as a deferred payment, naming the customer the bill's read names beside its own
 * (`latestCustomer`): for a bill shown for collection, and for a placed Counter bill, which a
 * device without the Counter collects from Find a bill before it is invoiced. */
async function foundClose(
  tx: Transaction,
  id: string,
  bill: Awaited<ReturnType<typeof readFindBill>>,
  allowed: boolean,
) {
  const collected =
    bill.collectionStatus !== null || (bill.partyId === null && bill.orderStatus === "placed");
  if (!collected || !allowed) return null;
  const offer = await readDeferredCloseOffer(tx, id);
  if (offer === null || bill.latestCustomer === undefined) return offer;
  return {
    ...offer,
    latestCustomer: bill.latestCustomer,
    latestCustomerTaxId: bill.latestCustomerTaxId,
  };
}

/** `cancellable`, the revision Close without paying asks for, on a bill the day close left unpaid
 * and that holds no money; the cancel's own checks still decide. */
async function foundCancel(
  tx: Transaction,
  id: string,
  { collectionStatus, partyId }: Awaited<ReturnType<typeof readFindBill>>,
  nodeId: string,
) {
  if (collectionStatus !== "left_without_paying") return {};
  if (!(await leftUnservedByDayClose(tx, id, nodeId))) return {};
  if ((await readHeld(tx, [id])).held.some(receivedHoldsMoney)) return {};
  if (partyId === null)
    return { cancellable: { expectedRevision: await readOrderRevision(tx, id) } };
  return { cancellable: { expectedPartyRevision: await partyRevision(tx, partyId) } };
}

export function mountFindBillApi(app: Hono, deps: TillApiDeps, log: Logger, run: Run): void {
  const correctionsDue = (
    session: Parameters<typeof requestCfg>[1],
    bills: Parameters<typeof markCorrectionsDue>[2],
  ) => markCorrectionsDue(saleDepsOf(deps, log), requestCfg(deps.cfg, session), bills);

  app.get("/api/bills", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c);
      const query = parseBillsQuery(new URL(c.req.url).searchParams);
      const result = await withTransaction(deps.db, async (tx) =>
        readFindBills(
          tx,
          query,
          await orderZoneCondition(tx, session.device.deviceProfileId),
          deps.clock.now().instant,
          query.owed === true &&
            !session.visit &&
            profileAllows(session.device, "integrated-card-payment") &&
            holds(await readPersonAuthority(tx, session.personId), "payment.take"),
          !session.visit && profileAllows(session.device, "take-orders"),
        ),
      );
      await correctionsDue(session, result.rows);
      return c.json(result);
    }),
  );
  app.get("/api/bills/:workingOrderId", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c);
      const raw = c.req.param("workingOrderId");
      if (!isUuid(raw)) throw new AppError("working_order.not_found", { workingOrderId: raw });
      const id = raw.toLowerCase();
      const result = await withTransaction(deps.db, async (tx) => {
        await checkZones(tx, session, [{ orderId: id }]);
        const bill = await readFindBill(
          tx,
          id,
          await orderZoneCondition(tx, session.device.deviceProfileId),
          deps.clock.now().instant,
        );
        return {
          ...bill,
          edit: await readBillEditState(tx, id),
          close: await foundClose(tx, id, bill, profileAllows(session.device, "close-deferred")),
          ...(await foundCancel(tx, id, bill, deps.cfg.nodeId)),
        };
      });
      return c.json(result);
    }),
  );
  app.get("/api/transactions", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c);
      const query = parseTransactionsQuery(new URL(c.req.url).searchParams);
      const seat =
        query.page === 0 &&
        (query.type === undefined || query.type === "all") &&
        query.staffId === undefined
          ? deps.customerBookings
          : undefined;
      const directCents =
        // Four digits can find a card as well as an amount. Any kind needs both sets of visits.
        (query.type === "paid" || (query.type === "all" && !/^\d{4}$/.test(query.q))) &&
        (query.dates.preset === "any" || query.dates.preset === "unchosen")
          ? amountSearchCents(query.q)?.cents
          : undefined;
      const wordless = query.q === "" || isTimeSearch(query.q) || query.type === "overpaid";
      const sees = wordless
        ? undefined
        : await VENUE_SERVICE.readProfileZones(deps.db, session.device.deviceProfileId);
      const listed =
        sees &&
        (await deps.customerSearch?.find(
          query.q,
          seat && "own_ids_too",
          query.type === "payments" || directCents !== undefined,
          sees.allowedZoneIds && new Set(sees.allowedZoneIds),
          sees.departmentId,
        ));
      const result = await deps.db.withReadTransaction(async (tx) => {
        const inZones = await orderZoneCondition(tx, session.device.deviceProfileId);
        const named = wordless ? undefined : await readNamedTable(tx, query.q, listed, inZones);
        // The 5 of a table "Dining 5" is no order or invoice number typed in full.
        const hits =
          listed && named && /\s/.test(query.q.trim())
            ? { ...listed, orderNumber: [], invoiceNumber: [] }
            : listed;
        const matches =
          (query.type === "payments" || query.type === "all") && hits?.withoutCard
            ? { ...hits, withoutAmount: hits.withoutCard }
            : hits;
        const found = hits && {
          ...(await salesFound(tx, hits, query.q, inZones)),
          directCents,
        };
        const now = deps.clock.now().instant;
        const read =
          query.type === "refund" ||
          query.type === "payments" ||
          query.type === "open" ||
          query.type === "all" ||
          query.type === "bills"
            ? await readOpenPage(
                tx,
                deps.cfg,
                query,
                inZones,
                now,
                !session.visit && profileAllows(session.device, "take-orders"),
                !session.visit &&
                  profileAllows(session.device, "integrated-card-payment") &&
                  holds(await readPersonAuthority(tx, session.personId), "payment.take"),
                matches,
                found,
                matches && matches !== hits
                  ? await salesFound(tx, matches, query.q, inZones)
                  : found,
                named,
              )
            : await readFindTransactions(tx, query, inZones, found, now, named);
        const results = {
          ...read,
          rows: await withBookingPayments(
            tx,
            read.rows,
            deps.customerBookings,
            session.device.deviceProfileId,
            now,
          ),
        };
        if (query.page !== 0) return results;
        const { deviceProfileId } = session.device;
        const scope = await readZoneScope(tx, deviceProfileId);
        const zones = (await VENUE_SERVICE.listServiceZones(tx))
          .filter(({ id }) => inScope(scope, id))
          .map(({ id, name, departmentId, departmentName }) => ({
            id,
            name,
            departmentId,
            departmentName,
          }));
        const page = { ...results, zones };
        if (!seat || !hits) return page;
        const upcoming = await readUpcoming(
          tx,
          seat,
          hits,
          deviceProfileId,
          now,
          query,
          page.dates,
          bookingAdvanceServices(deps.cfg, { ...deps, log }),
        );
        return upcoming === undefined ? page : { ...page, upcoming };
      });
      await correctionsDue(
        session,
        result.rows.flatMap((row) => ("bill" in row ? [row.bill] : [])),
      );
      return c.json(result);
    }),
  );
  app.get("/api/find-bill/options", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c);
      const result = await withTransaction(deps.db, async (tx) =>
        readFindBillOptions(tx, await orderZoneCondition(tx, session.device.deviceProfileId)),
      );
      return c.json(result);
    }),
  );
}
