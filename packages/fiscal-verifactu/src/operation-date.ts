import { AppError, isCalendarDate } from "@waitron/shared";
import "./errors.js";

/** Refuses a handed operation date that is not a calendar day (`YYYY-MM-DD`), before anything is
 * filed: a filed record cannot be undone. */
export function refuseMalformedOperationDate(operationDate: string | undefined): void {
  if (operationDate !== undefined && !isCalendarDate(operationDate)) {
    throw new AppError("fiscal.record_invalid", {
      fields: ["FechaOperacion"],
      codes: ["FECHA_FORMAT"],
    });
  }
}
