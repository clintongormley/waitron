import type { Memo } from "./derive.js";

/** Keyed by the defaults' content rather than the object, so a caller changing it in place gets a new memo. */
export const memos = new Map<string, Memo>();

/** Not part of the package: lets each test work its answers out afresh. */
export function forgetRemembered(): void {
  memos.clear();
}
