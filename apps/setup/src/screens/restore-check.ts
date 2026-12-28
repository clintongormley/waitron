import type {
  ModuleRecoveryEntry,
  ModuleRecoveryRetry,
  ModuleRecoveryPreparationRequest,
} from "@waitron/module/src/setup-contract.js";
import { LitElement, type PropertyValues, type TemplateResult, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  FormFeedback,
  baseStyles,
  bottomMessage,
  draftScopeFor,
  tickListRows,
  type DraftScope,
  type MasterKeyChangeDetail,
} from "@waitron/ui";
import { MAX_PACK_PDF } from "@waitron/recovery-pack/src/pack-file.js";
import { loadRecoveryPackReader } from "@waitron/recovery-pack/src/load-pack-reader.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-master-key-input.js";
import type { RecoveryBackupPreview, RecoveryRestoreCredentials } from "../api/client.js";
import { actionsStyles, errorStyles, fieldStyles } from "../form-styles.js";
import { LocaleChangeController } from "../i18n/locale-controller.js";
import { masterKeyFieldWords } from "../i18n/master-key-words.js";
import { currentLocale, invalidFieldsMessage, t } from "../i18n/t.js";
import {
  OldBoxPrompt,
  beforeRestoreHeading,
  oldBoxQuestion,
  revealUnansweredTick,
} from "./old-box-question.js";
import {
  canRestore,
  createRecoveryEntry,
  recoveryBinding,
  recoveryEvidence,
  type RestorablePreview,
} from "./recovery-entry.js";
import "@waitron/ui/src/components/wt-choice-row.js";
import { dispatchSetupGoto } from "../events.js";
import { SetupRecovery, mainOrSpare } from "./setup-recovery.js";
import { redLine } from "./red-line.js";
import {
  answeredWrite,
  oldBoxLiveAnswer,
  restoreRefusalWords,
  type Message,
} from "../restore-refusal.js";
import { restoreFacts, restoreFactsStyles, restoreMore } from "./restore-facts.js";

export type RestoreCheckSource = "file" | "location" | "cloud";

export interface RestoreCheckConfirmedDetail {
  credentials: RecoveryRestoreCredentials;
  answeredAt?: string;
  /** True only when the box asked the old-box question and the person ticked it. */
  oldBoxGone: boolean;
}

export interface RestoreCheckBackDetail {
  /** Choose another backup sent the person back, rather than Back. */
  chooseAnother: boolean;
}

/**
 * The page's three ticks. The module's entry takes two of them as the request's
 * `recoveryContext`: `off` is `oldBoxGone` and `alone` is `soleRecovery`. `newer` is the person's
 * word alone; the box has no way to check a spare.
 */
const TICKS = ["newer", "off", "alone"] as const;
type Tick = (typeof TICKS)[number];

interface Draft {
  ticks: ReadonlySet<Tick>;
  oldBoxGone: boolean;
  otherKey: string;
}
/** What unsaved changes compare; the replacement's answer itself is the prompt's. */
type Answers = Draft & { successorGone: boolean };
const empty = (): Draft => ({ ticks: new Set(), oldBoxGone: false, otherKey: "" });
const sameAnswers = (a: Answers, b: Answers) =>
  a.successorGone === b.successorGone &&
  a.oldBoxGone === b.oldBoxGone &&
  a.otherKey === b.otherKey &&
  a.ticks.size === b.ticks.size &&
  [...a.ticks].every((tick) => b.ticks.has(tick));

/** The master key field's words, a key's name never split over two lines. */
function keyFieldWords(): ReturnType<typeof masterKeyFieldWords> {
  const words = masterKeyFieldWords();
  return {
    ...words,
    wrongKey: (keyName) =>
      words.wrongKey(
        keyName === null ? null : keyName.replaceAll("-", "-\u2060").replaceAll(" ", "\u00a0"),
      ),
  };
}

