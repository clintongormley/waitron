import { getVenueSetupCountryPack } from "@waitron/country-packs";
import { SETUP_MODULES } from "@waitron/dashboard-modules/setup";
import { FirstSetupSession } from "./first-setup-session.js";
import { readWipeSummary, sendWipe, wipeRefusal, type WipeRefusal } from "./start-again-wipe.js";
import type {
  FirstSetupInspection,
  FirstSetupState,
  FirstSetupResolutionSnapshot,
  StartAgainSummary,
} from "./api/first-setup-types.js";
import "./screens/initial-setup-screen.js";
import { initialOwnerWords } from "./screens/initial-owner-strings.js";
import { helpLinkStyles } from "./form-styles.js";
import {
  LeaveController,
  ThemeChoiceController,
  applyThemePick,
  THEME_SELECTED_EVENT,
  themeLabelsPerLocale,
  type AddressLookupProvider,
  type DraftScope,
} from "@waitron/ui";
import { LitElement, type PropertyValues, type TemplateResult, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { DROPDOWN_ICONS, baseStyles, pageTitleStyles, registerIcons } from "@waitron/ui";
import "./screens/role-screen.js";
import "./screens/connection-screen.js";
import "./screens/connect-screen.js";
import "./screens/restore-screen.js";
import "./screens/restore-bucket-screen.js";
import "./screens/cloud-restore-screen.js";
import "./screens/cloud-sign-in-screen.js";
import { SetupLiveSourceScreen } from "./screens/live-source-screen.js";
import "./screens/configuration-preview-screen.js";
import "./screens/fiscal-test-screen.js";
import type { CloudStaffEmailCheck } from "./screens/email-screen.js";
import "./screens/email-screen.js";
import "./screens/mode-screen.js";
import "./screens/admin-screen.js";
import "./screens/venue-screen.js";
import "./screens/cert-screen.js";
import type { CertificateRefusal } from "./screens/cert-screen.js";
import type { SetupConnectScreen } from "./screens/connect-screen.js";
import "./screens/review-screen.js";
import "./screens/provisioning-screen.js";
import "./screens/reset-screen.js";
import "./screens/done-screen.js";
import "@waitron/ui/src/components/wt-language-chooser.js";
import "@waitron/ui/src/components/wt-theme-chooser.js";
import { diag } from "./diagnostics.js";
import "./problem-report.js";
import "./about-sheet.js";
import "@waitron/ui/src/components/wt-waitron-lockup.js";
import type {
  RecoveryRestoreCredentials,
  AeatCertDraft,
  CertificateIdentity,
  EmailSettingsDraft,
  ApiError,
  ConfigurationPreview,
  VenueDraft,
  ProvisionBody,
  SetupApi,
  SetupStatus,
  CloudRecoveryView,
} from "./api/client.js";
import { PREVIEW_NULLABLE_VENUE_FIELDS, type VenueNameState } from "./api/client.js";
import { setupCloudAddressProvider } from "./api/cloud-address-provider.js";
import { dispatchSetupGoto } from "./events.js";
import { serversPageOf } from "./servers-page.js";
import { fileRefusal } from "./api/client.js";
import type {
  BucketRestoreRequestDetail,
  CloudRestoreActionDetail,
  ConfigurationRequestDetail,
  KeptBucketRestoreRequest,
  KeptRestoreRequest,
  RestoreRequestDetail,
} from "./events.js";
import type { CloudField, CloudRestoreConfirmation } from "./screens/cloud-restore-screen.js";
import type { BucketField, RestoredVenue } from "./screens/restore-bucket-screen.js";
import type { RestoreField } from "./screens/restore-screen.js";
import type { ResetScreenOutcome } from "./screens/reset-screen.js";
import { VENUE_SERVER_FIELDS } from "./server-fields.js";
import { LocaleChangeController } from "./i18n/locale-controller.js";
import { matchBrowserLocale } from "./i18n/match-browser-locale.js";
import type { StringKey } from "./i18n/strings.js";
import { currentLocale, format, setLocale, t } from "./i18n/t.js";
import { masterKeyFieldWords, refusedKeyName } from "./i18n/master-key-words.js";

const setupLocale = (): "en" | "es" => (currentLocale().startsWith("es") ? "es" : "en");

/** The wizard's screens, shown one at a time from in-memory state, never a URL route. */
const SCREENS = [
  "first-owner",
  "first-setup",
  "connection",
  "role",
  "connect",
  "restore",
  "restore-bucket",
  "cloud-restore",
  "cloud-sign-in",
  "live-source",
  "configuration-preview",
  "fiscal-test",
  "email",
  "mode",
  "admin",
  "venue",
  "cert",
  "review",
  "provisioning",
  "reset",
  "done",
] as const;
export type Screen = (typeof SCREENS)[number];
const REPORT_SCREENS = new Set<string>(SCREENS);

/**
 * A recursively-optional view of `T`: every field, at every depth, may be absent — an array is left
 * whole (its element type is not turned partial, so `invoiceLocales` stays `string[]`). The wizard's
 * request-draft accumulates a screen at a time, so at any moment only the fields collected so far are
 * present.
 */
export type DeepPartial<T> = T extends readonly (infer U)[]
  ? U[]
  : T extends object
    ? { [K in keyof T]?: DeepPartial<T[K]> }
    : T;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Deep-merge `patch` onto `base`, returning a NEW object (Lit reactivity needs a fresh reference).
 * Plain-object fields recurse; every other value (primitive, array, or a field absent from `base`)
 * is taken from the patch. An explicit `undefined` in the patch is skipped, so a screen re-emitting a
 * partial patch never deletes a sibling the base already holds.
 */
function deepMerge(base: unknown, patch: unknown): unknown {
  if (!isPlainObject(base) || !isPlainObject(patch)) return patch;
  const out: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    out[key] = deepMerge(out[key], value);
  }
  return out;
}

function sameDraftValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((value, index) => sameDraftValue(value, b[index]))
    );
  }
  if (!isPlainObject(a) || !isPlainObject(b)) return false;
  const keys = (value: Record<string, unknown>) =>
    Object.keys(value).filter((key) => value[key] !== undefined);
  const aKeys = keys(a);
  const bKeys = keys(b);
  return (
    aKeys.length === bKeys.length &&
    aKeys.every((key) => Object.hasOwn(b, key) && sameDraftValue(a[key], b[key]))
  );
}

/**
 * Narrows the draft to the request body without checking it is complete. The certificate travels
 * only on a live provision that carries a PFX, and is otherwise left out rather than sent as `null`:
 * an operator can fill it in, go Back and switch to Demo, and the server refuses a certificate on a
 * provision that does not expect one (`setup.request_invalid`, field `aeatCert`).
 */
export function assembleBody(draft: DeepPartial<ProvisionBody>): ProvisionBody {
  const body = { ...draft } as ProvisionBody & { aeatCert?: ProvisionBody["aeatCert"] };
  const cert = draft.aeatCert;
  const includeCert =
    draft.mode === "live" &&
    cert !== undefined &&
    cert.pfxBase64 !== undefined &&
    cert.pfxBase64 !== "";
  if (!includeCert) {
    delete body.aeatCert;
  }
  if (draft.mode === "demo") delete body.email;
  if (draft.mode === "demo" || body.errorReportsEnabled !== true) delete body.errorReportsEnabled;
  if (draft.mode !== "prepare" || body.cloudStaffEmail !== true) delete body.cloudStaffEmail;
  if (draft.mode !== "demo") delete body.demoVenueNameSource;
  delete body.registeredAddress;
  return body as ProvisionBody;
}

/** Switching to or from Demo drops the venue's fiscal and imported values. */
function switchMode(
  draft: DeepPartial<ProvisionBody>,
  mode: ProvisionBody["mode"] | undefined,
): DeepPartial<ProvisionBody> {
  if (
    mode === undefined ||
    draft.mode === undefined ||
    mode === draft.mode ||
    (mode !== "demo" && draft.mode !== "demo")
  )
    return draft;
  const venue = { ...draft.venue };
  if (draft.mode === "demo" && draft.demoVenueNameSource === "automatic") delete venue.name;
  delete venue.taxId;
  delete venue.legalName;
  delete venue.seriesCode;
  delete venue.fullSeriesCode;
  delete venue.correctiveSeriesCode;
  delete venue.fullCorrectiveSeriesCode;
  delete venue.dayCutover;
  delete venue.invoiceLocales;
  const switched = { ...draft, venue };
  delete switched.demoVenueNameSource;
  delete switched.registeredAddress;
  delete switched.configurationImport;
  delete switched.newTaxpayer;
  delete switched.errorReportsEnabled;
  return switched;
}

/**
 * What an accepted fiscal test is bound to: the mode, the certificate (whose passphrase the server
 * needs to open it), and the four venue fields `fiscalReadinessInput` keys the stored result on. A
 * rejected or uncertain result came from a real submission built from the whole venue, so it is
 * bound to the whole venue.
 */
function fiscalTestInputs(
  draft: DeepPartial<ProvisionBody>,
  status: "accepted" | "rejected" | "uncertain" | undefined,
) {
  const venue = draft.venue;
  return {
    mode: draft.mode,
    aeatCert: draft.aeatCert,
    venue:
      status === "accepted"
        ? {
            country: venue?.country,
            taxId: venue?.taxId,
            legalName: venue?.legalName,
            fiscalTerritory: venue?.fiscalTerritory,
          }
        : venue,
  };
}

/** Text on screen is kept as a way to word it, so a language switch re-words it in place. */
type Message = () => string;

const say =
  (key: StringKey): Message =>
  () =>
    t(key);

const sayWith =
  (key: StringKey, params: Record<string, string | number>): Message =>
  () =>
    format(key, params);

const VENUE_NAME_READ_EVERY_MS = 1_000;
const VENUE_NAME_REREADS = 3;

/** The fields a new tax ID enters afresh rather than taking from the export. */
const TAXPAYER_FIELDS = [
  "taxId",
  "legalName",
  "taxpayerDomicile",
  "seriesCode",
  "fullSeriesCode",
  "correctiveSeriesCode",
  "fullCorrectiveSeriesCode",
] as const;

const CLAIM_VENUE_FIELDS = [
  "name",
  "fiscalTerritory",
  "invoiceLocales",
  "addressLine1",
  "addressLine2",
  "postalCode",
  "city",
  "province",
  "timeZone",
  "dayCutover",
] as const satisfies readonly (keyof VenueDraft)[];
const claimVenueFieldsComplete: [
  Exclude<
    keyof VenueDraft,
    | (typeof CLAIM_VENUE_FIELDS)[number]
    | "country"
    | "taxId"
    | "legalName"
    | "taxpayerDomicile"
    | "seriesCode"
    | "fullSeriesCode"
    | "correctiveSeriesCode"
    | "fullCorrectiveSeriesCode"
    | "admin"
    | "staffLanguage"
  >,
] extends [never]
  ? true
  : never = true;
void claimVenueFieldsComplete;

const FIRST_SETUP_ERROR_MESSAGES: Record<string, StringKey> = {
  "setup.owner_required": "shell.first_setup.owner_required",
  "setup.attempt_conflict": "shell.first_setup.attempt_conflict",
  "setup.attempt_uncertain": "shell.first_setup.attempt_uncertain",
  "setup.attempt_invalid": "shell.first_setup.attempt_invalid",
  "setup.start_again_incomplete": "shell.first_setup.start_again_incomplete",
  "setup.configuration_unreadable": "shell.first_setup.configuration_unreadable",
};
/** An attempt in one of these cannot be carried on from the page: only Start again or Recover remain. */
const pastActivation = (state: FirstSetupState | undefined) =>
  state !== undefined && ["activation-started", "committed", "publication"].includes(state.status);
/** The box refuses activation to these, whatever key a page holds: only Start again remains. */
const notCarriedOn = (state: FirstSetupState | undefined) =>
  state?.status === "abandoned" || state?.status === "uncertain";
/** A held attempt the box still lets this page carry on: before activation, with nothing to recover. */
const carriesOn = (session: FirstSetupSession | undefined) =>
  session?.state !== undefined &&
  !session.recoveryRequired &&
  (session.state.status === "claimed" || session.state.status === "consumption-intent");
const statusReadUnusable = (error: unknown) => {
  const code = (error as { code?: string } | null)?.code;
  return code === "setup.attempt_conflict" || code === "setup.attempt_invalid";
};
const inspectsAttempt = (session: FirstSetupSession, statusRefused: boolean) =>
  ((statusRefused || session.recoveryRequired) && !session.state) ||
  pastActivation(session.state) ||
  notCarriedOn(session.state);
/** Activation's refusals: a stored series pick found taken is told apart by its reason. */
function firstSetupErrorKey(error: unknown): StringKey | undefined {
  const { code, params } = (error ?? {}) as { code?: unknown; params?: Record<string, unknown> };
  if (typeof code !== "string") return undefined;
  if (code === "sif.allocation_invalid" && params?.reason === "minute_in_use")
    return "shell.first_setup.series_minute_taken";
  return FIRST_SETUP_ERROR_MESSAGES[code];
}
/** The box refused the stop from this page or over this connection, which deletes nothing. */
const stopNotAccepted = (code: unknown) =>
  code === "setup.owner_required" || code === "setup.connection_insecure";
/** Whether the page may ask the box what Start again would delete; the box decides the rest. */
const wipeOffered = (inspection: FirstSetupInspection) =>
  (inspection.setupRecordDamaged === true &&
    inspection.revision === null &&
    inspection.ownerGeneration === null) ||
  (inspection.pair === "valid" &&
    inspection.revision !== null &&
    inspection.ownerGeneration !== null);
/** Words for a setup request the box refused over a first setup this page does not hold. */
function firstSetupHeldWords(
  code: unknown,
  held:
    | "shell.provisioning.first_setup_held"
    | "shell.restore.first_setup_held"
    | "shell.reset.first_setup_held",
): Message | undefined {
  if (code === "setup.owner_required") return say("shell.setup_not_accepted");
  if (code === "setup.attempt_uncertain") return say(held);
  return undefined;
}
/** The restore and reset screens' words for a refusal their own buttons would only meet again. */
const restoreOrResetRefusalWords = (
  code: unknown,
  held: "shell.restore.first_setup_held" | "shell.reset.first_setup_held",
): Message | undefined =>
  firstSetupHeldWords(code, held) ??
  (code === "setup.attempt_conflict" ? say("shell.setup_conflict") : undefined);
const VENUE_ERROR_MESSAGES: Record<string, StringKey> = {
  "provisioning.territory_country_mismatch": "shell.venue_error.territory_country_mismatch",
  "provisioning.invalid_locales": "shell.venue_error.invalid_locales",
  "fiscal.regime_not_implemented": "shell.venue_error.regime_not_implemented",
};

/** This tab's join handle: only the tab holding it is shown the code and may finish the join. */
export const JOIN_HANDLE_KEY = "waitron-setup-join-handle";
/** The main box this tab's join asked, for the done and reset screens' link to its Servers page. */
export const JOIN_PRIMARY_KEY = "waitron-setup-join-primary";

/**
 * A refusal of the venue details, as the venue form shows it: under a field the form shows when the
 * refusal names one, otherwise above Next. Undefined for a refusal that is not about those details.
 */
function venueRefusal(error: unknown): { field: string } | { message: Message } | undefined {
  const { code, params } = (error ?? {}) as { code?: unknown; params?: { field?: unknown } };
  if (typeof code !== "string") return undefined;
  const field = typeof params?.field === "string" ? params.field : undefined;
  const venueData = code.startsWith("provisioning.") || code.startsWith("fiscal.");
  // The same list the venue form marks and explains from, so a path can never route back to a form
  // that has nothing to say about it.
  if (
    (venueData || code === "setup.request_invalid" || code === "venue.detail_invalid") &&
    field !== undefined &&
    Object.hasOwn(VENUE_SERVER_FIELDS, field)
  )
    return { field };
  if (!venueData) return undefined;
  const key = VENUE_ERROR_MESSAGES[code];
  return { message: key === undefined ? sayWith("shell.venue_error.other", { code }) : say(key) };
}

const ADOPT_ERROR_MESSAGES: Record<string, StringKey> = {
  ...FIRST_SETUP_ERROR_MESSAGES,
  "mirror.vault_not_empty": "shell.adopt.vault_not_empty",
  "mirror.vault_key_differs": "shell.adopt.vault_key_differs",
  "setup.not_ready": "shell.not_ready",
  "server.unreleased_build": "shell.adopt.unreleased_build",
  "mirror.environment_mismatch": "shell.adopt.environment_mismatch",
};

/**
 * A refusal of Finish joining in words, for the join screen to show when it has none of its own.
 */
