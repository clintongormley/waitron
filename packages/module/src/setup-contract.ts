export interface InitialSetupNodeKey {
  /** `name` is the master key's name. */
  stage: { stageId: string; nodeId: string; name: string };
  /** The venue's new master key as printed, and its name; the pack shows them once. */
  masterKey: string;
  masterKeyName: string;
}
export interface InitialSetupRecoveryReference {
  stageId: string;
  inputDigest: string;
  bindingDigest: string;
  documentDigest: string;
}
export interface InitialSetupActions {
  keptRecoveryDocument?: InitialSetupRecoveryReference;
  stageNodeKey?(): Promise<InitialSetupNodeKey>;
  reissueNodeKey?(): Promise<InitialSetupNodeKey>;
  registerRecoveryDocument?(
    value: InitialSetupRecoveryReference & { statement: unknown },
  ): Promise<void>;
  confirmRecoveryDocument?(value: InitialSetupRecoveryReference): Promise<void>;
  preparation?(proposal: unknown): Promise<unknown>;
  /** The host calls beforePassword just before opening a password prompt. */
  candidates(proposal: unknown, beforePassword?: () => Promise<void>): Promise<unknown>;
  request(): Promise<unknown>;
  importInput(input: unknown): Promise<unknown>;
  enrol(publicKey: unknown, comparison: unknown): Promise<void>;
  confirm(statement: unknown): Promise<void>;
}
export interface SetupContribution {
  readonly module: string;
  createRecovery?(context: ModuleRecoveryContext): ModuleRecoveryEntry;
  /** `null` when this browser kept no invoices for that taxpayer and environment. */
  createRecoveryEvidence?(context: {
    locale: string;
    taxId: string;
    environment: "production" | "preproduction";
  }): HTMLElement | null;
  createPromotion?(context: ModulePromotionContext): ModulePromotionEntry;
  create(context: { locale: string; request: unknown; api: InitialSetupActions }): HTMLElement;
}

export type ModuleRecoveryContext = {
  locale: string;
  selection: RecoveryKeySelection & {
    sourceId: string;
    country: string;
    fiscalTerritory: string;
    timeZone: string;
  };
  binding: RecoveryOperationBinding;
  prepare(request: ModuleRecoveryPreparationRequest): Promise<unknown>;
  boxAddress?: string;
} & (
  | {
      /**
       * The master key the page already asked for, which also authorises this recovery. The entry
       * then draws no key field, sends this key as `nodeRecoverySecret`, and leaves a refusal of it
       * to the page, which sees it from `prepare` or from its own request. Once the entry's
       * `refusedField` is `nodeRecoverySecret` (the copy wants another master key as its authority),
       * the entry asks for that key itself and sends the one typed there.
       */
      masterKey?: string;
      confirmed?: undefined;
    }
  | {
      /**
       * The page's own ticks. Present, the entry draws no ticks, key field or venue details, and
       * shows a button only when the clocks need an answer or a step fails: once both are true, it
       * checks the clocks and chooses the minute by itself from connection, sends these with
       * every request, and keeps no draft of its own. It then dispatches `recovery-ready` once the
       * minute is chosen, or `recovery-key-refused` (`{ keyName?: string | null }`) when the box refuses
       * the key, and stops. Null means a mismatch without a name. An absent name leaves the cause open.
       */
      masterKey: string;
      confirmed: { oldBoxGone: boolean; soleRecovery: boolean };
    }
);
export interface RecoveryKeySelection {
  readonly taxId: string;
  readonly environment: "production" | "preproduction";
  readonly nodeId: string;
  readonly keyName: string;
}

export interface RecoveryOperationBinding {
  module: string;
  action: string;
  eventId: string;
  sourceId: string;
  targetNodeId: string;
}
export interface ModuleRecoveryCredentials {
  recoveryOperation: { binding: RecoveryOperationBinding; input: unknown };
  nodeRecoverySecret: string;
  recoveryContext: { selectedSourceId: string; oldBoxGone: boolean; soleRecovery: boolean };
}
export interface ModuleRecoveryPreparationRequest {
  binding: RecoveryOperationBinding;
  context: ModuleRecoveryCredentials["recoveryContext"];
  nodeRecoverySecret: string;
  proposal: unknown;
}
export interface ModuleRecoveryEntry extends HTMLElement {
  locale: string;
  errorMessage?: string;
  refusedField?: string;
  clear(): void;
  readCredentials(): ModuleRecoveryCredentials | null;
}

export interface ModulePromotionContext {
  locale: string;
  scenario: "controlled" | "emergency";
  binding: RecoveryOperationBinding;
  timeZone: string;
  prepare(proposal: unknown): Promise<unknown>;
}
export interface ModulePromotionEntry extends HTMLElement {
  /** Empty for an error carrying `explained: true`, which the page has already put into words. */
  refusalMessage(error: unknown): string;
  locale: string;
  /** Set by the page while it sends the start this entry's own action asked for. */
  starting: boolean;
  clear(): void;
  readOperation(): { binding: RecoveryOperationBinding; input: unknown } | null;
  /**
   * Once the step has chosen, whether the internet's time confirmed the box's time or a person
   * did; undefined before then, and on steps that do not say.
   */
  readonly timeConfirmedBy?: "internet" | "person";
}
