import { releasePaidTableRound } from "./till-sale.js";
import { readBillBalance } from "./bill-balance.js";
import { phonePaymentAvailable } from "./table-payment.js";
import { checkoutChanges } from "./guest-pay-first-settlement.js";
import { survivingParty } from "./party-allergy.js";
import { ensureToday } from "./floor-today-store.js";
import { firstRoundSeat, abandonUnusedSeat, awaitingReview } from "./guest-reservations.js";
import { approvalTables, closeEndedOrders, recentTableOrders } from "./guest-approval.js";
import { refuseOverSimplifiedLimit } from "@waitron/core";
import { seatGuests } from "./guest-seat.js";
import { totalBeforeEdit, refuseOrderOverSimplifiedLimit } from "./stored-order-lines.js";
import { inArray, and, eq, isNull, or } from "drizzle-orm";
import { refreshSharedWarnings } from "./kitchen-allergy.js";
import { listCourses } from "./kitchen.js";
import { readCurrentOrders, readGroups } from "./order-group-reads.js";
import { placeGuestGroups } from "./order-group-submission.js";
import {
  departments,
  floorZones,
  guestTableOrders,
  billPayments,
  workingOrders,
  parties,
  withTransaction,
  type Transaction,
} from "@waitron/db";
import {
  staffPresentationName,
  addDecimal,
  decimal,
  decimalToCents,
  validateAllergens,
  allergenKinds,
  draftPlacementContext,
  placeDraftLines,
  sendAllGroups,
  ALLERGEN_CODES,
  AppError,
  canonicalAllergens,
  normalisePartyName,
  PARTY_NAME_MAX,
  isValidGuestCount,
  isUuid,
} from "@waitron/shared";
import { bodyId, invalid, object } from "./menu-request-fields.js";
import { readFamilyBills } from "./party-close.js";
import { insertPartyBill, requireBillOfParty, runServiceCommand } from "./parties.js";
import type { KeyRing } from "@waitron/credentials";
import { answer, refuse, type CollectionDeps } from "./collection-send.js";
import { currentGuestMenu, tableServiceHeader } from "./guest-table.js";
import {
  resolveVisit,
  tableSummary,
  verifyVisit,
  visitPass,
  type TableOptions,
} from "./guest-visit.js";
import { refuseEarlierDaysDish } from "./reopened-party-guard.js";
import { refuseRefundInProgress, refusePendingPartPayment } from "./working-order-edit-state.js";
import { guestBasket, only, quoteGuestBasket, refused } from "./guest-order.js";
import { VENUE_SERVICE } from "./modules.js";
import { routingOnce } from "./working-order-kitchen-fire.js";

function submission(value: unknown) {
  if (typeof value !== "string" || !isUuid(value) || /[A-F]/.test(value)) invalid("submissionId");
  return value;
}

export function runTableSubmission<T>(
  tx: Transaction,
  pass: string,
  value: unknown,
  place: (body: Record<string, unknown>) => Promise<T>,
  requestPath = "/_order/api/orders",
) {
  const body = object(value, "body");
  const submissionId = submission(body.submissionId);
  // Nest the body so the staff command's revision exclusions cannot hide a changed request.
  return runServiceCommand(
    tx,
    { kind: "guest" },
    submissionId,
    "guest.table",
    { path: requestPath, pass, body },
    () => place(body),
  );
}

