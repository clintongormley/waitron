import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  baseStyles,
  draftScopeFor,
  focusFirstInvalid,
  type DraftScope,
  type MasterKeyChangeDetail,
} from "@waitron/ui";
import {
  readInvoiceEvidenceReport,
  type InvoiceEvidence,
} from "@waitron/fiscal/src/invoice-evidence.js";
import "./device-invoices.js";
import { countryNameFor } from "@waitron/country-packs";
import { browserTimeZone, classifySavedTimeZone, formatZoneName } from "@waitron/shared";
import type {
  ModuleRecoveryCredentials,
  ModulePromotionEntry,
  SetupContribution,
} from "@waitron/module/src/setup-contract.js";
import { isMinuteIdentity } from "../hour-identity.js";
import {
  MASTER_KEY_FIELD_WORDS,
  refusedKeyName,
} from "@waitron/recovery-pack/src/i18n/master-key-field.js";
import { MAX_PACK_PDF } from "@waitron/recovery-pack/src/pack-file.js";
import { loadRecoveryPackReader } from "@waitron/recovery-pack/src/load-pack-reader.js";
import "@waitron/ui/src/components/wt-master-key-input.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import { ClockWait, readClocks, record, validWait, type ClockComparison } from "./clock-wait.js";
import { checkVenueStyles, detailRow, focusNewScreen } from "./check-venue.js";
import {
  emergencyClockWords,
  promotionWords,
  recoveryHourStrings,
  restoreWaitWords,
} from "./recovery-hour-words.js";
import {
  fiscalSetupLocale,
  seriesPurposeLabel,
  seriesPurposes,
  type FiscalSetupLocale,
} from "./strings.js";

type RecoveryContext = Parameters<NonNullable<SetupContribution["createRecovery"]>>[0];
type PromotionContext = Parameters<NonNullable<SetupContribution["createPromotion"]>>[0] & {
  mode: "promote";
};
type Context = RecoveryContext | PromotionContext;
const isPromotion = (context: Context): context is PromotionContext => "mode" in context;
const stale = (cause: unknown) =>
  record(cause) &&
  cause.code === "sif.allocation_invalid" &&
  record(cause.params) &&
  cause.params.reason === "clock_stale";
function timeZoneLabel(locale: FiscalSetupLocale, timeZone: string, at: number): string {
  const language = locale === "en" ? "en-GB" : locale === "es" ? "es-ES" : locale;
  return formatZoneName(at, language, timeZone, "longGeneric");
}
/** Focus is on nothing, or on the page itself, as when the focused control was removed. */
function focusFallen(): boolean {
  let active = document.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  return active === null || active === document.body;
}
/**
 * Moves focus to the clock question as `focusNewScreen` does, and also from the heading of the page
 * around the step, where the page put focus when the pressed button went.
 */
function focusNewAsk(host: HTMLElement, root: ShadowRoot, target: HTMLElement): void {
  if ((host.getRootNode() as Document | ShadowRoot).activeElement instanceof HTMLHeadingElement)
    target.focus();
  else focusNewScreen(root, target);
}
const isEmergency = (context: Context) => isPromotion(context) && context.scenario === "emergency";
/** A restore whose page holds the ticks and the key, so this entry starts by itself. */
const isAutomaticRestore = (
  context: Context,
): context is RecoveryContext & { confirmed: NonNullable<RecoveryContext["confirmed"]> } =>
  !isPromotion(context) && context.confirmed !== undefined;
const isAutomatic = (context: Context) => isEmergency(context) || isAutomaticRestore(context);
/** An automatic restore sends nothing until both of the page's ticks are true. */
const ticked = (context: Context) =>
  !isAutomaticRestore(context) || (context.confirmed.oldBoxGone && context.confirmed.soleRecovery);
