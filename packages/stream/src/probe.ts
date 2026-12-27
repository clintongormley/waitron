import { randomUUID } from "node:crypto";
import { hasCode, isAppError } from "@waitron/shared";
import { isPreconditionFailure, putOwnBytes } from "./conditional.js";
import type { ListedObject, ObjectStore, StoreCall, StoredObject } from "./object-store.js";

/** Where the check writes its one object, under the owner's configured prefix. */
export const PROBE_PREFIX = "waitron-probe/";

export type ProbeFailure =
  | "encryption_blocked"
  | "encryption_unavailable"
  | "encryption_ignored"
  | "access_denied"
  | "conditional_write_unsupported"
  | "write_failed"
  | "read_mismatch"
  | "list_failed"
  | "create_only_ignored"
  | "fresh_version_refused"
  | "if_match_ignored"
  | "delete_failed"
  | "batch_delete_refused";

export type ProbeResult = { ok: true } | { ok: false; reason: ProbeFailure; detail: string };

/**
 * The settings screen's Test: write, read, list and delete one object, and prove both conditional
 * writes the stream depends on — "only if absent" refused for an object that exists, and "only if
 * unchanged" refused for a stale version. The listing step matters beyond itself: without
 * the list permission, S3 answers a read of a missing key with 403 rather than 404 (the client's own
 * GetObject documentation), so the pointer's "nothing written yet" would read as a failure.
 *
 * A refusal counts only if the object still holds what it held before: a store that applies a write
 * and then answers it as refused has not honoured the condition.
 *
 * A bucket that gives no answer at all (the store's `backup.stream_request_failed` with no status)
 * is not a refusal, so it is THROWN rather than reported: callers tell "unreachable" from "refused".
 *
 * `batchDelete` deletes the object through `deleteMany`, as the daily prune does, and names that
 * step's refusal `batch_delete_refused`; its clean-up still deletes one object at a time.
 */
export async function probeBucket(
  store: ObjectStore,
  nonce: string = randomUUID(),
  options: { batchDelete?: boolean; onWritten?: () => (modified: Date) => void } = {},
  call?: StoreCall,
): Promise<ProbeResult> {
  const key = `${PROBE_PREFIX}${nonce}.json`;
  const bytes = (step: string) => new TextEncoder().encode(JSON.stringify({ probe: nonce, step }));
  const first = bytes("create");
  let written = false;
  try {
    let version: string;
    try {
      version = (await putOwnBytes(store, key, first, { ifNoneMatch: "*" }, undefined, call)).etag;
      written = true;
    } catch (error) {
      return failed(error, "write");
    }

    const measure = options.onWritten?.();
    let read: StoredObject | null;
    try {
      read = await store.get(key, call);
    } catch (error) {
      return failed(error, "read");
    }
    if (read === null) return refuse("read_mismatch", "the object just written was not found");
    if (Buffer.compare(read.body, first) !== 0) {
      return refuse("read_mismatch", "the object read back differs from what was written");
    }

    let listed: ListedObject[];
    try {
      listed = await store.list(PROBE_PREFIX, call);
    } catch (error) {
      return failed(error, "list");
    }
    const created = listed.find((object) => object.key === key);
    if (!created) {
      return refuse("list_failed", "the listing does not show the object just written");
    }

    measure?.(created.lastModified);

    const again = await attempt(() =>
      store.put(key, bytes("create-again"), { ifNoneMatch: "*" }, call),
    );
    if (again === "accepted") {
      return refuse(
        "create_only_ignored",
        "a write only-if-absent replaced an object that existed",
      );
    }
    if (again !== "refused") return failed(again.error, "write");
    const createOnlyChanged = await changedSince(store, key, first, "create_only_ignored", call);
    if (createOnlyChanged) return createOnlyChanged;

    const replacement = bytes("replace");
    const fresh = await attempt(() =>
      putOwnBytes(store, key, replacement, { ifMatch: version }, undefined, call),
    );
    if (fresh === "refused") {
      return refuse(
        "fresh_version_refused",
        "a write only-if-unchanged was refused although nothing had changed",
      );
    }
    if (fresh !== "accepted") return failed(fresh.error, "write");

    const stale = await attempt(() => store.put(key, bytes("stale"), { ifMatch: version }, call));
    if (stale === "accepted") {
      return refuse(
        "if_match_ignored",
        "a write only-if-unchanged replaced an object that had changed",
      );
    }
    if (stale !== "refused") return failed(stale.error, "write");
    const ifMatchChanged = await changedSince(store, key, replacement, "if_match_ignored", call);
    if (ifMatchChanged) return ifMatchChanged;

    const deleteStep = options.batchDelete ? "batch delete" : "delete";
    try {
      if (options.batchDelete) await store.deleteMany([key], call);
      else await store.delete(key, call);
    } catch (error) {
      return failed(error, deleteStep);
    }
    let after: StoredObject | null;
    try {
      after = await store.get(key, call);
    } catch (error) {
      return failed(error, "delete");
    }
    if (after !== null)
      return refuse(STEP_FAILURE[deleteStep], "the object was still there after it was deleted");
    written = false;
    return { ok: true };
  } finally {
    if (written) {
      // Under the call's signal too, so a cancelled check leaves its object behind; a later check
      // with its own nonce writes to another key.
      try {
        await store.delete(key, call);
      } catch {
        // The probe's answer stands over a failed clean-up.
      }
    }
  }
}

function refuse(reason: ProbeFailure, detail: string): ProbeResult {
  return { ok: false, reason, detail };
}

async function changedSince(
  store: ObjectStore,
  key: string,
  before: Uint8Array,
  ignored: ProbeFailure,
  call: StoreCall | undefined,
): Promise<ProbeResult | undefined> {
  let current: StoredObject | null;
  try {
    current = await store.get(key, call);
  } catch (error) {
    return failed(error, "read");
  }
  if (current === null || Buffer.compare(current.body, before) !== 0) {
    return refuse(ignored, "a write answered as refused changed the object anyway");
  }
  return undefined;
}

async function attempt(
  write: () => Promise<unknown>,
): Promise<"accepted" | "refused" | { error: unknown }> {
  try {
    await write();
    return "accepted";
  } catch (error) {
    return isPreconditionFailure(error) ? "refused" : { error };
  }
}

type Step = "write" | "read" | "list" | "delete" | "batch delete";

const STEP_FAILURE: Record<Step, ProbeFailure> = {
  write: "write_failed",
  read: "read_mismatch",
  list: "list_failed",
  delete: "delete_failed",
  "batch delete": "batch_delete_refused",
};

function failed(error: unknown, step: Step): ProbeResult {
  const otherwise = STEP_FAILURE[step];
  if (isAppError(error) && hasCode(error, "backup.stream_request_failed")) {
    const { status, name } = error.params;
    if (status === null) throw error;
    const detail = `${name} (${status})`;
    // A 403 on the listing is the missing list permission; it is reported as the listing's failure.
    if (status === 403 && step !== "list") return refuse("access_denied", detail);
    // Every write the check makes carries a condition, so a 501 during the write step is reported as
    // conditional writes unsupported — including one answering the read-back `putOwnBytes` makes.
    if (status === 501 && step === "write") return refuse("conditional_write_unsupported", detail);
    return refuse(otherwise, detail);
  }
  return refuse(otherwise, error instanceof Error ? error.message : String(error));
}