function adoptErrorWords(code: string, params: Record<string, unknown> | undefined): Message {
  const manifestKey = manifestRefusalKey(code, params);
  if (manifestKey !== undefined) return say(manifestKey);
  const finishKey = finishRefusalKey({ code, params }, "shell.clock_step_unsaved");
  if (finishKey !== undefined) return say(finishKey);
  const { variable } = params ?? {};
  if (
    (code === "server.config_missing" || code === "server.config_invalid") &&
    typeof variable === "string"
  )
    return () =>
      format(
        code === "server.config_missing"
          ? "shell.adopt.setting_missing"
          : "shell.adopt.setting_unusable",
        { variable },
      );
  return say(ADOPT_ERROR_MESSAGES[code] ?? "shell.provision.failed");
}

/** A full disk's words say a restart frees space only where the server says it does. */
function diskFullKey(params: Record<string, unknown> | undefined): StringKey {
  return params?.restartDeletesLogs === true
    ? "shell.first_setup.disk_full"
    : "shell.first_setup.disk_full_restart_unknown";
}

/**
 * The repair page's steps before activation, the claim included; activation keeps the first-setup
 * map.
 */
function repairErrorKey(error: unknown): StringKey | undefined {
  const { code, params } = (error ?? {}) as { code?: string; params?: Record<string, unknown> };
  if (code === "storage.disk_full") return diskFullKey(params);
  return code === undefined ? undefined : FIRST_SETUP_ERROR_MESSAGES[code];
}

function unreadableSetupReply(error: unknown): boolean {
  const reply = error as Partial<ApiError> | null | undefined;
  return (
    reply?.unreadableReply === true || error instanceof TypeError || error instanceof SyntaxError
  );
}

type FirstSetupNoReply = "carryOnFailed" | "statusUnreadable" | "requestUnconfirmed";

function firstSetupReplyWords(
  error: unknown,
  key: StringKey | undefined,
  noReply: FirstSetupNoReply,
): Message {
  if (key !== undefined) return say(key);
  if (unreadableSetupReply(error)) return () => initialOwnerWords(currentLocale())[noReply];
  return say("shell.provision.failed");
}

/**
 * A finish that restarts into the full start (activation, provision, adopt, each restore) saves
 * the clock steps "This device" made first, and is refused while it cannot; pressing again retries.
 */
