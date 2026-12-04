import type { MembershipNode, SignedMembershipDocument } from "@waitron/contract";

export type {
  Endorsement,
  MembershipDocumentBody,
  MembershipNode,
  NodeStanding,
  SignedMembershipDocument,
} from "@waitron/contract";

/** base64 DER: publicKey SPKI, privateKey PKCS8. */
export interface NodeKeyPair {
  readonly publicKey: string;
  readonly privateKey: string;
}

/** nodeId → base64 SPKI public key, the receiver's setup-established trust anchor. */
export type TrustSet = Readonly<Record<string, string>>;

export type VerifyFailure =
  "malformed" | "untrusted_signer" | "bad_signature" | "endorsement_invalid" | "signer_removed";

export type VerifyResult =
  | {
      readonly valid: true;
      readonly term: number;
      readonly signerNodeId: string;
      readonly nodes: readonly MembershipNode[];
    }
  | { readonly valid: false; readonly reason: VerifyFailure };

/** `verifyDocumentSigner`'s answer; it never reads a held chart, so never `signer_removed`. */
export type SignerVerdict =
  | { readonly trusted: true; readonly signerNodeId: string }
  | { readonly trusted: false; readonly reason: Exclude<VerifyFailure, "signer_removed"> };

export type AcceptResult =
  | { readonly accepted: true; readonly document: SignedMembershipDocument }
  | { readonly accepted: false; readonly reason: "invalid"; readonly failure: VerifyFailure }
  | { readonly accepted: false; readonly reason: "not_newer" };
