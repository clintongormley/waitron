import { randomUUID } from "node:crypto";
import { asc, eq, sql } from "drizzle-orm";
import type { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { seededRandom, type SeededRandom } from "@waitron/adjustments/testing/random.js";
import {
  activityLog,
  parties,
  saleLines,
  sales,
  withTransaction,
  workingOrders,
  type Database,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { AppError, decimal } from "@waitron/shared";
import { readRows, standInRow } from "./adjustment-rows.js";
import { readBillEditState } from "./bill-editing.js";
import { readBillDiscounts } from "./bill-discounts-read.js";
import { storedOrderTotal } from "./stored-order-lines.js";
import {
  billWith,
  PINS,
  provisionAdjustmentVenue,
  type AdjustmentVenue,
  type RoundLine,
} from "./testing/adjustment-venue.js";
import { discountRowsHeldOn, writtenAdjustments } from "./testing/bill-discounts.js";
import { observedPaymentBody } from "./testing/bill-payment-fixture.js";
import { send } from "./testing/bill-venue.js";
import { COMP_BILL_REASON, reasonIdOf } from "./testing/cancel-line.js";
import { discountItemsRequest, previewOf } from "./testing/discount-items.js";
import { inTx, seatWithNoAllergies } from "./testing/party-venue.js";
import {
  sendSpecDishes,
  setupSetMenuSpecVenue,
  type SpecDish,
  type SpecDishLine,
  type SpecSetMenu,
  type SpecVenue,
} from "./testing/set-menu-spec-fixture.js";
import { specTillApp } from "./testing/spec-till-app.js";
import type { TradingContext } from "./trading-context.js";
import { readOrderRevision } from "./working-order-context.js";
import "./errors.js";

// Several dishes discounted in one request against the same dishes given one at a time through the
// one-dish route, in line order, a row given portion by portion once it no longer makes one row.

interface Kit {
  db: Database;
  app: Hono;
  cookie: string;
  /** The routes' own settings, read on every request. */
  cfg?: TradingContext;
}
type Bill = { partyId: string; billId: string };
type Terms = Record<string, unknown>;
/** A dish as the request names it: a line, or the portion lines of one till row. */
type Named = string | string[];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
/** Ids every bill shares (people and reasons) are kept; the bill's own read as their line number
 * or role, and any other id or time as a placeholder. */
const VENUE_IDS = new Set<string>();
/** Fields two otherwise alike bills always differ in. */
const UNCOMPARED = new Set(["recordEvidence", "orderNumber", "qr", "invoiceNumber", "orderLabel"]);
const CASES_A = 24;
const CASES_B = 30;

function normalised(value: unknown, own: ReadonlyMap<string, string>): unknown {
  if (value instanceof Date) return "time";
  if (typeof value === "string") {
    if (own.has(value)) return own.get(value);
    if (VENUE_IDS.has(value)) return value;
    if (UUID.test(value)) return "id";
    if (INSTANT.test(value)) return "time";
    return value;
  }
  if (Array.isArray(value)) return value.map((one) => normalised(one, own));
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => !UNCOMPARED.has(key))
        .map(([key, one]) => [key, normalised(one, own)]),
    );
  }
  return value;
}

const sorted = (values: unknown[], own: ReadonlyMap<string, string>) =>
  values.map((one) => JSON.stringify(normalised(one, own))).sort((a, b) => a.localeCompare(b));

/** The bill as the request left it, its own ids read by line number; `known` holds the line
 * numbers of lines the request may have removed. Activity is what came after `earlier`. */
