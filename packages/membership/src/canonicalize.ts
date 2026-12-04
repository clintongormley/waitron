import { canonicalize, type CanonicalValue } from "@waitron/contract";
import type { MembershipDocumentBody } from "./types.js";

export { canonicalize, type CanonicalValue };

/** Signs the WHOLE body, so no field added later can pass verification unsigned. */
export function bodyMessage(body: MembershipDocumentBody): string {
  return canonicalize(body as unknown as CanonicalValue);
}