@customElement("setup-restore-check")
export class SetupRestoreCheck extends LitElement {
  static override styles = [
    baseStyles,
    SetupRecovery.styles,
    fieldStyles,
    errorStyles,
    restoreFactsStyles,
    actionsStyles,
    css`
      :host {
        display: block;
      }
      h1:focus {
        outline: none;
      }
      .tick-list {
        margin-block-end: var(--wt-space-5);
      }
      dl.details:has(+ wt-disclosure) {
        margin-block: var(--wt-space-4) 0;
      }
      wt-disclosure dl.details {
        margin-block: 0;
      }
      .confirm-heading.before-restore {
        margin-block-start: var(--wt-space-5);
      }
      wt-disclosure + .confirm-heading.before-restore {
        margin-block-start: var(--wt-space-2);
      }
      .cannot-foot {
        --wt-form-actions-in-place: true;
        --wt-form-message-margin: 0 0 var(--wt-space-3);
        margin-block-start: var(--wt-space-5);
      }
    `,
  ];

  @property({ attribute: false }) preview?: RecoveryBackupPreview;
  @property({ type: Boolean }) fromStorage = false;
  @property({ attribute: false }) newerCloudCopyAt?: string;
  @property() source: RestoreCheckSource = "file";
  /** The master key the backup was opened with on the page before. */
  @property({ attribute: false }) masterKey = "";
  /** `pressCurrent` turns false once the press that sent `request` is cancelled or left. */
  @property({ attribute: false }) prepare?: (
    request: ModuleRecoveryPreparationRequest,
    pressCurrent: () => boolean,
  ) => Promise<unknown>;
  /** Asks the box whether the old box still writes to the backup's location, for this event. */
  @property({ attribute: false }) checkSource?: (
    eventId: string,
    pressCurrent: () => boolean,
  ) => Promise<void>;
  @property({ attribute: false }) mainFor?: string | null;
  @property({ type: Boolean }) copyChanged = false;
  @state() private recheck = false;
  /** When the old box last wrote to its backup location, from the box's refusal. */
  @property() liveSince?: string;
  /** The last write reported when the box refused Review or the restore itself. */
  @property() lastWriteAt?: string;
  /** Whether the old box still writes could not be checked. */
  @property({ type: Boolean }) liveUnknown = false;
  /** A refused request came back: the person had ticked all three. */
  @property({ type: Boolean }) kept = false;
  @property() errorMessage?: string;
  /** A new value means a new refusal: it shows `errorMessage` again after a press dismissed it. */
  @property({ attribute: false }) refusal?: unknown;
  @property({ attribute: false }) boxAddress?: string;
  /** The box refused the page's master key for this backup, naming the one it expects if it can. */
  @property({ attribute: false }) otherKey?: { keyName?: string | null };
  /** The refused send came back because the replacement box was not confirmed off. */
  @property({ type: Boolean }) successorRefused = false;

  @state() private draft = empty();
  /** The module's entry counting down this press's wait; the waiting page shows while it is set. */
  @state() private entry?: ModuleRecoveryEntry;
  @state() private retry?: ModuleRecoveryRetry;
  /** The old-box check's refusal, in the shell's words. */
  @state() private checkRefusal?: Message;
  @state() private checking = false;
  /** The person changed an answer after the page's last red line, so it no longer stands. */
  @state() private answeredSince = false;

