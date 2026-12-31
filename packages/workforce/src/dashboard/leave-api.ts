import type { holidayPreview } from "../hours-ui/hours-totals-dialog.js";
import type { DashboardRequest, LiveData } from "@waitron/dashboard-kit";
import type { AbsenceKind } from "../absence-kinds.js";

type LeaveDates = { startsOn: string; endsOn: string };

type ApprovedLeave = LeaveDates & {
  personId: string;
  displayName: string;
  kind: AbsenceKind;
  preview?: Parameters<typeof holidayPreview>[0];
};

function leavePath(absenceId: string) {
  return `/management-api/absences/${encodeURIComponent(absenceId)}/change`;
}

export class LeaveApi {
  constructor(
    protected readonly request: DashboardRequest,
    readonly liveData?: LiveData,
  ) {}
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
}