async function state(kit: Kit, bill: Bill, known: Map<string, number>, earlier: Set<string>) {
  return withTransaction(kit.db, async (tx) => {
    const lines = await readRows(tx, bill.billId);
    const numbers = new Map([...known, ...lines.map(({ id, lineNo }) => [id, lineNo] as const)]);
    const own = new Map<string, string>([
      [bill.billId, "bill"],
      [bill.partyId, "party"],
      ...[...numbers].map(([id, no]) => [id, `L${no}`] as [string, string]),
    ]);
    const worked = (await readBillDiscounts(tx, [bill.billId])).get(bill.billId);
    const takes = new Map(worked?.discounts.map((one) => [one.id, [one.takes, one.holds]]) ?? []);
    const held = await discountRowsHeldOn(tx, bill.billId);
    // Discounts given together read as the first line they stand on, a whole bill's as line 0.
    const groups = new Map<string, number>();
    for (const { givenTogether, lineId, setMenuLineId } of held) {
      const at = numbers.get(lineId ?? setMenuLineId ?? "") ?? 0;
      groups.set(givenTogether, Math.min(at, groups.get(givenTogether) ?? at));
    }
    for (const [group, at] of groups) own.set(group, `given with L${at}`);
    const filed = await tx
      .select()
      .from(sales)
      .leftJoin(saleLines, eq(saleLines.saleId, sales.id))
      .where(eq(sales.workingOrderId, bill.billId))
      .orderBy(asc(saleLines.lineNo));
    const [order] = await tx.select().from(workingOrders).where(eq(workingOrders.id, bill.billId));
    const [party] = await tx.select().from(parties).where(eq(parties.id, bill.partyId));
    return normalised(
      {
        revisions: [order!.revision, party!.revision],
        total: await storedOrderTotal(tx, bill.billId),
        lines,
        held: sorted(
          held.map((row) => ({ ...row, worked: takes.get(row.id) ?? null })),
          own,
        ),
        activity: (await activityOf(kit, bill.billId))
          .filter(({ id }) => !earlier.has(id))
          .map(({ kind, data }) => ({ kind, data })),
        adjustments: await writtenAdjustments(tx, bill.billId),
        filed,
      },
      own,
    );
  });
}

const activityOf = (kit: Kit, billId: string) =>
  kit.db
    .select()
    .from(activityLog)
    .where(eq(activityLog.subjectId, billId))
    .orderBy(sql`${activityLog}.rowid`);

/** The one-dish route's body giving `named` on `bill` the request's terms. */
async function oneDishBody(kit: Kit, bill: Bill, named: Named | null, terms: Terms) {
  const lineIds = Array.isArray(named) ? named : undefined;
  return withTransaction(kit.db, async (tx) => ({
    submissionId: randomUUID(),
    expectedRevision: await readOrderRevision(tx, bill.billId),
    expectedEdit: await readBillEditState(tx, bill.billId),
    lineId: lineIds?.[0] ?? named,
    ...(lineIds === undefined ? {} : { lineIds }),
    note: null,
    ...terms,
  }));
}

async function giveOne(kit: Kit, bill: Bill, named: Named | null, terms: Terms) {
  const path = `/api/working-orders/${bill.billId}/adjustments`;
  return send(kit.app, kit.cookie, "POST", path, await oneDishBody(kit, bill, named, terms));
}

/** Whether `ids` still make one till row, by the rule the request applies between dishes. */
async function oneRow(kit: Kit, billId: string, ids: string[]) {
  return withTransaction(kit.db, async (tx) => {
    try {
      await standInRow(
        tx,
        billId,
        { lineId: ids[0]!, lineIds: ids, action: "comp" },
        await readRows(tx, billId),
      );
      return true;
    } catch (error) {
      if (error instanceof AppError && error.code === "management.request_invalid") return false;
      throw error;
    }
  });
}

/** What giving `dishes` one at a time does: each previewed, then given, in line order. */
async function oneAtATime(kit: Kit, bill: Bill, dishes: Named[], terms: Terms) {
  let needsApproval: unknown = null;
  let before: string | undefined;
  let after: string | undefined;
  let last: Awaited<ReturnType<typeof send>> | undefined;
  let brokenUp = 0;
  for (const named of dishes) {
    const given =
      typeof named === "string" || (await oneRow(kit, bill.billId, named)) ? [named] : named;
    if (given === named) brokenUp += 1;
    for (const one of given) {
      const { approver: _approver, ...asked } = terms;
      void _approver;
      const preview = await send(
        kit.app,
        kit.cookie,
        "POST",
        `/api/working-orders/${bill.billId}/adjustments/preview`,
        await oneDishBody(kit, bill, one, asked),
      );
      if (preview.status !== 200) return { refused: preview };
      const shown = preview.json as { needsApproval: unknown; billTotal: Record<string, string> };
      needsApproval ??= shown.needsApproval;
      before ??= shown.billTotal.before;
      after = shown.billTotal.after;
      last = await giveOne(kit, bill, one, terms);
      if (last.status !== 200) return { refused: last };
    }
  }
  const reduction = (Number(before) - Number(after)).toFixed(2);
  const { invoice } = last!.json as { invoice?: unknown };
  return {
    preview: { reduction, billTotal: { before, after }, needsApproval },
    invoice,
    brokenUp,
  };
}

