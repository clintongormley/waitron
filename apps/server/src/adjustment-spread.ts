import type { Transaction } from "@waitron/db";
import {
  spreadOverFiledGroups,
  spreadSubjects,
  type AdjustmentSplit,
  type SpreadSubject,
} from "@waitron/adjustments";
import { compareDecimal, decimal, type Decimal } from "@waitron/shared";
import type { Row } from "./adjustment-rows.js";
import type { Change } from "./adjustment-reprice.js";
import { readPortionBindings } from "./order-portions.js";
import { readLockedLines } from "./stored-order-lines.js";

const ZERO = decimal("0");

/** A row an adjustment prices, `quantity` of it, split off with the part of its dish covered when
 * `carved`. */
export interface Subject extends SpreadSubject<Row> {
  carved: boolean;
}

/** Spread `discount` over `subjects` (plan D4, D15) and keep the rows whose price moves. */
export function spread(subjects: readonly Subject[], discount: Decimal): Change[] {
  return spreadSubjects(subjects, discount).filter(
    ({ reduction }) => compareDecimal(reduction, ZERO) !== 0,
  );
}

/**
 * A whole-bill discount over the rows the bill files (plan D29): bound portions grouped as
 * {@link readLockedLines} groups them for filing, each group spread as one line at its first member's
 * line number, then the group's rows handed to its portions in ordinal order, the higher price first.
 * A group of bound portions left at two prices pushes onto `splits` the split one grouped line would
 * record (plan D33): from its first portion to its first portion at the lower price. A bill holding
 * no bound portion is spread line by line.
 */
export async function spreadOverFiledRows(
  tx: Transaction,
  orderId: string,
  subjects: readonly Subject[],
  discount: Decimal,
  splits: AdjustmentSplit[],
): Promise<Change[]> {
  const bindings = await readPortionBindings(
    tx,
    subjects.map(({ row }) => row.id),
  );
  if (bindings.size === 0) return spread(subjects, discount);
  const subjectOf = new Map(subjects.map((subject) => [subject.row.id, subject]));
  const groups = (await readLockedLines(tx, orderId)).map(({ identity }) =>
    (identity.lineIds ?? [identity.id]).map((id) => subjectOf.get(id)!),
  );
  const ordinal = (subject: Subject) => bindings.get(subject.row.id)?.ordinal ?? 0;
  return spreadOverFiledGroups(groups, discount, ordinal).flatMap(
    ({ rows: priced, shares: handed }) => {
      const lower = priced[1]?.unitGross;
      const second =
        lower === undefined
          ? undefined
          : handed.find(({ rows }) => compareDecimal(rows[0]!.unitGross, lower) === 0);
      if (second !== undefined) splits.push({ from: handed[0]!.row.id, to: second.row.id });
      return handed.filter(({ reduction }) => compareDecimal(reduction, ZERO) !== 0);
    },
  );
}
