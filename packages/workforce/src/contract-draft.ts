import type { Dated } from "./dated-changes.js";
import type { RuleDifferences } from "./work-rules.js";
import type { PayTerms } from "./work-cost.js";

export interface ContractPay extends PayTerms {
  toCheck: boolean;
}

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