/** Several at once: the preview, then the save. */
async function severalAtOnce(kit: Kit, bill: Bill, dishes: Named[], terms: Terms) {
  const request = await discountItemsRequest(kit.db, bill.billId, dishes, terms);
  const preview = previewOf(request);
  const shown = await send(kit.app, kit.cookie, "POST", preview.path, preview.body);
  const saved = await send(kit.app, kit.cookie, "POST", request.path, request.body);
  if (shown.status !== 200) {
    expect(saved, "the save, as its preview").toEqual(shown);
    return { refused: shown };
  }
  if (saved.status !== 200) return { refused: saved };
  const { reduction, ...rest } = shown.json as { reduction: string; needsApproval: unknown };
  const { invoice } = saved.json as { invoice?: unknown };
  return { preview: { reduction: Number(reduction).toFixed(2), ...rest }, invoice };
}

type Row = Awaited<ReturnType<typeof readRows>>[number];
const heldFirst = (at: number | null, terms: Terms): [number | null, Terms] => [at, terms];

interface Case {
  /** Makes one bill; called twice, for identical bills. */
  build: () => Promise<Bill>;
  /** Discounts held before the request, through the one-dish route: on a line by number, or on
   * the whole bill. */
  first: (rows: Row[]) => [number | null, Terms][];
  /** The dishes the request names, of the bill's rows once `first` is held. */
  pick: (billId: string, rows: Row[], held: Set<number>) => Promise<Named[]>;
  terms: Terms;
  /** Sets a simplified-invoice limit of 1.00 once the earlier discounts are held. */
  overLimit?: boolean;
  /** Money taken before the request, against the total its preview leaves (`after`): an advance
   * on its own receipt above it, equal to it, or half of it, or one of up to 10.00 and a plain
   * payment for the rest of it. */
  paid?: "above" | "equal" | "half" | "rest";
}

/** Takes `amount` in cash on the bill, as an advance on its own receipt or a plain payment. */
async function pay(kit: Kit, billId: string, amount: number, ownReceipt: boolean) {
  const path = `/api/working-orders/${billId}/payments`;
  const money = amount.toFixed(2);
  const body = await observedPaymentBody(kit.db, path, {
    submissionId: randomUUID(),
    kind: "contribution",
    ...{ amount: money, method: "cash", tendered: money, applied: money, tip: "0.00" },
    ...(ownReceipt ? { ownReceipt } : {}),
  });
  const paid = await send(kit.app, kit.cookie, "POST", path, body);
  expect(paid.status, JSON.stringify(paid.json)).toBe(200);
}

/** Takes `spec.paid` on both bills, by the total the request's preview leaves on `together`. */
async function payBoth(kit: Kit, spec: Case, bills: [Bill, Bill], named: Named[]) {
  const { path, body } = previewOf(
    await discountItemsRequest(kit.db, bills[0].billId, named, spec.terms),
  );
  const shown = await send(kit.app, kit.cookie, "POST", path, body);
  if (shown.status !== 200) return;
  const total = (shown.json as { billTotal: Record<string, string> }).billTotal;
  const [was, after] = [Number(total.before), Number(total.after)];
  const advance = {
    above: Math.round((was + after) * 50) / 100,
    equal: after,
    half: Math.round(after * 50) / 100,
    rest: Math.min(10, Math.round(after * 50) / 100),
  }[spec.paid!];
  for (const bill of bills) {
    if (advance > 0) await pay(kit, bill.billId, advance, true);
    if (spec.paid === "rest" && after > advance)
      await pay(kit, bill.billId, after - advance, false);
  }
}

