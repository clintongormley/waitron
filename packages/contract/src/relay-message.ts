export const RELAY_FAILED_REASONS = [
  "payload_unavailable",
  "refused",
  "recipient_refused",
] as const;
export type RelayFailedReason = (typeof RELAY_FAILED_REASONS)[number];
