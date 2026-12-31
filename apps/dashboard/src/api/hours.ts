import type { DashboardRequest, LiveData, ResourceQuery } from "@waitron/dashboard-kit";
import { ATTENDANCE_QUERY_DEPENDENCIES } from "@waitron/dashboard-modules";
import type {
  AttendanceInbox,
  HoursSelection,
  HoursTotals,
  PersonHoursTotals,
  ManagerHours,
  PersonHours,
} from "@waitron/dashboard-modules";
import type { AbsenceKind } from "./staff-api.js";

type LeaveDates = { startsOn: string; endsOn: string };

type ApprovedLeave = LeaveDates & {
  personId: string;
  displayName: string;
  kind: AbsenceKind;
  preview?: {
    year: number;
    from: string;
    through: string;
    days: number;
    before: number | null;
    after: number | null;
  }[];
};

function leavePath(absenceId: string) {
  return `/management-api/absences/${encodeURIComponent(absenceId)}/change`;
}

export type MonthCloseSettings = { graceDays: number; holidayCoverageComplete: boolean };

export type PayrollAddition = {
  id: string;
  employmentId: string;
  month: string;
  workedMinutes: number;
  holidayDays: number;
  answersQuestion: boolean;
  seen: { totalMinutes: number; holidaysLeft: number };
};

export type BalanceEdit = Pick<PayrollAddition, "employmentId" | "seen"> & {
  reason: string;
  corrections: readonly {
    id: string;
    side: "holidays" | "time_off" | "make_up";
    from: number | null;
    to: number;
    holidayYear?: number;
    takeBy?: string;
  }[];
};

export class HoursApi {
  constructor(
    private readonly request: DashboardRequest,
    readonly liveData?: LiveData,
  ) {}
  ownInbox(): Promise<AttendanceInbox> {
    return this.request("/management-api/me/attendance/inbox", "GET", undefined, { passive: true });
  }
  #path(selection: HoursSelection): string {
    return new URLSearchParams({
      kind: selection.kind,
      ...(selection.date === undefined ? {} : { date: selection.date }),
    }).toString();
  }
  own(selection: HoursSelection): Promise<PersonHours> {
    return this.request(
      `/management-api/me/attendance/hours?${this.#path(selection)}`,
      "GET",
      undefined,
      { passive: true },
    );
  }
  manager(selection: HoursSelection): Promise<ManagerHours> {
    return this.request(
      `/management-api/attendance/hours?${this.#path(selection)}`,
      "GET",
      undefined,
      { passive: true },
    );
  }
  monthCloseQuery(): ResourceQuery<MonthCloseSettings | null> {
    return this.#query("hours", ["month-close"], () =>
      this.request<MonthCloseSettings | null>(
        "/management-api/attendance/month-close",
        "GET",
        undefined,
        { passive: true },
      ),
    );
  }
  async saveCloseGraceDays(graceDays: number): Promise<void> {
    await this.request("/management-api/attendance/month-close", "POST", { graceDays });
    this.invalidate();
  }
  invalidate(): void {
    this.liveData?.invalidate(ATTENDANCE_QUERY_DEPENDENCIES.hours.map((type) => ({ type })));
  }
  #query<T>(
    name: "hours" | "managerHours" | "ownInbox" | "hours-totals" | "hours-balance",
    args: unknown[],
    read: () => Promise<T>,
  ): ResourceQuery<T> {
    return {
      key: JSON.stringify(["attendance", name, args]),
      dependencies: ATTENDANCE_QUERY_DEPENDENCIES[name].map((type) => ({ type })),
      read,
    };
  }
  ownInboxQuery(): ResourceQuery<AttendanceInbox> {
    return this.#query("ownInbox", [], () => this.ownInbox());
  }
  ownQuery(selection: HoursSelection): ResourceQuery<PersonHours> {
    const selected = { ...selection };
    return this.#query("hours", ["own", selected.kind, selected.date ?? null], () =>
      this.own(selected),
    );
  }
  payroll(month: string): Promise<Blob> {
    return this.request(
      `/management-api/attendance/totals.xlsx?month=${encodeURIComponent(month)}`,
      "GET",
      undefined,
      { as: "blob" },
    );
  }
  totalsQuery(month: string | null): ResourceQuery<HoursTotals> {
    return this.#query("hours-totals", [month], () =>
      this.request<HoursTotals>(
        "/management-api/attendance/totals" + (month ? `?month=${encodeURIComponent(month)}` : ""),
        "GET",
        undefined,
        { passive: true },
      ),
    );
  }
  personTotalsQuery(
    month: string,
    personId: string | null,
    scope: "hours-totals" | "hours-balance" = "hours-totals",
  ): ResourceQuery<PersonHoursTotals> {
    const route =
      personId === null
        ? "me/attendance/totals"
        : `attendance/totals/${encodeURIComponent(personId)}`;
    return this.#query(scope, [month, personId], () =>
      this.request<PersonHoursTotals>(
        `/management-api/${route}?month=${encodeURIComponent(month)}`,
        "GET",
        undefined,
        { passive: true },
      ),
    );
  }
  readLeave(absenceId: string, lastDay?: string | null): Promise<ApprovedLeave> {
    const query =
      lastDay === undefined
        ? ""
        : lastDay === null
          ? "?cancel=true"
          : "?lastDay=" + encodeURIComponent(lastDay);
    return this.request(leavePath(absenceId) + query, "GET");
  }
  async changeLeave(
    absenceId: string,
    edit: LeaveDates & { changeId: string; lastDay: string | null },
  ): Promise<void> {
    await this.request(leavePath(absenceId), "POST", edit);
    this.liveData?.invalidate([{ type: "absences" }]);
  }
  async addToPayroll(personId: string, addition: PayrollAddition): Promise<void> {
    await this.request(
      `/management-api/attendance/totals/${encodeURIComponent(personId)}/payroll`,
      "POST",
      addition,
    );
    this.liveData?.invalidate([{ type: "payroll_additions" }]);
  }
  async correctBalance(personId: string, { corrections, ...edit }: BalanceEdit): Promise<void> {
    // A retry can only reuse ids for rows the server actually stored.
    const changed = corrections.flatMap(({ from, ...row }) => (from === row.to ? [] : [row]));
    if (!changed.length) return;
    await this.request(
      `/management-api/attendance/totals/${encodeURIComponent(personId)}/corrections`,
      "POST",
      { ...edit, corrections: changed },
    );
    this.liveData?.invalidate([{ type: "balance_corrections" }]);
  }
  async keepAsTimeOff(
    personId: string,
    choice: { employmentId: string; months: readonly string[] },
  ): Promise<void> {
    await this.request(
      `/management-api/attendance/totals/${encodeURIComponent(personId)}/keep`,
      "POST",
      choice,
    );
    this.liveData?.invalidate([{ type: "time_off_choices" }]);
  }
  async removeFromPayroll(personId: string, id: string): Promise<void> {
    await this.request(
      `/management-api/attendance/totals/${encodeURIComponent(personId)}/payroll/${encodeURIComponent(id)}`,
      "DELETE",
    );
    this.liveData?.invalidate([{ type: "payroll_additions" }]);
  }
  managerQuery(selection: HoursSelection): ResourceQuery<ManagerHours> {
    const selected = { ...selection };
    return this.#query("managerHours", ["manager", selected.kind, selected.date ?? null], () =>
      this.manager(selected),
    );
  }
}
