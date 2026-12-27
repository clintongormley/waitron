import { AppError } from "@waitron/shared";

export type GoLiveRefusal =
  | "work_folder"
  | "person_no_email"
  | "person_not_allowed"
  | "not_preparation"
  | "another_box"
  | "change_unfinished"
  | "business_day_waiting"
  | "money_open"
  | "time_not_synchronised"
  | "space_low"
  | "venue_folder"
  | "environment_fixed"
  | "cloud_connected"
  | "reader_test"
  | "details_changed"
  | "cancelled"
  | "running"
  | "no_pack";

declare module "@waitron/shared" {
  interface ErrorParams {
    /** `fiscal_test` is the tax agency's answer to the test sale: its codes only, since its messages
     * can name the taxpayer. */
    "go_live.refused":
      | { reason: GoLiveRefusal }
      | { reason: "fiscal_test"; status: string; rejectionCodes: (string | null)[] };
  }
}

export function refuseGoLive(reason: GoLiveRefusal): never {
  throw new AppError("go_live.refused", { reason });
}
