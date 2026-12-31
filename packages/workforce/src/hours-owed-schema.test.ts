import {
  CHECK_VIOLATION,
  CORE_MIGRATIONS,
  UNIQUE_VIOLATION,
  captureError,
  engineErrorMessage,
  isRefusal,
} from "@waitron/db";
import { seedNode } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import type { SQLiteTable } from "drizzle-orm/sqlite-core";
import { beforeEach, expect, it } from "vitest";
import { seedEmployment, seedPerson } from "../test/fixtures.js";
import { WORKFORCE_MIGRATIONS } from "./migrations.js";
import {
  balanceCorrections,
  beforeWaitron,
  payPeriodClosures,
  payrollAdditions,
  payrollMonths,
  timeOffChoices,
} from "./schema/index.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS, WORKFORCE_MIGRATIONS] });
let personId: string, employmentId: string;
beforeEach(async () => {
  personId = await seedPerson(suite.db);
  employmentId = await seedEmployment(suite.db, { personId });
});

/** Saves every row of `accepted`, then sees each of `refused` turned away by the check it names. */
async function saves<T extends SQLiteTable>(
  table: T,
  accepted: readonly T["$inferInsert"][],
  refused: readonly (readonly [check: string, row: T["$inferInsert"]])[],
) {
  for (const row of accepted) await suite.db.insert(table).values(row);
  for (const [check, row] of refused) {
    const error = await captureError(() => suite.db.insert(table).values(row));
    expect(isRefusal(error, CHECK_VIOLATION), JSON.stringify(row)).toBe(true);
    expect(engineErrorMessage(error), JSON.stringify(row)).toContain(check);
  }
  expect(await suite.db.select().from(table)).toHaveLength(accepted.length);
}

it("keeps every save of what was owed before Waitron, with a date only for time owed", async () => {
  await saves(
    beforeWaitron,
    [
      { employmentId },
      { employmentId },
      { employmentId, countFrom: "2026-11-15", workedMinutes: 0, holidayDays: 0, owedMinutes: 0 },
      { employmentId, owedMinutes: 1, owedBy: "2027-03-31", createdByPersonId: personId },
    ],
    [
      ["before_waitron_worked_ck", { employmentId, workedMinutes: -1 }],
      ["before_waitron_worked_ck", { employmentId, workedMinutes: 0.5 }],
      ["before_waitron_holidays_ck", { employmentId, holidayDays: -1 }],
      ["before_waitron_owed_ck", { employmentId, owedMinutes: -1 }],
      ["before_waitron_owed_by_ck", { employmentId, owedMinutes: 1 }],
      ["before_waitron_owed_by_ck", { employmentId, owedMinutes: 0, owedBy: "2027-03-31" }],
      ["before_waitron_owed_by_ck", { employmentId, owedBy: "2027-03-31" }],
    ],
  );
});

it("keeps every addition to payroll, in minutes for hours and in days of a year for holidays", async () => {
  const hours = { employmentId, month: "2026-12-01", kind: "hours", minutes: 1 } as const;
  const holidays = {
    employmentId,
    month: "2026-12-01",
    kind: "holidays",
    days: 1,
    holidayYear: 2026,
  } as const;
  const removed = { removedAt: "2026-12-31T10:00:00.000Z", removedByPersonId: personId };
  await saves(
    payrollAdditions,
    [hours, hours, { ...hours, answersQuestion: true, ...removed }, holidays, holidays],
    [
      ["payroll_additions_month_ck", { ...hours, month: "2026-12-02" }],
      ["payroll_additions_month_ck", { ...hours, month: "2026-13-01" }],
      ["payroll_additions_kind_ck", { ...hours, kind: "tips" as never }],
      ["payroll_additions_amount_ck", { ...hours, minutes: 0 }],
      ["payroll_additions_amount_ck", { ...hours, minutes: 1.5 }],
      ["payroll_additions_amount_ck", { ...hours, days: 1 }],
      ["payroll_additions_amount_ck", { ...hours, holidayYear: 2026 }],
      ["payroll_additions_amount_ck", { ...holidays, days: 0 }],
      ["payroll_additions_amount_ck", { ...holidays, days: 1.5 }],
      ["payroll_additions_amount_ck", { ...holidays, minutes: 1 }],
      ["payroll_additions_amount_ck", { ...holidays, holidayYear: 2026.5 }],
      ["payroll_additions_answer_ck", { ...holidays, answersQuestion: true }],
      ["payroll_additions_removed_ck", { ...hours, ...removed, removedByPersonId: null }],
      ["payroll_additions_removed_ck", { ...hours, ...removed, removedAt: null }],
    ],
  );
});