export async function tableOrderTarget(
  tx: Transaction,
  ring: KeyRing,
  pass: string,
  at: Date,
  billId: string | undefined,
  send: boolean,
  options: TableOptions & { paying?: boolean | "staff"; newRound?: boolean } = {},
  knownSeated = false,
  named = false,
) {
  const visit = await resolveVisit(tx, ring, pass, at.getTime(), billId);
  if (visit.error !== undefined) {
    if (visit.status === 400) refuse(400, visit.error, { field: visit.field });
    refuse(visit.status, visit.error, visit.status === 409 ? { billId } : {});
  }
  if (visit.replaced) refuse(410, "visit.ended", {});
  const selection: { menu: string | null } = { menu: null };
  const header = await tableServiceHeader(
    tx,
    visit,
    at,
    async (zone) => {
      const current = await currentGuestMenu(tx, zone, at);
      selection.menu = current.running;
      return current.state;
    },
    options.booking,
  );
  if (options.paying && header.ordering.state === "outside_hours") {
    if (options.paying !== "staff") refuse(409, "order.changed", refused("time_closed"));
  } else if (header.ordering.state !== "open") refuse(409, "table.not_open", header.ordering);
  if (
    header.payFirst &&
    !(await (options.payFirstAvailable?.(tx, visit.tableId) ??
      phonePaymentAvailable(tx, options.payment, visit.tableId)))
  )
    refuse(409, "ordering.not_open", { state: "off", opensAt: null });
  if (!billId) {
    if (
      visit.partyId &&
      visit.bills.length &&
      !knownSeated &&
      visit.bills.every((bill) => bill.paid)
    )
      invalid("table.bill");
    if (
      send &&
      visit.partyId &&
      ((!knownSeated &&
        "scannedFree" in visit &&
        visit.scannedFree &&
        (!header.payFirst || visit.bills.length > 0)) ||
        (!named && visit.bills.some((bill) => !bill.paid)))
    ) {
      const current = await tableSummary(ring, options)(tx, pass, at);
      if ("table" in current && current.table) refuse(409, "table.seated", current.table);
    }
    return {
      tableId: visit.tableId,
      noVisibleBills: visit.bills.length === 0,
      previous: "previousParty" in visit ? visit.previousParty : undefined,
      partyId: visit.partyId,
      phoneId: visit.phoneId,
      billId,
      header,
      menu: selection.menu,
    };
  }
  if (!visit.partyId) refuse(400, "request.invalid", { field: "table.bill" });
  if (visit.billId !== billId || visit.bills.some((b) => b.billId === billId && b.paid))
    refuse(409, "bill.closed", { billId });
  const separate = header.payFirst && options.newRound;
  if (send && !separate) {
    try {
      await refuseRefundInProgress(tx, [billId]);
      await refusePendingPartPayment(tx, [billId], "any", "fixed-online-allowed");
      await requireBillOfParty(tx, visit.partyId, billId);
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      if (error.code === "order.payment_in_flight") refuse(409, "bill.payment_in_progress", {});
      if (error.code === "bill.refund_in_progress") refuse(409, error.code, {});
      if (error.code === "bill.presented")
        refuse(409, "bill.closed", { billId, reason: error.code });
      throw error;
    }
  }
  return {
    tableId: visit.tableId,
    partyId: visit.partyId,
    phoneId: visit.phoneId,
    noVisibleBills: false,
    billId: separate ? undefined : billId,
    header,
    menu: selection.menu,
  };
}

export type TableDeps = CollectionDeps &
  TableOptions & {
    removals?: Parameters<typeof ensureToday>[1] | undefined;
    ring: KeyRing;
  };

function partyAnswer(value: unknown) {
  if (value === null || value === undefined) return null;
  const row = object(value, "party");
  only(row, ["guests", "allergies"]);
  const { guests, allergies } = row;
  if (guests !== null && !isValidGuestCount(guests)) invalid("guests");
  if (!Array.isArray(allergies) || allergies.some((code) => !ALLERGEN_CODES.includes(code)))
    invalid("allergies");
  return {
    guests,
    allergens: validateAllergens(
      Object.fromEntries(
        allergies.map((code: string) => [
          code,
          allergenKinds(code).length ? { kinds: allergenKinds(code) } : {},
        ]),
      ),
    ),
  };
}

export function missedWarning(
  value: unknown,
  warnings: readonly { key: string; allergens: readonly string[] }[],
) {
  const shown = new Map<string, Set<string>>();
  if (value === undefined) return warnings.length > 0;
  if (!Array.isArray(value)) invalid("warnings");
  for (const entry of value) {
    const warning = object(entry, "warnings");
    only(warning, ["key", "allergens"]);
    const { key, allergens } = warning;
    if (
      typeof key !== "string" ||
      !Array.isArray(allergens) ||
      allergens.some((code) => !ALLERGEN_CODES.includes(code))
    )
      invalid("warnings");
    shown.set(key, new Set(allergens));
  }
  return warnings.some(({ key, allergens }) =>
    allergens.some((code) => !shown.get(key)?.has(code)),
  );
}

export async function quoteTableOrder(
  tx: Transaction,
  deps: TableDeps & { paying?: boolean },
  pass: string,
  value: unknown,
  send: boolean | "review" | "recheck",
): Promise<
  Awaited<ReturnType<typeof tableOrderTarget>> &
    Awaited<ReturnType<typeof quoteGuestBasket>> & {
      input: ReturnType<typeof guestBasket>;
      party: ReturnType<typeof partyAnswer>;
      allergyCodes: string[] | null;
      billName: string | null;
      guestPosition: number;
    }
