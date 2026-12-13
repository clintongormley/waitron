import { describe, expect, it } from "vitest";
import { decimalToCents } from "@waitron/shared";
import { referenceWorkOutBillDiscounts } from "../test/bill-discounts.reference.js";
import { groupFiledRows } from "./filed-rows.js";
import {
  lineGross,
  workOutBillDiscounts,
  type BillDiscountLine,
  type BillDiscountTarget,
  type PendingBillDiscount,
  type WorkedBill,
} from "./bill-discounts.js";

const CASES = 2000;

/** Mulberry32: the same seed gives the same bills on every run. */
function generator(seed: number) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (low: number, high: number) => low + Math.floor(next() * (high - low + 1));
  const chance = (p: number) => next() < p;
  const pick = <T>(values: readonly T[]): T => values[int(0, values.length - 1)]!;
  return { int, chance, pick };
}

type Random = ReturnType<typeof generator>;

interface Draft {
  id: string;
  parentLineId: string | null;
  setMenuLineId: string | null;
  quantity: number;
  priceQuantity: number;
  unit: number;
  unitPrecision: number | null;
  portion: BillDiscountLine["portion"];
}

const GROUPS = ["croquettes", "steak", "wine", "bread"];

/** A bill: bound dish groups, some of their dishes at no price, some with the same extras at the
 * same prices on every dish, a weighed dish bound alone (a measured portion never shares its
 * group), lone dishes, extras weighed and not, set menus holding both kinds. */
function generateBill(random: Random): BillDiscountLine[] {
  const { int, chance, pick } = random;
  const drafts: Draft[] = [];
  let next = 0;
  const add = (draft: Omit<Draft, "id">) => {
    const row = { ...draft, id: `L${(next += 1)}` };
    drafts.push(row);
    return row;
  };
  const menus = Array.from({ length: int(0, 2) }, () =>
    add({
      parentLineId: null,
      setMenuLineId: null,
      quantity: 1000,
      priceQuantity: 1000,
      unit: int(900, 2500),
      unitPrecision: 0,
      portion: null,
    }),
  );
  const menu = () => (menus.length > 0 && chance(0.3) ? pick(menus).id : null);
  const extraLike = (group: string | null, above = 0): Omit<Draft, "id" | "parentLineId"> => {
    const weighedExtra = chance(0.5);
    return {
      setMenuLineId: null,
      quantity: weighedExtra ? int(50, 400) : 1000 * int(1, 2),
      priceQuantity: 1000,
      unit: above + (weighedExtra ? int(500, 2500) : int(0, 450)),
      unitPrecision: weighedExtra ? 3 : chance(0.5) ? 0 : null,
      portion: group === null ? null : { group, ordinal: int(0, 2) },
    };
  };
  const extraOn = (dish: Draft, group: string | null) =>
    add({ ...extraLike(group), parentLineId: dish.id });
  const weighed = () => ({
    quantity: int(150, 1800),
    priceQuantity: pick([1000, 100]),
    unit: int(800, 6000),
    unitPrecision: 3,
  });

  const groupNames = GROUPS.slice(0, chance(0.15) ? 0 : int(1, 3));
  for (const group of groupNames) {
    const unit = int(100, 2200);
    const sauce = chance(0.5) ? `${group}-sauce` : null;
    const extras = chance(0.6);
    const measured = chance(0.25);
    const size = measured ? 1 : chance(0.3) ? int(5, 14) : int(1, 4);
    const shared =
      sauce !== null && chance(0.5)
        ? Array.from({ length: chance(0.5) ? 1 : int(2, 3) }, (_, at) =>
            extraLike(sauce, 2500 * at),
          )
        : [];
    for (let ordinal = 0; ordinal < size; ordinal += 1) {
      const dish = add({
        parentLineId: null,
        setMenuLineId: menu(),
        ...(measured
          ? weighed()
          : {
              quantity: pick([1000, 1000, 1000, 2000, 3000]),
              priceQuantity: 1000,
              unit: chance(0.1) ? 0 : chance(0.1) ? int(100, 2200) : unit,
              unitPrecision: chance(0.5) ? 0 : null,
            }),
        portion: { group, ordinal },
      });
      if (extras && chance(0.8)) {
        if (shared.length > 0) shared.forEach((like) => add({ ...like, parentLineId: dish.id }));
        else extraOn(dish, chance(0.8) ? sauce : null);
      }
    }
  }
  for (let lone = int(groupNames.length === 0 ? 1 : 0, 4); lone > 0; lone -= 1) {
    const dish = add({
      parentLineId: null,
      setMenuLineId: menu(),
      ...(chance(0.2)
        ? weighed()
        : {
            quantity: 1000 * int(1, 3),
            priceQuantity: 1000,
            unit: int(0, 1800),
            unitPrecision: 0,
          }),
      portion: null,
    });
    for (let extra = int(0, 2); extra > 0; extra -= 1) {
      extraOn(dish, chance(0.4) && groupNames.length > 0 ? pick(groupNames) : null);
    }
  }

  const order = drafts.map((_, index) => index + 1);
  for (let index = order.length - 1; index > 0; index -= 1) {
    const other = int(0, index);
    [order[index], order[other]] = [order[other]!, order[index]!];
  }
  return drafts.map((draft, index) => ({
    ...draft,
    lineNo: order[index]!,
    lineTotal: decimalToCents(lineGross(draft, draft.quantity)),
  }));
}