const rowsOf = (kit: Kit, billId: string) => withTransaction(kit.db, (tx) => readRows(tx, billId));

/** Runs `spec` both ways on two identical bills. */
async function bothWays(kit: Kit, spec: Case) {
  const together = await spec.build();
  const apart = await spec.build();
  const firsts = spec.first(await rowsOf(kit, together.billId));
  for (const bill of [together, apart]) {
    const idOf = new Map((await rowsOf(kit, bill.billId)).map(({ lineNo, id }) => [lineNo, id]));
    for (const [at, terms] of firsts) {
      const held = await giveOne(kit, bill, at === null ? null : idOf.get(at)!, terms);
      expect(held.status, JSON.stringify(held.json)).toBe(200);
    }
  }
  const before = await rowsOf(kit, together.billId);
  const menuDiscounts = async () =>
    (await withTransaction(kit.db, (tx) => discountRowsHeldOn(tx, together.billId))).filter(
      ({ setMenuLineId }) => setMenuLineId !== null,
    );
  const onMenus = await menuDiscounts();
  const held = new Set(firsts.flatMap(([at]) => (at === null ? [] : [at])));
  const lineNoOf = new Map(before.map(({ id, lineNo }) => [id, lineNo]));
  const first = (one: Named) => (typeof one === "string" ? one : one[0]!);
  // In line order, each row by its first portion, as the request walks them.
  const named = (await spec.pick(together.billId, before, held))
    .map((one) =>
      typeof one === "string" ? one : one.sort((a, b) => lineNoOf.get(a)! - lineNoOf.get(b)!),
    )
    .sort((a, b) => lineNoOf.get(first(a))! - lineNoOf.get(first(b))!);
  const apartRows = await rowsOf(kit, apart.billId);
  const apartId = new Map(apartRows.map(({ id, lineNo }) => [lineNo, id]));
  const mirror = (id: string) => apartId.get(lineNoOf.get(id)!)!;
  const mirrored = named.map((one) => (typeof one === "string" ? mirror(one) : one.map(mirror)));
  if (spec.paid !== undefined) await payBoth(kit, spec, [together, apart], named);
  // Restored by `runAll`.
  if (spec.overLimit) kit.cfg!.simplifiedInvoiceLimit = decimal("1.00");
  const earlier = async (bill: Bill) =>
    new Set((await activityOf(kit, bill.billId)).map(({ id }) => id));
  const [earlierTogether, earlierApart] = [await earlier(together), await earlier(apart)];
  const results = {
    together: await severalAtOnce(kit, together, named, spec.terms),
    apart: await oneAtATime(kit, apart, mirrored, spec.terms),
  };
  const states = {
    together: await state(kit, together, lineNoOf, earlierTogether),
    apart: await state(
      kit,
      apart,
      new Map(apartRows.map(({ id, lineNo }) => [id, lineNo])),
      earlierApart,
    ),
  };
  const stillOnMenus = new Set((await menuDiscounts()).map(({ id }) => id));
  return {
    results,
    states,
    named,
    before,
    /** Set-menu discounts held before the request, and those of them no longer on their set menu. */
    menuDiscounts: {
      held: onMenus.length,
      left: onMenus.filter(({ id }) => !stillOnMenus.has(id)).length,
    },
  };
}

/** A random choice among `rows`' dishes, those holding a discount left out, up to 30 portions:
 * portions of one product sometimes named as one till row, where they make one. */