> {
  const review = typeof send === "string";
  const { table, submissionId, ...basket } = object(value, "body");
  if (send || submissionId !== undefined) submission(submissionId);
  const row = object(table, "table");
  only(row, send ? ["bill", "party", "warnings"] : ["bill", "party"]);
  const bill = object(row.bill, "table.bill");
  const starting = "newBill" in bill;
  only(bill, [starting ? "newBill" : "billId"]);
  let billName: string | null = null;
  let knownSeated = false;
  if (starting) {
    const next = object(bill.newBill, "table.bill.newBill");
    only(next, ["name", "knownSeated"]);
    if (next.name !== null && typeof next.name !== "string") invalid("table.bill.newBill.name");
    if (next.name && next.name.trim().length > PARTY_NAME_MAX) invalid("table.bill.newBill.name");
    billName = normalisePartyName(next.name?.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, " "));
    if (typeof next.knownSeated !== "boolean") invalid("table.bill.newBill.knownSeated");
    knownSeated = next.knownSeated;
  }
  const id = starting ? undefined : bodyId(bill.billId, "billId");
  const at = deps.now();
  if (starting && send) await ensureToday(tx, deps.removals ?? [], at);
  const target = await tableOrderTarget(
    tx,
    deps.ring,
    pass,
    at,
    review ? undefined : id,
    send === true,
    send === "recheck" ? { ...deps, paying: "staff" } : { ...deps, newRound: !deps.paying },
    review || knownSeated,
    billName !== null,
  );
  if (review && !target.header.payFirst) refuse(409, "table.not_open", target.header.ordering);
  if (send && target.billId) await refuseEarlierDaysDish(tx, deps.cfg, target.billId);
  const party = partyAnswer(row.party);
  if (send && target.header.askGuests && party?.guests == null)
    refuse(409, "table.guests_needed", {});
  const input = guestBasket(basket);
  const zone = target.header.place;
  const { menu } = target;
  const offers = await VENUE_SERVICE.listZoneOffers(tx, zone, { at });
  if (review)
    input.menuVersionId = offers.menus.find((m) => m.id === menu)?.versionId ?? input.menuVersionId;
  const saved = target.partyId
    ? await VENUE_SERVICE.readPartyAllergy(tx, target.partyId)
    : { guests: [], answer: null };
  const allergies = canonicalAllergens([...saved.guests.map((g) => g.allergens), party?.allergens]);
  const result =
    menu === null
      ? { quote: refused("time_closed"), requested: [], staffLines: [], dishCount: 0, courses: [] }
      : await quoteGuestBasket(
          tx,
          deps.cfg,
          zone,
          input,
          menu,
          offers,
          routingOnce(tx, at),
          allergies,
        );
  if (
    send !== "recheck" &&
    target.header.payFirst &&
    result.quote.total === "0.00" &&
    result.quote.differences.every((d) => d.what === "price")
  )
    invalid("dishes");
  if (!target.billId && result.quote.lines.length)
    refuseOverSimplifiedLimit(deps.cfg.simplifiedInvoiceLimit, decimal(result.quote.total));
  if (target.billId && result.quote.lines.length) {
    const before = await totalBeforeEdit(tx, deps.cfg, target.billId);
    if (before !== null)
      await refuseOrderOverSimplifiedLimit(
        tx,
        deps.cfg,
        target.billId,
        before,
        addDecimal(before, decimal(result.quote.total)),
      );
  }
  if (send === true) {
    const { quote } = result;
    if (missedWarning(row.warnings, quote.warnings) || quote.differences.length)
      refuse(409, "order.changed", quote);
  }
  const allergyCodes = party || saved.answer ? Object.keys(allergies) : null;
  return {
    ...result,
    input,
    ...target,
    party,
    allergyCodes,
    billName,
    guestPosition: saved.guests.length + 1,
  };
}

function tableAnswer<T>(work: () => Promise<T>) {
  return answer(async () => {
    try {
      return await work();
    } catch (error) {
      if (error instanceof AppError && error.code === "order.payment_in_flight")
        refuse(409, "bill.payment_in_progress", {});
      if (error instanceof AppError && error.code === "sale.total_exceeds_simplified_limit")
        refuse(409, "bill.limit_reached", {});
      throw error;
    }
  });
}

async function roundBalance(...args: Parameters<typeof prepaidRound>) {
  const round = await prepaidRound(...args);
  return round ? { owed: round.owed } : {};
}

