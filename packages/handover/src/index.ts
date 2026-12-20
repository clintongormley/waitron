export { insertHandoverActivationTx, readHandoverActivation } from "./activations.js";
export type { HandoverActivation, HandoverActivationRow } from "./activations.js";
export { HANDOVER_BACKUP_VERIFICATION } from "./backup-verification.js";
export { HANDOVER_TABLES } from "./tables.js";
export {
  HANDOVER_KINDS,
  envelopeDigest,
  isSha256Hex,
  sha256Hex,
  signEnvelope,
  verifyEnvelope,
} from "./envelope.js";
export { bindingFingerprint, isOperationId, parseBinding, refuseRequest } from "./binding.js";
export type { HandoverBinding, HandoverScenario } from "./binding.js";
export { assembleIndicator, signIndicator } from "./indicator.js";
export { parseIndicator } from "./indicator-parse.js";
export type {
  FinalStateFacts,
  FinalStateIndicator,
  ModuleEntry,
  SchemaEntry,
} from "./indicator.js";
export { NODE_LOCAL_MANIFEST, MODULE_PREPARED_ITEM, isRingKeys } from "./manifest.js";
export { handoverActivations, handoverScenario } from "@waitron/db";
export type {
  NodeLocalItem,
  NodeLocalManifestRow,
  RetainedRevision,
  RingKeyFingerprint,
} from "./manifest.js";
export {
  ACTIVATED_OR_LATER,
  BEFORE_ACTIVATION,
  HANDOVER_STATES,
  READY_TO_PROMOTE,
  initialState,
  isOpen,
  nextState,
} from "./states.js";
export type { HandoverRole, HandoverState } from "./states.js";
export type {
  HandoverKind,
  HandoverPurpose,
  SignedHandoverEnvelope,
  VerifyEnvelopeResult,
} from "./envelope.js";

import "./errors.js";
export { HANDOVER_PERSONAL_DATA } from "./personal-data.js";
