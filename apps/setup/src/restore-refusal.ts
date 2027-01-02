import { fileRefusal } from "./api/client.js";
import type { StringKey } from "./i18n/strings.js";
import { format, t } from "./i18n/t.js";
import { masterKeyFieldWords, refusedKeyName } from "./i18n/master-key-words.js";

/** Text on screen is kept as a way to word it, so a language switch re-words it in place. */
export type Message = () => string;

export const recoveryTransportWords = {
  "setup.connection_insecure": "shell.connection_insecure",
  "setup.owner_required": "shell.setup_not_accepted",
} as const;

export function isRecoveryTransportError(
  code: unknown,
): code is keyof typeof recoveryTransportWords {
  return typeof code === "string" && Object.hasOwn(recoveryTransportWords, code);
}

export const say =
  (key: StringKey): Message =>
  () =>
    t(key);

export const sayWith =
  (key: StringKey, params: Record<string, string | number>): Message =>
  () =>
    format(key, params);

/** A full disk's words say a restart frees space only where the server says it does. */
export function diskFullKey(params: Record<string, unknown> | undefined): StringKey {
  return params?.restartDeletesLogs === true
    ? "shell.first_setup.disk_full"
    : "shell.first_setup.disk_full_restart_unknown";
}

/**
 * A finish that restarts into the full start (activation, provision, adopt, each restore) saves
 * the clock steps "This device" made first, and is refused while it cannot; pressing again retries.
 */
export function finishRefusalKey(
  error: unknown,
  unsaved: "shell.clock_step_unsaved" | "shell.first_setup.clock_step_unsaved",
): StringKey | undefined {
  const { code, params } = (error ?? {}) as { code?: unknown; params?: Record<string, unknown> };
  if (code === "setup.clock_step_unsaved") return unsaved;
  if (code === "storage.disk_full") return diskFullKey(params);
  if (code === "box_host.unavailable") return "shell.disk_master_key.unavailable";
  if (code === "box_host.busy" || code === "box_host.failed") return "shell.disk_master_key.retry";
  return undefined;
}

/** The sentence for a bucket refusal the screen does not answer with a question of its own. */
export function manifestRefusalKey(
  code: unknown,
  params: Record<string, unknown> | undefined,
): StringKey | undefined {
  return code === "restore.manifest_invalid"
    ? params?.reason === "unsupported"
      ? "shell.restore.manifest_unsupported"
      : "shell.restore.manifest_invalid"
    : undefined;
}

export function keyRefusalMessage(
  code: unknown,
  params: Record<string, unknown> | undefined,
  supplied: boolean,
): Message | undefined {
  const keyName = refusedKeyName({ code, params }, supplied);
  return keyName === undefined ? undefined : () => masterKeyFieldWords().wrongKey(keyName);
}

export interface OldBoxLive {
  liveSince: string | undefined;
  liveUnknown: boolean;
}

/**
 * The box's answer that the old box may still write to the backup's location: when it last wrote,
 * or that it could not tell. Undefined for any other refusal.
 */
export function oldBoxLiveAnswer(error: unknown): OldBoxLive | undefined {
  const { code, params } = (error ?? {}) as { code?: unknown; params?: Record<string, unknown> };
  if (code !== "restore.stream_source_live" && code !== "restore.stream_source_unchecked")
    return undefined;
  const liveSince = typeof params?.lastChangeAt === "string" ? params.lastChangeAt : undefined;
  return { liveSince, liveUnknown: liveSince === undefined };
}

export const stillRunning = say("old_box.still_running");

export function changedWrite(previous?: string, current?: string): Message | undefined {
  return previous !== undefined && current !== undefined && previous !== current
    ? stillRunning
    : undefined;
}

export function answeredWrite(error: unknown, main: boolean, answeredAt?: string): boolean {
  const live = oldBoxLiveAnswer(error);
  return main && live !== undefined && (live.liveUnknown || live.liveSince === answeredAt);
}

export async function checkThenRetry<T>(
  send: (gone: boolean) => Promise<T>,
  current: () => boolean,
  main: boolean,
  answeredAt?: string,
): Promise<T> {
  try {
    return await send(false);
  } catch (cause) {
    if (!current() || !answeredWrite(cause, main, answeredAt)) throw cause;
    return send(true);
  }
}

/**
 * A refused restore in words. `fieldCheck` is the line for the request field the refusal names,
 * when the caller found one. A refusal with no known cause says only that the request failed.
 */
export function restoreRefusalWords(
  error: unknown,
  fieldCheck?: StringKey,
  supplied = false,
): Message {
  const { code, params } = (error ?? {}) as { code?: unknown; params?: Record<string, unknown> };
  if (isRecoveryTransportError(code)) return say(recoveryTransportWords[code]);
  const finishKey =
    manifestRefusalKey(code, params) ?? finishRefusalKey(error, "shell.clock_step_unsaved");
  return (
    keyRefusalMessage(code, params, supplied) ??
    (finishKey !== undefined
      ? say(finishKey)
      : code === "restore.administrator_password_missing"
        ? say("shell.restore.administrator_password_missing")
        : code === "restore.connection_interrupted"
          ? say("shell.restore.connection_interrupted")
          : code === "restore.copy_changed"
            ? say("shell.restore.copy_changed")
            : fileRefusal(error) === "unreadable"
              ? say("shell.restore.drive_file_unreadable")
              : code === "restore.archive_resource_limit"
                ? say("shell.restore.space")
                : code === "restore.schema_too_new" || code === "provisioning.database_ahead"
                  ? say("shell.restore.other_version")
                  : code === "sif.allocation_invalid"
                    ? say("restore.allocation_invalid")
                    : code === "restore.successor_unconfirmed"
                      ? say("shell.restore.successor_unconfirmed")
                      : say(fieldCheck ?? "shell.provision.failed"))
  );
}
