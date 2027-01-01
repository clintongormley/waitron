import type { AlertView } from "../api/servers-api.js";
import { turnOffActions, turnOffStyles } from "./backup-turn-off.js";
import {
  BUCKET_FIELDS,
  missingBucketField,
  renderBucketField,
  type BucketFieldRow,
} from "./backup-bucket-fields.js";
import { dashboardQuery } from "../api/live-queries.js";
import { invalidFieldsMessage, QueryController, hasCodeMessage } from "@waitron/dashboard-kit";
import { LitElement, type PropertyValues, type TemplateResult, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { keyed } from "lit/directives/keyed.js";
import { subscribeLocalDay, isPlainWebAddress } from "@waitron/shared";
import {
  ChangeObserver,
  baseStyles,
  fieldFeedbackStyles,
  pageTitleStyles,
  draftScopeFor,
  leaveCoordinatorFor,
  EMPTY_REQUIRED,
  FormFeedback,
  formMessage,
  formMessageStyles,
  bottomMessage,
  saveActionState,
  submitOnEnter,
  type DraftScope,
  UrlStateController,
  type WtButton,
} from "@waitron/ui";
import { dashboardPath } from "../navigation.js";
import { parentLink, parentLinkStyles } from "../widgets/parent-link.js";
import { backupScreenStyles } from "./backup-screen-styles.js";
import {
  copyFault,
  copyRowStyles,
  copyValue,
  faultLine,
  nextBackup,
  placeName,
} from "./backup-copy-rows.js";
import { notMade, placeRows, whyNotLoaded } from "./backup-faults.js";
import { BACKUP_PAGE_TITLES, backupPage, type BackupPage } from "./backup-pages.js";
import { sameValue } from "../widgets/product-editor-model.js";
import "@waitron/ui/src/components/wt-banner.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-switch.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-number-stepper.js";
import { fill, t } from "../i18n/t.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import type { BackupOpen } from "./backup-front.js";
import "./backup-front.js";
import "./stream-settings-panel.js";
import "./recovery-pack-card.js";
import "./backup-configuration-export.js";
import "../widgets/backup-settings-evidence.js";
import type { DashboardApi } from "../api/client.js";
import type {
  BackupApplyBody,
  BackupSchedule,
  BackupStatusView,
  BackupWriteAnswer,
} from "../api/backup-api.js";
import {
  EMPTY_CUSTOM,
  SUGGESTED_FOLDER,
  destinationsBody,
  hasUnusableFolder,
  heldBucket,
  keepsHeldSecret,
  openingDestinations,
  type BucketChoice,
  type BucketPlace,
  type CustomBucket,
} from "./backup-destination-model.js";
import { FirstListRead } from "../widgets/first-list-read.js";
import {
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";

interface ArchiveDraft {
  cloudOn: boolean;
  folderOn: boolean;
  bucket: BucketChoice;
  folder: string;
  custom: CustomBucket;
  daysMode: "daily" | "weekdays";
  weekdays: number[];
  timeMode: "auto" | "fixed";
  atTime: string;
  retainCount: string;
  retainDays: string;
}

/** What the form shows where the status names no schedule or limits of its own. */
const DEFAULT_POLICY = {
  daysMode: "daily",
  weekdays: [1, 2, 3, 4, 5],
  timeMode: "auto",
  atTime: "03:00",
  retainCount: "7",
  retainDays: "30",
} as const;

function archivePayload(value: ArchiveDraft): unknown {
  return {
    cloud: value.cloudOn,
    destinations: destinationsBody(value.folderOn, value.folder, value.bucket, value.custom),
    days: value.daysMode === "daily" ? "daily" : [...value.weekdays].sort((a, b) => a - b),
    at: value.timeMode === "auto" ? "auto" : value.atTime,
    count: parseRetention(value.retainCount) ?? value.retainCount,
    daysRetained: parseRetention(value.retainDays) ?? value.retainDays,
  };
}

/** What a person changes as one: a status fills in each of these whole, or leaves it as it is. */
const DRAFT_UNITS: readonly (readonly (keyof ArchiveDraft)[])[] = [
  ["cloudOn"],
  ["folderOn", "folder"],
  ["bucket", "custom"],
  ["daysMode", "weekdays"],
  ["timeMode", "atTime"],
  ["retainCount"],
  ["retainDays"],
];
type DraftUnit = (typeof DRAFT_UNITS)[number];

const LIMITS = ["retainCount", "retainDays"] as const;
type Limit = (typeof LIMITS)[number];

const withUnits = (
  draft: ArchiveDraft,
  from: ArchiveDraft,
  units: readonly DraftUnit[],
): ArchiveDraft => ({
  ...draft,
  ...Object.fromEntries(units.flat().map((name) => [name, from[name]])),
});

/** A secret is never a baseline: a saved one is held by the box, and Discard never restores one. */
const withoutSecret = (draft: ArchiveDraft): ArchiveDraft => ({
  ...draft,
  custom: { ...draft.custom, secretAccessKey: "" },
});

const sameUnit = (unit: DraftUnit, a: ArchiveDraft, b: ArchiveDraft): boolean =>
  sameValue(archivePayload(withUnits(b, a, [unit])), archivePayload(b));

/** A box never set up names none; nor does one whose saved settings are still to be loaded. */
function namesSettings(s: BackupStatusView): boolean {
  return (
    s.enabled ||
    s.storedDisabled ||
    s.loadErrorCode !== null ||
    s.cloud === true ||
    s.destinations.length > 0
  );
}

function parseRetention(text: string): number | null {
  const n = Number(text);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/** Refusals that name nothing the form shows a field for: they go in the form's bottom message. */
const FORM_REFUSALS = new Set([
  "backup.stream_not_configured",
  "backup.archive_namespace_overlap",
  "backup.archive_test_failed",
  "backup.stream_settings_unreadable",
]);

type CustomField = keyof CustomBucket;

const isCustomField = (value: unknown): value is CustomField =>
  BUCKET_FIELDS.some((f) => f.field === value);

/** Only a probe reason with a sentence of its own is shown, never the param's own text. */
const TEST_REASON_KEYS: Readonly<Record<string, Parameters<typeof t>[0]>> = {
  timed_out: "backup.archive_test.timed_out",
  read_mismatch: "backup.archive_test.read_mismatch",
  not_listed: "backup.archive_test.not_listed",
};

const decreaseLabel = (label: string) => fill("action.decrease", { label });
const increaseLabel = (label: string) => fill("action.increase", { label });

/** Monday-first display order; `n` is the `Date.getDay()` value the server's schedule expects. */
const WEEKDAYS: { n: number; labelKey: Parameters<typeof t>[0] }[] = [
  { n: 1, labelKey: "backup.weekday.mon" },
  { n: 2, labelKey: "backup.weekday.tue" },
  { n: 3, labelKey: "backup.weekday.wed" },
  { n: 4, labelKey: "backup.weekday.thu" },
  { n: 5, labelKey: "backup.weekday.fri" },
  { n: 6, labelKey: "backup.weekday.sat" },
  { n: 0, labelKey: "backup.weekday.sun" },
];

@customElement("dashboard-backup-screen")
export class BackupScreen extends LitElement {
  constructor() {
    super();
    new ChangeObserver(this, subscribeLocalDay);
  }

  static override styles = [
    baseStyles,
    fieldFeedbackStyles,
    formMessageStyles,
    FirstListRead.styles,
    dashboardReadNoticeStyles,
    pageTitleStyles,
    parentLinkStyles,
    copyRowStyles,
    turnOffStyles,
    backupScreenStyles,
  ];

  @property({ attribute: false }) behind?: AlertView;
  @property({ type: Boolean }) safeMode = false;
  @property({ attribute: false }) api!: DashboardApi;
  @property({ type: Boolean }) canManage = false;
  @property({ type: Boolean }) canDownload = false;
  @property({ attribute: false }) onboardingIntent?: "demo" | "prepare" | "live";
  readonly #queries = new QueryController(
    this,
    () => this.api.liveData,
    (error) => {
      this.refreshError = { code: codeOf(error), error };
    },
  );
  /** Counts write answers taken, so a status read that began before one cannot replace it. */
  #writeAnswers = 0;

  readonly #url = new UrlStateController(this, () => this.#followAddress(), dashboardPath);
  @state() private view: string | null = null;
  #page: BackupPage | null = null;
  /** The page the front asked to open with its window or form, until another page is shown. */
  #asked: BackupPage | null = null;
  /** The page a press or the browser's Back has just left for the front. */
  #left: BackupPage | null = null;
  #titleTakesFocus = false;

  @state() private status?: BackupStatusView;
  @state() private actionFailure: { code: string } | null = null;
  /** Kept apart from `actionFailure` so a later good read clears its own failure and never an action's. */
  @state() private refreshError: { code: string; error: unknown } | null = null;
  readonly #statusRead = new FirstListRead(
    this,
    () => this.status === undefined && this.refreshError === null,
  );

  @state() private cloudOn = false;
  @state() private cloudRefused: "cloud" | "schedule" | null = null;
  @state() private folderOn = true;
  @state() private bucket: BucketChoice = "none";
  @state() private folder = "";
  @state() private folderRefused = false;
  @state() private folderRefusalReason = "";
  @state() private folderScratchRoot = "";
  /** Another bucket's fields. The secret lives in memory only, and is cleared once saved. */
  @state() private custom: CustomBucket = { ...EMPTY_CUSTOM };
  @state() private customRefused: CustomField | null = null;
  @state() private secretSentRefused = false;
  @state() private secretDemanded = false;
  /** A refusal naming no field the form shows, for the bottom message until the next submission. */
  @state() private formRefusal: {
    code: string;
    reason: string | null;
  } | null = null;
  @state() private reloadErrorCode: string | null = null;
  /** What the last save sent, when the box could not load it: the status then names older settings. */
  #unloaded: ArchiveDraft | null = null;
  /** The revision the last write's answer named: a read naming another has loaded something newer. */
  #answeredRevision: string | null = null;
  /** A box that names no settings of its own is offered the form as it stands, ready to be sent. */
  #suggesting = false;
  @state() private evidenceOpen = false;

  @state() private daysMode: ArchiveDraft["daysMode"] = DEFAULT_POLICY.daysMode;
  @state() private weekdays: number[] = [...DEFAULT_POLICY.weekdays];
  @state() private timeMode: ArchiveDraft["timeMode"] = DEFAULT_POLICY.timeMode;
  @state() private atTime: string = DEFAULT_POLICY.atTime;
  @state() private retainCount: string = DEFAULT_POLICY.retainCount;
  @state() private retainDays: string = DEFAULT_POLICY.retainDays;
  readonly #feedback = new FormFeedback(this);
  @state() private retentionRefused = false;

  @state() private submitting = false;
  @property({ type: Boolean }) canManageMenus = false;
  @property({ type: Boolean }) canManagePay = false;

  @state() private streamPermissionRefused = false;
  @state() private turnOffArmed = false;

  #archiveScope?: DraftScope<ArchiveDraft>;
  /** What the draft scope measures the form against, and what Cancel puts back. */
  #baseline?: ArchiveDraft;
  /** A status read that arrived while a write was out, for when the write is refused. */
  #heldRead?: () => void;
  #generation = 0;

  #archiveValue(): ArchiveDraft {
    return {
      cloudOn: this.cloudOn,
      folderOn: this.folderOn,
      bucket: this.bucket,
      folder: this.folder,
      custom: { ...this.custom },
      daysMode: this.daysMode,
      weekdays: [...this.weekdays],
      timeMode: this.timeMode,
      atTime: this.atTime,
      retainCount: this.retainCount,
      retainDays: this.retainDays,
    };
  }

  #trackArchive(): void {
    if (!this.isConnected) return;
    if (!this.status?.isPrimary) {
      this.#archiveScope?.dispose();
      this.#archiveScope = undefined;
      this.#baseline = undefined;
      return;
    }
    if (this.#archiveScope !== undefined) return;
    this.#baseline = withoutSecret(this.#archiveValue());
    // A Cloud choice the form does not show is no unsaved change.
    const compared = (draft: ArchiveDraft) =>
      archivePayload({ ...draft, cloudOn: draft.cloudOn && this.#cloudOffered });
    this.#archiveScope = draftScopeFor<ArchiveDraft>(this, {
      id: this,
      current: () => this.#archiveValue(),
      snapshot: withoutSecret,
      equal: (a, b) => sameValue(compared(a), compared(b)),
      restore: (value) => this.#fill(value),
    }).scope;
  }

  /** Another screen's address, seen on the way out of Backups, changes no page here. */
  #followAddress(): void {
    if (this.#url.read("dashboard") === "backup") this.view = this.#url.read("view");
  }

  protected override willUpdate(changed: PropertyValues): void {
    const linkedPrint = new URL(location.href).searchParams.get("recovery-pack") === "make";
    if (linkedPrint && this.view === null && this.canManage) {
      // Before the card reads and drops the link's query, or the page would turn back into the front.
      this.view = "pack";
      void this.#url.write({ view: "pack" }, true);
    }
    const page = backupPage(this.view, this);
    if (page === this.#page) return;
    const moved = this.hasUpdated && changed.has("view");
    this.#titleTakesFocus = moved && page !== null;
    this.#left = moved ? this.#page : null;
    this.#page = page;
    if (page !== this.#asked) this.#asked = null;
    if (!this.isConnected) return;
    if (this.hasUpdated) this.#clear();
    this.#start();
  }

  protected override updated(changed: PropertyValues): void {
    this.#trackArchive();
    if (this.#titleTakesFocus) this.renderRoot.querySelector("h1")!.focus();
    this.#titleTakesFocus = false;
    if (DRAFT_UNITS.flat().some((name) => changed.has(name))) this.#archiveScope?.changed();
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.#page = backupPage(this.view, this);
    this.#start();
  }

  #start(): void {
    this.#trackArchive();
    this.actionFailure = null;
    if (this.#page !== null) void this.#load();
  }

  override disconnectedCallback(): void {
    this.#clear();
    super.disconnectedCallback();
  }

  /** Forgets what was typed, refused or begun, on leaving Backups or one of its pages. */
  #clear(): void {
    this.#generation++;
    this.#archiveScope?.dispose();
    this.#archiveScope = undefined;
    this.#heldRead = undefined;
    this.turnOffArmed = false;
    this.secretDemanded = false;
    this.evidenceOpen = false;
    this.#feedback.reset();
    this.#clearRefusals();
    this.submitting = false;
    this.reloadErrorCode = null;
    // The line that says why such settings are not in force goes, so they can be sent again.
    this.#suggesting ||= this.#unloaded !== null;
    this.#unloaded = null;
    this.custom = { ...this.custom, secretAccessKey: "" };
    this.#maskArchiveSecret();
    this.streamPermissionRefused = false;
  }

  #clearRefusals(): void {
    this.retentionRefused = false;
    this.folderRefused = false;
    this.cloudRefused = null;
    this.customRefused = null;
    this.formRefusal = null;
  }

  async #load(): Promise<void> {
    this.refreshError = null;
    const query = dashboardQuery(this.api, "getBackupStatus", []);
    try {
      await this.#queries.watch(
        "getBackupStatus",
        {
          ...query,
          key: `${query.key}:write-stamped`,
          read: async () => {
            const writeAnswers = this.#writeAnswers;
            return { writeAnswers, value: await query.read() };
          },
        },
        async ({ writeAnswers, value }) => {
          this.refreshError = null;
          // Filling in would close an open "unsaved changes" question; the next read comes in seconds.
          if (leaveCoordinatorFor(this)?.isAsking()) return;
          const take = () => {
            if (writeAnswers !== this.#writeAnswers) return;
            // Null while the box has loaded nothing.
            if (value.revision !== null && value.revision !== this.#answeredRevision) {
              this.reloadErrorCode = null;
              this.#unloaded = null;
            }
            this.#follow(value);
            if (!value.enabled) this.turnOffArmed = false;
          };
          if (this.submitting) this.#heldRead = take;
          else take();
        },
      );
    } catch (error) {
      this.refreshError = { code: codeOf(error), error };
    }
  }

  get #retentionInvalid(): boolean {
    return parseRetention(this.retainCount) === null || parseRetention(this.retainDays) === null;
  }

  get #daysMissing(): boolean {
    return this.daysMode === "weekdays" && this.weekdays.length === 0;
  }

  get #timeMissing(): boolean {
    return this.timeMode === "fixed" && !/^\d{2}:\d{2}/.test(this.atTime);
  }

  get #policyHeld(): boolean {
    return (
      this.#feedback.attempted &&
      (this.#daysMissing || this.#timeMissing || LIMITS.some((limit) => this.#limitInvalid(limit)))
    );
  }

  get #folderMissing(): boolean {
    return this.folderOn && this.folder.trim() === "";
  }

  get #heldBucket(): BucketPlace | null {
    const unloaded = this.#canRetryReload ? this.#unloaded : null;
    return heldBucket(this.status) ?? (unloaded?.bucket === "custom-s3" ? unloaded.custom : null);
  }

  get #secretRequired(): boolean {
    return this.secretDemanded || !keepsHeldSecret(this.custom, this.#heldBucket);
  }

  #customRequired(f: BucketFieldRow): boolean {
    return f.field === "secretAccessKey" ? this.#secretRequired : f.required === true;
  }

  #customMissing(f: BucketFieldRow): boolean {
    return this.bucket === "custom-s3" && missingBucketField(this.custom, f, this.#secretRequired);
  }

  get #endpointInvalid(): boolean {
    const endpoint = this.custom.endpoint.trim();
    return this.bucket === "custom-s3" && endpoint !== "" && !isPlainWebAddress(endpoint);
  }

  get #cloudAvailable(): boolean {
    return !this.safeMode && this.status?.cloudBackups === "available";
  }

  /** The form shows a Cloud choice: the box offers it, or it is saved and can be removed. */
  get #cloudOffered(): boolean {
    return this.#cloudAvailable || this.status?.cloud === true;
  }

  get #nothingChosen(): boolean {
    return !(this.#cloudAvailable && this.cloudOn) && !this.folderOn && this.bucket === "none";
  }

  get #destinationInvalid(): boolean {
    return (
      this.#nothingChosen ||
      this.#folderMissing ||
      this.#endpointInvalid ||
      BUCKET_FIELDS.some((f) => this.#customMissing(f))
    );
  }

  get #destinationHeld(): boolean {
    return this.#feedback.attempted && this.#destinationInvalid;
  }

  get #saveDisabled(): boolean {
    return this.submitting || this.turnOffArmed || this.#destinationHeld || this.#policyHeld;
  }

  #checkForm(): boolean {
    this.#feedback.press();
    this.#feedback.newRefusal(...LIMITS);
    this.#clearRefusals();
    if (
      !this.#daysMissing &&
      !this.#retentionInvalid &&
      !this.#timeMissing &&
      !this.#destinationInvalid
    )
      return true;
    this.#focusFirstInvalidBox();
    return false;
  }

  #focusFirstInvalidBox(): void {
    void this.updateComplete.then(() => {
      const form = this.shadowRoot!.querySelector<HTMLElement>("#backup-body");
      if (this.cloudRefused === "cloud")
        form?.querySelector<HTMLElement>("[data-test=archive-cloud]")?.focus();
      else if (this.#daysMissing && !this.#destinationInvalid)
        form?.querySelector<HTMLInputElement>(".weekdays input")?.focus();
      else if (form) void this.#feedback.focus(form);
    });
  }

  #retention(): { count: number; days: number } {
    return { count: parseRetention(this.retainCount)!, days: parseRetention(this.retainDays)! };
  }

  #onApplyRefused(error: unknown, sent: BackupApplyBody["destinations"]): void {
    const code = codeOf(error);
    const custom = sent.find((d) => d.kind === "custom-s3");
    const field = (error as { params?: { field?: unknown } } | null)?.params?.field;
    if (code === "backup.cloud_needs_daily" && field === "schedule") {
      this.cloudRefused = "schedule";
    } else if (code === "backup.cloud_unavailable" && field === "cloud" && this.#cloudAvailable) {
      this.cloudRefused = "cloud";
    } else if (code === "backup.request_invalid") {
      // A refusal naming the folder or a custom-bucket field not shown when it answers goes to
      // the bottom message.
      if (field === "retention") {
        this.retentionRefused = true;
      } else if (custom !== undefined && this.bucket === "custom-s3" && isCustomField(field)) {
        this.customRefused = field;
        if (field === "secretAccessKey") {
          this.secretSentRefused = custom.secretAccessKey !== undefined;
          if (!this.secretSentRefused) this.secretDemanded = true;
        }
      } else if (field === "dir" && this.folderOn) {
        this.folderRefused = true;
        const params = (error as { params?: { reason?: unknown; scratchRoot?: unknown } }).params;
        this.folderRefusalReason = typeof params?.reason === "string" ? params.reason : "";
        this.folderScratchRoot = typeof params?.scratchRoot === "string" ? params.scratchRoot : "";
      } else this.formRefusal = { code, reason: null };
    } else if (FORM_REFUSALS.has(code)) {
      const reason = (error as { params?: { reason?: unknown } }).params?.reason;
      this.formRefusal = { code, reason: typeof reason === "string" ? reason : null };
    } else this.formRefusal = { code, reason: null };
  }

  #buildSchedule(): BackupSchedule {
    const days: "daily" | number[] = this.daysMode === "daily" ? "daily" : [...this.weekdays];
    let at: { hour: number; minute: number } | "auto";
    if (this.timeMode === "auto") {
      at = "auto";
    } else {
      const [h, m] = this.atTime.split(":");
      at = { hour: Number(h), minute: Number(m) };
    }
    return { kind: "wall-clock", days, at };
  }

  #applyBody(): BackupApplyBody {
    // The box may already hold what was last sent, though its status still names older settings.
    const held = [this.status?.cloud ?? false, this.#unloaded?.cloudOn ?? this.cloudOn];
    return {
      destinations: destinationsBody(this.folderOn, this.folder, this.bucket, this.custom),
      ...((this.#cloudAvailable || !this.cloudOn) && held.includes(!this.cloudOn)
        ? { cloud: this.cloudOn }
        : {}),
      schedule: this.#buildSchedule(),
      retention: this.#retention(),
    };
  }

  #maskArchiveSecret(): void {
    this.shadowRoot
      ?.querySelector<HTMLElementTagNameMap["wt-input"]>(
        'wt-input[name="archive-bucket-secret-access-key"]',
      )
      ?.maskPassword();
  }

  #forgetSentSecret(sent: string): void {
    this.secretDemanded = false;
    if (this.custom.secretAccessKey !== sent) return;
    this.custom = { ...this.custom, secretAccessKey: "" };
    this.#maskArchiveSecret();
  }

  #noteReload(answer: BackupWriteAnswer, submitted = this.#unloaded): void {
    this.reloadErrorCode = answer.reloadErrorCode ?? null;
    this.#answeredRevision = answer.revision;
    this.#unloaded = this.reloadErrorCode === null ? null : submitted;
  }

  async #save(): Promise<void> {
    if (this.#saveAction().unchanged) return;
    if (this.#saveDisabled) return;
    if (!this.#checkForm()) return;
    this.actionFailure = null;
    this.refreshError = null;
    this.submitting = true;
    const body = this.#applyBody();
    const sent = this.#archiveValue();
    const submitted = withoutSecret({ ...sent, cloudOn: sent.cloudOn && this.#cloudOffered });
    const generation = this.#generation;
    const scope = this.#archiveScope;
    const pressed = this.#button("save-settings") ?? this.#button("apply");
    let marked = false;
    try {
      const status = await this.api.applyBackup(body);
      if (generation !== this.#generation) return;
      this.#forgetSentSecret(sent.custom.secretAccessKey);
      this.#noteReload(status, submitted);
      this.#suggesting = false;
      this.#rebase(submitted);
      this.#takeWriteAnswer(status);
      if (!scope?.isDirty()) this.#feedback.reset();
    } catch (error) {
      if (generation !== this.#generation) return;
      this.#onApplyRefused(error, body.destinations);
      marked = this.formRefusal === null;
    } finally {
      if (generation === this.#generation) this.#answered(pressed, marked);
    }
  }

  #answered(pressed: WtButton | null, marked = false): void {
    this.submitting = false;
    const read = this.#heldRead;
    this.#heldRead = undefined;
    read?.();
    if (pressed) void this.#keepPlace(pressed, marked);
  }

  #button(test: string): WtButton | null {
    return this.renderRoot.querySelector(`[data-test=${test}]`);
  }

  #focusFirstField(): void {
    this.renderRoot
      .querySelector<HTMLElement>("[data-test=archive-destination]")
      ?.focus({ preventScroll: true });
  }

  /** A button that was disabled while sending, or is gone, has lost the keyboard: it goes to the
   * field a refusal marked, else back to the button, or to the first field where that can no longer
   * be pressed. */
  async #keepPlace(pressed: WtButton, marked: boolean): Promise<void> {
    await this.updateComplete;
    await pressed.updateComplete;
    const lost =
      document.activeElement === document.body || this.shadowRoot!.activeElement === pressed;
    if (!lost) return;
    if (marked) this.#focusFirstInvalidBox();
    else if (pressed.isConnected && !pressed.disabled) pressed.focus({ preventScroll: true });
    else this.#focusFirstField();
  }

  async #turnOff(): Promise<void> {
    if (this.submitting) return;
    if (!this.turnOffArmed) {
      this.turnOffArmed = true;
      return;
    }
    this.actionFailure = null;
    this.refreshError = null;
    this.submitting = true;
    const generation = this.#generation;
    const pressed = this.#button("turn-off");
    try {
      const status = await this.api.disableBackup();
      if (generation !== this.#generation) return;
      this.#noteReload(status);
      this.#takeWriteAnswer(status);
      this.api.liveData.invalidate([{ type: "backup_status" }]);
      this.turnOffArmed = false;
    } catch (error) {
      if (generation !== this.#generation) return;
      this.actionFailure = { code: codeOf(error) };
      this.turnOffArmed = false;
    } finally {
      if (generation === this.#generation) this.#answered(pressed);
    }
  }

  /** Takes a new status. One that names settings fills in each part of the form nobody has changed. */
  #follow(s: BackupStatusView): void {
    const before = this.status;
    const turned = before?.enabled !== s.enabled;
    const shown = this.#archiveValue();
    const baseline = this.#baseline;
    this.status = s;
    if (before !== undefined && !namesSettings(s)) return;
    const next = this.#unloaded ?? this.#fieldsFrom(s);
    const followed = DRAFT_UNITS.filter(
      (unit) =>
        (turned || !sameUnit(unit, shown, next)) && (!baseline || sameUnit(unit, shown, baseline)),
    );
    if (
      followed.length === 0 &&
      baseline &&
      sameValue(archivePayload(next), archivePayload(baseline))
    )
      return;
    const demanded = this.secretDemanded;
    this.#open(withUnits(shown, next, followed), next);
    this.secretDemanded = demanded;
    this.#dropRefusalsOf(followed.flat());
  }

  /** Which refusal belongs to which part of the form. */
  #dropRefusalsOf(names: readonly (keyof ArchiveDraft)[]): void {
    if (names.includes("folder")) this.folderRefused = false;
    if (names.includes("custom")) {
      this.customRefused = null;
      this.secretDemanded = false;
    }
    if (names.includes("cloudOn")) this.cloudRefused = null;
    if (names.includes("weekdays") && this.cloudRefused === "schedule") this.cloudRefused = null;
    this.#feedback.dismiss(...LIMITS.filter((limit) => names.includes(limit)));
  }

  #open(fields: ArchiveDraft, saved = fields): void {
    this.#fill(fields);
    this.#suggesting = !namesSettings(this.status!) && this.#unloaded === null;
    this.#rebase(saved);
  }

  #rebase(saved: ArchiveDraft): void {
    this.#baseline = withoutSecret(saved);
    this.#archiveScope?.commit(this.#baseline);
  }

  #takeWriteAnswer(status: BackupStatusView): void {
    this.#writeAnswers++;
    this.#follow(status);
  }

  #cancel(): void {
    this.actionFailure = null;
    this.#feedback.reset();
    this.#clearRefusals();
    this.#open(this.#baseline!);
    this.#maskArchiveSecret();
    // Cancel goes with the change, so the keyboard would be left nowhere.
    this.#focusFirstField();
  }

  #fill(f: ArchiveDraft): void {
    this.secretDemanded = false;
    this.cloudOn = f.cloudOn;
    this.folderOn = f.folderOn;
    this.bucket = f.bucket;
    this.folder = f.folder;
    this.custom = { ...f.custom };
    this.daysMode = f.daysMode;
    this.weekdays = [...f.weekdays];
    this.timeMode = f.timeMode;
    this.atTime = f.atTime;
    this.retainCount = f.retainCount;
    this.retainDays = f.retainDays;
  }

  #fieldsFrom(s: BackupStatusView): ArchiveDraft {
    const fields: ArchiveDraft = {
      ...DEFAULT_POLICY,
      weekdays: [...DEFAULT_POLICY.weekdays],
      cloudOn: s.cloud ?? false,
      ...openingDestinations(s),
    };
    if (s.schedule?.kind === "wall-clock") {
      fields.daysMode = s.schedule.days === "daily" ? "daily" : "weekdays";
      if (Array.isArray(s.schedule.days)) fields.weekdays = [...s.schedule.days];
      if (s.schedule.at !== "auto") {
        fields.timeMode = "fixed";
        const pad = (n: number) => String(n).padStart(2, "0");
        fields.atTime = `${pad(s.schedule.at.hour)}:${pad(s.schedule.at.minute)}`;
      }
    }
    if (s.retention) {
      fields.retainCount = String(s.retention.count);
      fields.retainDays = String(s.retention.days);
    } else if (s.loadErrorCode !== null) {
      // Limits nobody can read are typed again: a guess would delete backups the venue kept.
      fields.retainCount = "";
      fields.retainDays = "";
    }
    return fields;
  }

  #submitOnEnter(event: KeyboardEvent): void {
    submitOnEnter(
      event,
      this.shadowRoot!.querySelector<HTMLElement>("[data-test=save-settings], [data-test=apply]"),
    );
  }

  #onDestination(event: CustomEvent<{ value: string }>): void {
    event.stopPropagation();
    this.folder = event.detail.value;
    this.folderRefused = false;
  }

  #setDaysMode(mode: "daily" | "weekdays"): void {
    this.daysMode = mode;
    if (this.cloudRefused === "schedule") this.cloudRefused = null;
  }

  #toggleWeekday(n: number): void {
    if (this.cloudRefused === "schedule") this.cloudRefused = null;
    this.weekdays = this.weekdays.includes(n)
      ? this.weekdays.filter((d) => d !== n)
      : [...this.weekdays, n];
  }

  override render(): TemplateResult {
    const page = this.#page;
    if (page === null)
      return html`<dashboard-backup-front
        .safeMode=${this.safeMode}
        .api=${this.api}
        .canManage=${this.canManage}
        .canDownload=${this.canDownload}
        .onboardingIntent=${this.onboardingIntent}
        .returnedFrom=${this.#left}
        @backup-open=${({ detail }: CustomEvent<BackupOpen>) => {
          this.#asked = detail.ask ? detail.page : null;
          void this.#url.write({ view: detail.page });
        }}
      ></dashboard-backup-front>`;
    const card = {
      scheduled: () => this.#renderScheduled(),
      continuous: () => this.#renderStream(),
      pack: () => this.#renderPack("pack"),
      keys: () => this.#renderPack("keys"),
      export: () => this.#renderConfigurationExport(),
    }[page]();
    return html`${parentLink({
        href: "/backup",
        label: `${t("backup.title")} ›`,
        landmark: t("backup.title"),
        back: () => void this.#url.write({ view: null }),
      })}
      <h1 class="title" tabindex="-1">${t(BACKUP_PAGE_TITLES[page])}</h1>
      ${keyed(page, card)}`;
  }

  #renderScheduled(): TemplateResult {
    const s = this.status;
    const refresh = this.refreshError;
    const readFailed = refresh !== null && refresh.code !== "authorization.not_permitted";
    const alertKey = this.actionFailure?.code ?? (readFailed ? null : refresh?.code);
    const notice = readFailed
      ? html`<div>
          ${dashboardReadNotice(refresh.error, () => this.#load(), t("backup.status_load_error"))}
        </div>`
      : nothing;
    const denied = alertKey === "authorization.not_permitted";
    const feedback = alertKey
      ? html`
          ${formMessage(codeMessage(alertKey))}
          ${denied && !this.#formNeedsAdmin ? this.#adminAction() : nothing}
        `
      : nothing;
    return html`
      <div class="page">
        ${notice}
        ${s ? this.#renderBody(s, feedback) : refresh === null ? this.#statusRead.render() : feedback}
      </div>
      <dashboard-backup-settings-evidence
        .api=${this.api}
        .open=${this.evidenceOpen}
        @evidence-close=${() => (this.evidenceOpen = false)}
      ></dashboard-backup-settings-evidence>
    `;
  }

  #renderPack(section: "pack" | "keys"): TemplateResult {
    return html`<div class="card recovery-pack">
      <dashboard-recovery-pack-card
        .section=${section}
        .openRequested=${section === "pack" && (this.#asked === "pack" || new URL(location.href).searchParams.get("recovery-pack") === "make")}
        .api=${this.api}
        .canManage=${this.canManage}
      ></dashboard-recovery-pack-card>
    </div>`;
  }

  #renderStream(): TemplateResult {
    return html`<div class="page">
      <dashboard-stream-settings
        .behind=${this.behind}
        .scheduled=${this.status}
        .api=${this.api}
        .openRequested=${this.#asked === "continuous"}
        @stream-permission-refused=${(event: CustomEvent<{ refused: boolean }>) => (this.streamPermissionRefused = event.detail.refused)}
      ></dashboard-stream-settings>
      ${this.streamPermissionRefused ? this.#adminAction() : nothing}
    </div>`;
  }

  get #formNeedsAdmin(): boolean {
    return this.formRefusal?.code === "authorization.not_permitted";
  }

  #adminAction(): TemplateResult {
    return html`<wt-button
      variant="secondary"
      slot="secondary"
      data-test="backup-admin-sign-in"
      @click=${() => this.dispatchEvent(new CustomEvent("admin-sign-in", { bubbles: true, composed: true }))}
      >${t("staff.sign_in_as_admin")}</wt-button
    >`;
  }

  #renderConfigurationExport(): TemplateResult {
    return html`<dashboard-backup-configuration-export
      .api=${this.api}
      .venueName=${this.status?.venueName ?? ""}
      .canManageMenus=${this.canManageMenus}
      .canManagePay=${this.canManagePay}
    ></dashboard-backup-configuration-export>`;
  }

  #renderBody(s: BackupStatusView, feedback: TemplateResult | typeof nothing): TemplateResult {
    if (!s.isPrimary)
      return html`<section class="box" id="backup-body">
        ${feedback}
        <p data-test="not-primary">${t("backup.status.not_primary")}</p>
      </section>`;
    const atTurnOff = s.enabled && this.actionFailure !== null;
    return html`
      ${this.#renderPlaces(s)} ${s.loadErrorCode === null ? nothing : this.#renderUnusable(s)}
      <section class="box" id="backup-body">
        ${atTurnOff ? nothing : feedback} ${this.#renderForm(s)}
        ${s.enabled ? html`${atTurnOff ? feedback : nothing} ${this.#renderTurnOff()}` : nothing}
      </section>
    `;
  }

  #renderPlaces(s: BackupStatusView): TemplateResult | typeof nothing {
    const places = placeRows(s, undefined, this.safeMode);
    if (places.length === 0) return nothing;
    const stopped = notMade(s);
    return html`<section class="box places">
      <div class="rows">
        ${stopped ? html`<div class="entry stopped">${copyFault(stopped)}</div>` : nothing}
        ${places.map((place) => {
          const faults = [
            copyFault(place),
            nextBackup(place.dueAt),
            faultLine(null, place.oldBackups),
          ].filter((fault) => fault !== nothing);
          return html`<div class="entry">
            <wt-menu-row
              class=${place.time === null ? "quiet" : ""}
              data-test="place-${place.id}"
              .label=${placeName(place.id, place.weekly)}
              .value=${copyValue(place)}
              >${
                faults.length === 0
                  ? nothing
                  : html`<div slot="below" class="under">${faults}</div>`
              }</wt-menu-row
            >
          </div>`;
        })}
      </div>
    </section>`;
  }

  #renderUnusable(s: BackupStatusView): TemplateResult {
    return html`<div class="unusable">
      <wt-banner tone="warning"><span slot="message">${whyNotLoaded(s)}</span></wt-banner>
      <wt-button
        data-test="evidence-open"
        variant="secondary"
        @click=${() => (this.evidenceOpen = true)}
        >${t("backup_evidence.heading")}</wt-button
      >
    </div>`;
  }

  #reloadFailedLine(s: BackupStatusView, code: string): string {
    const retried = code === s.loadErrorCode ? "" : t("backup.reload_failed_retry");
    return bottomMessage(
      t("backup.reload_failed_after_save"),
      hasCodeMessage(code) ? codeMessage(code) : retried,
    );
  }

  #renderDestinationField(): TemplateResult {
    const warning =
      this.status?.cloud && !this.cloudOn && this.status.stream?.toCloud
        ? t("backup.destination.stop_cloud_copy")
        : nothing;
    const cloudMessage =
      this.cloudRefused === "cloud" ? codeMessage("backup.cloud_unavailable") : "";
    const missingDestination = this.#feedback.attempted && this.#nothingChosen;
    const folderMessage = this.folderRefused
      ? this.folderRefusalReason === "scratch"
        ? fill("backup.destination.folder_scratch_refused", { folder: this.folderScratchRoot })
        : this.folderRefusalReason === "unreadable"
          ? t("backup.destination.folder_unreadable")
          : this.folderRefusalReason === "relative"
            ? t("backup.destination.folder_relative")
            : t("backup.destination.folder_refused")
      : this.#feedback.attempted && this.#folderMissing
        ? EMPTY_REQUIRED
        : "";
    return html`
      <h2>${t("backup.destination.title")}</h2>
      <wt-combobox
        data-test="archive-destination"
        name="archive-destination"
        search="never"
        label=${t("backup.destination.bucket")}
        .options=${[
          { value: "none", fixed: true, label: t("backup.destination.bucket_none") },
          { value: "custom-s3", label: t("backup.destination.choice_custom") },
        ]}
        .value=${this.bucket}
        .error=${missingDestination ? EMPTY_REQUIRED : ""}
        @wt-change=${(e: CustomEvent<{ value: string }>) => {
          e.stopPropagation();
          this.bucket = e.detail.value as BucketChoice;
          this.customRefused = null;
        }}
      ></wt-combobox>
      ${this.bucket === "custom-s3" ? BUCKET_FIELDS.map((f) => this.#renderCustomField(f)) : nothing}
      ${
        this.#cloudAvailable
          ? html`<div>
              <wt-switch
                data-test="archive-cloud"
                name="backup-cloud"
                label=${placeName("cloud", this.status?.cloudWeekly === "now")}
                .invalid=${missingDestination}
                .checked=${this.cloudOn}
                .description=${cloudMessage}
                @wt-change=${(e: CustomEvent<{ checked: boolean }>) => {
                  e.stopPropagation();
                  this.cloudOn = e.detail.checked;
                  this.cloudRefused = null;
                }}
              ></wt-switch>
              ${cloudMessage ? html`<div class="error">${cloudMessage}</div>` : nothing}
            </div>`
          : !this.safeMode && this.status?.cloud && this.cloudOn
            ? html`<wt-button
                data-test="remove-cloud"
                variant="secondary"
                @click=${() => {
                  this.cloudOn = false;
                  this.cloudRefused = null;
                  this.renderRoot
                    .querySelector<HTMLElement>("[data-test=archive-destination]")
                    ?.focus();
                }}
                >${t("backup.destination.remove_cloud")}</wt-button
              >`
            : nothing
      }
      <div class="cloud-warning" role="status">${warning}</div>
      <wt-switch
        data-test="archive-folder-on"
        name="archive-folder"
        label=${t("backup.destination.choice_local")}
        .invalid=${missingDestination}
        .checked=${this.folderOn}
        @wt-change=${(e: CustomEvent<{ checked: boolean }>) => {
          e.stopPropagation();
          this.folderOn = e.detail.checked;
          this.folderRefused = false;
        }}
      ></wt-switch>
      ${
        this.folderOn
          ? html`<wt-input
              data-test="destination"
              name="backup-folder"
              autocapitalize="none"
              autocorrect="off"
              spellcheck="false"
              required
              label=${t("backup.destination.label")}
              hint=${SUGGESTED_FOLDER}
              error=${folderMessage}
              .value=${this.folder}
              @keydown=${(e: KeyboardEvent) => this.#submitOnEnter(e)}
              @wt-change=${(e: CustomEvent<{ value: string }>) => this.#onDestination(e)}
            ></wt-input>`
          : nothing
      }
    `;
  }

  #refusalMessage(field: CustomField): string {
    switch (field) {
      case "endpoint":
        return t("stream.form.endpoint_invalid");
      case "bucket":
        return t("stream.field.bucket_characters");
      case "accessKeyId":
        return t("stream.field.key_characters");
      case "prefix":
        return t(
          hasUnusableFolder(this.custom.prefix.trim())
            ? "stream.field.prefix_folders"
            : "stream.field.check",
        );
      case "secretAccessKey":
        return t(
          this.secretSentRefused
            ? "backup.destination.secret_characters"
            : "backup.destination.secret_refused",
        );
      default:
        return t("stream.field.check");
    }
  }

  #customMessage(f: BucketFieldRow): string {
    if (this.customRefused === f.field) return this.#refusalMessage(f.field);
    if (this.#feedback.attempted && f.field === "endpoint" && this.#endpointInvalid)
      return t("stream.form.endpoint_invalid");
    if (!this.#feedback.attempted || !this.#customMissing(f)) return "";
    return f.field === "secretAccessKey" && this.secretDemanded
      ? t("backup.destination.secret_refused")
      : EMPTY_REQUIRED;
  }

  #renderCustomField(f: BucketFieldRow): TemplateResult {
    const required = this.#customRequired(f);
    return renderBucketField(f, {
      namePrefix: "archive-bucket-",
      testPrefix: "archive-bucket-",
      value: this.custom[f.field],
      error: this.#customMessage(f),
      required,
      hint:
        f.field === "secretAccessKey" && !required && this.customRefused !== "secretAccessKey"
          ? t("backup.destination.secret_keep")
          : "",
      change: (value) => {
        this.custom = { ...this.custom, [f.field]: value };
        if (this.customRefused === f.field) this.customRefused = null;
        if (f.field !== "secretAccessKey" && this.secretDemanded) {
          this.secretDemanded = false;
          if (this.customRefused === "secretAccessKey") this.customRefused = null;
        }
      },
      keydown: (event) => this.#submitOnEnter(event),
    });
  }

  get #canRetryReload(): boolean {
    return (
      this.status?.enabled === false &&
      this.status.loadErrorCode === null &&
      this.reloadErrorCode !== null
    );
  }

  #saveAction() {
    const s = this.status!;
    return saveActionState(this.#archiveScope, {
      savableAtOpen: s.enabled
        ? this.#policyReplaced(s)
        : this.#canRetryReload || this.#suggesting || (namesSettings(s) && this.#unloaded === null),
    });
  }

  /** The stored policy is one the form cannot write, so it shows defaults in its place and saving
   * it as shown changes the box. */
  #policyReplaced(s: BackupStatusView): boolean {
    return s.schedule?.kind !== "wall-clock" || !s.retention;
  }

  #renderForm(s: BackupStatusView): TemplateResult {
    const action = this.#saveAction();
    return html`<div class="form">
      ${this.#renderDestinationField()}

      <h2>${t("backup.schedule.title")}</h2>
      ${this.#renderPolicy()}
      <wt-form-actions
        data-test=${s.enabled ? "settings-actions" : "apply-actions"}
        .error=${this.reloadErrorCode === null ? this.#policyBottom() : [this.#policyBottom(), this.#reloadFailedLine(s, this.reloadErrorCode)]}
      >
        ${this.#formNeedsAdmin ? this.#adminAction() : nothing}
        ${
          this.#archiveScope?.isDirty() && !this.turnOffArmed
            ? html`<wt-button
                slot="cancel"
                variant="ghost"
                data-test="cancel-edit"
                ?disabled=${this.submitting}
                @click=${() => this.#cancel()}
                >${t("backup.edit.cancel")}</wt-button
              >`
            : nothing
        }
        <wt-button
          variant=${action.variant}
          data-test=${s.enabled ? "save-settings" : "apply"}
          ?disabled=${action.unchanged || this.#saveDisabled}
          @click=${() => void this.#save()}
          >${t(s.enabled ? "backup.edit.save" : "backup.apply")}</wt-button
        >
      </wt-form-actions>
    </div>`;
  }

  #renderPolicy(): TemplateResult {
    return html`
      <wt-combobox
        data-test="days-mode"
        name="days-mode"
        search="auto"
        label=${t("backup.schedule.days")}
        .options=${[
          { value: "daily", label: t("backup.schedule.days_daily") },
          { value: "weekdays", label: t("backup.schedule.days_pick") },
        ]}
        .value=${this.daysMode}
        .error=${this.cloudRefused === "schedule" ? codeMessage("backup.cloud_needs_daily") : this.#feedback.attempted && this.#daysMissing ? EMPTY_REQUIRED : ""}
        @wt-change=${(e: CustomEvent<{ value: "daily" | "weekdays" }>) =>
          this.#setDaysMode(e.detail.value)}
      ></wt-combobox>
      ${
        this.cloudRefused === "schedule"
          ? html`<wt-button
              data-test="cloud-daily"
              variant="secondary"
              @click=${() => {
                this.#setDaysMode("daily");
                this.renderRoot.querySelector<HTMLElement>("[data-test=days-mode]")?.focus();
              }}
              >${t("backup.schedule.use_daily")}</wt-button
            >`
          : nothing
      }
      ${
        this.daysMode === "weekdays"
          ? html`<div class="weekdays" role="group" aria-label=${t("backup.schedule.days")}>
              ${WEEKDAYS.map(
                (d) =>
                  html`<label class="checkbox">
                    <input
                      type="checkbox"
                      data-test="weekday-${d.n}"
                      name="backup-weekday-${d.n}"
                      .checked=${this.weekdays.includes(d.n)}
                      @change=${() => this.#toggleWeekday(d.n)}
                    />
                    ${t(d.labelKey)}
                  </label>`,
              )}
            </div>`
          : nothing
      }

      <wt-combobox
        data-test="time-mode"
        name="time-mode"
        search="auto"
        label=${t("backup.schedule.time")}
        .options=${[
          { value: "auto", label: t("backup.schedule.time_auto") },
          { value: "fixed", label: t("backup.schedule.time_fixed") },
        ]}
        .value=${this.timeMode}
        @wt-change=${(e: CustomEvent<{ value: string }>) =>
          (this.timeMode = e.detail.value as "auto" | "fixed")}
      ></wt-combobox>
      ${
        this.timeMode === "fixed"
          ? html`<wt-input
              type="time"
              data-test="at-time"
              name="at-time"
              .badInputMessage=${t("backup.schedule.invalid_time")}
              label=${t("backup.schedule.at")}
              required
              error=${this.#feedback.attempted && this.#timeMissing ? EMPTY_REQUIRED : ""}
              .value=${this.atTime}
              @keydown=${(event: KeyboardEvent) => this.#submitOnEnter(event)}
              @wt-change=${(e: CustomEvent<{ value: string }>) => (this.atTime = e.detail.value)}
            ></wt-input>`
          : nothing
      }
      ${this.#renderRetentionBox("count")} ${this.#renderRetentionBox("days")}
    `;
  }

  #limitInvalid(limit: Limit): boolean {
    return (
      this.#feedback.attempted &&
      this.#feedback.shows(limit) &&
      parseRetention(this[limit]) === null
    );
  }

  #retentionMessage(limit: Limit): string | null {
    const refused = this.retentionRefused && this.#feedback.shows(limit);
    if (!refused && !this.#limitInvalid(limit)) return null;
    return this[limit].trim() === "" ? EMPTY_REQUIRED : t("backup.retention_invalid");
  }

  #policyBottom(): string {
    const cloudChoiceRefused = this.cloudRefused === "cloud";
    const attempted = this.#feedback.attempted;
    const marked = [
      this.cloudRefused === "schedule" || (attempted && this.#daysMissing),
      cloudChoiceRefused && this.#cloudAvailable,
      ...LIMITS.map((limit) => this.#retentionMessage(limit) !== null),
      attempted && this.#timeMissing,
      attempted && this.#nothingChosen,
      this.folderOn && (this.folderRefused || (attempted && this.#folderMissing)),
      ...(this.bucket === "custom-s3"
        ? BUCKET_FIELDS.map((field) => Boolean(this.#customMessage(field)))
        : []),
    ].filter(Boolean).length;
    const refusal = this.formRefusal;
    const reasonKey = refusal?.reason == null ? undefined : TEST_REASON_KEYS[refusal.reason];
    return [
      ...(refusal === null ? [] : [codeMessage(refusal.code)]),
      ...(reasonKey === undefined ? [] : [t(reasonKey)]),
      ...(cloudChoiceRefused && !this.#cloudAvailable
        ? [codeMessage("backup.cloud_unavailable")]
        : []),
      invalidFieldsMessage(marked),
    ]
      .filter(Boolean)
      .join(" ");
  }

  #renderRetentionBox(box: "count" | "days"): TemplateResult {
    const limit = box === "count" ? "retainCount" : "retainDays";
    return html`
      <wt-number-stepper
        name="retention-${box}"
        data-test="retain-${box}"
        label=${t(`backup.retention.${box}`)}
        required
        .min=${1}
        .decreaseLabel=${decreaseLabel}
        .increaseLabel=${increaseLabel}
        .value=${this[limit]}
        .error=${this.#retentionMessage(limit) ?? ""}
        @keydown=${(event: KeyboardEvent) => this.#submitOnEnter(event)}
        @wt-change=${(e: CustomEvent<{ value: string }>) => {
          this[limit] = e.detail.value;
          this.#feedback.newRefusal(limit);
          this.retentionRefused = false;
        }}
      ></wt-number-stepper>
    `;
  }

  #renderTurnOff(): TemplateResult {
    const armed = this.turnOffArmed;
    return html`
      ${
        armed
          ? html`<p role="note" data-test="turn-off-explain">
              ${t(this.status?.stream?.toCloud ? "backup.turn_off.explain_cloud" : "backup.turn_off.explain")}
            </p>`
          : nothing
      }
      ${turnOffActions({
        armed,
        disabled: this.submitting,
        label: t(armed ? "backup.turn_off.confirm" : "backup.turn_off.button"),
        cancel: () => {
          this.turnOffArmed = false;
        },
        press: () => void this.#turnOff(),
      })}
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-backup-screen": BackupScreen;
  }
}