async function choose(
  kit: Kit,
  billId: string,
  random: SeededRandom,
  rows: Row[],
  options: { all: boolean; held: Set<number>; only?: string; acrossMenus?: boolean },
): Promise<Named[]> {
  const dishes = rows.filter(
    ({ parentLineId, setMenuRole, lineNo, productId }) =>
      parentLineId === null &&
      setMenuRole !== "set_menu" &&
      !options.held.has(lineNo) &&
      (options.only === undefined || productId === options.only),
  );
  const all = options.all || options.only !== undefined;
  const chosen = all ? dishes : dishes.filter(() => random.chance(0.55));
  if (chosen.length === 0) chosen.push(random.pick(dishes));
  const byProduct = new Map<string, Row[]>();
  for (const dish of chosen) {
    const key = options.acrossMenus
      ? `${dish.productId}`
      : `${dish.productId} ${dish.setMenuLineId}`;
    byProduct.set(key, [...(byProduct.get(key) ?? []), dish]);
  }
  const named: Named[] = [];
  let portions = 0;
  for (const same of byProduct.values()) {
    const ids = same.map(({ id }) => id);
    const asRow = options.only !== undefined || random.chance(0.6);
    if (ids.length > 1 && asRow && (await oneRow(kit, billId, ids))) {
      if (options.all || portions + ids.length <= 30) named.push(ids);
      portions += ids.length;
      continue;
    }
    for (const id of ids) if (options.all || ++portions <= 30) named.push(id);
  }
  return named;
}

type Outcome = Awaited<ReturnType<typeof bothWays>>;

/** The shapes one case met, for the `seen` floors: a refused case's refusal alone, since its
 * bills were not compared; else `given`, the case's own, and those its outcome shows. */
function shapesOf(outcome: Outcome, terms: Terms, given: string[]): string[] {
  const { named, before, results, menuDiscounts } = outcome;
  if ("refused" in results.together) {
    const code = results.together.refused?.json.code;
    const over = code === "sale.total_exceeds_simplified_limit";
    const below = code === "bill.below_advances";
    return ["refused", ...(over ? ["refused over the limit"] : []), ...(below ? [code] : [])];
  }
  const of = (rows: Row[], id: string) => rows.find((row) => row.id === id);
  const rows = named.filter((one): one is string[] => typeof one !== "string");
  const dishes = named.filter((one): one is string => typeof one === "string");
  const met = [...given, terms.action === "comp" ? "Free" : "percentage"];
  if (dishes.length > 1) met.push("separate dishes");
  if (rows.length > 0) met.push("a row named as one");
  if ("brokenUp" in results.apart && (results.apart.brokenUp ?? 0) > 0)
    met.push("a row broken up mid-request");
  if (rows.some((ids) => ids.some((id) => of(before, id)?.setMenuLineId != null)))
    met.push("a row of portions in a set menu");
  if (dishes.some((id) => of(before, id)?.setMenuLineId != null)) met.push("a dish in a set menu");
  if (menuDiscounts.held > 0) met.push("a held set-menu discount");
  // Not named by the request: it names dishes only.
  if (menuDiscounts.left > 0) met.push("a set menu's held discount dropped from its set menu");
  if (results.together.preview.needsApproval != null) met.push("an approval needed");
  const { invoice } = results.together;
  const zero = (invoice as { total?: string } | undefined)?.total === "0.00";
  if (invoice !== undefined) met.push(zero ? "the 0.00 invoice" : "an invoice above 0.00");
  return met;
}

function compare({ results, states }: Outcome, seed: number) {
  const label = `seed ${seed}`;
  if ("refused" in results.together || "refused" in results.apart) {
    const refusal = (one: { refused?: unknown }) => normalised(one.refused ?? "given", new Map());
    expect(refusal(results.apart), label).toEqual(refusal(results.together));
    return;
  }
  expect(results.together.preview, label).toEqual(results.apart.preview);
  expect(normalised(results.together.invoice, new Map()), label).toEqual(
    normalised(results.apart.invoice, new Map()),
  );
  expect(states.together, label).toEqual(states.apart);
}

/** Runs `cases` generated bills, comparing each, and answers how often each shape was met. */
async function runAll(
  kit: Kit,
  cases: number,
  generate: (
    random: SeededRandom,
    seed: number,
  ) => {
    spec: Case;
    shapes: string[];
  },
) {
  const seen: Record<string, number> = {};
  for (let seed = 1; seed <= cases; seed += 1) {
    const { spec, shapes } = generate(seededRandom(seed), seed);
    const outcome = await bothWays(kit, spec).finally(() => {
      if (kit.cfg !== undefined) kit.cfg.simplifiedInvoiceLimit = null;
    });
    compare(outcome, seed);
    for (const shape of shapesOf(outcome, spec.terms, shapes)) seen[shape] = (seen[shape] ?? 0) + 1;
  }
  console.log(`seen over ${cases} bills: ${JSON.stringify(seen)}`);
  return seen;
}

