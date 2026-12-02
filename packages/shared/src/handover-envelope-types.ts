/**
 * `HANDOVER_KINDS` in `@waitron/handover` lists these at run time; its tests hold the two equal.
 */
export type HandoverKind =
  | "query"
  | "status"
  | "stepdown"
  | "final-state"
  | "acceptance"
  | "relinquishment"
  | "declaration"
  | "return-batch"
  | "return-receipt"
  | "return-clash-acceptance"
  | "health"
  | "backup-settings"
  | "disk-root"
  | "switch-proof"
  | "agent-enrol"
  | "reset-query"
  | "reset-order"
  | "old-box-data-query"
  | "old-box-data";

export type HandoverPurpose = `waitron.handover.${HandoverKind}.v1`;

export interface SignedHandoverEnvelope<B> {
  readonly purpose: HandoverPurpose;
  readonly signerNodeId: string;
  readonly body: B;
  readonly signature: string;
}
