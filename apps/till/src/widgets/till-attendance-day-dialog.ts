import { customElement } from "lit/decorators.js";
import { HoursDayDialog } from "@waitron/workforce/hours-day-dialog";
import { trackDialog } from "./track-dialog.js";

@customElement("till-attendance-day-dialog")
export class AttendanceDayDialog extends HoursDayDialog {
  protected override dialogTracking(): unknown {
    return trackDialog();
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-attendance-day-dialog": AttendanceDayDialog;
  }
}