describe("several dishes at once against one at a time, on the adjustment venue", () => {
  let venue: AdjustmentVenue;
  useVenueDb({
    resetPerTest: false,
    migrations: migrationOptionsFor(manifestSets(), null),
    timeoutMs: 120_000,
    setup: async (db) => {
      venue = await provisionAdjustmentVenue(db);
      const people = [venue.staffId, venue.managerId, venue.supervisorId];
      for (const id of [...people, ...Object.values(venue.reasonId)]) VENUE_IDS.add(id);
    },
  });

  const DISHES = ["Soup", "Pizza", "Salad", "Fish", "Croquettes", "Bread"];

  function generate(random: SeededRandom, seed: number) {
    const { int, chance, pick } = random;
    const lines: RoundLine[] = Array.from({ length: int(1, 12) }, () => {
      const name = pick(DISHES);
      return name === "Pizza" && chance(0.5) ? { name, olives: int(1, 2) } : { name };
    });
    for (let n = int(0, 2); n > 0; n -= 1) {
      const name = pick(["Soup", "Pizza", "Croquettes"]);
      lines.splice(int(0, lines.length), 0, { name, quantity: String(int(2, 8)) });
    }
    const house = venue.reasonId.house;
    const all = seed % 5 === 0;
    const wholeBill: Terms | null = chance(0.5)
      ? null
      : chance(0.5)
        ? { action: "discount_percent", percentBp: pick([1000, 1500]), reasonId: house }
        : { action: "discount_amount", amount: "5.00", reasonId: house };
    const onDish = !all && chance(0.3);
    const limited = chance(0.35);
    const terms: Terms = {
      ...(all || chance(0.5)
        ? { action: "comp" }
        : { action: "discount_percent", percentBp: pick([1000, 2500, 3333, 5000]) }),
      reasonId: limited ? venue.reasonId.complaint : house,
      ...(limited ? { approver: { personId: venue.managerId, pin: PINS.manager } } : {}),
    };
    // None where every dish is given Free, which leaves 0.00.
    const paid = ([undefined, "above", "equal", "half", "rest"] as const)[seed % 5];
    const shapes = [
      ...(paid === undefined ? [] : [`paid ${paid}`]),
      ...(lines.some(({ olives }) => olives !== undefined) ? ["Pizza with extras"] : []),
      ...(lines.some(({ quantity }) => quantity !== undefined)
        ? ["a line of several portions"]
        : []),
      ...(wholeBill === null ? [] : [`a held whole-bill ${wholeBill.action}`]),
      ...(onDish ? ["a held dish discount_amount"] : []),
      ...(limited ? ["a reason with a limit, the manager's PIN"] : []),
    ];
    const spec: Case = {
      build: () => billWith(venue, lines),
      first: (rows) => {
        const dishes = rows.filter(({ parentLineId }) => parentLineId === null);
        const onLine: Terms = { action: "discount_amount", amount: "2.00", reasonId: house };
        return [
          ...(wholeBill === null ? [] : [heldFirst(null, wholeBill)]),
          ...(onDish ? [heldFirst(pick(dishes).lineNo, onLine)] : []),
        ];
      },
      pick: (billId, rows, held) => choose(kit(), billId, random, rows, { all, held }),
      terms,
      // A bill paid off issues above a 1.00 limit, which refuses.
      overLimit: seed % 2 === 0 && paid !== "equal" && paid !== "rest",
      ...(paid === undefined ? {} : { paid }),
    };
    return { spec, shapes };
  }

  const kit = (): Kit => ({ ...venue, cookie: venue.cookie.staff });

  it(
    "leaves every generated bill as giving its dishes one at a time does",
    { timeout: 600_000 },
    async () => {
      const seen = await runAll(kit(), CASES_A, generate);
      for (const shape of [
        "Free",
        "percentage",
        "separate dishes",
        "a row named as one",
        "the 0.00 invoice",
        "Pizza with extras",
        "a line of several portions",
        "a held whole-bill discount_percent",
        "a held whole-bill discount_amount",
        "a held dish discount_amount",
        "a reason with a limit, the manager's PIN",
        "an approval needed",
        "bill.below_advances",
        "paid equal",
        "paid half",
        "paid rest",
        "an invoice above 0.00",
      ])
        expect(seen[shape] ?? 0, shape).toBeGreaterThanOrEqual(2);
    },
  );
});