async function prepaidRound(
  tx: Transaction,
  partyId: string | null | undefined,
  total: string,
  pending?: NonNullable<typeof guestTableOrders.$inferSelect.pending>,
) {
  if (!partyId) return;
  const seat = await tx
    .select({ id: workingOrders.id })
    .from(workingOrders)
    .innerJoin(billPayments, eq(billPayments.workingOrderId, workingOrders.id))
    .where(firstRoundSeat(tx, partyId, pending))
    .get();
  if (!seat) return;
  const { outstanding } = await readBillBalance(tx, seat.id, { total: decimal(total), now: null });
  return { billId: seat.id, owed: decimalToCents(outstanding) > 0 ? outstanding : "0.00" };
}

export function checkTableOrder(deps: TableDeps, pass: string, value: unknown) {
  return tableAnswer(() =>
    deps.db.withReadTransaction(async (tx) => {
      const order = await quoteTableOrder(tx, deps, pass, value, false);
      if (!order.header.payFirst || !order.quote.lines.length) return order.quote;
      const previous = recentTableOrders(tx, order.tableId, deps.now());
      const { reason } = await tableApproval(tx, order, previous);
      return {
        ...order.quote,
        needsWaiter: !!reason,
        ...(await roundBalance(tx, order.partyId, order.quote.total)),
      };
    }),
  );
}

export function placeTableOrder(
  deps: TableDeps & { serving: () => boolean },
  pass: string,
  value: unknown,
  language?: string,
) {
  return tableAnswer(() =>
    withTransaction(deps.db, async (tx) => {
      if (!deps.serving()) refuse(503, "venue.unavailable", {});
      const at = deps.now();
      return runTableSubmission(tx, pass, value, async (body) => {
        const order = await quoteTableOrder(tx, { ...deps, now: () => at }, pass, body, true);
        const submissionId = submission(body.submissionId);
        const { tableId, phoneId, partyId } = order;
        await closeEndedOrders(tx, at, tableId);
        const waiting = await tx
          .select({ reason: guestTableOrders.reason })
          .from(guestTableOrders)
          .where(
            and(
              inArray(guestTableOrders.tableId, approvalTables(tableId)),
              or(awaitingReview(), eq(guestTableOrders.reason, "declined")),
            ),
          )
          .get();
        if (waiting?.reason === "declined") refuse(409, "table.declined", {});
        if (waiting) refuse(409, "table.waiting", {});
        const previous = recentTableOrders(tx, tableId, at);
        const { reasons, ...amounts } = await tableApproval(tx, order, previous);
        const row = { submissionId, tableId, phoneId, ...amounts };
        if (amounts.reason || order.header.payFirst) {
          const visit = await verifyVisit(tx, deps.ring, pass, at.getTime());
          if ("error" in visit) refuse(visit.status, visit.error, {});
          const details = {
            arrivedAt: at.toISOString(),
            previous,
            reasons,
            guests: order.party?.guests ?? order.header.guests,
            allergies: order.allergyCodes,
            lines: order.staffLines,
          };
          const pending = { visit, body, partyId, details };
          if (!amounts.reason) {
            const prepared = await prepareParty(tx, deps, order, at);
            await tx.insert(guestTableOrders).values({
              ...row,
              pending: { ...pending, partyId: prepared.partyId, approved: true },
            });
            return approvedRound(
              tx,
              deps,
              order,
              prepared.partyId,
              submissionId,
              pass,
              at,
              language,
            );
          }
          await tx.insert(guestTableOrders).values({ ...row, pending });
          return { state: "waiting", submissionId } as const;
        }
        const result = await sendQuoted(tx, deps, order, pass, at, language);
        await tx.insert(guestTableOrders).values({ ...row, sentAt: at.toISOString() });
        return result;
      });
    }),
  );
}