  private readonly feedback = new FormFeedback(this);
  readonly #oldBoxPrompt = new OldBoxPrompt();
  #scope?: DraftScope<Answers>;
  #evidenceStale = false;
  readonly #storageChanged = () => {
    this.#evidenceStale = true;
    this.requestUpdate();
  };
  #evidence: HTMLElement | null = null;
  #baseline = empty();
  /** Each press is its own restore event; an answer to an older press is ignored. */
  #press = 0;
  #focusAfterUpdate?: string;

  constructor() {
    super();
    new LocaleChangeController(this);
  }

  override connectedCallback(): void {
    super.connectedCallback();
    window.addEventListener("storage", this.#storageChanged);
    this.#storageChanged();
    this.#registerScope();
  }

  override disconnectedCallback(): void {
    window.removeEventListener("storage", this.#storageChanged);
    // The entry stopped its run on leaving the page; put back, the page asks for a new press.
    this.#press += 1;
    this.entry = undefined;
    this.retry = undefined;
    this.checking = false;
    this.#scope?.dispose();
    this.#scope = undefined;
    super.disconnectedCallback();
  }

  #registerScope(): void {
    if (!this.isConnected || this.#scope) return;
    this.#scope = draftScopeFor(this, {
      id: this,
      current: () => ({ ...this.draft, successorGone: this.#oldBoxPrompt.successorGone }),
      snapshot: (draft) => ({ ...draft, ticks: new Set(draft.ticks) }),
      equal: sameAnswers,
      restore: ({ ticks, oldBoxGone, otherKey }) => {
        this.draft = { ticks: new Set(ticks), oldBoxGone, otherKey };
        this.#oldBoxPrompt.forgetSuccessor();
        this.shadowRoot?.querySelector("wt-master-key-input")?.clear();
        this.feedback.reset();
      },
    }).scope;
    this.#commitBaseline();
  }

  /** No starting point holds the replacement's answer: every review asks for it again. */
  #commitBaseline(): void {
    this.#scope?.commit({ ...this.#baseline, successorGone: false });
  }

  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("refusal")) {
      this.feedback.newRefusal("refusal");
      this.answeredSince = false;
    }
    const opensOnKey = changed.has("preview") && this.#keyMissing;
    if (changed.has("preview") || this.#evidenceStale) {
      this.#evidenceStale = false;
      this.#evidence = this.preview === undefined ? null : recoveryEvidence(this.preview);
    }
    if (changed.has("preview")) {
      this.recheck = this.copyChanged || (this.mainFor !== undefined && !this.#main);
      const opensOnSuccessor =
        !this.#main && this.successorRefused && this.preview?.successorNodeId !== undefined;
      this.#oldBoxPrompt.review(this.preview, {
        main: this.#main || this.recheck,
        focusQuestion: opensOnSuccessor,
      });
      if (opensOnKey) this.#focusAfterUpdate = "[data-test=other-key]";
      // The old-box question takes the focus only when no message came with it.
      else if (!opensOnSuccessor && (!this.#askingOldBox || this.errorMessage !== undefined))
        this.#focusAfterUpdate = "h1";
    }
    // The person ticked these before the refused send, so coming back changes nothing of theirs.
    if (changed.has("kept") && this.kept) {
      this.draft = { ...this.draft, ticks: new Set(TICKS) };
      this.#baseline = this.draft;
      this.#commitBaseline();
    }
    if (this.#evidence && "locale" in this.#evidence)
      Object.assign(this.#evidence, { locale: currentLocale() });
    if (this.entry) this.entry.locale = currentLocale();
    this.#oldBoxPrompt.sync(
      this.#askingOldBox && !this.recheck,
      opensOnKey ||
        ((changed.has("refusal") || changed.has("errorMessage")) &&
          this.errorMessage !== undefined),
    );
  }

  override updated(changed: PropertyValues<this> & Map<PropertyKey, unknown>): void {
    this.#oldBoxPrompt.focus(this.shadowRoot!);
    // A remounted key field needs the draft when returning from the countdown or Main.
    if (
      this.entry === undefined &&
      this.draft.otherKey !== "" &&
      (changed.has("entry") || this.#focusAfterUpdate === "h1")
    )
      this.shadowRoot!.querySelector("wt-master-key-input")?.fill(this.draft.otherKey);
    const selector = this.#focusAfterUpdate;
    this.#focusAfterUpdate = undefined;
    const target =
      selector === undefined
        ? null
        : this.shadowRoot!.querySelector<HTMLElement & { updateComplete?: Promise<unknown> }>(
            selector,
          );
    // A control drawn by this update has no inner control to take the focus until it renders.
    if (target) void Promise.resolve(target.updateComplete).then(() => target.focus());
  }

  get #main(): boolean {
    const successor = this.preview?.successorNodeId;
    return this.mainFor !== undefined && (successor == null || successor === this.mainFor);
  }

  get #askingOldBox(): boolean {
    return this.liveSince !== undefined || this.liveUnknown;
  }

  get #askingKey(): boolean {
    return this.source !== "cloud" && this.otherKey !== undefined;
  }

  #edit(next: Partial<Draft>): void {
    this.draft = { ...this.draft, ...next };
    this.answeredSince = true;
    this.#scope?.changed();
  }

  get #missingTicks(): Tick[] {
    return TICKS.filter((tick) => !this.draft.ticks.has(tick));
  }

  get #oldBoxMarked(): boolean {
    return (
      this.feedback.attempted &&
      this.#oldBoxPrompt.pressed &&
      this.#askingOldBox &&
      !this.draft.oldBoxGone
    );
  }

  get #keyMissing(): boolean {
    return this.#askingKey && this.draft.otherKey === "";
  }

  /** The other key's field opens with the refusal under it, so it counts before any press here. */
  #invalidCount(): number {
    const key = Number(this.#keyMissing);
    if (!this.feedback.attempted) return key;
    return (
      key +
      this.#missingTicks.length +
      Number(this.#oldBoxMarked) +
      Number(this.#oldBoxPrompt.successorInvalid)
    );
  }

  #pressRestore(preview: RestorablePreview): void {
    this.feedback.press("refusal");
    this.#oldBoxPrompt.press();
    this.answeredSince = false;
    if (this.checking) return;
    this.checkRefusal = undefined;
    if (this.#invalidCount() > 0) {
      void this.feedback.focus(this.shadowRoot!).then(() => revealUnansweredTick(this.shadowRoot!));
      return;
    }
    void this.#restore(preview);
  }

  /**
   * A new restore event at every press: the box keeps an event's wait until a minute past its
   * target, so the same event pressed again would resume an old countdown or start at once.
   */
  async #restore(preview: RestorablePreview): Promise<void> {
    const binding = recoveryBinding(preview);
    const press = ++this.#press;
    const current = () => this.isConnected && press === this.#press;
    const oldBoxGone = this.recheck || this.#askingOldBox ? this.draft.oldBoxGone : this.#main;
    const { draft } = this;
    const unchanged = () => current() && this.draft === draft;
    this.checking = true;
    try {
      await this.checkSource?.(binding.eventId, unchanged);
    } catch (cause) {
      if (!unchanged()) return;
      if (!answeredWrite(cause, oldBoxGone, this.liveSince)) {
        this.#checkRefused(cause);
        return;
      }
    } finally {
      if (press === this.#press) this.checking = false;
    }
    if (!unchanged()) return;
    const otherKey = this.#askingKey ? this.draft.otherKey : "";
    const entry = createRecoveryEntry(preview, {
      showRetry: (retry) => {
        if (!current()) return;
        const active = this.shadowRoot?.activeElement;
        if (retry?.action?.busy && active?.matches("[data-test=retry]"))
          this.#focusAfterUpdate = "h1";
        else if (
          retry &&
          !retry.action?.busy &&
          (document.activeElement === document.body || active?.matches("h1"))
        )
          this.#focusAfterUpdate = retry.action ? "[data-test=retry]" : "[data-test=cancel]";
        this.retry = retry;
      },
      binding,
      prepare: (request) => this.prepare!(request, current),
      masterKey: otherKey !== "" ? otherKey : this.masterKey,
      ...(this.boxAddress === undefined ? {} : { boxAddress: this.boxAddress }),
      confirmed: {
        oldBoxGone: this.draft.ticks.has("off"),
        soleRecovery: this.draft.ticks.has("alone"),
      },
    });
    let confirmed = false;
    entry.addEventListener("recovery-cancel", () => {
      if (current() && this.entry === entry) this.#leaveWaiting("[data-test=restore]");
    });
    entry.addEventListener("recovery-ready", () => {
      const credentials = entry.readCredentials();
      if (confirmed || !current() || this.entry !== entry || credentials === null) return;
      confirmed = true;
      this.dispatchEvent(
        new CustomEvent<RestoreCheckConfirmedDetail>("restore-check-confirmed", {
          detail: {
            credentials: this.#oldBoxPrompt.credentials(credentials),
            oldBoxGone,
            answeredAt: this.liveSince,
          },
          bubbles: true,
          composed: true,
        }),
      );
    });
    entry.addEventListener("recovery-key-refused", (event) => {
      if (!current() || this.entry !== entry) return;
      const { keyName } = (event as CustomEvent<{ keyName?: string | null }>).detail;
      this.otherKey = keyName === undefined ? {} : { keyName };
      this.#edit({ otherKey: "" });
      this.answeredSince = false;
      this.#leaveWaiting("[data-test=other-key]");
    });
    this.entry = entry;
    this.#focusAfterUpdate = "h1";
  }

  #checkRefused(cause: unknown): void {
    const live = oldBoxLiveAnswer(cause);
    if (live === undefined) this.checkRefusal = restoreRefusalWords(cause);
    else {
      this.recheck = true;
      this.#answer(false);
      this.liveSince = live.liveSince;
      this.liveUnknown = live.liveUnknown;
    }
  }

  #leaveWaiting(focus: string): void {
    this.#press += 1;
    this.entry = undefined;
    this.retry = undefined;
    this.checking = false;
    this.#focusAfterUpdate = focus;
  }

  #answer(oldBoxGone: boolean): void {
    this.#edit({ oldBoxGone });
    this.#focusAfterUpdate = "h1";
  }

  #back(chooseAnother = false): void {
    if (this.recheck && this.draft.oldBoxGone) return this.#answer(false);
    this.dispatchEvent(
      new CustomEvent<RestoreCheckBackDetail>("restore-check-back", {
        detail: { chooseAnother },
        bubbles: true,
        composed: true,
      }),
    );
  }

  #otherKeyField(): TemplateResult | typeof nothing {
    if (!this.#askingKey) return nothing;
    const keyName = this.otherKey?.keyName;
    const words = keyFieldWords();
    const error =
      this.draft.otherKey !== ""
        ? ""
        : keyName !== undefined
          ? words.wrongKey(keyName)
          : t("restore.check.master_key");
    return html`<h2 class="confirm-heading" data-test="other-key-heading">
        ${t("restore.review.other_key")}
      </h2>
      <wt-master-key-input
        class="field"
        data-test="other-key"
        required
        .draftParent=${this}
        .keyName=${keyName ?? undefined}
        .copy=${words}
        .readPack=${loadRecoveryPackReader}
        .maxPdfBytes=${MAX_PACK_PDF}
        .attempted=${this.feedback.attempted}
        .error=${error}
        @wt-change=${(event: CustomEvent<MasterKeyChangeDetail>) => {
          event.stopPropagation();
          // Emptied as the waiting page takes its place; the key stays for Cancel and Restore.
          if (!(event.target as Element).isConnected && this.isConnected) return;
          this.#edit({ otherKey: event.detail.masterKey ?? "" });
        }}
      ></wt-master-key-input>`;
  }

  #ticks(): TemplateResult {
    const marked = new Set(this.feedback.attempted ? this.#missingTicks : []);
    return html`${beforeRestoreHeading()}
      <fieldset class="tick-list tick-list-full-size">
        <legend>${t("restore.before")}</legend>
        ${tickListRows({
          name: "restore-before",
          inputIdPrefix: "restore-before-",
          rows: TICKS.map((id) => ({
            id,
            label: t(`restore.review.${id}`),
            description: t(`restore.review.${id}_why`),
            required: true,
            error: marked.has(id) ? t(`restore.review.${id}_missing`) : undefined,
          })),
          getSelected: () => this.draft.ticks,
          change: (selected) => this.#edit({ ticks: selected as ReadonlySet<Tick> }),
        })}
      </fieldset>`;
  }

  get #liveBackup(): RecoveryBackupPreview["liveLocation"] {
    if (this.source === "cloud" && this.newerCloudCopyAt)
      return { writtenAt: this.newerCloudCopyAt };
    return this.source === "file" ? this.preview?.liveLocation : undefined;
  }

  /**
   * `answer`, or that the continuous copy is newer when nothing said since the last change stands.
   * While a question below the ticks shows its own red sentence, the continuous copy's stays away.
   */
  #redLine(answer: string): string {
    const questioned =
      this.#askingOldBox || (!this.#main && this.preview?.successorNodeId !== undefined);
    if (this.#liveBackup === undefined || questioned) return answer;
    if (answer && !this.answeredSince) return answer;
    return t(
      this.fromStorage || this.source === "cloud"
        ? "restore.review.newer_live_copy"
        : "restore.review.live_newer",
    );
  }

  #facts(preview: RecoveryBackupPreview, checkPage: boolean): TemplateResult {
    return restoreFacts(preview, {
      lossLine: checkPage,
      ...(checkPage ? { liveBackupAt: this.#liveBackup?.writtenAt } : {}),
      ...(this.source === "location" ? { location: { lastWriteAt: this.lastWriteAt } } : {}),
    });
  }

  #chooseAnother(): void {
    this.dispatchEvent(new CustomEvent("choose-another-backup", { bubbles: true, composed: true }));
  }

  #cannotRestore(preview: RecoveryBackupPreview): TemplateResult {
    const reason =
      preview.fiscalSelection && !preview.nodeRecoveryKeyName
        ? "restore.preview_no_master_key"
        : "restore.cannot.reason";
    return html`<h1 tabindex="-1">${t("restore.cannot.heading")}</h1>
      ${this.#facts(preview, false)}
      <div class="cannot-foot">
        ${redLine(t(reason), { test: "cannot-reason" })}
        <wt-form-actions>
          <wt-button
            variant="primary"
            data-test="another"
            @click=${() => (this.source === "cloud" ? this.#back(true) : this.#chooseAnother())}
            >${t("restore.cannot.another")}</wt-button
          >
        </wt-form-actions>
      </div>`;
  }

  #waiting(preview: RecoveryBackupPreview, entry: ModuleRecoveryEntry): TemplateResult {
    return html`<h1 tabindex="-1">${t("restore.wait.heading")}</h1>
      ${entry} ${this.retry ? nothing : html`<p>${t("provisioning.keep_open")}</p>`}
      ${this.#facts(preview, false)}
      <wt-form-actions .error=${this.retry?.error ?? ""}>
        <wt-button
          variant="ghost"
          slot="cancel"
          data-test="cancel"
          @click=${() => this.#leaveWaiting("[data-test=restore]")}
          >${t("restore.wait.cancel")}</wt-button
        >
        ${
          this.retry?.action
            ? html`<wt-button
                variant="primary"
                data-test="retry"
                ?loading=${this.retry.action.busy}
                ?disabled=${this.retry.action.busy}
                @click=${this.retry.action.press}
                >${this.retry.action.label}</wt-button
              >`
            : nothing
        }
      </wt-form-actions>`;
  }

  override render(): TemplateResult | typeof nothing {
    const preview = this.preview;
    if (preview === undefined) return nothing;
    if (!canRestore(preview)) return this.#cannotRestore(preview);
    if (this.entry) return this.#waiting(preview, this.entry);
    if (this.recheck && !this.draft.oldBoxGone)
      return mainOrSpare(
        preview.successorNodeId ?? null,
        false,
        this.copyChanged ? (this.errorMessage ?? "") : "",
        (choice) => (choice === "spare" ? dispatchSetupGoto(this, "connect") : this.#answer(true)),
        () => this.#back(),
        this.liveSince,
      );
    const invalid = this.#invalidCount();
    const offersLive =
      this.#liveBackup?.bucket !== undefined ||
      (this.source === "cloud" && !!this.newerCloudCopyAt);
    const bottom = bottomMessage(
      this.checkRefusal
        ? this.checkRefusal()
        : !this.copyChanged && this.feedback.shows("refusal")
          ? (this.errorMessage ?? null)
          : null,
      invalidFieldsMessage(invalid),
    );
    return html`<h1 tabindex="-1">${t("restore.review.heading")}</h1>
      <p>${t("restore.review.replaces")}</p>
      ${this.#facts(preview, true)} ${restoreMore(preview, this.#evidence)} ${this.#otherKeyField()}
      ${this.#ticks()}
      ${
        this.recheck
          ? nothing
          : oldBoxQuestion({
              liveSince: this.#askingOldBox ? this.liveSince : undefined,
              liveUnknown: this.#askingOldBox && this.liveUnknown,
              checked: this.draft.oldBoxGone,
              invalid: this.#oldBoxMarked,
              onChange: (checked) => this.#edit({ oldBoxGone: checked }),
            })
      }
      ${this.#oldBoxPrompt.successorQuestion(() => this.#edit({}))}
      <wt-form-actions .error=${this.#redLine(bottom)}>
        <wt-button variant="ghost" slot="cancel" data-test="back" @click=${() => this.#back()}
          >${t("restore.back")}</wt-button
        >
        <wt-button
          variant=${offersLive ? "secondary" : "primary"}
          data-test="restore"
          ?disabled=${invalid > 0}
          ?loading=${this.checking}
          @click=${() => this.#pressRestore(preview)}
          >${t("restore.submit")}</wt-button
        >
        ${
          offersLive
            ? html`<wt-button
                variant="primary"
                data-test="use-live"
                @click=${() => this.dispatchEvent(new CustomEvent("use-live-backup", { bubbles: true, composed: true }))}
                >${t("restore.review.use_live")}</wt-button
              >`
            : nothing
        }
      </wt-form-actions>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "setup-restore-check": SetupRestoreCheck;
  }
}
