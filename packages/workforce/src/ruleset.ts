export interface PaidBreakPolicy {
  thresholdMinutes: number;
  allowanceMinutes: number;
  splitGapMinutes?: number;
}
