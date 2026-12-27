import { FIRST_SETUP_ERROR_MESSAGES } from "./first-setup-reply-words.js";
import type { StringKey } from "./i18n/strings.js";
import {
  finishRefusalKey,
  manifestRefusalKey,
  say,
  sayWith,
  type Message,
} from "./restore-refusal.js";

/** The owner's words for each refusal a rebuild from the bucket can meet whose params add nothing. */
const BUCKET_ERROR_MESSAGES: Record<string, StringKey> = {
  ...FIRST_SETUP_ERROR_MESSAGES,
  "restore.archive_resource_limit": "shell.restore.archive_resource_limit",
  "restore.copy_changed": "shell.remote.copy_changed",
  "restore.stream_folder_required": "restore_bucket.folder_required",
  "restore.stream_pointer_missing": "shell.bucket.pointer_missing",
  "restore.stream_pointer_unverified": "shell.bucket.pointer_unverified",
  "backup.stream_pointer_invalid": "shell.bucket.pointer_invalid",
  "restore.stream_integrity_failed": "shell.bucket.integrity_failed",
  "restore.stream_state_missing": "shell.bucket.state_missing",
  "restore.identity_unknown": "shell.bucket.identity_unknown",
  "restore.administrator_password_missing": "shell.restore.administrator_password_missing",
  "restore.successor_unconfirmed": "shell.restore.successor_unconfirmed",
  // One sentence for all of these, as the command line gives (`DECRYPT_PHASE_CODES`,
  // apps/server/src/restore-command.ts).
  "recovery.passphrase_invalid": "shell.bucket.unopenable",
  "backup.artifact_invalid": "shell.bucket.unopenable",
  "backup.archive_invalid": "shell.bucket.unopenable",
  "backup.archive_key_invalid": "shell.bucket.unopenable",
  "backup.stream_restore_failed": "shell.bucket.restore_failed",
  "backup.stream_request_failed": "shell.bucket.request_failed",
  "restore.stream_disk_full": "shell.bucket.disk_full",
  "provisioning.database_ahead": "shell.bucket.other_version",
  "restore.schema_too_new": "shell.bucket.other_version",
  "setup.already_provisioning": "shell.bucket.already_provisioning",
  "setup.not_ready": "shell.not_ready",
  "setup.operation_conflict": "shell.operation_conflict",
  "setup.request_invalid": "shell.bucket.request_invalid",
};

export function describeBucketRefusal(
  code: unknown,
  params: Record<string, unknown> | undefined,
): Message {
  if (typeof code !== "string") return say("shell.bucket.no_answer");
  const manifestKey = manifestRefusalKey(code, params);
  if (manifestKey !== undefined) return say(manifestKey);
  const finishKey = finishRefusalKey({ code, params }, "shell.clock_step_unsaved");
  if (finishKey !== undefined) return say(finishKey);
  if (code === "restore.stream_pointer_unverified" && params?.reason === "key_or_access")
    return say("shell.bucket.key_or_access");
  // The page sends the tax number it reviewed, so another one means the copy changed since.
  if (code === "restore.stream_venue_unconfirmed")
    return say(params?.taxId ? "shell.remote.copy_changed" : "shell.bucket.venue_unconfirmed");
  const key = BUCKET_ERROR_MESSAGES[code];
  return key === undefined ? sayWith("shell.bucket.refused_code", { code }) : say(key);
}