/**
 * Discounts of every kind on dishes, extras, set menus and the bill. A move between bills arrives
 * as `bill_share` discounts on lines and set-menu rows; a cancelled set-menu row leaves a target
 * naming no line or a line no longer on the bill.
 */
function generateDiscounts(
  random: Random,
  lines: readonly BillDiscountLine[],
): PendingBillDiscount[] {
  const { int, chance, pick } = random;
  const menus = lines.filter(({ id }) => lines.some(({ setMenuLineId }) => setMenuLineId === id));
  const zeroDishes = lines.filter(zeroBoundDish);
  const count = int(0, chance(0.2) ? 30 : 9);
  return Array.from({ length: count }, (_, index): PendingBillDiscount => {
    const roll = int(1, 100);
    let target: BillDiscountTarget;
    if (roll <= 15) target = { kind: "bill" };
    else if (roll <= 30 && menus.length > 0) {
      const gone = int(1, 20);
      target = {
        kind: "set_menu",
        lineId: gone === 1 ? null : gone === 2 ? "cancelled" : pick(menus).id,
      };
    } else {
      const on = zeroDishes.length > 0 && chance(0.3) ? zeroDishes : lines;
      target = { kind: "line", lineId: pick(on).id };
    }
    let action = pick(["comp", "discount_percent", "discount_amount"] as const);
    if (target.kind === "bill" && action === "comp" && !chance(0.05)) action = "discount_percent";
    return {
      id: `D${index}`,
      target,
      action,
      percentBp:
        action === "discount_percent" ? pick([1000, 1250, 3333, 5000, 10000, int(1, 10000)]) : null,
      amount: action === "discount_amount" ? pick([1, int(1, 500), int(1, 4000)]) : null,
      origin: target.kind !== "bill" && chance(0.15) ? "bill_share" : "given",
      position: int(0, count),
    };
  });
}

const zeroBoundDish = (line: BillDiscountLine) =>
  line.portion !== null && line.parentLineId === null && line.unit === 0;

/** The rows the bill files that stand for two or more dishes and their extras: their extras rows,
 * and whether those dishes list their extras in different orders. */