export function acceptTableOrder(
  deps: TableDeps,
  tableId: string,
  submissionId: string,
  checkRoom: (tx: Transaction) => Promise<void>,
) {
  return tableAnswer(() =>
    withTransaction(deps.db, async (tx) => {
      await checkRoom(tx);
      const key = and(
        eq(guestTableOrders.submissionId, submissionId),
        eq(guestTableOrders.tableId, tableId),
      );
      const row = await tx.select().from(guestTableOrders).where(key).get();
      if (!row?.pending || row.pending.approved) refuse(409, "order.not_waiting", {});
      const { visit, body, partyId, details } = row.pending;
      const review = details.reviewedAt !== undefined;
      const pass = await visitPass(tx, deps.ring, visit);
      const at = deps.now();
      let allergy = false;
      const checked = await tableAnswer(async () => {
        let request = body;
        const paidTable = row.reason === "paid_table";
        let expectedParty =
          (review || paidTable) && partyId ? await survivingParty(tx, partyId) : partyId;
        if (!partyId || (paidTable && !review)) {
          const current = await resolveVisit(tx, deps.ring, pass, at.getTime());
          if (!current.error && current.partyId) {
            const open = current.bills.filter((bill) => !bill.paid);
            if (open.length === 1) {
              expectedParty ??= current.partyId;
              request = {
                ...body,
                table: { ...object(body.table, "table"), bill: { billId: open[0]!.billId } },
              };
            }
          }
        }
        const current = { ...deps, now: () => at };
        const order = await quoteTableOrder(tx, current, pass, request, review ? "review" : true);
        if (order.partyId !== expectedParty || order.tableId !== row.tableId)
          refuse(410, "visit.ended", {});
        if (review) {
          allergy = missedWarning(object(body.table, "table").warnings, order.quote.warnings);
          if (
            allergy ||
            order.quote.differences.length ||
            order.input.menuVersionId !== body.menuVersionId
          )
            refuse(409, "order.changed", order.quote);
        }
        return order;
      });
      if ("error" in checked) {
        if (
          checked.error.code === "bill.payment_in_progress" ||
          checked.error.code === "bill.refund_in_progress"
        )
          return checked;
        await tx
          .update(guestTableOrders)
          .set({ pending: null, reason: allergy ? "allergy" : checked.error.code })
          .where(key);
        await abandonUnusedSeat(tx, row.pending);
        return checked;
      }
      if (checked.header.payFirst) {
        const { partyId, billId } = review
          ? { partyId: row.pending.partyId, billId: undefined }
          : await prepareParty(tx, deps, checked, at);
        const seated = billId
          ? { ...body, table: { ...object(body.table, "table"), bill: { billId } } }
          : body;
        await tx
          .update(guestTableOrders)
          .set({ pending: { ...row.pending, body: seated, partyId, approved: true } })
          .where(key);
        return approvedRound(tx, deps, checked, partyId, submissionId, pass, at);
      }
      const result = await sendQuoted(tx, deps, checked, pass, at);
      await tx
        .update(guestTableOrders)
        .set({ sentAt: at.toISOString(), pending: null, acceptedBillId: result.table.bill?.billId })
        .where(key);
      return result;
    }),
  );
}

async function approvedRound(
  tx: Transaction,
  deps: TableDeps,
  order: Awaited<ReturnType<typeof quoteTableOrder>>,
  partyId: string | null,
  submissionId: string,
  pass: string,
  at: Date,
  language?: string,
) {
  const round = await prepaidRound(tx, partyId, order.quote.total);
  if (!partyId || round?.owed !== "0.00")
    return { state: "pay", submissionId, ...(round && { owed: round.owed }) } as const;

  const { billId } = round;
  const result = await sendQuoted(tx, deps, order, pass, at, language, { partyId, billId });
  await tx
    .update(guestTableOrders)
    .set({ sentAt: at.toISOString(), pending: null, acceptedBillId: billId })
    .where(eq(guestTableOrders.submissionId, submissionId));
  return result;
}

async function prepareParty(
  tx: Transaction,
  deps: TableDeps,
  order: Awaited<ReturnType<typeof quoteTableOrder>>,
  at: Date,
) {
  const { party, guestPosition } = order;
  const { partyId, billId: existing } =
    !order.partyId && party?.guests != null
      ? await seatGuests(tx, deps.cfg, order.tableId, order.previous, party.guests)
      : order;
  if (!partyId) invalid("table.bill");
  if (party) {
    if (party.guests !== null)
      await tx
        .update(parties)
        .set({ guestCount: party.guests })
        .where(and(eq(parties.id, partyId), isNull(parties.guestCount)));
    const { allergens } = party;
    const added = Object.keys(allergens).length > 0;
    await VENUE_SERVICE.writePartyAllergy(
      tx,
      partyId,
      added
        ? { answer: "allergies", guests: [{ who: "Online " + guestPosition, allergens }] }
        : { answer: "none", guests: [] },
      { source: "customer", deviceId: null },
    );
    if (added) {
      await tx
        .update(parties)
        .set({ allergyJobAt: at.toISOString() })
        .where(eq(parties.id, partyId));
      await refreshSharedWarnings(tx, deps.cfg, { partyId });
    }
  }
  return { partyId, billId: existing };
}

