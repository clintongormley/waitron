export interface InitialSetupActions {
  cancelSelection?(): void;
  beforeSelection?(): Promise<boolean>;
  selectionFailed?(error: unknown, explain?: (locale: string) => string): void;
  preparation?(proposal: unknown): Promise<unknown>;
  candidates(proposal: unknown, proof?: "browser-owner"): Promise<unknown>;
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
  /** The sentence for a test the authority refused, and which entry corrects it, left out when
   * the module names none: the tax ID and the name, or the certificate. `taxId` is empty when none
   * was given. */
  testRefusal?(refusal: {
    locale: string;
    code: string | null;
    taxId: string;
    legalName: string;
  }): { text: string; corrects?: "name" | "certificate" };
  create(context: { locale: string; request: unknown; api: InitialSetupActions }): HTMLElement;
}

export interface ModuleRecoveryRetry {
  error: string;
  action?: { label: string; busy: boolean; press(): void };
}

export type ModuleRecoveryContext = {
  showRetry?(retry: ModuleRecoveryRetry | undefined): void;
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
  masterKey: string;
  /**
   * Only once both answers are true may the entry check the clocks and choose a minute.
   * It signals recovery-ready on selection or recovery-key-refused with { keyName?: string | null }.
   * Null means a mismatch without a name. An absent name leaves the cause open.
   */
  confirmed: { oldBoxGone: boolean; soleRecovery: boolean };
};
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