function finishRefusalKey(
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

const RESET_ERROR_MESSAGES: Record<string, StringKey> = {
  ...FIRST_SETUP_ERROR_MESSAGES,
  "setup.not_ready": "shell.not_ready",
};

/**
 * The field a refusal is about: named by the code itself, or by `setup.request_invalid`'s
 * `params.field` (the server's path for the field).
 */
function refusedField<F extends string>(
  code: unknown,
  params: Record<string, unknown> | undefined,
  byCode: Readonly<Record<string, F>>,
  byPath: Readonly<Record<string, F>>,
): F | undefined {
  if (code === "setup.request_invalid") {
    const path = params?.field;
    return typeof path === "string" && Object.hasOwn(byPath, path) ? byPath[path] : undefined;
  }
  return typeof code === "string" && Object.hasOwn(byCode, code) ? byCode[code] : undefined;
}

function withoutRecoveryCredentials<T extends RecoveryRestoreCredentials>(
  request: T,
): Omit<T, keyof RecoveryRestoreCredentials> {
  const kept: Partial<T> = { ...request };
  delete kept.nodeRecoverySecret;
  delete kept.recoveryOperation;
  delete kept.recoveryContext;
  return kept as Omit<T, keyof RecoveryRestoreCredentials>;
}

function recoveryCredentials({
  recoveryOperation,
  nodeRecoverySecret,
  recoveryContext,
}: RecoveryRestoreCredentials): RecoveryRestoreCredentials {
  return {
    recoveryOperation,
    nodeRecoverySecret,
    ...(recoveryContext === undefined ? {} : { recoveryContext }),
  };
}

const RESTORE_FIELD_CODES: Record<string, RestoreField> = {
  "promotion.break_glass_invalid": "nodeRecoverySecret",
  "recovery.passphrase_invalid": "file",
  "restore.drive_file_unreadable": "file",
};

const RESTORE_FIELD_PATHS: Record<string, RestoreField> = {
  recoveryOperation: "recoveryOperation",
  nodeRecoverySecret: "nodeRecoverySecret",
  file: "file",
  masterKey: "masterKey",
};

/** A master key that does not open the file is refused naming the file's key number. One that
 * opens it but is not the copy's current master key is refused naming the current one, without a
 * key number: that key goes in a second field, while the file's stays in the first. */
function restoreRefusedField(
  code: unknown,
  params: Record<string, unknown> | undefined,
  request: RestoreRequestDetail,
): RestoreField | undefined {
  return code === "promotion.break_glass_invalid" &&
    (params?.keyNumber !== undefined ||
      (params?.keyName === undefined && request.nodeRecoverySecret === request.masterKey))
    ? "masterKey"
    : refusedField(code, params, RESTORE_FIELD_CODES, RESTORE_FIELD_PATHS);
}

const BUCKET_FIELD_CODES: Record<string, BucketField> = {
  "promotion.break_glass_invalid": "nodeRecoverySecret",
};

const BUCKET_FIELD_PATHS: Record<string, BucketField> = {
  recoveryOperation: "recoveryOperation",
  nodeRecoverySecret: "nodeRecoverySecret",
  masterKey: "masterKey",
  endpoint: "endpoint",
  bucket: "bucket",
  region: "region",
  prefix: "prefix",
  accessKeyId: "accessKeyId",
  secretAccessKey: "secretAccessKey",
  oldBoxGone: "oldBoxGone",
  venueConfirmed: "venueConfirmed",
};

const CLOUD_FIELD_PATHS: Record<string, CloudField> = {
  masterKey: "masterKey",
  recoveryOperation: "recoveryOperation",
  nodeRecoverySecret: "nodeRecoverySecret",
  oldBoxGone: "oldBoxGone",
};

const RESTORE_FIELD_CHECKS: Record<RestoreField, StringKey> = {
  recoveryOperation: "restore.allocation_invalid",
  nodeRecoverySecret: "restore.allocation_key_missing",
  file: "restore.check.backup_file",
  masterKey: "restore.check.master_key",
};

const BUCKET_FIELD_CHECKS: Record<BucketField, StringKey> = {
  recoveryOperation: "restore.allocation_invalid",
  nodeRecoverySecret: "restore.allocation_key_missing",
  masterKey: "restore.check.master_key",
  endpoint: "restore_bucket.check.bucket",
  bucket: "restore_bucket.check.bucket",
  region: "restore_bucket.check.bucket",
  prefix: "restore_bucket.check.bucket",
  accessKeyId: "restore_bucket.check.bucket",
  secretAccessKey: "restore_bucket.check.bucket",
  oldBoxGone: "restore_bucket.check.old_box",
  venueConfirmed: "restore_bucket.check.venue",
};

/** Keyed by the field the refusal names; `pointId` is not a field the screen shows. */
const CLOUD_FIELD_CHECKS: Record<CloudField | "pointId", StringKey> = {
  masterKey: "restore.check.master_key",
  recoveryOperation: "restore.allocation_invalid",
  nodeRecoverySecret: "restore.allocation_key_missing",
  pointId: "cloud_restore.check.point",
  oldBoxGone: "cloud_restore.check.old_box",
};

/** The owner's words for each refusal a rebuild from the bucket can meet whose params add nothing. */
const BUCKET_ERROR_MESSAGES: Record<string, StringKey> = {
  ...FIRST_SETUP_ERROR_MESSAGES,
  "restore.copy_changed": "shell.bucket.copy_changed",
  "restore.stream_folder_required": "restore_bucket.folder_required",
  "restore.stream_pointer_missing": "shell.bucket.pointer_missing",
  "restore.stream_pointer_unverified": "shell.bucket.pointer_unverified",
  "backup.stream_pointer_invalid": "shell.bucket.pointer_invalid",
  "restore.stream_integrity_failed": "shell.bucket.integrity_failed",
  "restore.stream_state_missing": "shell.bucket.state_missing",
  "restore.identity_unknown": "shell.bucket.identity_unknown",
  "restore.administrator_password_missing": "shell.restore.administrator_password_missing",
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

/**
 * Cloud restore refusals that pressing Restore again cannot fix. The recovery key comes from the
 * Cloud grant, not from the owner, and the environment is always preproduction
 * (`createCloudRecoveryClient`, apps/server/src/cloud-recovery.ts), so the owner can correct
 * neither here.
 */
const CLOUD_ERROR_MESSAGES: Record<string, StringKey> = {
  "restore.archive_resource_limit": "shell.restore.archive_resource_limit",
  ...FIRST_SETUP_ERROR_MESSAGES,
  "restore.schema_too_new": "shell.cloud.other_version",
  "provisioning.database_ahead": "shell.cloud.other_version",
  "restore.administrator_password_missing": "shell.restore.administrator_password_missing",
  "recovery.passphrase_invalid": "shell.cloud.unopenable",
  "backup.artifact_invalid": "shell.cloud.unopenable",
  "backup.archive_invalid": "shell.cloud.unopenable",
  "backup.archive_key_invalid": "shell.cloud.unopenable",
  "restore.environment_mismatch": "shell.cloud.environment_mismatch",
};

/** The sentence for a bucket refusal the screen does not answer with a question of its own. */
function manifestRefusalKey(
  code: unknown,
  params: Record<string, unknown> | undefined,
): StringKey | undefined {
  return code === "restore.manifest_invalid"
    ? params?.reason === "unsupported"
      ? "shell.restore.manifest_unsupported"
      : "shell.restore.manifest_invalid"
    : undefined;
}

/** A master key refused by a box that named the key to use: the field's own line, naming it. */
function keyNamedInRefusal(
  code: unknown,
  params: Record<string, unknown> | undefined,
): Message | undefined {
  const keyName = refusedKeyName({ code, params });
  return keyName === undefined ? undefined : () => masterKeyFieldWords().wrongKey(keyName);
}

function describeBucketRefusal(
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
  if (code === "restore.stream_venue_unconfirmed") return say("shell.bucket.venue_unconfirmed");
  const key = BUCKET_ERROR_MESSAGES[code];
  return key === undefined ? sayWith("shell.bucket.refused_code", { code }) : say(key);
}

const CONFIGURATION_NAME_MESSAGES: Record<string, StringKey> = {
  "category.name_taken": "shell.configuration.category_name_taken",
  "product.name_taken": "shell.configuration.product_name_taken",
};

const isName = (value: unknown): value is string => typeof value === "string" && value !== "";

const PRIVACY_CONTACT_MESSAGES: Record<string, { invalid: StringKey; tooLong: StringKey }> = {
  privacyNoticeUrl: {
    invalid: "shell.configuration.privacy_notice_url_invalid",
    tooLong: "shell.configuration.privacy_notice_url_too_long",
  },
  privacyEmail: {
    invalid: "shell.configuration.privacy_email_invalid",
    tooLong: "shell.configuration.privacy_email_too_long",
  },
};

const CONFIGURATION_REFUSAL_MESSAGES: Record<string, StringKey> = {
  "backup.archive_invalid": "shell.configuration.unreadable",
  "backup.artifact_invalid": "shell.configuration.unreadable",
  "content.language_invalid": "shell.configuration.language_invalid",
  "content.languages_invalid": "shell.configuration.language_invalid",
  "image.invalid_metadata": "shell.configuration.image_invalid",
  "restore.archive_resource_limit": "shell.configuration.import_limit",
  "service_zone.not_found": "shell.configuration.department_deleted",
  "setup.already_provisioning": "shell.already_provisioning",
  "setup.not_ready": "shell.not_ready",
  "storage.disk_full": "shell.configuration.disk_full",
  "venue.detail_invalid": "shell.configuration.venue_invalid",
};

function describeConfigurationRefusal(error: unknown): Message {
  const { code, params } = (error ?? {}) as ApiError;
  if (code === "recovery.passphrase_invalid") return say("shell.configuration.passphrase_invalid");
  if (code === "setup.configuration_outdated") return say("shell.configuration.outdated");
  if (code === "setup.configuration_unreadable") return say("shell.configuration.unreadable");
  if (code === "setup.request_invalid") {
    switch (params?.field) {
      case "artifact":
        return say("shell.configuration.file_rejected");
      case "departments.active":
        return say("shell.configuration.department_deleted");
      case "floor_plan_tables.counter_zone":
        return say("shell.configuration.counter_tables");
      case "floor_zones.active":
        return say("shell.configuration.zone_deleted");
      default:
        return say("shell.configuration.request_invalid");
    }
  }
  if (code === "setup.configuration_newer" || code === "setup.configuration_parts_differ") {
    return say("shell.configuration.newer");
  }
  if (code === "venue.detail_invalid" && typeof params?.field === "string") {
    const privacy = Object.hasOwn(PRIVACY_CONTACT_MESSAGES, params.field)
      ? PRIVACY_CONTACT_MESSAGES[params.field]
      : undefined;
    if (privacy !== undefined)
      return say(params.reason === "length" ? privacy.tooLong : privacy.invalid);
  }
  if (typeof code === "string") {
    if (Object.hasOwn(CONFIGURATION_NAME_MESSAGES, code)) {
      const name = params?.name;
      return isName(name)
        ? sayWith(CONFIGURATION_NAME_MESSAGES[code]!, { name })
        : say("shell.configuration.duplicate_names");
    }
    if (Object.hasOwn(CONFIGURATION_REFUSAL_MESSAGES, code)) {
      return say(CONFIGURATION_REFUSAL_MESSAGES[code]!);
    }
  }
  return say("shell.configuration.failed");
}

/** The restored copy's names, when the refusal carries all three and a tax id to confirm. */
function venueToConfirm(params: Record<string, unknown> | undefined): RestoredVenue | undefined {
  const { legalName, taxId, venueName } = params ?? {};
  if (typeof legalName !== "string" || typeof taxId !== "string") return undefined;
  if (typeof venueName !== "string" || taxId === "") return undefined;
  return { legalName, taxId, venueName };
}

/** Held as one value because the message and whether to offer a retry answer the same check. */
interface ConnectionFailure {
  message: Message;
  /** False when retrying is pointless, so the screen drops its Continue action entirely. */
  canRetry: boolean;
}

/**
 * `fetch` rejects when nothing answers, and `SetupApi` rejects with a `status` when the server did,
 * so a status means an HTTP server answered. A 404 tells us the setup route was unavailable at this
 * address, including when a proxy or a different server answers.
 */
function describeConnectionFailure(error: unknown): ConnectionFailure {
  const status = (error as { status?: number } | null)?.status;
  if (status === 404)
    return { message: say("shell.connection.setup_unavailable"), canRetry: false };
  if (status !== undefined)
    return { message: say("shell.connection.server_problem"), canRetry: true };
  return { message: say("shell.connection.unreachable"), canRetry: true };
}

registerIcons(DROPDOWN_ICONS);

/**
 * The wizard's root. It owns the injected {@link SetupApi} and the request {@link SetupApp.draft}
 * each screen contributes a slice of through `setup-patch`.
 */
@customElement("setup-app")
export class SetupApp extends LitElement {
  static override styles = [
    baseStyles,
    pageTitleStyles,
    helpLinkStyles,
    css`
      /* Keeps the card's margins inside the wizard rather than collapsing into the page's. */
      :host {
        display: flow-root;
      }

      main {
        box-sizing: border-box;
        width: min(calc(var(--wt-space-6) * 22), calc(100% - 2 * var(--wt-modal-inline-margin)));
        margin: var(--wt-space-5) auto;
        padding: var(--wt-space-5) var(--wt-modal-inline-padding);
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-lg);
        background: var(--wt-color-surface-raised);
        --wt-form-actions-surface: var(--wt-color-surface-raised);
      }

      main > header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: var(--wt-space-3);
      }

      .header-controls {
        margin-inline-start: auto;
        display: flex;
        align-items: center;
        gap: var(--wt-space-1);
      }

      @media (max-width: 40rem) {
        setup-problem-report {
          order: 1;
          flex-basis: 100%;
        }

        wt-language-chooser::part(name) {
          display: none;
        }

        wt-language-chooser::part(code) {
          display: inline;
        }
      }

      .missing-actions {
        display: flex;
        flex-wrap: wrap;
        gap: var(--wt-space-2);
        margin-block-end: var(--wt-space-2);
      }

      /* Keeps a wrapped row of the repair page's buttons, and a form's button row, off the row above. */
      section > wt-button,
      section > wt-form-actions {
        margin-block-end: var(--wt-space-1);
      }

      /* The row wraps as if the logo were at its narrowest, then the logo grows into the spare room
         up to its full size, so a longer translation shrinks the logo before it pushes the
         controls onto a second row. */
      .logo {
        flex: 1 0 calc(var(--wt-space-6) * 5);
        max-width: calc(var(--wt-space-6) * 27 / 4);
      }

      @media (max-width: 40rem) {
        .logo {
          flex-grow: 0;
        }
      }
    `,
  ];

  @property({ attribute: false }) api!: SetupApi;

  @property({ attribute: false }) browserLanguages: readonly string[] = navigator.languages;

  /** Held for the page's life only: a reload goes back to the browser's languages. */
  #localeChosen = false;

  #cloudSignInAvailable = false;
  @state() private cloudAddressProvider?: AddressLookupProvider;
  #addressLoad?: Promise<AddressLookupProvider | undefined>;
  @state() private cloudStaffEmailCheck?: CloudStaffEmailCheck;
  #staffEmailLoad?: Promise<CloudStaffEmailCheck>;

  #loadCloudStaffEmail(): void {
    this.#staffEmailLoad = undefined;
    if (this.screen !== "email") return;
    if (this.draft.mode !== "prepare" || this.developmentMode) {
      this.cloudStaffEmailCheck = undefined;
      return;
    }
    if (this.draft.configurationImport) {
      this.cloudStaffEmailCheck = "imported";
      return;
    }
    if (!this.#cloudSignInAvailable) {
      this.cloudStaffEmailCheck = "not-configured";
      return;
    }
    const tab = this.#cloudSignInTab;
    if (!tab) {
      this.cloudStaffEmailCheck = "signed-out";
      return;
    }
    this.cloudStaffEmailCheck = "checking";
    const pending = this.api
      .cloudStaffEmailStatus(tab)
      .then<CloudStaffEmailCheck>(({ status }) =>
        status === "available" || status === "unavailable" || status === "expired"
          ? status
          : "failed",
      )
      .catch((error: ApiError | undefined): CloudStaffEmailCheck =>
        error?.code === "setup.owner_required" || error?.code === "cloud.binding_conflict"
          ? "expired"
          : "failed",
      );
    this.#staffEmailLoad = pending;
    void pending.then((status) => {
      if (this.isConnected && this.screen === "email" && this.#staffEmailLoad === pending)
        this.cloudStaffEmailCheck = status;
    });
  }

  #loadCloudAddressProvider(): void {
    this.cloudAddressProvider = undefined;
    const tab =
      this.screen === "venue" && !this.draft.configurationImport ? this.#cloudSignInTab : undefined;
    const pending =
      tab && this.draft.mode !== "demo"
        ? setupCloudAddressProvider(this.api, tab, setupLocale).catch(() => undefined)
        : undefined;
    this.#addressLoad = pending;
    void pending?.then((provider) => {
      if (this.isConnected && this.#addressLoad === pending) this.cloudAddressProvider = provider;
    });
  }

  get #cloudSignInTab(): string | undefined {
    if (this.#cloudSignInAvailable)
      return sessionStorage.getItem("waitron-setup-cloud-signed-in") ?? undefined;
  }
  @state() private cloudSignInError = false;
  @state() private adminRefusal?: Message;
  #cloudAdminTab?: string;
  #cloudOfferedAfterAdmin = false;

  #resumeCloudSignIn(): boolean {
    if (!this.#cloudSignInAvailable) return false;
    const outcome = sessionStorage.getItem("waitron-setup-cloud-result");
    if (!outcome) return false;
    sessionStorage.removeItem("waitron-setup-cloud-result");
    const saved = sessionStorage.getItem("waitron-setup-cloud-return");
    sessionStorage.removeItem("waitron-setup-cloud-return");
    if (!saved) return false;
    let data: { mode?: unknown; locale?: unknown; admin?: Record<string, unknown> };
    try {
      data = JSON.parse(saved);
    } catch {
      return false;
    }
    if (!data) return false;
    const { mode, locale, admin } = data;
    if (mode !== "prepare" && (mode !== "live" || !this.developmentMode)) return false;
    if (typeof locale === "string") {
      this.#localeChosen = true;
      setLocale(locale);
    }
    this.draft = { mode };
    const tab = sessionStorage.getItem("waitron-setup-cloud-tab");
    if (
      tab &&
      admin &&
      typeof admin.firstNames === "string" &&
      typeof admin.lastNames === "string" &&
      typeof admin.displayName === "string" &&
      typeof admin.email === "string"
    ) {
      this.#cloudAdminTab = tab;
      this.draft = {
        mode,
        venue: {
          admin: {
            firstNames: admin.firstNames,
            lastNames: admin.lastNames,
            displayName: admin.displayName,
            email: admin.email,
            password: "",
            pin: "",
          },
        },
      };
    }
    if (outcome === "signed-in") {
      if (tab) sessionStorage.setItem("waitron-setup-cloud-signed-in", tab);
      this.#cloudOfferedAfterAdmin = this.#cloudAdminTab !== undefined;
      this.screen = this.#cloudOfferedAfterAdmin ? "venue" : "admin";
    } else {
      this.cloudSignInError = outcome !== "cancelled";
      this.screen = "cloud-sign-in";
    }
    return true;
  }

  async #startCloudSignIn(isCurrent: () => boolean): Promise<void> {
    const tab = sessionStorage.getItem("waitron-setup-cloud-tab") ?? crypto.randomUUID();
    sessionStorage.setItem("waitron-setup-cloud-tab", tab);
    const admin = this.draft.venue?.admin;
    if (!admin) return;
    let authorizationUrl: string | undefined;
    try {
      ({ authorizationUrl } = await this.api.startCloudSignIn(tab, admin));
    } catch (error) {
      const refusal = error as ApiError | undefined;
      if (
        isCurrent() &&
        this.#cloudAdminTab &&
        refusal?.code === "setup.request_invalid" &&
        (refusal.params?.field === "admin.password" || refusal.params?.field === "admin.pin")
      ) {
        this.#cloudOfferedAfterAdmin = false;
        this.#reenterCloudAdmin();
        return;
      }
      throw error;
    }
    if (!isCurrent()) return;
    this.#cloudAdminTab = tab;
    this.draft = {
      ...this.draft,
      venue: { ...this.draft.venue, admin: { ...admin, password: "", pin: "" } },
    };
    this.#rootBaseline = structuredClone(this.draft);
    this.#rootScope?.commit(this.#rootBaseline);
    if (authorizationUrl === undefined) {
      sessionStorage.setItem("waitron-setup-cloud-signed-in", tab);
      this.#goto("venue");
      return;
    }
    sessionStorage.setItem(
      "waitron-setup-cloud-return",
      JSON.stringify({
        mode: this.draft.mode,
        admin: {
          firstNames: admin.firstNames,
          lastNames: admin.lastNames,
          displayName: admin.displayName,
          email: admin.email,
        },
        ...(this.#localeChosen ? { locale: currentLocale() } : {}),
      }),
    );
    location.assign(authorizationUrl);
  }

  readonly #theme = new ThemeChoiceController(this);
  readonly #themeLabelsFor = themeLabelsPerLocale(() => ({
    theme: t("shell.theme.label"),
    light: t("shell.theme.light"),
    dark: t("shell.theme.dark"),
    device: t("shell.theme.device"),
  }));

  constructor() {
    super();
    this.addEventListener(THEME_SELECTED_EVENT, applyThemePick);
    new LocaleChangeController(this, () => {
      document.documentElement.lang = currentLocale();
      document.title = t("shell.document_title");
      this.requestUpdate();
    });
  }

  override connectedCallback(): void {
    super.connectedCallback();
    if (!this.#localeChosen) setLocale(matchBrowserLocale(this.browserLanguages));
    if (this.#rootBaseline) this.#registerRoot();
  }

  #onLocaleSelected(event: CustomEvent<{ code: string }>): void {
    this.#localeChosen = true;
    setLocale(event.detail.code);
  }

  /** Certificate setup precedes collecting credentials and business details. */
  @state() private screen: Screen = "connection";
  /** The ⓘ that opened About Waitron, `null` while it is closed. */
  @state() private aboutOpener: HTMLElement | null = null;
  /** Cleared while a fresh check is in flight, so an answer never outlives the check it answered. */
  @state() private connectionFailure?: ConnectionFailure;
  @state() private connectionChecking = false;
  #connectionGeneration = 0;

  @state() private installationOrigin?: "usb";
  @state() private boxAddress?: string;
  @state() private environment?: "production" | "preproduction";
  @state() private developmentMode = false;
  @state() private errorReportExample?: string;

  @state() private otherBoxFound = false;
  /** The venue-name watch's state as last read; "not-asked" until the box's first ask finishes. */
  #venueName?: VenueNameState;
  #venueNameTimer?: ReturnType<typeof setTimeout>;
  /** Bumped by every showing and leaving of the first page, so a reply sent before it is dropped. */
  #venueNameVisit = 0;
  /** Set when the load's own read opens the first page, so that showing does not read twice. */
  #venueNameJustRead = false;

  /** Seeded with the defaults every ES deli shares, so a screen only has to collect what differs. */
  @state() private draft: DeepPartial<ProvisionBody> = {
    venue: {
      country: "ES",
      fiscalTerritory: "ES-common",
      timeZone: "Europe/Madrid",
      invoiceLocales: ["es-ES"],
    },
  };

  #certificateIdentity?: CertificateIdentity;
  #checkingCertificateBeforeVenue = false;

  get #certificateFirst(): boolean {
    return (
      this.draft.mode === "live" &&
      !this.developmentMode &&
      !this.draft.configurationImport &&
      (this.draft.venue?.fiscalTerritory ?? "ES-common") === "ES-common" &&
      (!this.#firstSession?.state || this.#firstReplacing)
    );
  }

  async #inspectCertificate(cert: AeatCertDraft, current: () => boolean): Promise<boolean> {
    let identity: CertificateIdentity;
    try {
      identity = await this.api.inspectCertificate("ES-common", cert);
    } catch (error) {
      const { code } = (error ?? {}) as Partial<ApiError>;
      if (
        !statusReadUnusable(error) &&
        code !== "setup.attempt_uncertain" &&
        code !== "setup.start_again_incomplete"
      )
        throw error;
      if (current() && this.screen === "cert" && this.#certificateFirst)
        await this.#reconnectFirstSetup();
      return false;
    }
    if (!current() || this.screen !== "cert" || !this.#certificateFirst) return false;
    const previous = this.#certificateIdentity;
    const venue = { ...this.draft.venue };
    if (identity.taxId !== null) {
      const validated = getVenueSetupCountryPack("ES")?.taxIdentifier?.validate(identity.taxId);
      if (!validated?.valid)
        throw {
          code: "setup.certificate_refused",
          params: { field: "pfxBase64", reason: "invalid_tax_id" },
        };
      identity.taxId = validated.normalized;
    }
    const sameReplacementTaxId =
      this.#firstReplacing && identity.taxId !== null && venue.taxId === identity.taxId;
    const sameIdentity =
      previous?.taxId === identity.taxId && previous.legalName === identity.legalName;
    if (identity.taxId !== null) venue.taxId = identity.taxId;
    else if (previous?.taxId) delete venue.taxId;
    if (!sameIdentity && !sameReplacementTaxId) {
      if (identity.legalName) venue.legalName = identity.legalName;
      else if (previous?.legalName || (this.#firstReplacing && identity.taxId !== null))
        delete venue.legalName;
    }
    this.#certificateIdentity = identity;
    this.draft = { ...this.draft, venue };
    return true;
  }

  #clearInspectedCertificate(): void {
    const previous = this.#certificateIdentity;
    this.#certificateIdentity = undefined;
    const venue = { ...this.draft.venue };
    if (previous?.taxId) delete venue.taxId;
    if (previous?.legalName && venue.legalName === previous.legalName) delete venue.legalName;
    const draft = { ...this.draft, venue };
    delete draft.aeatCert;
    this.draft = draft;
  }

  #rootBaseline?: DeepPartial<ProvisionBody>;
  #rootScope?: DraftScope<DeepPartial<ProvisionBody>>;
  #rootGeneration = 0;

  override disconnectedCallback(): void {
    ++this.#rootGeneration;
    ++this.#firstGeneration;
    void this.#firstSession?.dispose();
    this.#firstSession = undefined;
    this.firstOwnerBusy = false;
    this.firstInspection = undefined;
    this.firstRestartConfirm = false;
    this.firstRetireConfirmed = false;
    this.firstRestarting = false;
    this.firstStopped = false;
    this.#closeWipe();
    this.#afterWipe = undefined;
    this.firstWipeError = undefined;
    ++this.#cloudRecoveryAttempt;
    this.cloudRecoveryBusy = false;
    this.#rootScope?.dispose();
    this.#rootScope = undefined;
    this.#stopVenueNameReads();
    super.disconnectedCallback();
  }

  #applyVenueName(state: VenueNameState | undefined): void {
    this.#venueName = state;
    this.otherBoxFound = state === "other-box-answers";
  }

  /**
   * Each showing of the first page reads the answer afresh, since the box's watch asks again every
   * 30 to 40 seconds (`VENUE_NAME_ASK_INTERVAL_MS` in the server's `mdns.ts`). The box's first ask takes
   * about two seconds (`askedAndHeardOthers`'s time limit), so a page that loads sooner reads
   * "not-asked"; a box with its LAN answer off never asks, so the re-reads are bounded rather than
   * kept up until an answer comes.
   */
  #startVenueNameReads(): void {
    this.#stopVenueNameReads();
    const justRead = this.#venueNameJustRead;
    this.#venueNameJustRead = false;
    if (this.screen !== "mode" || !this.isConnected) return;
    const visit = this.#venueNameVisit;
    const live = () => visit === this.#venueNameVisit;
    const next = (left: number) => {
      if (this.#venueName !== "not-asked" || left === 0) return;
      this.#venueNameTimer = setTimeout(() => {
        this.#venueNameTimer = undefined;
        read(left - 1);
      }, VENUE_NAME_READ_EVERY_MS);
    };
    const read = (left: number) => {
      void this.api.getDiscovery().then(
        (discovery) => {
          if (!live()) return;
          this.#applyVenueName(discovery.venueName);
          next(left);
        },
        () => {
          if (live()) next(left);
        },
      );
    };
    if (justRead) next(VENUE_NAME_REREADS);
    else read(VENUE_NAME_REREADS);
  }

  #stopVenueNameReads(): void {
    ++this.#venueNameVisit;
    clearTimeout(this.#venueNameTimer);
    this.#venueNameTimer = undefined;
  }

  #registerRoot(): void {
    if (this.#rootScope || !this.isConnected) return;
    this.#rootBaseline ??= structuredClone(this.draft);
    this.#rootScope = this.leave.coordinator.register({
      id: this,
      current: () => this.draft,
      snapshot: (draft) => structuredClone(draft),
      equal: (a, b) => sameDraftValue(assembleBody(a), assembleBody(b)),
      restore: (draft) => {
        if (draft.aeatCert === undefined) this.#certificateIdentity = undefined;
        this.draft = draft;
      },
    });
    this.#rootScope.commit(this.#rootBaseline);
  }

  @state() private reviewError?: Message;

  @state() private venueError?: Message;

  /**
   * Cleared everywhere {@link SetupApp.venueError} is: a mark surviving into the next attempt would
   * leave a field red on a value the operator has already corrected.
   */
  @state() private venueInvalidField?: string;

  /** A new object for every refusal of Finish joining, which is how the join screen sees it. */
  @state() private joinRefusal?: { code: string; params?: Record<string, unknown> };
  @state() private connectError?: Message;
  @state() private restoreError?: Message;
  @state() private restoreInvalidField?: RestoreField;
  /** Set from `restore.stream_source_live`/`restore.stream_source_unchecked` on the archive path. */
  @state() private restoreLiveSince?: string;
  @state() private restoreLiveUnknown = false;
  /** Handed back to the archive screen with a refusal, so the owner's entries are kept. */
  @state() private restoreRequest?: KeptRestoreRequest;
  #archiveRestoreAttempt = 0;
  #bucketRestoreAttempt = 0;
  @state() private bucketRestoreError?: Message;
  @state() private bucketInvalidField?: BucketField;
  @state() private bucketLiveSince?: string;
  @state() private bucketLiveUnknown = false;
  @state() private bucketVenue?: RestoredVenue;
  /** Held only in this tab’s memory. */
  @state() private bucketRequest?: KeptBucketRestoreRequest;
  /** Kept apart from the other outcomes because the done screen's copy depends on which path ran. */
  @state() private restored: "bucket" | "archive" | "cloud" | undefined;
  @state() private recoveryPackPdf?: string;
  @state() private masterKey?: string;
  @state() private masterKeyName?: string;
  @state() private cloudRecoveryView?: CloudRecoveryView;
  @state() private cloudRecoveryError?: Message;
  @state() private cloudInvalidField?: CloudField;
  @state() private cloudRecoveryBusy = false;
  @state() private cloudRetryConfirmation?: CloudRestoreConfirmation;
  #cloudRecoveryAttempt = 0;
  /** Set from `restore.stream_source_live`/`restore.stream_source_unchecked` on the Cloud path. */
  @state() private cloudLiveSince?: string;
  @state() private cloudLiveUnknown = false;
  @state() private configurationError?: {
    code?: string;
    message: Message;
    request: ConfigurationRequestDetail;
  };
  @state() private configurationPreview?: ConfigurationPreview;
  @state() private fiscalTestStatus?: "accepted" | "rejected" | "uncertain";
  @state() private fiscalTestRejections: { code: string | null; message: string | null }[] = [];
  @state() private fiscalTestRunning = false;
  @state() private fiscalTestError?: Message;
  @state() private certificateRefusal?: CertificateRefusal;
  #fiscalTestGeneration = 0;
  @state() private emailError?: Message;

  @state() private cloudStaffEmailUnavailable = false;
  /** This box's address for the QR label or the Servers row after an interrupted join. */
  @state() private contactUrl?: string;

  @state() private mirrorJoin = false;

  @state() private primaryServersUrl?: string;

  /** `undefined` while a request is in flight, which the provisioning screen shows as such. */
  @state() private provisionMessage?: Message;

  @state() private provisionCanRetry = false;

  /** Set only on a terminal failure, which also clears {@link SetupApp.provisionCanRetry}. */
  @state() private provisionReloadLabel?: Message;

  /** Set only for an adopt that stopped partway, the one state the reset screen can clear. */
  @state() private provisionCanReset = false;

  @state() private resetBusy = false;
  @state() private resetError?: Message;
  @state() private resetOutcome?: { kind: ResetScreenOutcome["kind"]; message: Message };

  override firstUpdated(): void {
    void this.#boot();
  }

  /** Late initial reads must not overwrite a newer user-initiated connection check. */
  async #boot(): Promise<void> {
    const generation = ++this.#connectionGeneration;
    try {
      const [status, discovery] = await Promise.all([
        this.api.getStatus(),
        this.api.getDiscovery(),
      ]);
      if (!this.isConnected || generation !== this.#connectionGeneration) return;
      this.#cloudSignInAvailable = status.cloudSignInAvailable === true;
      this.installationOrigin = status.installationOrigin;
      this.environment = status.environment;
      this.developmentMode = status.developmentMode === true;
      this.errorReportExample = status.errorReportExample;
      this.boxAddress = discovery.ipUrls?.[0] ?? discovery.hostnameUrl;
      this.#applyVenueName(discovery.venueName);
      const first = await this.api.firstSetupStatus();
      if (!this.isConnected || generation !== this.#connectionGeneration) return;
      if (first.claimed || first.conflict) {
        try {
          await this.#resumeFirstSession(
            () => this.isConnected && generation === this.#connectionGeneration,
          );
        } catch (error) {
          if (this.isConnected && generation === this.#connectionGeneration) {
            this.screen = "first-owner";
            this.firstOwnerError = this.#describeRepairError(error, "statusUnreadable");
          }
          throw error;
        }
      } else if (status.interruptedAdopt !== undefined) {
        this.#offerReset(status.interruptedAdopt.contactUrl);
      } else if (
        !this.#resumeCloudSignIn() &&
        this.screen === "connection" &&
        !discovery.caDownloadAvailable
      ) {
        this.#venueNameJustRead = true;
        this.screen = "mode";
      }
    } catch (error) {
      this.#recordConnectionFailure(error, generation);
    }
  }

  #recordConnectionFailure(error: unknown, generation: number): void {
    if (!this.isConnected || generation !== this.#connectionGeneration) return;
    const code = (error as { code?: string } | null)?.code;
    if (code !== undefined && FIRST_SETUP_ERROR_MESSAGES[code] !== undefined) {
      this.firstOwnerError = this.#describeFirstError(error, "read");
      this.screen = "first-owner";
    } else this.connectionFailure = describeConnectionFailure(error);
  }

  /** `join` goes on as the mode screen's Join or recover choice does, through `#requestModeChoice`. */
  async #continueConnection(next: "mode" | "join" = "mode"): Promise<void> {
    if (this.connectionChecking) return;
    const generation = ++this.#connectionGeneration;
    this.connectionChecking = true;
    this.connectionFailure = undefined;
    try {
      const status = await this.api.getStatus();
      if (!this.isConnected || generation !== this.#connectionGeneration) return;
      this.#cloudSignInAvailable = status.cloudSignInAvailable === true;
      this.installationOrigin = status.installationOrigin;
      this.environment = status.environment;
      this.developmentMode = status.developmentMode === true;
      this.errorReportExample = status.errorReportExample;
      const first = await this.api.firstSetupStatus();
      if (!this.isConnected || generation !== this.#connectionGeneration) return;
      if (first.claimed || first.conflict) {
        try {
          await this.#resumeFirstSession(
            () => this.isConnected && generation === this.#connectionGeneration,
          );
        } catch (error) {
          if (this.isConnected && generation === this.#connectionGeneration) {
            this.screen = "first-owner";
            this.firstOwnerError = this.#describeRepairError(error, "statusUnreadable");
          }
          throw error;
        }
      } else if (status.interruptedAdopt !== undefined) {
        this.#offerReset(status.interruptedAdopt.contactUrl);
      } else if (next === "join") {
        this.#joinAbort.abort();
        this.#joinAbort = new AbortController();
        this.#requestModeChoice(undefined, () => this.#navigateTo("role"), this.#joinAbort.signal);
      } else this.screen = "mode";
    } catch (error) {
      this.#recordConnectionFailure(error, generation);
    } finally {
      if (generation === this.#connectionGeneration) this.connectionChecking = false;
    }
  }

  #onPatch(event: CustomEvent<{ patch: DeepPartial<ProvisionBody> }>): void {
    event.stopPropagation();
    if (!this.isConnected) return;
    if (
      this.#firstSession?.state &&
      !this.#firstReplacing &&
      (event.detail.patch.venue !== undefined || event.detail.patch.mode !== undefined)
    ) {
      this.firstOwnerError = this.#frozenDetailsWords();
      this.screen = "first-owner";
      return;
    }
    this.#registerRoot();
    const before = this.draft;
    const { mode, configurationImport } = event.detail.patch;
    if (
      configurationImport === false ||
      (mode !== undefined && mode !== before.mode && this.#certificateIdentity)
    )
      this.#clearInspectedCertificate();
    this.draft = deepMerge(
      switchMode(this.draft, mode),
      event.detail.patch,
    ) as DeepPartial<ProvisionBody>;
    if (Object.hasOwn(event.detail.patch, "email") && event.detail.patch.email === undefined)
      delete this.draft.email;
    const status = this.fiscalTestStatus;
    if (!sameDraftValue(fiscalTestInputs(before, status), fiscalTestInputs(this.draft, status))) {
      this.#invalidateFiscalTest();
    }
    // A mode or Start empty choice is not staged input: only authored values count as changed.
    const startsEmpty = configurationImport === false;
    if (this.#rootBaseline && (mode !== undefined || startsEmpty)) {
      this.#rootBaseline = deepMerge(switchMode(this.#rootBaseline, mode), {
        mode,
        configurationImport: startsEmpty ? false : undefined,
      }) as DeepPartial<ProvisionBody>;
      this.#rootScope?.commit(this.#rootBaseline);
    } else this.#rootScope?.changed();
  }

  #pendingGoto?: { owner: HTMLElement; finished: Promise<unknown> };

  #joinAbort = new AbortController();

  #connectBackScreen: "mode" | "role" = "role";

  override willUpdate(changed: PropertyValues): void {
    // The connection screen's Join question must not outlive the screen that asked it.
    if (!changed.has("screen")) return;
    if (this.screen !== "connection") this.#joinAbort.abort();
    const from = changed.get("screen") as Screen | undefined;
    if (from !== this.screen) diag.record("info", "nav", { screen: this.screen });
    if (this.screen === "connect" && (from === "mode" || from === "role"))
      this.#connectBackScreen = from;
    this.#startVenueNameReads();
    this.#loadCloudAddressProvider();
    this.#loadCloudStaffEmail();
  }

  #requestModeChoice(
    mode: "demo" | "prepare" | "live" | undefined,
    proceed: () => void,
    signal: AbortSignal,
  ): void {
    const origin = this.screen;
    if (origin !== "mode" && origin !== "connection") return;
    const owner = this.shadowRoot?.querySelector(`setup-${origin}-screen`);
    if (!this.isConnected || !owner) return;
    const generation = this.#rootGeneration;
    const abandonsRoot =
      mode === undefined ||
      (mode !== this.draft.mode && (mode === "demo" || this.draft.mode === "demo"));
    if (!this.leave.coordinator.isDirty([this])) {
      proceed();
      return;
    }
    void this.leave.coordinator
      .request({
        scopes: abandonsRoot ? [this] : [],
        reason: "navigation",
        signal,
        proceed: () => {},
      })
      .then((outcome) => {
        if (
          outcome !== "proceeded" ||
          signal.aborted ||
          !this.isConnected ||
          generation !== this.#rootGeneration ||
          this.screen !== origin ||
          !owner.isConnected
        )
          return;
        proceed();
      });
  }

  #requestStartEmpty(proceed: () => void, signal: AbortSignal): void {
    const owner = this.shadowRoot?.querySelector("setup-live-source-screen");
    if (!this.isConnected || this.screen !== "live-source" || !owner) return;
    const generation = this.#rootGeneration;
    const mode = this.draft.mode;
    if (!this.leave.coordinator.isDirty([this, owner])) {
      proceed();
      return;
    }
    void this.leave.coordinator
      .request({
        scopes: [this, owner],
        reason: "navigation",
        signal,
        proceed: () => {},
      })
      .then((outcome) => {
        if (
          outcome !== "proceeded" ||
          signal.aborted ||
          !this.isConnected ||
          generation !== this.#rootGeneration ||
          this.screen !== "live-source" ||
          !owner.isConnected
        )
          return;
        // Discarding the previous venue draft preserves the mode selected for this setup.
        if (mode !== undefined) this.draft = { ...this.draft, mode };
        proceed();
      });
  }

  #onGoto(event: CustomEvent<{ screen: Screen }>): void {
    event.stopPropagation();
    this.#navigateTo(event.detail.screen);
  }

  /** Goes to `destination` once the screen being left has settled any unsaved changes. */
  #navigateTo(destination: Screen): void {
    if (destination === this.screen) return;
    const origin = this.screen;
    const owner = this.shadowRoot?.querySelector<HTMLElement>(`[data-test=screen-${origin}]`);
    const navigate = () => {
      if (!this.isConnected || this.screen !== origin || (owner && !owner.isConnected)) return;
      const finished = this.leave.coordinator.request({
        scopes: owner ? [owner] : [],
        reason: "navigation",
        proceed: () => {
          if (!this.isConnected || this.screen !== origin || (owner && !owner.isConnected)) return;
          this.#goto(destination);
        },
      });
      if (owner && !this.#pendingGoto) {
        const pending = { owner, finished };
        this.#pendingGoto = pending;
        void finished.finally(() => {
          if (this.#pendingGoto === pending) this.#pendingGoto = undefined;
        });
      }
    };
    const previous = this.#pendingGoto;
    // A child commit aborts its question before the coordinator's async request settles.
    if (owner && previous?.owner === owner && !this.leave.coordinator.isDirty([owner])) {
      void previous.finished.then(navigate);
    } else navigate();
  }

  #reenterCloudAdmin(): void {
    this.#cloudAdminTab = undefined;
    this.#goto("admin");
    this.adminRefusal = say("admin.cloud_expired");
  }

  #goto(destination: Screen): void {
    ++this.#firstGeneration;
    this.firstOwnerBusy = false;
    const frozen = this.#firstSession?.state;
    if (
      frozen &&
      !this.#firstReplacing &&
      [
        "mode",
        "venue",
        "admin",
        "live-source",
        "role",
        "connect",
        "restore",
        "restore-bucket",
        "cloud-restore",
        "cloud-sign-in",
      ].includes(destination)
    ) {
      this.firstOwnerError = this.#frozenDetailsWords();
      destination = "first-owner";
    }
    if (this.#firstSession && destination === "review" && !this.firstReady)
      destination = "first-setup";
    ++this.#cloudRecoveryAttempt;
    this.cloudRecoveryBusy = false;
    this.venueError = undefined;
    this.venueInvalidField = undefined;
    this.reviewError = undefined;
    this.joinRefusal = undefined;
    this.connectError = undefined;
    this.restoreError = undefined;
    this.restoreInvalidField = undefined;
    // An answer belongs to the copy it was given for; leaving the screen may mean another source.
    this.restoreLiveSince = undefined;
    this.restoreLiveUnknown = false;
    this.restoreRequest = undefined;
    this.bucketRestoreError = undefined;
    this.bucketInvalidField = undefined;
    this.bucketLiveSince = undefined;
    this.bucketLiveUnknown = false;
    this.bucketVenue = undefined;
    this.bucketRequest = undefined;
    this.cloudRecoveryError = undefined;
    this.cloudInvalidField = undefined;
    this.cloudLiveSince = undefined;
    this.cloudLiveUnknown = false;
    this.cloudRetryConfirmation = undefined;
    this.configurationError = undefined;
    this.fiscalTestError = undefined;
    this.certificateRefusal = undefined;
    this.emailError = undefined;
    this.resetBusy = false;
    this.resetOutcome = undefined;
    this.resetError = undefined;
    this.adminRefusal = undefined;
    if (
      this.#cloudSignInAvailable &&
      this.screen === "admin" &&
      destination === "venue" &&
      !this.#cloudOfferedAfterAdmin &&
      (this.draft.mode === "prepare" ||
        (this.draft.mode === "live" && this.developmentMode && !this.draft.configurationImport))
    ) {
      this.cloudSignInError = false;
      destination = "cloud-sign-in";
    }
    if (this.screen === "cloud-sign-in" && destination === "venue")
      this.#cloudOfferedAfterAdmin = true;
    if (destination === "mode") {
      this.#cloudAdminTab = undefined;
      this.#cloudOfferedAfterAdmin = false;
    }
    if (this.#cloudSignInAvailable && (destination === "mode" || destination === "cloud-sign-in"))
      sessionStorage.removeItem("waitron-setup-cloud-signed-in");
    if (this.#certificateFirst && this.screen === "admin" && destination === "venue")
      destination = "cert";
    this.#checkingCertificateBeforeVenue =
      this.#certificateFirst &&
      destination === "cert" &&
      (this.screen === "admin" ||
        (this.screen === "venue" && this.#certificateIdentity !== undefined));
    this.screen = destination;
  }

  #onAdvance(event: CustomEvent): void {
    event.stopPropagation();
    if (this.screen !== "venue") return;
    this.venueError = undefined;
    this.venueInvalidField = undefined;
    this.reviewError = undefined;
    if (this.draft.mode === "live") void this.#claimFirstSetup();
    else this.#afterFirstOwner();
  }

  #frozenDetailsWords(): Message {
    const words = carriesOn(this.#firstSession) ? "scopeCarryOn" : "scope";
    return () => initialOwnerWords(currentLocale())[words];
  }

  #afterFirstOwner(): void {
    this.#checkingCertificateBeforeVenue = false;
    this.screen =
      this.draft.mode === "live" && !this.developmentMode
        ? this.draft.venue?.fiscalTerritory === "ES-common"
          ? this.draft.aeatCert?.pfxBase64
            ? "fiscal-test"
            : "cert"
          : "email"
        : this.draft.mode === "prepare" && !this.developmentMode
          ? "email"
          : this.#firstSession && !this.firstReady
            ? "first-setup"
            : "review";
  }

  @state() private firstOwnerBusy = false;
  @state() private firstOwnerError?: Message;
  @state() private firstReady = false;
  @state() private firstOfferings: { module: string; version: string }[] = [];
  @state() private firstInspection?: FirstSetupInspection;
  @state() private firstRestartConfirm = false;
  @state() private firstRetireConfirmed = false;
  @state() private firstRestarting = false;
  /** Start again or Recover pressed on the ordinary server: the setup must be stopped first (D2). */
  @state() private firstStopConfirm = false;
  @state() private firstStopped = false;
  /** What Start again's confirmation shows; the send stops if the box's summary differs from it. */
  @state() private firstWipeSummary?: StartAgainSummary;
  /** Which button the person last pressed: it picks the words drawn; both send the same request. */
  @state() private firstWipeKind: "start-again" | "recover" = "start-again";
  /** Which wipe the box restarted for, so Reconnect opens that choice's first screen; a reload forgets it. */
  #afterWipe?: "start-again" | "recover";
  @state() private firstWipeError?: Message;
  /** The box's refusal of Start again, drawn in Start again's place until Reconnect reads the setup again. */
  @state() private firstStartAgainRefused?: WipeRefusal;
  #firstSession?: FirstSetupSession;
  #firstGeneration = 0;
  #firstReplacing = false;

  async #openFirstSession(): Promise<FirstSetupSession> {
    if (this.#firstSession) return this.#firstSession;
    const session = new FirstSetupSession(this.api);
    this.#firstSession = session;
    try {
      await session.open();
    } catch (error) {
      await session.dispose();
      if (this.#firstSession === session) this.#firstSession = undefined;
      throw error;
    }
    let inspect = false;
    try {
      await session.refresh();
    } catch (error) {
      if (session.state || !statusReadUnusable(error)) throw error;
      inspect = true;
    }
    if (inspect || session.recoveryRequired || session.state) this.#afterWipe = undefined;
    if (inspectsAttempt(session, inspect)) {
      const inspection = await this.api.inspectFirstSetupResolution();
      if (this.isConnected && this.#firstSession === session) this.firstInspection = inspection;
    }
    return session;
  }
  /** A tab whose saved key the box still accepts before activation carries on where it was (D3). */
  async #resumeFirstSession(current: () => boolean): Promise<void> {
    const session = await this.#openFirstSession();
    if (!current()) return;
    if (carriesOn(session)) await this.#carryOnFirstSession(current);
    else this.screen = "first-owner";
  }
  /** What a reload does for a held attempt the box still lets this page carry on, Reconnect included. */
  async #carryOnFirstSession(current: () => boolean): Promise<void> {
    const state = this.#firstSession!.state!;
    this.#acceptFirstIdentity();
    let offerings: { modules: { module: string; version: string }[] };
    try {
      offerings = await this.api.firstSetupOfferings(state.venue.fiscalTerritory);
    } catch (error) {
      if (!current()) return;
      this.screen = "first-owner";
      this.firstOwnerError = this.#describeRepairError(error, "carryOnFailed");
      return;
    }
    if (!current()) return;
    this.firstOfferings = offerings.modules;
    this.#afterFirstOwner();
  }
  #acceptFirstIdentity(): void {
    this.#certificateIdentity = undefined;
    this.#cloudAdminTab = undefined;
    const state = this.#firstSession!.state!;
    this.draft = {
      ...this.draft,
      mode: "live",
      ...(this.draft.errorReportsEnabled === undefined && this.#firstSession!.errorReportsEnabled
        ? { errorReportsEnabled: true }
        : {}),
      venue: {
        ...structuredClone(state.venue),
        admin: {
          ...state.venue.admin,
          firstNames: state.venue.admin.firstNames ?? "",
          lastNames: state.venue.admin.lastNames ?? "",
        },
      },
    };
    this.#rootBaseline = structuredClone(this.draft);
    this.#rootScope?.commit(this.#rootBaseline);
    this.firstReady = false;
    this.#firstReplacing = false;
  }
  async #claimFirstSetup(): Promise<void> {
    if (this.firstOwnerBusy) return;
    const submitted = structuredClone(this.draft);
    const generation = ++this.#firstGeneration;
    const current = () => this.isConnected && generation === this.#firstGeneration;
    this.firstOwnerBusy = true;
    this.firstOwnerError = undefined;
    this.screen = "first-owner";
    let noReply: FirstSetupNoReply = "carryOnFailed";
    try {
      const result = await this.api.firstSetupOfferings(submitted.venue!.fiscalTerritory!);
      if (!current()) return;
      this.firstOfferings = result.modules;
      if (!result.modules.length) {
        const previous = this.#firstSession;
        if (previous?.state) {
          if (
            !this.#firstReplacing ||
            previous.state.status !== "abandoned" ||
            previous.state.consumptionIntent
          )
            throw { code: "setup.attempt_conflict" };
          await previous.dispose();
          if (!current()) return;
          this.#firstSession = undefined;
          this.#firstReplacing = false;
        }
        this.#afterFirstOwner();
        return;
      }
      noReply = "statusUnreadable";
      const session = await this.#openFirstSession();
      if (!current()) return;
      const venue = assembleBody(submitted).venue;
      const intent =
        submitted.configurationImport === true
          ? { configurationImport: true, newTaxpayer: submitted.newTaxpayer === true }
          : undefined;
      noReply = "requestUnconfirmed";
      if (this.#firstReplacing) await session.replaceAbandoned(venue, currentLocale(), intent);
      else if (!session.state && !session.recoveryRequired)
        await session.claim(venue, currentLocale(), intent, this.#cloudAdminTab);
      else return;
      if (!current()) return;
      this.#acceptFirstIdentity();
      this.#afterFirstOwner();
    } catch (error) {
      if (!current()) return;
      if (
        this.#cloudAdminTab &&
        (error as ApiError | undefined)?.code === "cloud.request_unavailable"
      ) {
        const session = this.#firstSession;
        await session?.refresh().catch(() => {});
        if (!current()) return;
        if (session && !session.recoveryRequired && !session.state) {
          this.#reenterCloudAdmin();
          return;
        }
      }
      // The claim checks the venue details before it saves an attempt, so a refusal of them leaves
      // nothing to repeat; the box is still asked, as the page keeps the claim pending until it says.
      const refusal = venueRefusal(error);
      if (refusal !== undefined) {
        const session = this.#firstSession;
        await session?.refresh().catch(() => {});
        if (!current()) return;
        if (session && !session.recoveryRequired && !session.state) {
          this.#backToVenue(refusal);
          return;
        }
      }
      this.firstOwnerError = this.#describeRepairError(error, noReply);
    } finally {
      if (current()) this.firstOwnerBusy = false;
    }
  }
  #describeFirstError(error: unknown, stage: "read" | "abandon" | "activate"): Message {
    const key =
      finishRefusalKey(error, "shell.first_setup.clock_step_unsaved") ?? firstSetupErrorKey(error);
    if (stage === "activate")
      return key ? say(key) : () => initialOwnerWords(currentLocale()).requestUnconfirmed;
    return firstSetupReplyWords(
      error,
      key,
      stage === "read" ? "statusUnreadable" : "requestUnconfirmed",
    );
  }
  #describeRepairError(error: unknown, noReply: FirstSetupNoReply): Message {
    return firstSetupReplyWords(error, repairErrorKey(error), noReply);
  }
  #firstResolutionSnapshot(): FirstSetupResolutionSnapshot {
    const inspection = this.firstInspection;
    if (!inspection || !wipeOffered(inspection)) throw { code: "setup.not_ready" };
    return {
      inspectionId: inspection.inspectionId,
      revision: inspection.revision,
      ownerGeneration: inspection.ownerGeneration,
    };
  }
  #closeWipe(): void {
    this.firstStopConfirm = false;
    this.firstWipeSummary = undefined;
    this.firstRestartConfirm = false;
    this.firstRetireConfirmed = false;
  }
  /**
   * Start again or Recover from backup: the confirmation is drawn from what the box says now, never
   * from what the page read before.
   */
  async #openWipeConfirmation(kind: "start-again" | "recover"): Promise<void> {
    if (this.firstOwnerBusy) return;
    this.firstWipeKind = kind;
    const stop = this.#firstSession?.repairPage !== true;
    const generation = ++this.#firstGeneration;
    const current = () => this.isConnected && generation === this.#firstGeneration;
    this.firstOwnerBusy = true;
    this.firstWipeError = undefined;
    this.#closeWipe();
    try {
      const inspection = await this.api.inspectFirstSetupResolution();
      if (!current()) return;
      this.firstInspection = inspection;
      if (!wipeOffered(inspection)) return;
      if (stop) {
        this.firstStopConfirm = true;
        void this.#focusAfterUpdate("cancel-stop");
        return;
      }
      const summary = await readWipeSummary(this.api, this.#firstResolutionSnapshot());
      if (!current()) return;
      this.firstWipeSummary = summary;
      this.firstRestartConfirm = true;
      void this.#focusAfterUpdate("retire-confirmed");
    } catch (error) {
      if (!current()) return;
      this.#closeWipe();
      const refusal = wipeRefusal(error);
      if (refusal !== undefined) {
        this.firstStartAgainRefused = refusal;
        void this.#focusAfterUpdate("start-again-refused");
      } else {
        this.firstWipeError = stop
          ? this.#describeStopError(error, "read")
          : this.#describeWipeError(error, false);
      }
    } finally {
      if (current()) this.firstOwnerBusy = false;
    }
  }
  /**
   * Start again's button is not drawn beside its confirmation or a refusal, so focus moves there —
   * unless the person has moved it out of this screen while the box answered.
   */
  async #focusAfterUpdate(name: string): Promise<void> {
    await this.updateComplete;
    const active = this.shadowRoot?.activeElement;
    const screen = this.shadowRoot?.querySelector('[data-test="screen-first-owner"]');
    if (active && !screen?.contains(active)) return;
    const el = this.shadowRoot?.querySelector<HTMLElement>(`[data-test="${name}"]`);
    (el?.shadowRoot?.querySelector<HTMLElement>("button") ?? el)?.focus();
  }
  async #sendWipeFirstSetup(): Promise<void> {
    const shown = this.firstWipeSummary;
    const inspection = this.firstInspection;
    if (this.firstOwnerBusy || !this.firstRetireConfirmed || !shown || !inspection) return;
    const generation = ++this.#firstGeneration;
    const current = () => this.isConnected && generation === this.#firstGeneration;
    this.firstOwnerBusy = true;
    this.firstWipeError = undefined;
    this.#afterWipe = this.firstWipeKind;
    let sent = false;
    try {
      await sendWipe(this.api, this.#firstResolutionSnapshot(), inspection.database, shown, () => {
        sent = true;
      });
      if (!current()) return;
      this.#closeWipe();
      this.firstRestarting = true;
      await this.#firstSession?.dispose();
      this.#firstSession = undefined;
    } catch (error) {
      if (!current()) return;
      const code = (error as { code?: unknown })?.code;
      const refusal = wipeRefusal(error);
      if (refusal !== undefined || code === "setup.attempt_conflict") this.#afterWipe = undefined;
      // The summary showed no kept records, and an attempt conflict here means the summary or the
      // inspection changed after the page read them.
      if (refusal === "kept-records" || code === "setup.attempt_conflict") {
        this.#closeWipe();
        this.firstWipeError = () => initialOwnerWords(currentLocale()).heldChanged;
        void this.#focusAfterUpdate(
          this.firstWipeKind === "recover" ? "recover-backup" : "start-again",
        );
      } else if (refusal !== undefined) {
        this.#closeWipe();
        this.firstStartAgainRefused = refusal;
        void this.#focusAfterUpdate("start-again-refused");
      } else this.firstWipeError = this.#describeWipeError(error, sent);
    } finally {
      if (current()) this.firstOwnerBusy = false;
    }
  }
  #describeWipeError(error: unknown, sent: boolean): Message {
    if (unreadableSetupReply(error)) {
      const message = sent ? "wipeUnanswered" : "wipeReadUnanswered";
      return () => initialOwnerWords(currentLocale())[message];
    }
    const key = repairErrorKey(error);
    return say(typeof key === "string" ? key : "shell.provision.failed");
  }
  async #stopFirstSetup(): Promise<void> {
    if (this.firstOwnerBusy || !this.firstStopConfirm) return;
    const generation = ++this.#firstGeneration;
    const current = () => this.isConnected && generation === this.#firstGeneration;
    this.firstOwnerBusy = true;
    this.firstWipeError = undefined;
    try {
      await this.api.stopFirstSetup(this.#firstResolutionSnapshot());
      if (!current()) return;
      this.#closeWipe();
      this.firstStopped = true;
      await this.#firstSession?.dispose();
      this.#firstSession = undefined;
    } catch (error) {
      if (!current()) return;
      this.#closeWipe();
      const code = (error as { code?: unknown })?.code;
      // The stop runs the checks the summary runs, so its refusals read as the summary's do, except
      // the refusal of this page or its connection, which says nothing about deleting.
      const refusal = stopNotAccepted(code) ? undefined : wipeRefusal(error);
      if (code === "setup.attempt_conflict") {
        this.firstWipeError = () => initialOwnerWords(currentLocale()).heldChanged;
        void this.#focusAfterUpdate(
          this.firstWipeKind === "recover" ? "recover-backup" : "start-again",
        );
      } else if (refusal !== undefined) {
        this.firstStartAgainRefused = refusal;
        void this.#focusAfterUpdate("start-again-refused");
      } else this.firstWipeError = this.#describeStopError(error, "stop");
    } finally {
      if (current()) this.firstOwnerBusy = false;
    }
  }
  #describeStopError(error: unknown, stage: "read" | "stop"): Message {
    const reply = error as Partial<ApiError> | null | undefined;
    if (stopNotAccepted(reply?.code))
      return () => initialOwnerWords(currentLocale()).stopNotAccepted;
    const key = repairErrorKey(error);
    if (typeof key === "string") return say(key);
    if (unreadableSetupReply(error)) {
      const message = stage === "read" ? "stopReadUnanswered" : "stopUnanswered";
      return () => initialOwnerWords(currentLocale())[message];
    }
    return say("shell.provision.failed");
  }
  #cancelWipe(): void {
    if (this.firstOwnerBusy) return;
    this.#closeWipe();
    this.firstWipeError = undefined;
  }
  async #reconnectFirstSetup(): Promise<void> {
    if (this.firstOwnerBusy) return;
    this.firstReady = false;
    this.screen = "first-owner";
    this.firstOwnerError = undefined;
    this.firstOwnerBusy = true;
    const generation = ++this.#firstGeneration;
    try {
      this.firstInspection = undefined;
      this.firstRestarting = false;
      this.firstStopped = false;
      this.#closeWipe();
      this.firstWipeError = undefined;
      this.firstStartAgainRefused = undefined;
      await this.#openFirstSession();
      const session = this.#firstSession!;
      let inspect = false;
      try {
        await session.refresh();
      } catch (error) {
        if (session.state || !statusReadUnusable(error)) throw error;
        inspect = true;
      }
      const unclaimed = !inspect && !session.state && !session.recoveryRequired;
      if (!unclaimed) this.#afterWipe = undefined;
      if (inspectsAttempt(session, inspect)) {
        const inspection = await this.api.inspectFirstSetupResolution();
        if (!this.isConnected || generation !== this.#firstGeneration) return;
        this.firstInspection = inspection;
      }
      if (!this.isConnected || generation !== this.#firstGeneration) return;
      if (carriesOn(session))
        await this.#carryOnFirstSession(
          () => this.isConnected && generation === this.#firstGeneration,
        );
      else if (unclaimed) {
        await session.dispose();
        if (!this.isConnected || generation !== this.#firstGeneration) return;
        this.#firstSession = undefined;
        this.screen =
          this.#afterWipe === "recover"
            ? "role"
            : this.#afterWipe === "start-again"
              ? "mode"
              : this.#checkingCertificateBeforeVenue && this.#certificateFirst
                ? "cert"
                : "venue";
        this.#afterWipe = undefined;
      }
    } catch (error) {
      if (this.isConnected && generation === this.#firstGeneration)
        this.firstOwnerError = this.#describeRepairError(error, "statusUnreadable");
    } finally {
      if (this.isConnected && generation === this.#firstGeneration) this.firstOwnerBusy = false;
    }
  }
  async #abandonFirstSetup(): Promise<void> {
    if (this.firstOwnerBusy || !this.#firstSession?.state) return;
    this.firstOwnerBusy = true;
    const generation = ++this.#firstGeneration;
    try {
      await this.#firstSession.abandon();
    } catch (error) {
      if (this.isConnected && generation === this.#firstGeneration)
        this.firstOwnerError = this.#describeFirstError(error, "abandon");
    } finally {
      if (this.isConnected && generation === this.#firstGeneration) {
        this.firstOwnerBusy = false;
        this.requestUpdate();
      }
    }
  }
  #replaceFirstSetup(): void {
    const state = this.#firstSession?.state;
    if (state?.status !== "abandoned" || state.consumptionIntent) return;
    this.#firstReplacing = true;
    this.firstOwnerError = undefined;
    this.draft = {
      mode: "live",
      venue: {
        ...structuredClone(state.venue),
        admin: {
          ...state.venue.admin,
          firstNames: state.venue.admin.firstNames ?? "",
          lastNames: state.venue.admin.lastNames ?? "",
        },
      },
    };
    this.screen = "admin";
  }

  async #onProvisionRequested(event: CustomEvent): Promise<void> {
    event.stopPropagation();
    if (this.#firstSession && (!this.firstReady || this.#firstSession.recoveryRequired)) {
      this.firstReady = false;
      this.screen = "first-owner";
      return;
    }
    this.reviewError = undefined;
    this.venueError = undefined;
    this.venueInvalidField = undefined;
    this.#clearProvisionOutcome();
    this.#registerRoot();
    const submitted = structuredClone(this.draft);
    const generation = this.#rootGeneration;
    this.screen = "provisioning";
    let awaitingReply = false;
    try {
      const request = assembleBody(submitted);
      if (this.cloudStaffEmailCheck !== "available") delete request.cloudStaffEmail;
      const locale = currentLocale();
      const cloudSignInTab =
        request.mode === "prepare"
          ? (this.#cloudAdminTab ?? this.#cloudSignInTab)
          : this.#cloudSignInTab;
      const cloudSignInArgs: [string?] = cloudSignInTab ? [cloudSignInTab] : [];
      awaitingReply = true;
      const result = await (this.#firstSession
        ? this.#firstSession.provision(
            {
              mode: "live",
              aeatCert: request.aeatCert,
              email: submitted.email as ProvisionBody["email"],
              errorReportsEnabled: submitted.errorReportsEnabled,
            },
            locale,
            ...cloudSignInArgs,
          )
        : this.api.provision(
            request,
            this.#localeChosen ? locale : undefined,
            locale,
            ...cloudSignInArgs,
          ));
      awaitingReply = false;
      if (!this.isConnected || generation !== this.#rootGeneration) return;
      this.#rootBaseline = submitted;
      this.#rootScope?.commit(submitted);
      if (cloudSignInTab) sessionStorage.removeItem("waitron-setup-cloud-signed-in");
      this.recoveryPackPdf = result.recoveryPackPdf;
      this.masterKey = result.masterKey;
      this.masterKeyName = result.masterKeyName;
      this.cloudStaffEmailUnavailable = result.cloudStaffEmailUnavailable === true;
      this.contactUrl = result.contactUrl;
      this.screen = "done";
    } catch (error) {
      if (!this.isConnected || generation !== this.#rootGeneration) return;
      if (
        (error as ApiError)?.code === "setup.certificate_refused" &&
        (error as ApiError).params?.reason === "setup_stopped"
      ) {
        this.firstReady = false;
        this.firstOwnerError = say("cert.refusal.setup_stopped");
        this.screen = "first-owner";
        return;
      }
      if (this.#mapCertificateError(error)) return;
      if (this.#firstSession) {
        this.firstReady = false;
        this.firstOwnerError = this.#describeFirstError(error, "activate");
        this.screen = "first-owner";
      } else this.#mapProvisionError(error as ApiError, awaitingReply);
    }
  }

  #mapFirstSetupError(error: unknown): boolean {
    const held = firstSetupHeldWords(
      (error as { code?: unknown } | null)?.code,
      "shell.provisioning.first_setup_held",
    );
    const key = firstSetupErrorKey(error);
    if (held === undefined && key === undefined) return false;
    this.#endAtReload(held ?? say(key!));
    return true;
  }

  #endAtReload(message: Message): void {
    this.#clearProvisionOutcome();
    this.provisionMessage = message;
    this.provisionReloadLabel = say("shell.reload");
    this.screen = "provisioning";
  }

  #backToVenue(refusal: { field: string } | { message: Message }): void {
    if ("field" in refusal) this.venueInvalidField = refusal.field;
    else this.venueError = refusal.message;
    this.screen = "venue";
  }

  /**
   * A venue-data refusal (see {@link venueRefusal}) would fail again on a re-POST of the same data,
   * so it routes back to the venue form rather than offering a retry.
   */
  #mapProvisionError(error: ApiError, awaitingReply: boolean): void {
    const code = typeof error.code === "string" ? error.code : undefined;
    if (this.#mapFirstSetupError(error)) return;
    const refusal = venueRefusal(error);
    if (refusal !== undefined) {
      this.#backToVenue(refusal);
      return;
    }
    switch (code) {
      case "setup.request_invalid":
      case "venue.detail_invalid": {
        const field = typeof error.params?.field === "string" ? error.params.field : undefined;
        this.reviewError =
          field === undefined
            ? say("shell.review.request_invalid")
            : sayWith("shell.review.request_invalid_field", { field });
        this.screen = "review";
        return;
      }
      case "cloud.request_unavailable":
        if (this.#cloudAdminTab) {
          this.#reenterCloudAdmin();
          return;
        }
        this.provisionMessage = say("shell.provision.failed");
        this.provisionCanRetry = true;
        return;
      case "person.email_invalid":
        this.reviewError = say("shell.review.email_invalid");
        this.screen = "review";
        return;
      case "setup.email_required":
        this.emailError = say("email.required");
        this.screen = "email";
        return;
      case "setup.connection_insecure":
        this.connectionFailure = {
          message: say("shell.connection.provision_secure"),
          canRetry: true,
        };
        this.screen = "connection";
        return;
      case "setup.provisioning_secret_required":
        this.screen = "cert";
        return;
      case "setup.fiscal_test_required":
        this.fiscalTestStatus = undefined;
        this.fiscalTestError = say("shell.fiscal_test.required");
        this.screen = "fiscal-test";
        return;
      case "setup.already_provisioning":
        this.provisionMessage = say("shell.already_provisioning");
        this.provisionCanRetry = false;
        this.provisionReloadLabel = say("shell.reload");
        return;
      case "setup.operation_conflict":
        this.provisionMessage = say("shell.operation_conflict");
        this.provisionCanRetry = false;
        this.provisionReloadLabel = say("shell.reload");
        return;
      case "setup.already_provisioned":
        this.provisionMessage = say("shell.already_provisioned");
        this.provisionCanRetry = false;
        this.provisionReloadLabel = say("shell.reload_open_till");
        return;
      case "setup.mode_not_allowed":
      case "sif.throwaway_allocation_refused":
        this.provisionMessage = say(
          error.params?.installationOrigin === "usb"
            ? "shell.provision.usb_demo_refused"
            : "shell.provision.throwaway_refused",
        );
        this.provisionCanRetry = false;
        this.provisionReloadLabel = say("shell.reload");
        return;
      case "setup.not_ready":
        this.provisionMessage = say("shell.not_ready");
        this.provisionCanRetry = true;
        return;
      case "setup.clock_step_unsaved":
      case "storage.disk_full":
      case "box_host.unavailable":
      case "box_host.busy":
      case "box_host.failed":
        this.provisionMessage = say(finishRefusalKey(error, "shell.clock_step_unsaved")!);
        this.provisionCanRetry = true;
        return;
      default:
        this.provisionMessage = say(
          awaitingReply && code === undefined && error instanceof TypeError
            ? "shell.provision.no_reply"
            : "shell.provision.failed",
        );
        this.provisionCanRetry = true;
        return;
    }
  }

  /** Session storage answers `null` for a key it does not hold, which is never sent. */
  #joinValue(key: string): string | undefined {
    return sessionStorage.getItem(key) ?? undefined;
  }

  #joinServersUrl(): string | undefined {
    const primaryUrl = this.#joinValue(JOIN_PRIMARY_KEY);
    return primaryUrl === undefined ? undefined : serversPageOf(primaryUrl);
  }

  /** The join screen's requests, keeping the main box each names for the Servers link. */
  readonly #joinApi: SetupConnectScreen["api"] = {
    startJoin: async (primaryUrl, handle) => {
      const started = await this.api.startJoin(primaryUrl, handle);
      sessionStorage.setItem(JOIN_PRIMARY_KEY, primaryUrl);
      return started;
    },
    joinState: async (handle) => {
      const state = await this.api.joinState(handle);
      if (state.state === "waiting") sessionStorage.setItem(JOIN_PRIMARY_KEY, state.primaryUrl);
      return state;
    },
    cancelJoin: (handle) => this.api.cancelJoin(handle),
    confirmJoin: (handle) => this.api.confirmJoin(handle),
  };

  #onJoinHandle(event: CustomEvent<{ handle?: string }>): void {
    event.stopPropagation();
    const { handle } = event.detail;
    if (handle === undefined) this.#forgetJoin();
    else sessionStorage.setItem(JOIN_HANDLE_KEY, handle);
  }

  #forgetJoin(): void {
    sessionStorage.removeItem(JOIN_HANDLE_KEY);
    sessionStorage.removeItem(JOIN_PRIMARY_KEY);
  }

  async #onJoinFinishRequested(event: Event): Promise<void> {
    event.stopPropagation();
    this.joinRefusal = undefined;
    this.connectError = undefined;
    this.#clearProvisionOutcome();
    this.screen = "provisioning";
    let awaitingReply = true;
    try {
      const outcome = await this.api.finishJoin(this.#joinValue(JOIN_HANDLE_KEY));
      awaitingReply = false;
      const serversUrl = this.#joinServersUrl();
      this.#forgetJoin();
      if (!this.isConnected) return;
      this.contactUrl = outcome.contactUrl;
      this.primaryServersUrl = serversUrl;
      this.mirrorJoin = true;
      this.screen = "done";
    } catch (error) {
      if (!this.isConnected) return;
      await this.#mapAdoptError(error as ApiError, awaitingReply);
    }
  }

  async #onRestoreRequested(event: CustomEvent<{ request: RestoreRequestDetail }>): Promise<void> {
    event.stopPropagation();
    const attempt = ++this.#archiveRestoreAttempt;
    const generation = this.#rootGeneration;
    const current = () =>
      this.isConnected &&
      generation === this.#rootGeneration &&
      attempt === this.#archiveRestoreAttempt &&
      this.screen === "provisioning";
    this.restoreError = undefined;
    this.restoreInvalidField = undefined;
    this.#clearProvisionOutcome();
    this.screen = "provisioning";
    const request = event.detail.request;
    if (request.selectedSourceId !== this.restoreRequest?.selectedSourceId) {
      this.restoreLiveSince = undefined;
      this.restoreLiveUnknown = false;
    }
    try {
      await this.api.restore(
        request.file,
        request.masterKey,
        request.selectedSourceId,
        request.oldBoxGone,
        recoveryCredentials(request),
      );
      if (!current()) return;
      this.restoreRequest = undefined;
      this.restored = "archive";
      this.screen = "done";
      void this.#handKeyToDone(request.nodeRecoverySecret);
    } catch (error) {
      if (!current()) return;
      const { code, params } = (error ?? {}) as {
        code?: unknown;
        params?: Record<string, unknown>;
      };
      const held = restoreOrResetRefusalWords(code, "shell.restore.first_setup_held");
      if (held !== undefined) {
        this.#endAtReload(held);
        return;
      }
      this.restoreRequest = withoutRecoveryCredentials(request);
      if (code === "restore.stream_source_live" && typeof params?.lastChangeAt === "string") {
        this.restoreLiveSince = params.lastChangeAt;
        this.restoreLiveUnknown = false;
      } else if (
        code === "restore.stream_source_live" ||
        code === "restore.stream_source_unchecked"
      ) {
        this.restoreLiveSince = undefined;
        this.restoreLiveUnknown = true;
      } else {
        this.restoreInvalidField = restoreRefusedField(code, params, request);
        const finishKey =
          manifestRefusalKey(code, params) ?? finishRefusalKey(error, "shell.clock_step_unsaved");
        this.restoreError =
          keyNamedInRefusal(code, params) ??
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
                      ? say("shell.restore.archive_resource_limit")
                      : code === "restore.schema_too_new" || code === "provisioning.database_ahead"
                        ? say("shell.restore.other_version")
                        : this.restoreInvalidField !== undefined
                          ? say(RESTORE_FIELD_CHECKS[this.restoreInvalidField])
                          : typeof code === "string"
                            ? sayWith("shell.restore.staging_failed_code", { code })
                            : say("shell.restore.staging_failed"));
      }
      this.screen = "restore";
    }
  }

  async #onBucketRestoreRequested(
    event: CustomEvent<{ request: BucketRestoreRequestDetail }>,
  ): Promise<void> {
    event.stopPropagation();
    const attempt = ++this.#bucketRestoreAttempt;
    const generation = this.#rootGeneration;
    const current = () =>
      this.isConnected &&
      generation === this.#rootGeneration &&
      attempt === this.#bucketRestoreAttempt &&
      this.screen === "provisioning";
    const request = event.detail.request;
    if (request.selectedSourceId !== this.bucketRequest?.selectedSourceId) {
      this.bucketLiveSince = undefined;
      this.bucketLiveUnknown = false;
      this.bucketVenue = undefined;
    }
    this.bucketRestoreError = undefined;
    this.bucketInvalidField = undefined;
    this.#clearProvisionOutcome();
    this.screen = "provisioning";
    try {
      await this.api.restoreFromBucket(request);
      if (!current()) return;
      this.bucketRequest = undefined;
      this.restored = "bucket";
      this.screen = "done";
      void this.#handKeyToDone(request.nodeRecoverySecret);
    } catch (error) {
      if (!current()) return;
      const { code, params } = (error ?? {}) as {
        code?: unknown;
        params?: Record<string, unknown>;
      };
      const held = restoreOrResetRefusalWords(code, "shell.restore.first_setup_held");
      if (held !== undefined) {
        this.#endAtReload(held);
        return;
      }
      this.bucketRequest = withoutRecoveryCredentials(request);
      const venue = venueToConfirm(params);
      if (code === "restore.stream_source_live" && typeof params?.lastChangeAt === "string") {
        this.bucketLiveSince = params.lastChangeAt;
        this.bucketLiveUnknown = false;
      } else if (
        code === "restore.stream_source_live" ||
        code === "restore.stream_source_unchecked"
      ) {
        this.bucketLiveSince = undefined;
        this.bucketLiveUnknown = true;
      } else if (code === "restore.stream_venue_unconfirmed" && venue !== undefined) {
        this.bucketVenue = venue;
      } else {
        this.bucketInvalidField =
          code === "promotion.break_glass_invalid" && params?.keyNumber !== undefined
            ? "masterKey"
            : refusedField(code, params, BUCKET_FIELD_CODES, BUCKET_FIELD_PATHS);
        this.bucketRestoreError =
          keyNamedInRefusal(code, params) ??
          (code === "promotion.break_glass_invalid"
            ? say(BUCKET_FIELD_CHECKS[this.bucketInvalidField ?? "nodeRecoverySecret"])
            : code === "setup.request_invalid" && this.bucketInvalidField !== undefined
              ? say(BUCKET_FIELD_CHECKS[this.bucketInvalidField])
              : describeBucketRefusal(code, params));
      }
      this.screen = "restore-bucket";
    }
  }

  async #onCloudRestoreAction(event: CustomEvent<CloudRestoreActionDetail>): Promise<void> {
    event.stopPropagation();
    if (this.cloudRecoveryBusy || !this.isConnected || this.screen !== "cloud-restore") return;
    const attempt = ++this.#cloudRecoveryAttempt;
    const generation = this.#rootGeneration;
    const owner = this.shadowRoot?.querySelector("setup-cloud-restore-screen");
    const confirmation = owner?.readConfirmation();
    let phase: Screen = "cloud-restore";
    const ownsBusy = () => attempt === this.#cloudRecoveryAttempt;
    const current = () =>
      this.isConnected &&
      generation === this.#rootGeneration &&
      ownsBusy() &&
      this.screen === phase &&
      (phase === "provisioning" || Boolean(owner?.isConnected));
    this.cloudRecoveryBusy = true;
    this.cloudRecoveryError = undefined;
    this.cloudInvalidField = undefined;
    this.cloudRetryConfirmation = undefined;
    try {
      const detail = event.detail;
      if (detail.action === "restore") {
        const { pointId, masterKey, oldBoxGone } = detail;
        if (!pointId || pointId !== this.cloudRecoveryView?.point?.id) throw new Error();
        this.#clearProvisionOutcome();
        phase = "provisioning";
        this.screen = phase;
        await this.api.restoreFromCloud(
          pointId,
          masterKey,
          oldBoxGone,
          recoveryCredentials(detail),
        );
        if (current()) {
          this.restored = "cloud";
          this.screen = "done";
          void this.#handKeyToDone(detail.nodeRecoverySecret);
        }
      } else {
        const previous = this.cloudRecoveryView;
        let view: CloudRecoveryView;
        if (detail.action === "select") {
          const choice = previous?.points?.find(({ id }) => id === detail.pointId);
          if (!choice) return;
          view = await this.api.selectCloudRecoveryPoint(choice.id, choice.venueId);
          if (view.state === "approved" && view.requestId === previous?.requestId) {
            view = {
              ...view,
              points: view.points ?? previous.points,
              point:
                view.selectionNotice && view.selectionNotice !== "stale"
                  ? previous.point
                  : view.point,
            };
          }
        } else {
          view =
            detail.action === "start"
              ? await this.api.startCloudRecovery()
              : detail.action === "start-again"
                ? await this.api.startCloudRecoveryAgain()
                : await this.api.cloudRecoveryStatus();
          if (view.version === 2 && view.state === "approved" && current()) {
            const list = await this.api.cloudRecoveryPoints();
            if (!current()) return;
            const newest = list.points?.[0];
            if (!newest || list.requestId !== view.requestId) view = list;
            else if (view.point) view = { ...view, points: list.points };
            else if (
              view.selectionNotice === "stale" ||
              previous?.selectionNotice === "stale" ||
              previous?.selectionNotice === "approve_again"
            )
              view = { ...list, selectionNotice: view.selectionNotice };
            else {
              view = await this.api.selectCloudRecoveryPoint(newest.id, newest.venueId);
              if (view.state === "approved") view = { ...view, points: view.points ?? list.points };
            }
          }
        }
        if (!current()) return;
        this.cloudRecoveryView = view;
        // The server answered the old-server question for the snapshot it was sent, not for another.
        if (view.point?.id !== previous?.point?.id) {
          this.cloudLiveSince = undefined;
          this.cloudLiveUnknown = false;
        }
      }
    } catch (error) {
      if (current()) {
        const { code, params } = (error ?? {}) as {
          code?: unknown;
          params?: Record<string, unknown>;
        };
        const held = restoreOrResetRefusalWords(code, "shell.restore.first_setup_held");
        if (held !== undefined) {
          this.#endAtReload(held);
          return;
        }
        if (phase === "provisioning") this.cloudRetryConfirmation = confirmation;
        if (code === "restore.stream_source_live" && typeof params?.lastChangeAt === "string") {
          this.cloudLiveSince = params.lastChangeAt;
          this.cloudLiveUnknown = false;
        } else if (
          code === "restore.stream_source_live" ||
          code === "restore.stream_source_unchecked"
        ) {
          this.cloudLiveSince = undefined;
          this.cloudLiveUnknown = true;
        } else if (code === "promotion.break_glass_invalid") {
          const field = params?.masterKeyId === undefined ? "nodeRecoverySecret" : "masterKey";
          this.cloudInvalidField = field;
          this.cloudRecoveryError =
            keyNamedInRefusal(code, params) ?? say(CLOUD_FIELD_CHECKS[field]);
        } else if (code === "setup.request_invalid") {
          this.cloudInvalidField = refusedField(code, params, {}, CLOUD_FIELD_PATHS);
          this.cloudRecoveryError = say(
            refusedField(code, params, {}, CLOUD_FIELD_CHECKS) ?? "shell.cloud.request_invalid",
          );
        } else {
          this.cloudRecoveryError = say(
            manifestRefusalKey(code, params) ??
              finishRefusalKey(error, "shell.clock_step_unsaved") ??
              (typeof code === "string" ? CLOUD_ERROR_MESSAGES[code] : undefined) ??
              (event.detail.action === "restore"
                ? "shell.cloud.restore_unavailable"
                : "shell.cloud.unavailable"),
          );
        }
        this.screen = "cloud-restore";
      }
    } finally {
      if (ownsBusy()) this.cloudRecoveryBusy = false;
    }
  }

  async #onConfigurationRequested(
    event: CustomEvent<{ request: ConfigurationRequestDetail }>,
  ): Promise<void> {
    event.stopPropagation();
    if (!this.isConnected) return;
    const origin = event.composedPath()[0];
    const owner = origin instanceof SetupLiveSourceScreen ? origin : undefined;
    this.#registerRoot();
    const generation = this.#rootGeneration;
    this.configurationError = undefined;
    try {
      const preview = await this.api.stageConfiguration(
        event.detail.request.artifact,
        event.detail.request.passphrase,
      );
      if (!this.isConnected || generation !== this.#rootGeneration || (owner && !owner.isConnected))
        return;
      const exported = preview.venue;
      const venue: Partial<VenueDraft> = Object.fromEntries(
        (["country", ...TAXPAYER_FIELDS, ...CLAIM_VENUE_FIELDS] as const)
          .filter((key) => key in exported)
          .map((key) => [key, exported[key]]),
      );
      for (const key of PREVIEW_NULLABLE_VENUE_FIELDS)
        if (key in exported) venue[key] = exported[key] ?? "";
      this.#clearInspectedCertificate();
      this.draft = deepMerge(this.draft, {
        configurationImport: true,
        venue,
      }) as DeepPartial<ProvisionBody>;
      delete this.draft.newTaxpayer;
      this.#cloudAdminTab = undefined;
      this.#cloudOfferedAfterAdmin = false;
      sessionStorage.removeItem("waitron-setup-cloud-signed-in");
      this.#rootScope?.changed();
      this.configurationPreview = preview;
      if (owner) {
        owner.acceptImport(event.detail.request);
        dispatchSetupGoto(owner, "configuration-preview");
      } else this.screen = "configuration-preview";
    } catch (error) {
      if (!this.isConnected || generation !== this.#rootGeneration || (owner && !owner.isConnected))
        return;
      this.configurationError = {
        code: (error as ApiError | null)?.code,
        message: describeConfigurationRefusal(error),
        request: event.detail.request,
      };
      this.screen = "live-source";
    }
  }

  #onTaxpayerChosen(event: CustomEvent<{ newTaxpayer: boolean }>): void {
    event.stopPropagation();
    const preview = this.configurationPreview;
    if (!this.isConnected || !preview) return;
    this.#registerRoot();
    const venue: Record<string, unknown> = { ...this.draft.venue };
    for (const key of TAXPAYER_FIELDS) {
      if (event.detail.newTaxpayer) delete venue[key];
      else venue[key] = preview.venue[key];
    }
    const draft = { ...this.draft, venue } as DeepPartial<ProvisionBody>;
    if (event.detail.newTaxpayer) draft.newTaxpayer = true;
    else delete draft.newTaxpayer;
    this.draft = draft;
    this.#invalidateFiscalTest();
    this.#rootScope?.changed();
    this.#goto("admin");
  }

  /** A test still in flight was run on the draft before this change, so its answer is dropped. */
  #invalidateFiscalTest(): void {
    ++this.#fiscalTestGeneration;
    this.fiscalTestStatus = undefined;
    this.fiscalTestRunning = false;
  }

  async #onFiscalTestRequested(event: CustomEvent): Promise<void> {
    event.stopPropagation();
    this.#invalidateFiscalTest();
    const generation = this.#fiscalTestGeneration;
    const current = () => this.isConnected && generation === this.#fiscalTestGeneration;
    this.fiscalTestRejections = [];
    this.fiscalTestRunning = true;
    this.fiscalTestError = undefined;
    try {
      const result = await (this.#firstSession
        ? this.#firstSession.runFiscalTest({
            mode: "live",
            aeatCert: assembleBody(this.draft).aeatCert,
            email: this.draft.email as ProvisionBody["email"],
          })
        : this.api.runFiscalTest(assembleBody(this.draft)));
      if (!current()) return;
      this.fiscalTestStatus = result.status === "not-applicable" ? "accepted" : result.status;
      this.fiscalTestRejections = result.status === "rejected" ? (result.rejections ?? []) : [];
    } catch (error) {
      if (!current()) return;
      if (this.#mapCertificateError(error)) return;
      this.fiscalTestError = say("shell.fiscal_test.could_not_run");
    } finally {
      if (current()) this.fiscalTestRunning = false;
    }
  }

  #mapCertificateError(error: unknown): boolean {
    const { code, params } = (error ?? {}) as Partial<ApiError>;
    if (
      code !== "setup.certificate_refused" ||
      (params?.field !== "pfxBase64" &&
        params?.field !== "passphrase" &&
        !(params?.field === "body" && params?.reason === "unavailable"))
    )
      return false;
    this.#invalidateFiscalTest();
    this.certificateRefusal = {
      field: params.field,
      reason: typeof params.reason === "string" ? params.reason : "unreadable",
      ...(params.reason === "other_taxpayer" &&
      typeof params.certificateTaxId === "string" &&
      typeof params.taxId === "string"
        ? { certificateTaxId: params.certificateTaxId, taxId: params.taxId }
        : {}),
    };
    this.screen = "cert";
    return true;
  }

  async #mapAdoptError(error: ApiError, awaitingReply: boolean): Promise<void> {
    const code =
      typeof (error as { code?: unknown }).code === "string" ? error.code : "server.internal";
    if (this.#mapFirstSetupError(error)) return;
    switch (code) {
      case "setup.already_provisioning":
        this.provisionMessage = say("shell.already_provisioning");
        this.provisionCanRetry = false;
        this.provisionReloadLabel = say("shell.reload");
        return;
      case "setup.already_provisioned":
        this.provisionMessage = say("shell.already_provisioned");
        this.provisionCanRetry = false;
        this.provisionReloadLabel = say("shell.reload");
        return;
    }
    const incomplete = code === "setup.adopt_incomplete";
    // With no answer from the server the join may still be running there.
    const stoppedPartway =
      incomplete || error.status !== undefined ? await this.#savedAdoptStoppedPartway() : undefined;
    if (!this.isConnected) return;
    if (stoppedPartway !== undefined || incomplete) {
      this.#offerReset(stoppedPartway?.contactUrl);
    } else if (code === "setup.operation_conflict") {
      this.provisionMessage = say("shell.operation_conflict");
      this.provisionCanRetry = false;
      this.provisionReloadLabel = say("shell.reload");
    } else {
      this.joinRefusal = { code, params: error.params };
      this.connectError =
        awaitingReply && error.code === undefined && error instanceof TypeError
          ? say("shell.provision.no_reply")
          : adoptErrorWords(code, error.params);
      this.screen = "connect";
    }
  }

  /** Set on the drawn done screen rather than kept here, so that screen's drop is the only copy's. */
  async #handKeyToDone(key: string): Promise<void> {
    await this.updateComplete;
    const done = this.shadowRoot?.querySelector("setup-done-screen");
    if (done?.isConnected) done.nodeRecoveryKey = key;
  }

  /** Every flag the provisioning screen reads, so no answer outlives the request it answered. */
  #clearProvisionOutcome(): void {
    this.recoveryPackPdf = undefined;
    this.masterKey = undefined;
    this.masterKeyName = undefined;
    this.cloudStaffEmailUnavailable = false;
    this.contactUrl = undefined;
    this.provisionMessage = undefined;
    this.provisionCanRetry = false;
    this.provisionReloadLabel = undefined;
    this.provisionCanReset = false;
    this.primaryServersUrl = undefined;
  }

  #offerReset(contactUrl?: string): void {
    this.screen = "provisioning";
    this.contactUrl = contactUrl;
    this.primaryServersUrl = this.#joinServersUrl();
    this.provisionMessage = say("shell.adopt.incomplete");
    this.provisionCanRetry = false;
    this.provisionReloadLabel = undefined;
    this.provisionCanReset = true;
  }

  async #onResetRequested(event: Event): Promise<void> {
    event.stopPropagation();
    if (this.resetBusy) return;
    const owner = this.shadowRoot?.querySelector("setup-reset-screen");
    const generation = this.#rootGeneration;
    const ownsBusy = () =>
      this.isConnected &&
      this.screen === "reset" &&
      owner?.isConnected &&
      this.shadowRoot?.querySelector("setup-reset-screen") === owner;
    const current = () => ownsBusy() && generation === this.#rootGeneration;
    this.resetBusy = true;
    this.resetError = undefined;
    try {
      await this.api.resetIncompleteAdopt();
      this.#forgetJoin();
      if (!current()) return;
      this.resetOutcome = { kind: "resetting", message: say("shell.reset.resetting") };
    } catch (error) {
      if (!current()) return;
      const { code } = (error ?? {}) as ApiError;
      const held = restoreOrResetRefusalWords(code, "shell.reset.first_setup_held");
      if (held !== undefined) {
        this.resetOutcome = { kind: "refused", message: held };
        return;
      }
      switch (code) {
        case "setup.reset_unavailable":
          this.resetOutcome = { kind: "refused", message: say("shell.reset.unavailable") };
          break;
        case "setup.already_provisioning":
          this.resetOutcome = { kind: "refused", message: say("shell.already_provisioning") };
          break;
        case "setup.operation_conflict":
          this.resetOutcome = { kind: "refused", message: say("shell.operation_conflict") };
          break;
        default:
          this.resetError = say(
            (typeof code === "string" ? RESET_ERROR_MESSAGES[code] : undefined) ??
              (code === undefined && error instanceof TypeError
                ? "shell.provision.no_reply"
                : "shell.provision.failed"),
          );
      }
    } finally {
      if (ownsBusy()) this.resetBusy = false;
    }
  }

  async #savedAdoptStoppedPartway(): Promise<SetupStatus["interruptedAdopt"]> {
    try {
      return (await this.api.getStatus()).interruptedAdopt;
    } catch {
      return undefined;
    }
  }

  private readonly leave = new LeaveController(this);

  private leaveConfirmation() {
    return this.leave.render({
      heading: t("unsaved.heading"),
      message: t("unsaved.message"),
      keepLabel: t("unsaved.keep"),
      discardLabel: t("unsaved.discard"),
    });
  }

  #openAbout(event: Event): void {
    this.aboutOpener = event.currentTarget as HTMLElement;
  }

  override render(): TemplateResult {
    // Listening on the container lets each screen talk back without the shell knowing which is mounted.
    return html`${this.leaveConfirmation()}
      <main
        @setup-patch=${(e: CustomEvent<{ patch: DeepPartial<ProvisionBody> }>) => this.#onPatch(e)}
        @setup-goto=${(e: CustomEvent<{ screen: Screen }>) => this.#onGoto(e)}
        @setup-advance=${(e: CustomEvent) => this.#onAdvance(e)}
        @provision-requested=${(e: CustomEvent) => void this.#onProvisionRequested(e)}
        @join-handle=${(e: CustomEvent<{ handle?: string }>) => this.#onJoinHandle(e)}
        @join-finish-requested=${(e: Event) => void this.#onJoinFinishRequested(e)}
        @restore-requested=${(e: CustomEvent<{ request: RestoreRequestDetail }>) =>
          void this.#onRestoreRequested(e)}
        @bucket-restore-requested=${(e: CustomEvent<{ request: BucketRestoreRequestDetail }>) =>
          void this.#onBucketRestoreRequested(e)}
        @setup-conflict=${() => this.#endAtReload(say("shell.setup_conflict"))}
        @cloud-restore-action=${(e: CustomEvent<CloudRestoreActionDetail>) => void this.#onCloudRestoreAction(e)}
        @configuration-requested=${(e: CustomEvent<{ request: ConfigurationRequestDetail }>) =>
          void this.#onConfigurationRequested(e)}
        @taxpayer-chosen=${(e: CustomEvent<{ newTaxpayer: boolean }>) => this.#onTaxpayerChosen(e)}
        @fiscal-test-requested=${(e: CustomEvent) => void this.#onFiscalTestRequested(e)}
        @reset-requested=${(e: Event) => void this.#onResetRequested(e)}
      >
        <header>
          <wt-waitron-lockup class="logo" data-test="setup-logo"></wt-waitron-lockup>
          <setup-problem-report .navigationScreens=${REPORT_SCREENS}></setup-problem-report>
          <div class="header-controls">
            <wt-button
              class="about"
              variant="ghost"
              aria-label=${t("shell.about.title")}
              @click=${(e: Event) => this.#openAbout(e)}
              ><span aria-hidden="true">ⓘ</span></wt-button
            >
            <wt-theme-chooser
              data-test="theme-chooser"
              .active=${this.#theme.choice}
              .labels=${this.#themeLabelsFor(currentLocale())}
            ></wt-theme-chooser>
            <wt-language-chooser
              .active=${currentLocale()}
              @wt-locale-selected=${(e: CustomEvent<{ code: string }>) => this.#onLocaleSelected(e)}
            ></wt-language-chooser>
          </div>
        </header>
        ${this.#renderScreen()}
      </main>
      <setup-about-sheet
        .open=${this.aboutOpener !== null}
        .opener=${this.aboutOpener}
        @about-close=${() => (this.aboutOpener = null)}
      ></setup-about-sheet>`;
  }

  #renderFirstOwner(): TemplateResult {
    const t = initialOwnerWords(currentLocale());
    const restarting = this.firstRestarting || this.firstStopped;
    const state = this.#firstSession?.state;
    const missing = this.firstInspection?.database === "missing";
    const inspection =
      !state || missing || pastActivation(state) || notCarriedOn(state)
        ? this.firstInspection
        : undefined;
    const noLongerHeld =
      inspection !== undefined &&
      !restarting &&
      (this.#firstSession?.keyRefused === true || notCarriedOn(state));
    const summary = this.firstWipeSummary;
    const ask = missing ? summary : undefined;
    const confirmOpen = this.firstRestartConfirm && summary !== undefined;
    const refused = this.firstStartAgainRefused;
    const offered = inspection !== undefined && wipeOffered(inspection);
    const refusalWords = {
      "setup-finished": t.setupFinished,
      "kept-records": t.keptFault,
      "may-have-filed": t.wipeMayHaveFiled,
      unexpected: t.wipeUnexpected,
      "too-large": t.wipeTooLarge,
      unreadable: t.wipeUnreadable,
      fault: t.wipeFault,
      insecure: t.wipeInsecure,
      unavailable: t.wipeUnavailable,
    }[refused ?? "unavailable"];
    const terminal = pastActivation(state) || notCarriedOn(state) || state?.status === "complete";
    const heldError =
      (!terminal || this.#firstSession?.recoveryRequired) &&
      !missing &&
      !this.firstOwnerBusy &&
      !restarting &&
      state !== undefined
        ? this.firstOwnerError
        : undefined;
    const startAgain = html`<wt-button
      data-test="start-again"
      variant="secondary"
      ?disabled=${this.firstOwnerBusy || !offered}
      @click=${() => void this.#openWipeConfirmation("start-again")}
      >${t.startAgain}</wt-button
    >`;
    const noInvoiceFound =
      !missing && summary?.databaseUnreadable !== true && summary?.reached !== "unknown";
    const recoverBackup = html`<wt-button
      data-test="recover-backup"
      variant="secondary"
      ?disabled=${this.firstOwnerBusy || !offered}
      @click=${() => void this.#openWipeConfirmation("recover")}
      >${t.recoverBackup}</wt-button
    >`;
    const cancelStartAgain = html`<wt-button
      slot="cancel"
      data-test="cancel-start-again"
      variant="secondary"
      ?disabled=${this.firstOwnerBusy}
      @click=${() => this.#cancelWipe()}
      >${t.cancel}</wt-button
    >`;
    const recovering = confirmOpen && this.firstWipeKind === "recover";
    const startAgainConfirm = !confirmOpen
      ? nothing
      : html`${
            summary.reached === "unknown"
              ? html`<p data-test="setup-record-damaged">${t.setupRecordDamaged}</p>`
              : nothing
          }${
            summary.recoveryRecordDamaged === true
              ? html`<p data-test="recovery-record-damaged">${t.recoveryRecordDamaged}</p>`
              : nothing
          }${
            summary.databaseUnreadable === true
              ? html`<p data-test="setup-database-unreadable">${t.setupDatabaseUnreadable}</p>`
              : nothing
          }
          ${
            recovering
              ? html`<p data-test="recover-deletes">
                  ${noInvoiceFound ? `${t.recoverDeletes} ${t.noInvoiceSent} ${t.recoverThen}` : `${t.recoverDeletes} ${t.recoverThen}`}
                </p>`
              : html`<p data-test="start-again-deletes">
                  ${noInvoiceFound ? `${t.heldLost} ${t.noInvoiceSent}` : t.heldLost}
                </p>`
          }
          <label
            ><input
              data-test="retire-confirmed"
              name=${missing ? "missing-database-confirmed" : "retire-setup"}
              type="checkbox"
              .checked=${this.firstRetireConfirmed}
              ?disabled=${this.firstOwnerBusy}
              @change=${(event: Event) => {
                this.firstRetireConfirmed = (event.currentTarget as HTMLInputElement).checked;
              }}
            />${missing ? t.missingConfirm : recovering ? t.retireRecover : t.retireConfirmed}</label
          >
          <wt-form-actions .error=${this.firstWipeError?.() ?? ""}>
            ${cancelStartAgain}
            <wt-button
              data-test=${recovering ? "confirm-recover" : "confirm-start-again"}
              variant=${this.firstRetireConfirmed || this.firstOwnerBusy ? "danger" : "secondary"}
              ?disabled=${!this.firstRetireConfirmed || this.firstOwnerBusy}
              @click=${() => void this.#sendWipeFirstSetup()}
              >${recovering ? t.recoverBackup : t.startAgain}</wt-button
            >
          </wt-form-actions>`;
    const stopConfirm = html`<p data-test="stop-asks">${t.stopAsk}</p>
      <wt-form-actions .error=${this.firstWipeError?.() ?? ""}>
        <wt-button
          slot="cancel"
          data-test="cancel-stop"
          variant="secondary"
          ?disabled=${this.firstOwnerBusy}
          @click=${() => this.#cancelWipe()}
          >${t.cancel}</wt-button
        >
        <wt-button
          data-test="confirm-stop"
          variant="danger"
          ?disabled=${this.firstOwnerBusy}
          @click=${() => void this.#stopFirstSetup()}
          >${t.stopConfirm}</wt-button
        >
      </wt-form-actions>`;
    const wipeError =
      !confirmOpen && !this.firstOwnerBusy && this.firstWipeError
        ? html`<wt-form-actions .error=${this.firstWipeError()}></wt-form-actions>`
        : nothing;
    const refusal =
      refused !== undefined || (inspection !== undefined && !offered)
        ? html`<p data-test="start-again-refused" tabindex="-1">${refusalWords}</p>`
        : nothing;
    return html`<section data-test="screen-first-owner">
      <h1>${inspection && !restarting ? t.interrupted : t.heading}</h1>
      ${restarting ? html`<p role="status">${this.firstStopped ? t.stopped : t.restarting}</p>` : nothing}
      ${missing ? html`<p data-test="missing-database">${t.missingDatabase}</p>` : nothing}
      ${noLongerHeld ? html`<p data-test="owner-required">${say("shell.first_setup.owner_required")()}</p>` : nothing}
      ${this.firstOwnerBusy ? html`<p role="status">${t.waiting}</p>` : nothing}
      ${heldError ? html`<wt-form-actions .error=${heldError()}></wt-form-actions>` : nothing}
      ${
        inspection && !restarting
          ? this.firstStopConfirm
            ? stopConfirm
            : ask
              ? html`<p>${t.missingAsk}</p>
                  <ul data-test="missing-reached">
                    <li>
                      ${
                        ask.reached === "fiscal-started"
                          ? t.reachedFiscalStarted
                          : ask.reached === "fiscal-finished"
                            ? t.reachedFiscalFinished
                            : t.reachedNotStarted
                      }
                    </li>
                  </ul>
                  ${recovering ? nothing : html`<p>${t.missingBackup}</p>`}
                  <div class="missing-actions" data-test="missing-actions">
                    ${recovering ? nothing : recoverBackup}${confirmOpen ? nothing : startAgain}
                  </div>
                  ${startAgainConfirm} ${wipeError}`
              : html`${refused === undefined && !confirmOpen ? startAgain : nothing} ${refusal}
                ${startAgainConfirm}
                ${refused === undefined && !recovering ? recoverBackup : nothing} ${wipeError}`
          : nothing
      }
      ${state?.status === "abandoned" ? html`<p>${t.retired}</p>` : nothing}
      ${!missing && state?.consumptionIntent && terminal && state.status !== "complete" && !pastActivation(state) ? html`<p>${t.consumed}</p>` : nothing}
      ${!missing && state?.status === "complete" ? html`<p>${t.complete}</p>` : nothing}
      ${
        !heldError && !inspection && (!state || pastActivation(state)) && !this.firstOwnerBusy
          ? html`<wt-form-actions .error=${this.firstOwnerError?.() ?? ""}></wt-form-actions>`
          : nothing
      }
      ${!missing && state?.status === "abandoned" && !state.consumptionIntent ? html`<wt-button data-test="replace-attempt" @click=${() => this.#replaceFirstSetup()}>${t.replace}</wt-button>` : nothing}
      ${!missing && state && !terminal ? html`<wt-button data-test="abandon-attempt" variant="ghost" ?disabled=${this.firstOwnerBusy} @click=${() => void this.#abandonFirstSetup()}>${t.abandon}</wt-button>` : nothing}
      <wt-button
        data-test="reconnect-first"
        variant="secondary"
        ?disabled=${this.firstOwnerBusy}
        @click=${() => void this.#reconnectFirstSetup()}
        >${t.reconnect}</wt-button
      >
      <p>
        <a
          data-test="secure-connection"
          href="/setup/connection"
          target="_blank"
          rel="noopener noreferrer"
          >${t.secureConnection}</a
        >
      </p>
    </section>`;
  }

  #renderScreen(): TemplateResult {
    const firstSession = this.#firstSession;
    switch (this.screen) {
      case "first-owner":
        return this.#renderFirstOwner();
      case "first-setup":
        return html`<setup-initial-setup-screen
          data-test="screen-first-setup"
          .session=${this.#firstSession}
          .offerings=${this.firstOfferings}
          .contributions=${SETUP_MODULES}
          .locale=${currentLocale()}
          @initial-reconnect=${() => void this.#reconnectFirstSetup()}
          @initial-edit-details=${(event: Event) => {
            event.stopPropagation();
            this.#navigateTo("venue");
          }}
          @initial-setup-ready=${() => {
            this.firstReady = true;
            this.#goto("review");
          }}
        ></setup-initial-setup-screen>`;
      case "connection":
        return html`<setup-connection-screen
          data-test="screen-connection"
          .errorMessage=${this.connectionFailure?.message()}
          .checking=${this.connectionChecking}
          .setupUnavailable=${this.connectionFailure?.canRetry === false}
          @connection-continue=${() => void this.#continueConnection()}
          @connection-join=${() => void this.#continueConnection("join")}
        ></setup-connection-screen>`;
      case "role":
        return html`<setup-role-screen data-test="screen-role"></setup-role-screen>`;
      case "restore":
        return html`<setup-restore-screen
          data-test="screen-restore"
          .api=${this.api}
          .boxAddress=${this.boxAddress}
          .errorMessage=${this.restoreError?.()}
          .refusal=${this.restoreError}
          .invalidField=${this.restoreInvalidField}
          .liveSince=${this.restoreLiveSince}
          .liveUnknown=${this.restoreLiveUnknown}
          .request=${this.restoreRequest}
        ></setup-restore-screen>`;
      case "restore-bucket":
        return html`<setup-restore-bucket-screen
          data-test="screen-restore-bucket"
          .api=${this.api}
          .boxAddress=${this.boxAddress}
          .errorMessage=${this.bucketRestoreError?.()}
          .refusal=${this.bucketRestoreError}
          .invalidField=${this.bucketInvalidField}
          .liveSince=${this.bucketLiveSince}
          .liveUnknown=${this.bucketLiveUnknown}
          .venue=${this.bucketVenue}
          .request=${this.bucketRequest}
        ></setup-restore-bucket-screen>`;
      case "cloud-restore":
        return html`<setup-cloud-restore-screen
          data-test="screen-cloud-restore"
          .api=${this.api}
          .boxAddress=${this.boxAddress}
          .view=${this.cloudRecoveryView}
          .retryConfirmation=${this.cloudRetryConfirmation}
          .errorMessage=${this.cloudRecoveryError?.()}
          .refusal=${this.cloudRecoveryError}
          .invalidField=${this.cloudInvalidField}
          .busy=${this.cloudRecoveryBusy}
          .liveSince=${this.cloudLiveSince}
          .liveUnknown=${this.cloudLiveUnknown}
        ></setup-cloud-restore-screen>`;
      case "cloud-sign-in":
        return html`<setup-cloud-sign-in-screen
          data-test="screen-cloud-sign-in"
          .returnFailed=${this.cloudSignInError}
          .start=${(isCurrent: () => boolean) => this.#startCloudSignIn(isCurrent)}
        ></setup-cloud-sign-in-screen>`;
      case "live-source":
        return html`<setup-live-source-screen
          data-test="screen-live-source"
          .errorMessage=${this.configurationError?.message()}
          .errorCode=${this.configurationError?.code}
          .refusedRequest=${this.configurationError?.request}
          .beforeEmpty=${(proceed: () => void, signal: AbortSignal) => this.#requestStartEmpty(proceed, signal)}
        ></setup-live-source-screen>`;
      case "configuration-preview":
        return html`<setup-configuration-preview-screen
          data-test="screen-configuration-preview"
          .preview=${this.configurationPreview}
        ></setup-configuration-preview-screen>`;
      case "fiscal-test":
        return html`<setup-fiscal-test-screen
          data-test="screen-fiscal-test"
          .nextScreen=${this.draft.mode === "live" && !this.developmentMode ? "email" : "review"}
          .status=${this.fiscalTestStatus}
          .rejections=${this.fiscalTestRejections}
          .running=${this.fiscalTestRunning}
          .errorMessage=${this.fiscalTestError?.()}
        ></setup-fiscal-test-screen>`;
      case "email":
        return html`<setup-email-screen
          data-test="screen-email"
          .email=${this.draft.email}
          .cloudStaffEmailCheck=${this.cloudStaffEmailCheck}
          .retryCloudStaffEmail=${() => this.#loadCloudStaffEmail()}
          .cloudStaffEmail=${this.draft.cloudStaffEmail === true}
          .mode=${this.draft.mode === "prepare" ? "prepare" : "live"}
          .adminEmail=${this.draft.venue?.admin?.email ?? ""}
          .api=${firstSession === undefined ? this.api : { runEmailTest: (email: EmailSettingsDraft) => firstSession.runEmailTest(email) }}
          .errorMessage=${this.emailError?.()}
          .backScreen=${this.draft.mode === "live" && this.draft.venue?.fiscalTerritory === "ES-common" && !this.developmentMode ? "fiscal-test" : "venue"}
        ></setup-email-screen>`;
      case "mode":
        return html`<setup-mode-screen
          data-test="screen-mode"
          .installationOrigin=${this.installationOrigin}
          .environment=${this.environment}
          .otherBoxFound=${this.otherBoxFound}
          .beforeChoice=${(
            mode: "demo" | "prepare" | "live" | undefined,
            proceed: () => void,
            signal: AbortSignal,
          ) => this.#requestModeChoice(mode, proceed, signal)}
        ></setup-mode-screen>`;
      case "connect":
        return html`<setup-connect-screen
          data-test="screen-connect"
          .backScreen=${this.#connectBackScreen}
          .api=${this.#joinApi}
          .handle=${this.#joinValue(JOIN_HANDLE_KEY)}
          .refusal=${this.joinRefusal}
          .errorMessage=${this.connectError?.()}
        ></setup-connect-screen>`;
      case "admin":
        return html`<setup-admin-screen
          data-test="screen-admin"
          .draft=${this.draft}
          .heldCredentials=${this.#cloudAdminTab !== undefined}
          .backScreen=${this.draft.mode === "live" && this.developmentMode ? "live-source" : "mode"}
          .refusal=${this.adminRefusal?.()}
        ></setup-admin-screen>`;
      case "venue":
        return html`<setup-venue-screen
          data-test="screen-venue"
          .addressProvider=${this.cloudAddressProvider}
          .draft=${this.draft}
          .errorMessage=${this.venueError?.()}
          .refusal=${this.venueError}
          .invalidField=${this.venueInvalidField}
          .certificateBeforeVenue=${this.#certificateIdentity !== undefined}
          .certificateTaxId=${Boolean(this.#certificateIdentity?.taxId)}
        ></setup-venue-screen>`;
      case "cert":
        return html`<setup-cert-screen
          data-test="screen-cert"
          .draft=${this.draft}
          .refusal=${this.certificateRefusal}
          .inspect=${
            this.#checkingCertificateBeforeVenue && this.#certificateFirst
              ? (cert: AeatCertDraft, current: () => boolean) =>
                  this.#inspectCertificate(cert, current)
              : undefined
          }
        ></setup-cert-screen>`;
      case "review":
        return html`<setup-review-screen
          data-test="screen-review"
          .usesAllocation=${this.#firstSession !== undefined}
          .backScreen=${(this.draft.mode === "live" || this.draft.mode === "prepare") && !this.developmentMode ? "email" : "venue"}
          .draft=${this.draft}
          .errorMessage=${this.reviewError?.()}
          .errorReportExample=${this.errorReportExample}
        ></setup-review-screen>`;
      case "provisioning":
        return html`<setup-provisioning-screen
          data-test="screen-provisioning"
          .legalName=${this.draft.venue?.legalName}
          .onboardingIntent=${this.draft.mode}
          .message=${this.provisionMessage?.()}
          .canRetry=${this.provisionCanRetry}
          .reloadLabel=${this.provisionReloadLabel?.()}
          .canReset=${this.provisionCanReset}
        ></setup-provisioning-screen>`;
      case "reset":
        return html`<setup-reset-screen
          data-test="screen-reset"
          .busy=${this.resetBusy}
          .errorMessage=${this.resetError?.()}
          .refusal=${this.resetError}
          .serversUrl=${this.primaryServersUrl}
          .contactUrl=${this.contactUrl}
          .outcome=${this.resetOutcome && { kind: this.resetOutcome.kind, message: this.resetOutcome.message() }}
        ></setup-reset-screen>`;
      case "done":
        return html`<setup-done-screen
          data-test="screen-done"
          .api=${this.api}
          .cloudStaffEmailUnavailable=${this.cloudStaffEmailUnavailable}
          .mirrorJoin=${this.mirrorJoin}
          .serversUrl=${this.primaryServersUrl}
          .contactUrl=${this.contactUrl}
          .onboardingIntent=${this.draft.mode}
          .restored=${this.restored}
          .recoveryPackPdf=${this.recoveryPackPdf}
          .masterKey=${this.masterKey}
          .masterKeyName=${this.masterKeyName}
        ></setup-done-screen>`;
      default:
        return html`<setup-mode-screen
          data-test="screen-mode"
          .installationOrigin=${this.installationOrigin}
          .environment=${this.environment}
          .otherBoxFound=${this.otherBoxFound}
        ></setup-mode-screen>`;
    }
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "setup-app": SetupApp;
  }
}
