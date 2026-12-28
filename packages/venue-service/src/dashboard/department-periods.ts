import { encodePathSegment } from "@waitron/ui";
import { periodsPath } from "./opening-hours-paths.js";

export function departmentPeriodsPath(departmentId?: string, periodId?: string): string {
  const list =
    departmentId === undefined
      ? periodsPath
      : `/venue-operations/department/${encodePathSegment(departmentId)}/view/periods`;
  return periodId === undefined ? list : `${list}/period/${encodePathSegment(periodId)}`;
}
