export interface CertificateValidation {
  reason:
    | "valid"
    | "expired"
    | "not_yet_valid"
    | "other_taxpayer"
    | "not_accepted"
    | "aeat_refused"
    | "unreadable"
    | "unreachable"
    | "closed"
    | "aeat_fault"
    | "aeat_http"
    | "check_failed";
  /** Only with `expired` and `not_yet_valid`: the venue-local day, YYYY-MM-DD. */
  date?: string;
  /** Only when true: the certificate checked is not the one the newest install names. */
  unrecorded?: true;
}