describe("several dishes at once against one at a time, on bills with set menus", () => {
  let spec: SpecVenue;
  let app: Hono;
  let cookie: string;
  let reasonId: string;
  useVenueDb({
    resetPerTest: false,
    migrations: migrationOptionsFor(manifestSets(), null),
    timeoutMs: 120_000,
    setup: async (db) => {
      spec = await setupSetMenuSpecVenue(db);
      const { venue } = spec;
      reasonId = await inTx(venue, (tx) => reasonIdOf(tx, COMP_BILL_REASON));
      const owner = await specTillApp(spec);
      ({ app, cookie } = owner);
      VENUE_IDS.add(owner.personId);
      VENUE_IDS.add(reasonId);
    },
  });

  function generate(random: SeededRandom, seed: number) {
    const { int, chance, pick } = random;
    const { daily, special } = spec;
    const some = (dish: SpecDish, count: number, from: SpecSetMenu[]): SpecDishLine[] =>
      Array.from({ length: count }, () => ({ dish, from: pick(from) }));
    const dishes = [
      ...some("Soup", int(2, 6), [daily, daily, special]),
      ...some("Hake", int(0, 3), [daily, special]),
      ...some("Sea bass", int(0, 1), [special]),
      ...some("Sirloin", int(0, 1), [daily, special]),
    ];
    for (let at = dishes.length - 1; at > 0; at -= 1) {
      const other = int(0, at);
      [dishes[at], dishes[other]] = [dishes[other]!, dishes[at]!];
    }
    const all = seed % 5 === 0;
    // Every Soup Free: a set menu's Soup released can break up the row of those outside one.
    const soups = seed % 4 === 2;
    const onMenu = chance(0.5);
    const wholeBill = chance(0.2);
    const terms: Terms = {
      ...(all || soups || chance(0.5)
        ? { action: "comp" }
        : { action: "discount_percent", percentBp: pick([1000, 2500, 5000]) }),
      reasonId,
    };
    const caseSpec: Case = {
      build: async () => {
        const bill = await seatWithNoAllergies(spec.venue, await spec.venue.table(randomUUID()));
        await sendSpecDishes(spec, bill, dishes, "fire");
        return { partyId: bill.partyId, billId: bill.tabId };
      },
      first: (rows) => {
        const menus = rows.filter(({ setMenuRole }) => setMenuRole === "set_menu");
        const percent = (percentBp: number): Terms => ({
          action: "discount_percent",
          percentBp,
          reasonId,
        });
        return [
          ...(onMenu && menus.length > 0 ? [heldFirst(pick(menus).lineNo, percent(5000))] : []),
          ...(wholeBill ? [heldFirst(null, percent(1000))] : []),
        ];
      },
      pick: (billId, rows, held) =>
        choose({ db: spec.venue.db, app, cookie }, billId, random, rows, {
          all,
          held,
          ...(soups ? { only: spec.productIds.Soup } : { acrossMenus: chance(0.5) }),
        }),
      terms,
      overLimit: seed % 2 === 0,
    };
    return { spec: caseSpec, shapes: [] };
  }

  it(
    "leaves every generated bill as giving its dishes one at a time does",
    { timeout: 600_000 },
    async () => {
      const kit = { db: spec.venue.db, app, cookie, cfg: spec.venue.cfg };
      const seen = await runAll(kit, CASES_B, generate);
      for (const shape of [
        "a dish in a set menu",
        "a row named as one",
        "a row broken up mid-request",
        "a held set-menu discount",
        "a set menu's held discount dropped from its set menu",
        "a row of portions in a set menu",
        "the 0.00 invoice",
        "refused over the limit",
      ])
        expect(seen[shape] ?? 0, shape).toBeGreaterThanOrEqual(2);
    },
  );
});