async function placeQuoted(
  tx: Transaction,
  deps: TableDeps,
  order: Awaited<ReturnType<typeof quoteTableOrder>>,
  partyId: string,
  billId: string,
) {
  const { phoneId, header, requested, courses } = order;
  const groups = await readGroups(tx, partyId);
  const lines = courses.map((product) => ({ product }));
  const context = draftPlacementContext(
    [],
    await listCourses(tx),
    header.place,
    await readCurrentOrders(tx, partyId),
    groups,
  );
  placeDraftLines(context, new Map(), lines);

  const placed = sendAllGroups(lines, groups, () => true);
  const portions: (readonly string[])[] = [];
  const ids = await placeGuestGroups(
    tx,
    deps.cfg,
    partyId,
    billId,
    phoneId,
    placed.map(({ indexes, ...group }) => ({
      ...group,
      lines: indexes.map((i) => requested[i]!),
    })),
    header.payFirst ? "pay-and-send" : undefined,
    (rows) =>
      placed
        .flatMap((g) => g.indexes)
        .forEach((index, i) => {
          portions[index] = rows[i]!;
        }),
  );
  return { ids, portions };
}

export function payGuestOrder(
  deps: TableDeps,
  tableId: string,
  submissionId: string,
  checkRoom: (tx: Transaction) => Promise<void>,
) {
  return tableAnswer(() =>
    withTransaction(deps.db, async (tx) => {
      await checkRoom(tx);
      const key = and(
        eq(guestTableOrders.tableId, tableId),
        eq(guestTableOrders.submissionId, submissionId),
      );
      const row = await tx.select().from(guestTableOrders).where(key).get();
      if (!row?.pending?.approved) refuse(409, "order.not_waiting", {});
      const pass = await visitPass(tx, deps.ring, row.pending.visit);
      if (!row.acceptedBillId) {
        const at = deps.now();
        const current = { ...deps, now: () => at };
        const { body, details, partyId } = row.pending;
        const first = await quoteTableOrder(tx, current, pass, body, "recheck");
        if (
          first.tableId !== tableId ||
          !partyId ||
          first.partyId !== (await survivingParty(tx, partyId))
        )
          refuse(410, "visit.ended", {});
        const { input: basket, quote } = first;
        const { menuVersionId } = basket;
        const unavailable: NonNullable<typeof details.unavailable> = [];
        const changes = quote.differences.filter((d) => d.what !== "price");
        if (changes.some((d) => d.key === null && d.what !== "time_closed"))
          refuse(409, "order.changed", quote);
        const removed = new Set(changes.map((d) => d.key));
        let index = 0;
        const dishes = (body.dishes as unknown[]).filter((_, i) => {
          const line = basket.lines[i]!;
          const { setMenuName, name, variant, quantity, unitName, hardwareUnit } =
            details.lines[index]!;
          index += line.picks.length;
          if (quote.total !== "0.00" && !removed.has(line.key)) return true;
          const label = staffPresentationName({ name, variantName: variant });
          unavailable.push(
            setMenuName
              ? { name: setMenuName, quantity: 1 }
              : { name: label, quantity, unitName, hardwareUnit },
          );
          return false;
        });
        if (!dishes.length) {
          await abandonUnusedSeat(tx, row.pending);
          await tx.update(guestTableOrders).set({ pending: null, reason: "withdrawn" }).where(key);
          return { billId: null, unavailable };
        }
        const revised = { ...body, dishes, menuVersionId, expectedTotal: quote.total };
        const order = removed.size
          ? await quoteTableOrder(tx, current, pass, revised, "recheck")
          : first;
        const shown = object(body.table, "table").warnings;
        if (missedWarning(shown, order.quote.warnings)) {
          const keys = order.input.lines.flatMap((l) => l.picks.map(() => l.key));
          const allergy = order.staffLines.flatMap(({ name, variant, allergens }, i) => {
            const warning = order.quote.warnings.find((w) => w.key === keys[i]);
            if (!warning || !missedWarning(shown, [warning])) return [];
            const codes = warning.allergens.filter((code) => Object.hasOwn(allergens, code));
            const label = staffPresentationName({ name, variantName: variant });
            return codes.length ? [{ name: label, allergens, codes }] : [];
          });
          await abandonUnusedSeat(tx, row.pending);
          await tx.update(guestTableOrders).set({ pending: null, reason: "allergy" }).where(key);
          return { billId: null, allergy };
        }
        const priceChanged = body.expectedTotal !== quote.total;
        if (
          removed.size ||
          priceChanged ||
          order.staffLines.some((line, i) => line.price !== details.lines[i]?.price)
        ) {
          const pending = {
            visit: row.pending.visit,
            partyId: row.pending.partyId,
            body: revised,
            details: {
              ...details,
              reviewedAt: at.toISOString(),
              priceChanged,
              lines: order.staffLines,
              allergies: order.allergyCodes,
              reasons: [],
              unavailable,
            },
          };
          const values = { pending, ...orderAmounts(order) };
          await tx.update(guestTableOrders).set(values).where(key);
          return { billId: null, review: true, unavailable };
        }
        if (body.menuVersionId !== menuVersionId)
          await tx
            .update(guestTableOrders)
            .set({ pending: { ...row.pending, body: revised } })
            .where(key);
      }
      const billId = await reserveApprovedOrder(tx, deps, pass, submissionId, tableId);
      await tx.update(guestTableOrders).set({ reason: "staff" }).where(key);
      return { billId };
    }),
  );
}