it("keeps every correction, a balance below 0 only for holidays and a date only for more time off", async () => {
  const correction = { employmentId, fromAmount: 60, toAmount: 90, reason: "Agreed" };
  const timeOff = { ...correction, side: "time_off" } as const;
  const makeUp = { ...correction, side: "make_up" } as const;
  const holidays = { ...correction, side: "holidays", holidayYear: 2026 } as const;
  const takeBy = "2027-03-31";
  await saves(
    balanceCorrections,
    [
      timeOff,
      timeOff,
      { ...timeOff, takeBy },
      { ...timeOff, toAmount: 60 },
      { ...makeUp, toAmount: 0 },
      { ...holidays, fromAmount: -1, toAmount: -2 },
    ],
    [
      ["balance_corrections_side_ck", { ...timeOff, side: "tips" as never }],
      ["balance_corrections_amounts_ck", { ...timeOff, fromAmount: -1 }],
      ["balance_corrections_amounts_ck", { ...makeUp, toAmount: -1 }],
      ["balance_corrections_amounts_ck", { ...timeOff, fromAmount: 0.5 }],
      ["balance_corrections_amounts_ck", { ...holidays, toAmount: 0.5 }],
      ["balance_corrections_year_ck", { ...holidays, holidayYear: 2026.5 }],
      ["balance_corrections_year_ck", { ...makeUp, holidayYear: 2026 }],
      ["balance_corrections_take_by_ck", { ...timeOff, toAmount: 60, takeBy }],
      ["balance_corrections_take_by_ck", { ...makeUp, takeBy }],
      ["balance_corrections_reason_ck", { ...timeOff, reason: "  " }],
    ],
  );
});

it("keeps one choice of time off for each month of a contract", async () => {
  const choice = { employmentId, month: "2026-11-01" };
  await saves(
    timeOffChoices,
    [choice, { ...choice, month: "2026-12-01" }],
    [["time_off_choices_month_ck", { ...choice, month: "2027-01-31" }]],
  );
  const again = await captureError(() => suite.db.insert(timeOffChoices).values(choice));
  expect(isRefusal(again, UNIQUE_VIOLATION)).toBe(true);
});

it("keeps what one closing gave payroll for each month of a contract, below 0 too", async () => {
  const [closure] = await suite.db
    .insert(payPeriodClosures)
    .values({
      nodeId: await seedNode(suite.db),
      periodStart: "2026-11-01",
      periodEnd: "2026-12-01",
      clock: { timeZone: "Europe/Madrid", dayCutover: "05:00", cutoverChanges: [] },
      scheduledCloseAt: "2026-12-04T05:00:00.000Z",
      closedAt: "2026-12-04T05:00:00.000Z",
      snapshot: {} as never,
      sequenceNo: 1,
      closureHash: "A".repeat(64),
    })
    .returning();
  const given = {
    employmentId,
    month: "2026-11-01",
    closureId: closure!.id,
    allowanceByDate: {},
    extraPartTimeMinutes: 0,
    extraFullTimeMinutes: 210,
    changesPartTimeMinutes: -1,
    changesFullTimeMinutes: -30,
  };
  const january = { ...given, month: "2027-01-01" };
  await saves(
    payrollMonths,
    [given, { ...given, month: "2026-12-01" }],
    [
      ["payroll_months_month_ck", { ...january, month: "2027-01-02" }],
      ["payroll_months_minutes_ck", { ...january, extraPartTimeMinutes: 0.5 }],
      ["payroll_months_minutes_ck", { ...january, extraFullTimeMinutes: 0.5 }],
      ["payroll_months_minutes_ck", { ...january, changesPartTimeMinutes: 0.5 }],
      ["payroll_months_minutes_ck", { ...january, changesFullTimeMinutes: 0.5 }],
    ],
  );
  const again = await captureError(() => suite.db.insert(payrollMonths).values(given));
  expect(isRefusal(again, UNIQUE_VIOLATION)).toBe(true);
});
