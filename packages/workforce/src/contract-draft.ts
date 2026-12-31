import type { ContractPay } from "./contract-pay.js";
import type { Dated } from "./dated-changes.js";
import type { RuleDifferences } from "./work-rules.js";

export type DraftTerms = Dated & {
  pay?: ContractPay | null;
  fullTime: boolean;
  minutesPerWeek: number;
  profileId: string | null;
  differences: RuleDifferences;
};
export interface ContractDraft {
  id: string | null;
  startDate: string;
  endDate: string | null;
  terms: DraftTerms[];
}