interface Draft {
  oldBoxGone: boolean;
  soleRecovery: boolean;
  detailsCorrect: boolean;
}
const empty = (): Draft => ({ oldBoxGone: false, soleRecovery: false, detailsCorrect: false });
interface Selected {
  status: "selected";
  identity: string;
  input: { allocation: { series: { code: string; purpose: (typeof seriesPurposes)[number] }[] } };
}
@customElement("vf-recovery-hour")
export class RecoveryHourEntry extends LitElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
        overflow-wrap: anywhere;
      }
      label {
        display: flex;
        align-items: baseline;
        gap: var(--wt-space-2);
        padding-block: var(--wt-space-2);
        min-height: var(--wt-tap-min);
        box-sizing: border-box;
      }
      input {
        accent-color: var(--wt-color-primary);
        flex-shrink: 0;
      }
      .error {
        color: var(--wt-color-danger);
      }
      :host([restore-countdown]) [data-test="remaining"] {
        display: block;
        font-size: var(--wt-font-size-xl);
        font-weight: var(--wt-font-weight-bold);
        font-variant-numeric: tabular-nums;
      }
    `,
    checkVenueStyles,
  ];
  @property({ attribute: false }) context!: Context;
  @property() locale = "en";
  @property() errorMessage?: string;
  @property() refusedField?: string;
  @property({ attribute: false }) starting = false;
  @state() private draft = empty();
  @state() private busy = false;
  /** The button whose own request is being sent, which stays on screen while it is. */
  @state() private sending?: "proceed" | "compareAgain" | "tryAgain";
  @state() private comparison?: ClockComparison;
  @state() private error = false;
  #failure: unknown;
  @state() private keyError = false;
  /** The key the box named when it refused the key sent; read only while `keyError`. */
  #refusedKeyName?: string | null;
  @state() private attempted = false;
  @state() private refusalDismissed = false;
  #secret?: string;
  /** The page refused its own master key as this recovery's authority, so this entry asks for one. */
  @state() private ownKeyAsked = false;
  #generation = 0;
  #scope?: DraftScope<Draft>;
  #wait = new ClockWait<Selected>(this, () => void this.#run(true));
  #seriesShown = false;
  #clockAsked = false;
  #clockAnswered = false;
  /** The automatic step's problem and answer as last drawn, and whether focus was last inside it. */
  #clockShown = "";
  #focusInside = false;
  /** The control in this step that last had focus, kept after focus falls from it. */
  #focused?: Element;
  #confirmed = false;
  @state() private continued = false;
  #timeConfirmedBy?: "internet" | "person";
  get timeConfirmedBy(): "internet" | "person" | undefined {
    return this.#timeConfirmedBy;
  }
  /**
   * An automatic entry checks the clocks by itself when connected or given a new context. A
   * `clear()` alone does not: the page clears a step it is about to discard.
   */
  #autoStart = false;
  #observations: readonly InvoiceEvidence[] = [];
  #observationsStale = true;
  /** Another tab of this browser, such as the till, may keep an invoice while the review is open. */
  #storageChanged = () => {
    this.#observationsStale = true;
    this.requestUpdate();
  };
  constructor() {
    super();
    this.addEventListener("focusin", () => (this.#focusInside = true));
  }
  override connectedCallback(): void {
    super.connectedCallback();
    window.addEventListener("storage", this.#storageChanged);
    this.#observationsStale = true;
    this.#register();
    this.#autoStart = true;
    this.requestUpdate();
  }
  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("errorMessage") || changed.has("refusedField")) this.refusalDismissed = false;
    if (changed.has("context")) {
      this.clear();
      this.#autoStart = true;
      this.ownKeyAsked = false;
      this.#observationsStale = true;
    }
    if (this.#observationsStale) {
      this.#observationsStale = false;
      this.#observations =
        isPromotion(this.context) || isAutomaticRestore(this.context)
          ? []
          : readInvoiceEvidenceReport({
              taxpayerId: this.context.selection.taxId,
              environment: this.context.selection.environment,
            });
    }
    if (
      this.refusedField === "nodeRecoverySecret" &&
      !isPromotion(this.context) &&
      !isAutomaticRestore(this.context) &&
      this.context.masterKey !== undefined
    )
      this.ownKeyAsked = true;
    this.toggleAttribute("restore-countdown", isAutomaticRestore(this.context));
    this.#register();
    if (this.#autoStart && this.isConnected && isAutomatic(this.context) && ticked(this.context)) {
      this.#autoStart = false;
      this.#confirmed = true;
      void this.#run();
    }
  }
  override updated(): void {
    const shown = this.#wait.result?.status === "selected" && !isAutomatic(this.context);
    if (shown && !this.#seriesShown)
      focusNewScreen(
        this.shadowRoot!,
        this.shadowRoot!.querySelector<HTMLElement>("[data-test=selected-hour] h4"),
      );
    this.#seriesShown = shown;
    const root = this.shadowRoot!;
    const heading = root.querySelector<HTMLElement>("[data-test=clock-heading]");
    const compare = root.querySelector<HTMLElement>("[data-test=compare]");
    const answered = isAutomatic(this.context) && this.#wait.answered;
    const clockShown = `${this.#wait.problem?.kind}:${answered}`;
    const fallen = focusFallen();
    const removed = this.#focused !== undefined && !this.#focused.isConnected;
    if (heading && !this.#clockAsked) focusNewAsk(this, root, heading);
    else if (answered && !this.#clockAnswered) focusNewScreen(root, compare);
    // A change that removed what had focus in the step hands focus to what the step now offers.
    else if (
      isAutomatic(this.context) &&
      (clockShown !== this.#clockShown || (isAutomaticRestore(this.context) && removed)) &&
      fallen &&
      this.#focusInside
    ) {
      // An automatic step has no title, so with neither heading nor button the sentence explaining
      // what failed takes focus; on a restore, the first status sentence the step now shows.
      const sentence = root.querySelector<HTMLElement>(
        isAutomaticRestore(this.context)
          ? "[data-test=check-venue] [role=status]"
          : "[data-test=minute-in-use]",
      );
      if (sentence) sentence.tabIndex = -1;
      const target = heading ?? compare ?? sentence;
      // A button drawn by this update has no inner button to take focus until it has drawn too.
      if (target)
        void Promise.resolve((target as Partial<LitElement>).updateComplete).then(() => {
          if (focusFallen()) target.focus();
        });
    }
    this.#clockAsked = heading !== null;
    this.#clockAnswered = answered;
    this.#clockShown = clockShown;
    if (root.activeElement !== null) {
      this.#focusInside = true;
      this.#focused = root.activeElement;
    } else if (!fallen) {
      this.#focusInside = false;
      this.#focused = undefined;
    }
  }
  #register(): void {
    if (this.context !== undefined && isAutomaticRestore(this.context)) {
      this.#scope?.dispose();
      this.#scope = undefined;
    } else if (this.isConnected && !this.#scope) {
      this.#scope = draftScopeFor(this, {
        id: this,
        current: () => this.draft,
        snapshot: (value) => ({ ...value }),
        equal: (a, b) =>
          a.oldBoxGone === b.oldBoxGone &&
          a.soleRecovery === b.soleRecovery &&
          a.detailsCorrect === b.detailsCorrect,
        restore: () => this.clear(),
      }).scope;
      this.#scope.commit(empty());
    }
  }
  override disconnectedCallback(): void {
    window.removeEventListener("storage", this.#storageChanged);
    this.clear();
    this.#scope?.dispose();
    this.#scope = undefined;
    super.disconnectedCallback();
  }
  clear(): void {
    this.#invalidate();
    this.#secret = undefined;
    this.draft = empty();
    this.attempted = false;
    this.shadowRoot?.querySelector("wt-master-key-input")?.clear();
    this.#scope?.commit(empty());
    this.#notify();
  }
  #invalidate(): void {
    ++this.#generation;
    this.#confirmed = false;
    this.continued = false;
    this.#timeConfirmedBy = undefined;
    this.busy = false;
    this.sending = undefined;
    this.comparison = undefined;
    this.error = false;
    this.keyError = false;
    this.#wait.show();
  }
  #edit(change: Partial<Draft>): void {
    this.#edited("recoveryOperation");
    // A statement edit leaves the key as the box refused it.
    const keyError = this.keyError;
    this.#invalidate();
    this.keyError = keyError;
    this.draft = { ...this.draft, ...change };
    this.#scope?.changed();
    this.#notify();
  }
  #edited(field: string): void {
    if (this.refusedField !== field || this.refusalDismissed) return;
    this.refusalDismissed = true;
    this.dispatchEvent(
      new CustomEvent("recovery-field-edited", {
        detail: { field },
        bubbles: true,
        composed: true,
      }),
    );
  }
  #notify(): void {
    if (isPromotion(this.context)) {
      this.dispatchEvent(
        new CustomEvent("promotion-change", {
          detail: { ready: this.readOperation() !== null },
          bubbles: true,
          composed: true,
        }),
      );
      return;
    }
    this.dispatchEvent(
      new CustomEvent("recovery-invalid", {
        detail: {
          invalid: this.attempted && !this.#credentials(),
          invalidCount: this.attempted ? this.#invalidCount : 0,
        },
        bubbles: true,
        composed: true,
      }),
    );
  }
  /** The ticks: on an automatic restore, the page's, with no venue details to confirm here. */
  get #statements(): Draft {
    return isAutomaticRestore(this.context)
      ? { ...this.context.confirmed, detailsCorrect: true }
      : this.draft;
  }
  get #invalidCount(): number {
    const statements = this.#statements;
    return [
      this.#pageKey === undefined && (this.keyError || !this.#secret),
      !statements.oldBoxGone,
      !statements.soleRecovery,
      !statements.detailsCorrect,
    ].filter(Boolean).length;
  }
  /**
   * The page's own master key, when the page asked for it and has not refused it as this
   * recovery's authority; this entry then draws no key field.
   */
  get #pageKey(): string | undefined {
    return isPromotion(this.context) || this.ownKeyAsked ? undefined : this.context.masterKey;
  }
  get #key(): string | undefined {
    return this.#pageKey ?? this.#secret;
  }
  #credentials(): ModuleRecoveryCredentials | null {
    if (isPromotion(this.context)) return null;
    const key = this.#key;
    const statements = this.#statements;
    if (
      this.busy ||
      !key ||
      !statements.oldBoxGone ||
      !statements.soleRecovery ||
      !statements.detailsCorrect ||
      this.#wait.result?.status !== "selected"
    )
      return null;
    return {
      recoveryOperation: {
        binding: { ...this.context.binding },
        input: structuredClone(this.#wait.result.input),
      },
      nodeRecoverySecret: key,
      recoveryContext: {
        selectedSourceId: this.context.selection.sourceId,
        oldBoxGone: true,
        soleRecovery: true,
      },
    };
  }
  /**
   * A refusal of the start the page sent. An emergency switch's page sends a start refused for a
   * stale clock reading once more by itself, so such a refusal here is the second in a row.
   */
  refusalMessage(cause: unknown): string {
    return isEmergency(this.context) && stale(cause)
      ? emergencyClockWords[fiscalSetupLocale(this.locale)].staleTwice
      : this.#refusal(cause);
  }
  /** A refusal of this step's own request. */
  #refusal(cause: unknown): string {
    const words = recoveryHourStrings[fiscalSetupLocale(this.locale)];
    if (record(cause)) {
      if (cause.explained === true) return "";
      if (cause.code === "node.operation_page_required") return words.promotionConnection;
      if (cause.code === "password.invalid") return words.promotionCredentials;
      if (cause.code === "password.throttled") return words.promotionThrottled;
      if (cause.code === "authorization.not_permitted") return words.promotionPermission;
      if (stale(cause)) return words.promotionClock;
    }
    return words.failed;
  }
  readOperation(): ReturnType<ModulePromotionEntry["readOperation"]> {
    if (
      !isPromotion(this.context) ||
      !this.continued ||
      this.busy ||
      (!this.draft.detailsCorrect && !isEmergency(this.context)) ||
      this.#wait.result?.status !== "selected"
    )
      return null;
    return {
      binding: { ...this.context.binding },
      input: structuredClone(this.#wait.result.input),
    };
  }
  readCredentials(): ModuleRecoveryCredentials | null {
    this.attempted = true;
    this.#notify();
    const credentials = this.#credentials();
    if (!credentials) void this.updateComplete.then(() => focusFirstInvalid(this.shadowRoot!));
    return credentials;
  }
  get #canCompare(): boolean {
    if (isPromotion(this.context)) return this.draft.detailsCorrect;
    const statements = this.#statements;
    return Boolean(
      this.#key && statements.oldBoxGone && statements.soleRecovery && statements.detailsCorrect,
    );
  }
  #request(context: RecoveryContext) {
    const statements = this.#statements;
    return {
      binding: { ...context.binding },
      context: {
        selectedSourceId: context.selection.sourceId,
        oldBoxGone: statements.oldBoxGone,
        soleRecovery: statements.soleRecovery,
      },
      nodeRecoverySecret: this.#key!,
    };
  }
  #begin(): { call: (proposal: unknown) => Promise<unknown>; current: () => boolean } {
    const generation = ++this.#generation;
    const context = this.context;
    const request = isPromotion(context) ? undefined : this.#request(context);
    const current = () =>
      this.isConnected && this.context === context && this.#generation === generation;
    const call = async (proposal: unknown) => {
      const result = isPromotion(context)
        ? await context.prepare(proposal)
        : await context.prepare({ ...request!, proposal });
      if (!current()) throw new Error("stale recovery");
      return result;
    };
    this.busy = true;
    this.error = false;
    this.keyError = false;
    return { call, current };
  }
  #failed(cause: unknown): void {
    this.error = true;
    this.#failure = cause;
    const wrongKey = record(cause) && cause.code === "promotion.break_glass_invalid";
    const params: Record<string, unknown> =
      record(cause) && record(cause.params) ? cause.params : {};
    this.keyError = wrongKey || params.field === "nodeRecoverySecret";
    this.#refusedKeyName = refusedKeyName(
      { code: record(cause) ? cause.code : undefined, params },
      Boolean(this.#key),
    );
    if (this.keyError && isAutomaticRestore(this.context))
      this.dispatchEvent(
        new CustomEvent("recovery-key-refused", {
          detail: this.#refusedKeyName === undefined ? {} : { keyName: this.#refusedKeyName },
          bubbles: true,
          composed: true,
        }),
      );
  }
  /** `press`: Confirm the time, whose step stays up until the answer replaces it. */
  async #run(automatic = false, press = false): Promise<void> {
    if (!this.#confirmed || this.busy || this.#wait.result?.status === "selected") return;
    const { call, current } = this.#begin();
    const context = this.context;
    let ready = false;
    // An automatic re-check leaves the current explanation up until its answer replaces it.
    if (!automatic && !press) this.#wait.show();
    this.#notify();
    try {
      const comparison = press ? await this.#wait.confirm(call) : await readClocks(call);
      this.comparison = comparison;
      const { clock } = comparison;
      if (clock.releaseBlocked || clock.rangeBlocked) return this.#wait.show();
      if (!clock.secondClock) return this.#wait.waitForSecondClock();
      const select = this.#wait.toSelect(comparison);
      if (!select) return;
      const selected = await call({ action: "select", ...select });
      if (!record(selected)) throw new Error("invalid selection");
      if (selected.status === "selected") {
        const selectedBinding = selected.binding;
        if (
          !record(selectedBinding) ||
          Object.entries(context.binding).some(([key, value]) => selectedBinding[key] !== value) ||
          !isMinuteIdentity(selected.identity) ||
          !record(selected.input) ||
          !record(selected.input.allocation) ||
          selected.input.allocation.installationIdentity !== selected.identity ||
          !Array.isArray(selected.input.allocation.series) ||
          !selected.input.allocation.series.every(
            (series) =>
              record(series) &&
              typeof series.code === "string" &&
              series.code !== "" &&
              seriesPurposes.some((purpose) => purpose === series.purpose),
          )
        )
          throw new Error("invalid selection");
      } else if (selected.status !== "waiting" || !validWait(selected))
        throw new Error("invalid wait");
      if (selected.status === "selected")
        this.#timeConfirmedBy = select.confirmed ? "person" : "internet";
      this.#wait.show(undefined, selected as unknown as Selected);
      if (selected.status === "selected" && isEmergency(context)) this.continued = true;
      ready = selected.status === "selected" && isAutomaticRestore(context);
    } catch (cause) {
      if (current()) this.#wait.settle(cause, automatic, (error) => this.#failed(error));
    } finally {
      if (current()) {
        this.busy = false;
        this.sending = undefined;
        this.#notify();
        // A listener to that notice may have cleared this step.
        if (ready && current())
          this.dispatchEvent(new CustomEvent("recovery-ready", { bubbles: true, composed: true }));
      }
    }
  }
  /** Sets the box's clock from this device, then compares the clocks again by itself. */
  async #setClock(): Promise<void> {
    if (!this.#confirmed || this.busy) return;
    const { call, current } = this.#begin();
    let again = false;
    try {
      again = await this.#wait.setFromDevice(call);
    } catch (cause) {
      if (current()) this.#wait.settle(cause, false, (error) => this.#failed(error));
    } finally {
      if (current()) this.busy = false;
    }
    if (again && current()) await this.#run(true);
  }
  override render() {
    const locale = fiscalSetupLocale(this.locale);
    const context = this.context;
    const promote = isPromotion(context);
    const emergencyWords = isEmergency(context) ? emergencyClockWords[locale] : undefined;
    const emergency = emergencyWords !== undefined;
    const quiet = isAutomatic(context);
    const baseWords = recoveryHourStrings[locale];
    const keyWords = MASTER_KEY_FIELD_WORDS[locale];
    const words = promote
      ? {
          ...baseWords,
          ...promotionWords[context.scenario][locale],
          ...emergencyWords,
        }
      : {
          ...baseWords,
          inUse: baseWords.restoreInUse,
          whySecondClock: baseWords.secondClockLead,
          secondClockChoices: [
            baseWords.secondClockFix,
            baseWords.secondClockOpen(context.boxAddress),
          ] as const,
          ...(isAutomaticRestore(context) ? restoreWaitWords[locale] : {}),
        };
    const observations = this.#observations;
    const zone = classifySavedTimeZone(promote ? context.timeZone : context.selection.timeZone);
    const displayZone = zone.kind === "valid" ? zone.timeZone : "UTC";
    const clock = this.comparison?.clock;
    const result = this.#wait.result;
    const problem = this.#wait.problem?.kind;
    const sending = this.busy ? this.sending : undefined;
    const step =
      sending ??
      (this.busy || result?.status === "selected" || problem === "in-use"
        ? undefined
        : this.keyError
          ? "proceed"
          : this.error
            ? "tryAgain"
            : clock?.releaseBlocked ||
                clock?.rangeBlocked ||
                problem === "disagreement" ||
                problem === "later"
              ? "compareAgain"
              : problem === "confirm" || (this.#confirmed && this.#wait.waiting)
                ? undefined
                : "proceed");
    const action = !ticked(context) ? undefined : quiet && step === "proceed" ? "tryAgain" : step;
    const enabled = !sending && (action !== "proceed" || this.#canCompare);
    const selectedHour = result?.status === "selected" ? result : undefined;
    const editable = !selectedHour && !this.#confirmed && !sending;
    const clockHeading =
      problem === "confirm" || problem === "disagreement"
        ? emergencyWords?.clockHeading
        : undefined;
    const ownZone = browserTimeZone();
    let zoneNote: string | undefined;
    if (emergencyWords && ownZone !== displayZone) {
      const now = Date.now();
      const ownLabel = timeZoneLabel(locale, ownZone, now);
      if (ownLabel !== timeZoneLabel(locale, displayZone, now))
        zoneNote = emergencyWords.zoneNote(ownLabel);
    }
    // An automatic restore leaves a refused key to its page, which asked for it.
    if (
      (quiet && (selectedHour || (this.busy && !sending && !problem && !this.#wait.counting))) ||
      (isAutomaticRestore(context) && this.keyError)
    )
      return nothing;
    const title = promote ? words.promotionHeading : words.heading;
    return html`${quiet ? nothing : html`<h3>${title}</h3>`}
      <div data-test="check-venue" ?hidden=${selectedHour !== undefined}>
        ${
          promote || isAutomaticRestore(context)
            ? nothing
            : html`${
                  observations.length === 0
                    ? nothing
                    : html`<vf-device-invoices
                        .locale=${locale}
                        .observations=${observations}
                      ></vf-device-invoices>`
                }${
                  this.#pageKey !== undefined
                    ? nothing
                    : html`<wt-master-key-input
                        .draftParent=${this}
                        required
                        .keyName=${context.selection.keyName}
                        .copy=${keyWords}
                        .readPack=${loadRecoveryPackReader}
                        .maxPdfBytes=${MAX_PACK_PDF}
                        .attempted=${this.attempted}
                        .error=${this.keyError && this.#refusedKeyName !== undefined ? keyWords.wrongKey(this.#refusedKeyName) : this.keyError ? words.keyRefused : this.attempted && !this.#secret ? words.key : !this.refusalDismissed && this.refusedField === "nodeRecoverySecret" ? (this.errorMessage ?? "") : ""}
                        @wt-change=${(event: CustomEvent<MasterKeyChangeDetail>) => {
                          event.stopPropagation();
                          this.#secret = event.detail.masterKey;
                          this.#edited("nodeRecoverySecret");
                          this.#invalidate();
                          this.#notify();
                        }}
                      ></wt-master-key-input>`
                }
                <label
                  ><input
                    type="checkbox"
                    name="recovery-old-box-stopped"
                    required
                    aria-invalid=${this.attempted && !this.draft.oldBoxGone ? "true" : "false"}
                    aria-describedby="stopped-error"
                    .checked=${this.draft.oldBoxGone}
                    @change=${(event: Event) => this.#edit({ oldBoxGone: (event.currentTarget as HTMLInputElement).checked })}
                  />${words.stopped} *</label
                >
                <p id="stopped-error" class="error">
                  ${this.attempted && !this.draft.oldBoxGone ? words.stopped : ""}
                </p>
                <label
                  ><input
                    type="checkbox"
                    name="recovery-sole-operation"
                    required
                    aria-invalid=${this.attempted && !this.draft.soleRecovery ? "true" : "false"}
                    aria-describedby="sole-error"
                    .checked=${this.draft.soleRecovery}
                    @change=${(event: Event) => this.#edit({ soleRecovery: (event.currentTarget as HTMLInputElement).checked })}
                  />${words.sole} *</label
                >
                <p id="sole-error" class="error">
                  ${this.attempted && !this.draft.soleRecovery ? words.sole : ""}
                </p>`
        }
        ${
          quiet
            ? nothing
            : html`<h4>${words.checkHeading}</h4>
                <dl
                  class="details"
                  data-test="venue-review"
                  data-clock=${clock ? "read" : "reading"}
                >
                  ${
                    promote
                      ? nothing
                      : html`${detailRow(words.environment, words[context.selection.environment])}
                        ${detailRow(words.country, countryNameFor(context.selection.country, locale))}
                        ${detailRow(words.taxId, context.selection.taxId)}`
                  }
                  ${detailRow(words.zone, displayZone === "UTC" ? "UTC" : timeZoneLabel(locale, displayZone, Date.now()))}
                </dl>`
        }
        ${
          clock
            ? html`${clock.releaseBlocked || clock.rangeBlocked ? html`<p role="status">${clock.rangeBlocked ? words.rangeBlocked : words.blocked}</p>` : nothing}`
            : nothing
        }
        ${
          quiet
            ? nothing
            : html`<label
                  ><input
                    type="checkbox"
                    name="recovery-details-confirmed"
                    required
                    aria-invalid=${this.attempted && !this.draft.detailsCorrect ? "true" : "false"}
                    aria-describedby="details-error"
                    .checked=${this.draft.detailsCorrect}
                    @change=${(event: Event) => this.#edit({ detailsCorrect: (event.currentTarget as HTMLInputElement).checked })}
                  />${words.detailsCorrect} *</label
                >
                <p id="details-error" class="error">
                  ${this.attempted && !this.draft.detailsCorrect ? words.detailsCorrect : ""}
                </p>`
        }
        ${clockHeading ? html`<h2 data-test="clock-heading" tabindex="-1">${clockHeading}</h2>` : nothing}
        ${this.#wait.renderProblem(
          words,
          clock,
          locale,
          displayZone,
          () => void this.#setClock(),
          { press: () => void this.#run(false, true), busy: this.busy },
          emergencyWords
            ? {
                named: (abbreviation, instant) => {
                  const name = timeZoneLabel(locale, displayZone, instant);
                  return name === abbreviation ? name : `${name} (${abbreviation})`;
                },
                note: zoneNote,
              }
            : undefined,
        )}
        ${this.#wait.counting ? this.#wait.renderWait(words) : nothing}
      </div>
      ${
        selectedHour && !emergency
          ? html`<section data-test="selected-hour" role="status">
              <h4 tabindex="-1">${words.chosen}</h4>
              <ul>
                ${selectedHour.input.allocation.series.map(
                  (s) => html`<li>${s.code} — ${seriesPurposeLabel(s.purpose, locale)}</li>`,
                )}
              </ul>
            </section>`
          : nothing
      }
      <wt-form-actions
        .error=${this.keyError && this.ownKeyAsked ? "" : this.error && !(this.keyError && this.#pageKey !== undefined) ? (promote ? this.#refusal(this.#failure) : words.failed) : !this.refusalDismissed && this.errorMessage ? (this.refusedField === "nodeRecoverySecret" ? words.failed : this.errorMessage) : !promote && this.attempted && this.#invalidCount === 0 && !this.#credentials() ? words.timeCheckIncomplete : ""}
      >
        ${
          action
            ? html`<wt-button
                data-test="compare"
                variant=${enabled || sending ? "primary" : "secondary"}
                ?disabled=${!enabled}
                ?loading=${Boolean(sending)}
                @click=${() => {
                  if (this.busy) return;
                  if (action === "proceed" || action === "tryAgain") this.#confirmed = true;
                  void this.#run();
                  this.sending = this.busy ? action : undefined;
                }}
                >${words[action]}</wt-button
              >`
            : nothing
        }
        ${
          promote && !emergency && selectedHour && (!this.continued || this.starting)
            ? html`<wt-button
                data-test="continue"
                variant="primary"
                ?loading=${this.continued}
                @click=${() => {
                  this.continued = true;
                  this.#notify();
                }}
                >${words.continue}</wt-button
              >`
            : nothing
        }
        ${
          editable && !quiet
            ? html`<wt-button
                slot="secondary"
                data-test="edit-details"
                variant="secondary"
                @click=${() =>
                  this.dispatchEvent(
                    new CustomEvent("recovery-edit-details", { bubbles: true, composed: true }),
                  )}
                >${words.editDetails}</wt-button
              >`
            : nothing
        }
        ${
          selectedHour || quiet
            ? nothing
            : html`<wt-button data-test="clear" variant="secondary" @click=${() => this.clear()}
                >${words.clear}</wt-button
              >`
        }
      </wt-form-actions>`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "vf-recovery-hour": RecoveryHourEntry;
  }
}