export async function reserveApprovedOrder(
  tx: Transaction,
  deps: TableDeps,
  pass: string,
  submissionId: string,
  tillTableId?: string,
) {
  const at = deps.now();
  const { visit, key, row } = await senderOrder(tx, deps, pass, submissionId, at);
  if (!row.pending?.approved) refuse(409, "order.not_waiting", {});
  if (tillTableId && visit.tableId !== tillTableId) refuse(410, "visit.ended", {});
  if (row.acceptedBillId) return row.acceptedBillId;
  const { body } = row.pending;
  const partyId = row.pending.partyId && (await survivingParty(tx, row.pending.partyId));
  if (!partyId || visit.partyId !== partyId || visit.tableId !== row.tableId)
    refuse(410, "visit.ended", {});
  const seat = await tx
    .select({ id: workingOrders.id })
    .from(workingOrders)
    .where(firstRoundSeat(tx, partyId, row.pending))
    .get();
  const billId =
    seat?.id ??
    (await insertPartyBill(
      tx,
      { ...deps.cfg, origin: { source: "customer", deviceId: null } },
      partyId,
    ));
  const order = await quoteTableOrder(
    tx,
    { ...deps, now: () => at, paying: true },
    pass,
    {
      ...body,
      table: { ...object(body.table, "table"), bill: { billId } },
    },
    true,
  );
  if (!order.header.payFirst) refuse(409, "table.not_open", order.header.ordering);
  const { portions } = await placeQuoted(tx, deps, order, partyId, billId);
  const pending = { ...row.pending, portions };
  await tx.update(guestTableOrders).set({ acceptedBillId: billId, pending }).where(key);
  return billId;
}

async function sendQuoted(
  tx: Transaction,
  deps: TableDeps,
  order: Awaited<ReturnType<typeof quoteTableOrder>>,
  pass: string,
  at: Date,
  language?: string,
  covered?: { partyId: string; billId: string },
) {
  const { partyId, billId: existing } = covered ?? (await prepareParty(tx, deps, order, at));
  const billId =
    existing ??
    (await insertPartyBill(
      tx,
      { ...deps.cfg, origin: { source: "customer", deviceId: null } },
      partyId,
    ));
  if (order.billName) await VENUE_SERVICE.setBillName(tx, billId, order.billName);
  const { ids: lineIds } = await placeQuoted(tx, deps, order, partyId, billId);
  if (covered && (await releasePaidTableRound(tx, deps.cfg, billId)))
    refuse(409, "order.changed", order.quote);
  const result = await tableSummary(deps.ring, deps)(tx, pass, at, billId, language);
  if ("error" in result) refuse(409, "bill.closed", { billId });
  return { table: result.table, lineIds };
}

export async function tableApproval(
  tx: Transaction,
  order: Awaited<ReturnType<typeof quoteTableOrder>>,
  previous: { dishes: number; cents: number },
) {
  const { dishes, cents } = orderAmounts(order);
  const reasons = [];
  if (!order.partyId) reasons.push("first");
  else if (order.noVisibleBills) {
    // Withdrawing a pay-first order can also leave an approved party without a visible bill.
    const bills = await readFamilyBills(tx, [order.partyId]);
    if (bills.some((bill) => bill.status === "settled")) reasons.push("paid_table");
  }
  const [approval] = await tx
    .select({
      zone: floorZones.approveEveryOrder,
      department: departments.approveEveryOrder,
      dishes: departments.approvalDishes,
      cents: departments.approvalCents,
    })
    .from(floorZones)
    .innerJoin(departments, eq(departments.id, floorZones.departmentId))
    .where(eq(floorZones.id, order.header.place));
  if (approval!.zone ?? approval!.department) reasons.push("every");
  if (previous.dishes + dishes > approval!.dishes) reasons.push("dishes");
  if (previous.cents + cents > approval!.cents) reasons.push("cents");
  return { dishes, cents, reason: reasons[0] ?? null, reasons };
}

function orderAmounts(order: Awaited<ReturnType<typeof quoteTableOrder>>) {
  const cents = decimalToCents(decimal(order.quote.total));
  return { dishes: order.dishCount, cents };
}