function sharedExtrasRows(lines: readonly BillDiscountLine[]) {
  const sorted = [...lines].sort((a, b) => a.lineNo - b.lineNo);
  const extrasOf = (dish: BillDiscountLine) =>
    sorted.filter((line) => line.parentLineId === dish.id);
  const priced = (line: BillDiscountLine) => [line.unit, line.priceQuantity, line.unitPrecision];
  const extraKey = (extra: BillDiscountLine) =>
    JSON.stringify([extra.portion?.group ?? extra.id, ...priced(extra), extra.quantity]);
  const rows = groupFiledRows(
    sorted.filter(({ parentLineId }) => parentLineId === null),
    {
      extrasOf,
      dishKey: (dish) =>
        dish.portion === null ? null : JSON.stringify([dish.portion.group, ...priced(dish)]),
      extraKey,
    },
  );
  return rows
    .filter(({ dishes, extras }) => dishes.length > 1 && extras.length > 0)
    .map(({ dishes, extras }) => ({
      extras: extras.length,
      reordered: new Set(dishes.map((dish) => extrasOf(dish).map(extraKey).join())).size > 1,
    }));
}

function outcome(work: () => WorkedBill): WorkedBill | { error: string } {
  try {
    return work();
  } catch (error) {
    return { error: (error as Error).message };
  }
}

describe("workOutBillDiscounts against its copy from before the dish-group speed-up", () => {
  it(`gives identical results over ${CASES} generated bills`, () => {
    const failing: number[] = [];
    const seen = {
      bound: 0,
      wholeBillOnBound: 0,
      split: 0,
      tookNothing: 0,
      setMenuGone: 0,
      shares: 0,
      zeroBoundDishDiscounted: 0,
      extrasRowOfTwoOrMore: 0,
      twoExtrasListedInOtherOrders: 0,
      weighedBoundDishMoved: 0,
      errors: 0,
    };
    for (let seed = 1; seed <= CASES; seed += 1) {
      const random = generator(seed);
      const lines = generateBill(random);
      const discounts = generateDiscounts(random, lines);
      const now = outcome(() => workOutBillDiscounts(lines, discounts));
      const before = outcome(() => referenceWorkOutBillDiscounts(lines, discounts));
      if (JSON.stringify(now) !== JSON.stringify(before)) failing.push(seed);
      if ("error" in now) {
        seen.errors += 1;
        continue;
      }
      if (lines.some(({ portion, parentLineId }) => portion !== null && parentLineId === null)) {
        seen.bound += 1;
        if (discounts.some(({ target }) => target.kind === "bill")) seen.wholeBillOnBound += 1;
      }
      if (now.discounts.some(({ lines: moved }) => moved.some(({ rows }) => rows.length > 1))) {
        seen.split += 1;
      }
      const weighedBound = new Set(
        lines
          .filter((line) => line.portion !== null && line.parentLineId === null)
          .filter(({ unitPrecision }) => unitPrecision === 3)
          .map(({ id }) => id),
      );
      if (
        now.discounts.some(({ lines: moved }) =>
          moved.some(({ lineId }) => weighedBound.has(lineId)),
        )
      ) {
        seen.weighedBoundDishMoved += 1;
      }
      if (now.discounts.some(({ takes, holds }) => takes === 0 && holds === "yes")) {
        seen.tookNothing += 1;
      }
      if (now.discounts.some(({ holds }) => holds === "set_menu_gone")) seen.setMenuGone += 1;
      if (discounts.some(({ origin }) => origin === "bill_share")) seen.shares += 1;
      const zeros = new Set(lines.filter(zeroBoundDish).map(({ id }) => id));
      if (
        discounts.some(({ target }) => target.kind === "line" && zeros.has(target.lineId)) &&
        discounts.some(({ target }) => target.kind === "bill")
      ) {
        seen.zeroBoundDishDiscounted += 1;
      }
      const shared = sharedExtrasRows(lines);
      if (shared.length > 0) seen.extrasRowOfTwoOrMore += 1;
      if (shared.some(({ extras, reordered }) => extras > 1 && reordered)) {
        seen.twoExtrasListedInOtherOrders += 1;
      }
    }
    expect(
      failing,
      `${failing.length} of ${CASES} differ; first seeds ${failing.slice(0, 10)}`,
    ).toEqual([]);
    // The generator still reaches the shapes the speed-up could get wrong.
    for (const [shape, cases] of Object.entries(seen)) {
      expect(cases, shape).toBeGreaterThan(shape === "errors" ? 0 : CASES / 50);
    }
  });
});
