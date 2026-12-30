import { AppError, type ErrorParams } from "@waitron/shared";

export type GoLiveRefusal =
  | "work_folder"
  | "person_no_email"
  | "not_preparation"
  | "another_box"
  | "change_unfinished"
  | "safe_mode"
  | "business_day_waiting"
  | "time_not_synchronised"
  | "no_internet"
  | "venue_folder"
  | "environment_fixed"
  | "reader_test"
  | "live_on_another_box"
  | "cloud_unfinished"
  | "cancelled"
  | "running";

declare module "@waitron/shared" {
  interface ErrorParams {
    /** `field` is null when several details changed, or one with no name here. `amount` and `place`
     * (the table or the order's own label, else its number, else null) are there for one payment or
     * refund only. `freeable` is in bytes, null until counted or when it cannot be.
     * `fiscal_test` is the tax agency's answer to the test sale: its codes only, since its messages
     * can name the taxpayer. */
    "go_live.refused":
      | { reason: GoLiveRefusal }
      | { reason: "letters_taken"; displayName: string | null; letters: string }
      | { reason: "details_changed"; field: "address" | "legal_name" | "tax_id" | null }
      | {
          reason: "money_open";
          kind: "payment" | "refund";
          count: number;
          amount?: string;
          place?: string | number | null;
        }
      | { reason: "person_not_allowed"; person: string | null }
      | { reason: "space_low"; freeable: number | null }
      | { reason: "fiscal_test"; status: string; rejectionCodes: (string | null)[] };
  }
}

export type GoLiveRefused = ErrorParams["go_live.refused"];

export function refuseGoLive(refusal: GoLiveRefusal | GoLiveRefused): never {
  const params = typeof refusal === "string" ? { reason: refusal } : refusal;
  throw new AppError("go_live.refused", params);
}
