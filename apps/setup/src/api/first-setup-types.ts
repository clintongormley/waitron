import type { AeatCertDraft, EmailSettingsDraft, ProvisionBody } from "./client.js";

export interface FirstSetupOwner {
  attemptId: string;
  revision: number;
  ownerGeneration: number;
  capability: string;
}
export interface FirstSetupState {
  configurationImport?: true;
  newTaxpayer?: boolean;
  attemptId: string;
  nodeId: string;
  administratorId: string;
  revision: number;
  ownerGeneration: number;
  status:
    | "claimed"
    | "consumption-intent"
    | "activation-started"
    | "committed"
    | "publication"
    | "complete"
    | "abandoned"
    | "uncertain";
  consumptionIntent: boolean;
  environment: "production" | "preproduction";
  venue: Omit<
    ProvisionBody["venue"],
    "admin" | "fullSeriesCode" | "fullCorrectiveSeriesCode" | "taxpayerDomicile"
  > & {
    fullSeriesCode?: string;
    fullCorrectiveSeriesCode?: string;
    taxpayerDomicile?: string | null;
    admin: {
      firstNames?: string | null;
      lastNames?: string | null;
      displayName: string;
      email: string;
      locale?: string | null;
    };
  };
  modules: { module: string; version: string }[];
}
export interface FirstSetupOwnership {
  state: FirstSetupState;
  capability: string;
  ownerGeneration: number;
}
export interface FirstSetupStatus {
  busy?: boolean;
  claimed: boolean;
  conflict?: boolean;
  resolution?: boolean;
  mayHaveSales?: boolean;
  damage?: "sales" | "settings";
  unsentRecords?: number;
  moveUnavailable?: boolean;
  diskFull?: boolean;
  state?: FirstSetupState;
}
export interface FirstSetupInspection {
  version: 2;
  inspectionId: string;
  pair: "missing" | "partial" | "invalid" | "valid";
  database:
    "missing" | "unreadable" | "corrupt" | "partial" | "unknown" | "no-venue-rows" | "occupied";
  revision: number | null;
  ownerGeneration: number | null;
  emptyDatabase: boolean;
  setupRecordDamaged?: true;
  artifacts: {
    name: string;
    status: "missing" | "present" | "invalid" | "unreadable";
    digest?: string;
  }[];
}
export type FirstSetupResolutionSnapshot = Pick<
  FirstSetupInspection,
  "inspectionId" | "revision" | "ownerGeneration"
>;
export interface FirstSetupUpdate {
  state: FirstSetupState;
}
export interface FirstSetupPublicRequest {
  attemptId: string;
  modules: { module: string; request: unknown }[];
}
export interface FirstSetupProvisionBody {
  mode: "live";
  firstSetup: { attemptId: string; revision: number };
  aeatCert?: AeatCertDraft;
  email?: EmailSettingsDraft;
  errorReportsEnabled?: boolean;
}

export function firstSetupHeaders(owner: FirstSetupOwner): Record<string, string> {
  return {
    "X-Waitron-Setup-Owner": owner.capability,
    "X-Waitron-Setup-Attempt": owner.attemptId,
    "X-Waitron-Setup-Revision": String(owner.revision),
    "X-Waitron-Setup-Generation": String(owner.ownerGeneration),
  };
}

export type StartAgainSummary =
  | { reached: "unknown"; recoveryRecordDamaged?: never; databaseUnreadable?: never }
  | {
      reached: "claimed" | "named" | "fiscal-started" | "fiscal-finished";
      recoveryRecordDamaged?: true;
      databaseUnreadable?: true;
    };
/** What Start again sends beside the snapshot; at most one `confirm*` field. */
export interface StartAgainConfirm {
  confirmDamagedSetupRecord?: { shown: StartAgainSummary };
  confirmMissingDatabase?: { nothingFiledOrSold: true; shown: StartAgainSummary };
  recoveryRecordDamagedShown?: true;
  confirmUnreadableDatabase?: { shown: StartAgainSummary };
}
/** Why the server refused Start again with `setup.start_again_refused`. */
export type StartAgainRefusalCause = "setup-finished" | "kept-records";