export function declineTableOrder(tx: Transaction, tableId: string, submissionId: string) {
  return tableAnswer(async () => {
    const key = and(
      eq(guestTableOrders.tableId, tableId),
      eq(guestTableOrders.submissionId, submissionId),
      awaitingReview(),
    );
    const row = await tx.select().from(guestTableOrders).where(key).get();
    if (!row) refuse(409, "order.not_waiting", {});
    await tx.update(guestTableOrders).set({ pending: null, reason: "declined" }).where(key);
    await abandonUnusedSeat(tx, row.pending);
    return { state: "declined", submissionId } as const;
  });
}

async function senderOrder(
  tx: Transaction,
  deps: TableDeps,
  pass: string,
  submissionId: string,
  now: Date,
) {
  const visit = await resolveVisit(tx, deps.ring, pass, now.getTime());
  if (visit.error !== undefined) refuse(visit.status, visit.error, {});
  const key = and(
    eq(guestTableOrders.submissionId, submissionId),
    eq(guestTableOrders.phoneId, visit.phoneId),
  );
  const row = await tx.select().from(guestTableOrders).where(key).get();
  if (!row) refuse(401, "pass.invalid", {});
  return { visit, key, row };
}

async function visitOrder(
  tx: Transaction,
  deps: TableDeps,
  pass: string,
  submissionId: string,
  withdraw: boolean,
  approved = false,
) {
  const now = deps.now();
  const { key, row } = await senderOrder(tx, deps, pass, submissionId, now);
  const revision = () => {
    const pending = row.pending;
    if (!pending?.details.reviewedAt) return {};
    const dishes = pending.body.dishes as { key: string }[];
    const prices = pending.details.lines.flatMap(({ price }) => (price === null ? [] : [price]));
    return {
      revision: {
        total: pending.body.expectedTotal as string,
        lines: dishes.map(({ key }, i) => ({ key, price: prices[i]! })),
      },
    };
  };
  if (row.pending?.approved) {
    if (row.reason === "staff" && row.acceptedBillId)
      return { state: "bill", submissionId, billId: row.acceptedBillId } as const;
    if (!withdraw || !approved || row.acceptedBillId) {
      const party = row.pending.partyId;
      const balance =
        !row.acceptedBillId && party
          ? await roundBalance(
              tx,
              await survivingParty(tx, party),
              row.pending.body.expectedTotal as string,
              row.pending,
            )
          : {};
      return { state: "pay", submissionId, ...revision(), ...balance } as const;
    }
  }
  if (row.pending && withdraw) {
    await tx.update(guestTableOrders).set({ pending: null, reason: "withdrawn" }).where(key);
    await abandonUnusedSeat(tx, row.pending);
    return { state: "withdrawn", submissionId } as const;
  }
  if (row.pending) return { state: "waiting", submissionId, ...revision() } as const;
  const changes = row.acceptedBillId ? await checkoutChanges(tx, row.acceptedBillId) : undefined;
  if (row.sentAt || row.reason === "route.dish_not_sent" || changes)
    return {
      ...(changes && { changes }),
      state: row.sentAt ? "sent" : "paid",
      submissionId,
      ...(row.acceptedBillId ? { billId: row.acceptedBillId } : {}),
    } as const;
  if (row.reason === "withdrawn") return { state: "withdrawn", submissionId } as const;
  if (row.reason === "declined" || row.reason === "declined_reopened")
    return { state: "declined", submissionId } as const;
  return { state: "refused", submissionId, reason: row.reason } as const;
}

export function withdrawChangedOrder(deps: TableDeps, pass: string, id: string) {
  return tableAnswer(() =>
    withTransaction(deps.db, async (tx) => {
      const { row, key } = await senderOrder(tx, deps, pass, id, deps.now());
      if (!row.pending?.approved || row.acceptedBillId) return;
      await abandonUnusedSeat(tx, row.pending);
      await tx.update(guestTableOrders).set({ pending: null, reason: "withdrawn" }).where(key);
    }),
  );
}

export function tableOrderStatus(deps: TableDeps, pass: string, submissionId: string) {
  return tableAnswer(() =>
    deps.db.withReadTransaction((tx) => visitOrder(tx, deps, pass, submissionId, false)),
  );
}

export function withdrawTableOrder(
  deps: TableDeps,
  pass: string,
  submissionId: string,
  approved = false,
) {
  return tableAnswer(() =>
    withTransaction(deps.db, (tx) => visitOrder(tx, deps, pass, submissionId, true, approved)),
  );
}
