import { installedContentLanguagePresentation } from "@waitron/country-packs";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { keyed } from "lit/directives/keyed.js";
import { live } from "lit/directives/live.js";
import {
  type ModuleNameEditor,
  type ModuleNameTranslations,
  QueryController,
  panelReadFailure,
  readFailure,
  codeMessage,
  codeOf,
  currentLocale,
  isUnreachableReadError,
} from "@waitron/dashboard-kit";
import { FirstListRead } from "@waitron/ui/src/first-list-read.js";
import { firstReadNotice, firstReadNoticeStyles } from "@waitron/ui/src/first-read-notice.js";
import { emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { languageDisplayName, searchBy, type DeleteImpact } from "@waitron/shared";
import {
  EMPTY_REQUIRED,
  DialogEntryHistory,
  ListRefusalActions,
  navigationGuardFor,
  UrlStateController,
  baseStyles,
  pageTitleStyles,
  ReorderController,
  reorder,
  type ReorderModel,
  parseDecimalInput,
  formatDecimalInput,
  ContentLanguageController,
  currentContentLanguages,
  FormFeedback,
  draftScopeFor,
  rowActivateStyles,
  saveActionState,
  type DraftScope,
  type LeaveCoordinator,
  type LeaveReason,
  submitOnEnter,
} from "@waitron/ui";
import type {
  AdjustmentAction,
  AdjustmentReason,
  AdjustmentReasonInput,
  AdjustmentSettings,
  AdjustmentsApi,
  ReasonKind,
} from "./client.js";
import { firstReadThenPassive } from "./first-read.js";
import { QUERY_DEPENDENCIES } from "./live-queries.js";
import { alwaysNeedsApproval, reasonTable, reasonTableStyles } from "./reason-tables.js";
import { changesReasonAddress, reasonsPath } from "./reasons-address.js";
import { MAX_REASON_NAME_LENGTH } from "../reason-limits.js";
import { reasonDeleteCopy } from "./reason-delete-copy.js";
import { reasonsScreenBaseStyles } from "./reasons-screen-styles.js";
import { actionChoice, kindName, t, tf, type StringKey } from "./strings.js";

/** What a Comp reason may offer, in the order the form and the request list them. */
const OFFERS: readonly AdjustmentAction[] = ["comp", "discount_percent", "discount_amount"];
const KINDS: readonly ReasonKind[] = ["void", "comp"];
const PERCENT = /^(\d{1,3})(?:[.,](\d{1,2}))?$/;
const AMOUNT = /^(\d{1,9})(?:[.,](\d{1,2}))?$/;

type Field = "kind" | "name" | "names" | "actions" | "maxPercent" | "maxAmount" | "noteRequired";
/** The field a `management.request_invalid` or `adjustment_reason.invalid` names, onto the editor
 * field that holds it. */
const SERVER_FIELDS: Record<string, Field> = {
  kind: "kind",
  name: "name",
  names: "names",
  actions: "actions",
  maxPercentBp: "maxPercent",
  maxAmount: "maxAmount",
  noteRequired: "noteRequired",
};

/** A Void draft keeps the Comp fields empty, so changing the kind clears them. */
interface Draft {
  kind: ReasonKind;
  name: string;
  names: Record<string, string>;
  reviewed?: boolean;
  /** A Comp reason's offers; a Void reason's one action is implied by its kind. */
  actions: AdjustmentAction[];
  approval: "always" | "limits";
  maxPercent: string;
  maxAmount: string;
  noteRequired: boolean;
}

const COMP_FIELDS_CLEARED = {
  maxPercent: "",
  maxAmount: "",
} satisfies Partial<Draft>;

function copyDraft(value: Draft): Draft {
  return {
    ...value,
    names: { ...value.names },
    actions: [...value.actions],
  };
}

type FieldErrors = Partial<Record<Field, string>>;

/** The reason the editor edits; none for a new one. */
type Editor =
  | { reason: AdjustmentReason; kind?: never; noteRequired?: never }
  | { reason?: never; kind: ReasonKind; noteRequired?: boolean };

type Deletion = {
  reasonId: string;
  kind: ReasonKind;
  reasonName: string;
  noteRequired: boolean;
  refusedWithNote?: boolean;
  opener: HTMLElement;
  impact: DeleteImpact | null;
  loading: boolean;
  readError: string;
  readUnreachable?: boolean;
  actionError: string;
  busy: boolean;
};

/** Basis points from a typed percentage; `null` for no limit, `undefined` when it cannot be one. */
function percentBp(text: string): number | null | undefined {
  const value = text.trim();
  if (value === "") return null;
  const parsed = parseDecimalInput(value);
  const match = parsed === null ? null : PERCENT.exec(parsed);
  if (match === null) return undefined;
  const bp = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return bp >= 0 && bp <= 10000 ? bp : undefined;
}

/** The amount as the route reads it; `null` for no limit, `undefined` when it cannot be one. */
function amount(text: string): string | null | undefined {
  const value = text.trim();
  if (value === "") return null;
  const parsed = parseDecimalInput(value);
  const match = parsed === null ? null : AMOUNT.exec(parsed);
  if (match === null) return undefined;
  const whole = String(Number(match[1]));
  return match[2] === undefined ? whole : `${whole}.${match[2]}`;
}

/** An amount at the route's two decimals; `null` for no limit, `undefined` when it cannot be one. */
function money(text: string): string | null | undefined {
  const value = amount(text);
  if (typeof value !== "string") return value;
  const [whole, cents = ""] = value.split(".");
  return `${whole}.${cents.padEnd(2, "0")}`;
}

interface LimitDraft {
  amount: string;
}
type LimitField = "maxBillComp";
type LimitErrors = Partial<Record<LimitField, string>>;
const LIMIT_MESSAGES: Record<LimitField, StringKey> = {
  maxBillComp: "adjustments.limit.invalid",
};

function localDecimal(value: string): string {
  return formatDecimalInput(value, currentLocale());
}

function nameTooLong(text = ""): boolean {
  return text.trim().length > MAX_REASON_NAME_LENGTH;
}

function languageName(code: string): string {
  return languageDisplayName(code, currentLocale(), true, installedContentLanguagePresentation());
}

@customElement("dashboard-adjustment-reasons-screen")
export class AdjustmentReasonsScreen extends LitElement {
  static override styles = [
    baseStyles,
    pageTitleStyles,
    ListRefusalActions.styles,
    ReorderController.styles,
    ReorderController.tableStyles,
    rowActivateStyles,
    reasonTableStyles,
    reasonsScreenBaseStyles,
    FirstListRead.styles,
    firstReadNoticeStyles,
    emptyReadMessageStyles,
    css`
      .offers[aria-describedby] legend {
        color: var(--wt-color-danger);
      }
      .choice {
        display: flex;
        align-items: center;
        gap: var(--wt-space-2);
        min-height: var(--wt-tap-min);
      }
      .offer-choices {
        display: flex;
        flex-wrap: wrap;
        column-gap: var(--wt-space-4);
      }
      .choice input {
        width: var(--wt-space-5);
        height: var(--wt-space-5);
        margin: 0;
        accent-color: var(--wt-color-primary);
      }
    `,
  ];

  @property({ attribute: false }) nameTranslations?: ModuleNameTranslations;
  #translations?: ModuleNameEditor;

  #languages() {
    const { defaultLanguage, languages } = currentContentLanguages();
    return [defaultLanguage, ...languages.filter((code) => code !== defaultLanguage)];
  }

  @property({ attribute: false }) api!: AdjustmentsApi;
  readonly reasonUrl = new UrlStateController(this, () => this.#restoreAddress(), reasonsPath);
  @property({ attribute: false }) editHistory = new DialogEntryHistory(this.reasonUrl, "reason");
  // A list read can finish before Back removes the address of the editor that just closed.
  #closingReason?: string;

  navigationScopes(next: URL): readonly object[] | undefined {
    const current = new URL(navigationGuardFor(window)?.href ?? location.href);
    if (!changesReasonAddress(current, next)) return undefined;
    return this.editor ? [this.editor] : [];
  }

  #restoreAddress(): void {
    if (this.deleting?.busy || this.reasonUrl.read("dashboard") !== "adjustment-reasons") return;
    const id = this.reasonUrl.read("reason");
    if (id === this.#closingReason) return;
    this.#closingReason = undefined;
    if (id === null) {
      if (this.editor?.reason) this.#close();
      return;
    }
    if (this.editor?.reason?.id === id || !this.reasons) return;
    if (this.editor) this.#close();
    const reason = this.reasons.find((row) => row.id === id);
    if (reason) this.#open({ reason });
    else if (!this.loadError) {
      this.actionError = { kind: "void", message: t("adjustments.link_unavailable") };
      void this.reasonUrl.write({ reason: null }, true);
    }
  }

  async #openSaved(reason: AdjustmentReason, opener: HTMLElement): Promise<void> {
    if (this.reasonUrl.read("dashboard") !== "adjustment-reasons") {
      this.#open({ reason }, opener);
      return;
    }
    await this.editHistory.push(reason.id);
    if (!this.isConnected || this.reasonUrl.read("reason") !== reason.id) return;
    this.#restoreAddress();
    if (this.editor?.reason?.id === reason.id) this.#opener = opener;
  }

  #dismiss(): void {
    const id = this.editor?.reason?.id;
    this.#close();
    if (id === undefined || this.reasonUrl.read("reason") !== id) return;
    this.#closingReason = id;
    void Promise.resolve(this.editHistory.close(id)).then(() => this.#restoreAddress());
  }

  @state() private reasons?: AdjustmentReason[];
  @state() private search = "";
  @state() private loadError?: ReturnType<typeof readFailure>;
  @state() private actionError?: { kind: ReasonKind; message: string };
  readonly #listRefusal = new ListRefusalActions(this, "table", () => {
    this.actionError = undefined;
  });
  readonly #refusalResize = new ResizeObserver(([entry]) => {
    if (entry?.target instanceof HTMLElement) this.#positionRefusal(entry.target);
  });
  @state() private editor?: Editor;
  @state() private draft?: Draft;
  readonly #reasonFeedback = new FormFeedback(this);
  @state() private refusedFields: FieldErrors = {};
  /** A refusal that names no field the form shows, until the operator saves again. */
  @state() private editorError?: string;
  @state() private busy = false;
  @state() private settings?: AdjustmentSettings;
  @state() private limitLoadError?: ReturnType<typeof readFailure>;
  /** What the operator chose; undefined until they change a field, so a refresh shows the saved
   * limit without replacing a value being typed. */
  @state() private limitDraft?: LimitDraft;
  readonly #limitFeedback = new FormFeedback(this);
  @state() private limitRefused?: LimitField;
  /** A refusal that names no field, until the operator saves again. */
  @state() private limitError?: string;
  @state() private limitSaving = false;
  @state() private limitSaved = false;
  @state() private deleting?: Deletion;
  /** Replaced each time the delete question opens or closes, so a late answer finds it changed. */
  #deletion?: object;
  #loaded = false;
  #settingsLoaded = false;
  #opener?: HTMLElement;
  #reasonScope?: DraftScope<Draft>;
  #limitScope?: DraftScope<LimitDraft>;
  #limitGeneration = 0;
  #leave?: LeaveCoordinator;
  /** Restoring a draft rerenders; the pending close still needs this editor's same guard. */
  #closeGuard?: (reason: LeaveReason) => Promise<boolean>;
  /** Order saves not yet answered, the one in flight included. */
  #movesOut = 0;
  /** Where a pointer drag picked its row up, once it has moved it; null otherwise. */
  #dragFrom: number | null = null;
  /** A list read arrived while a grip was held or a move was unsaved, so it was not shown. */
  #readDropped = false;
  /** Order saves run one after another along this chain. */
  #saving: Promise<void> = Promise.resolve();
  /** Moved on by a refusal or a disconnect, so the saves still waiting are dropped unsent. */
  #moveGeneration = 0;

  readonly #reorder = { void: this.#reorderFor("void"), comp: this.#reorderFor("comp") };

  #reorderFor(kind: ReasonKind): ReorderController {
    return new ReorderController(
      this,
      {
        order: () => (this.reasons ? this.#shown(kind).map((reason) => reason.id) : []),
        move: (id, to, via) => this.#move(kind, id, to, via),
        drop: (id) => this.#drop(kind, id),
        label: (id) => this.reasons!.find((reason) => reason.id === id)!.name,
        busy: () => this.#searching || this.#reorder[kind === "void" ? "comp" : "void"].dragging,
        get reorderLabel(): string {
          return t("adjustments.reorder");
        },
      } satisfies ReorderModel,
      { announce: () => t("adjustments.reordered"), bodySelector: `[data-kind="${kind}"] tbody` },
    );
  }

  /** While false the rows drawn are every reason, which is what lets a move send the whole order. */
  get #searching(): boolean {
    return this.search.trim() !== "";
  }

  #comparison(draft: Draft): string {
    const hasLimits = draft.approval === "limits";
    const money = hasLimits ? amount(draft.maxAmount) : null;
    const normalizedMoney =
      typeof money === "string"
        ? `${money.split(".")[0]}.${(money.split(".")[1] ?? "").padEnd(2, "0")}`
        : money === null
          ? null
          : { invalid: draft.maxAmount };
    return JSON.stringify({
      kind: draft.kind,
      name: draft.name.trim(),
      reviewed: !!draft.reviewed,
      names: Object.entries(draft.names)
        .map(([language, text]) => [language, text.trim()])
        .filter(([, text]) => text !== "")
        .sort(([a], [b]) => a!.localeCompare(b!)),
      actions: OFFERS.filter((action) => draft.actions.includes(action)),
      approval: draft.approval,
      maxPercent: hasLimits
        ? (percentBp(draft.maxPercent) ??
          (draft.maxPercent.trim() === "" ? null : { invalid: draft.maxPercent }))
        : null,
      maxAmount: normalizedMoney,
      noteRequired: draft.noteRequired,
    });
  }

  async #beforeClose(editor: Editor, reason: LeaveReason): Promise<boolean> {
    if (this.editor !== editor || this.busy || !this.isConnected) return false;
    if (!this.#leave) return true;
    const outcome = await this.#leave!.request({ scopes: [editor], reason, proceed() {} });
    return this.editor === editor && this.isConnected && outcome === "proceeded";
  }

  #cancel(editor: Editor): void {
    if (this.editor !== editor || this.busy || !this.isConnected) return;
    if (!this.#leave) this.#dismiss();
    else void this.renderRoot.querySelector("wt-modal")!.requestClose("cancel");
  }
  readonly #queries = new QueryController(
    this,
    () => this.api.liveData,
    (error) => {
      this.loadError = readFailure(error, t("adjustments.load_error"), "");
    },
  );

  readonly #settingsQueries = new QueryController(
    this,
    () => this.api.liveData,
    (error) => {
      this.limitLoadError = readFailure(error, t("adjustments.limit.load_error"), "");
    },
  );

  /** Released whenever the delete question closes, so it reports only while one is open. */
  readonly #impactQueries = new QueryController(
    this,
    () => this.api.liveData,
    (error) => {
      const deletion = this.deleting!;
      if (codeOf(error) === "adjustment_reason.not_found") {
        if (!deletion.busy) this.#reasonGone();
        return;
      }
      const readUnreachable = isUnreachableReadError(error);
      this.deleting = {
        ...deletion,
        loading: false,
        readUnreachable,
        readError: readUnreachable
          ? readStateCopy(currentLocale()).unreachable
          : tf("adjustments.delete_load_error", { reason: codeMessage(codeOf(error)) }),
      };
    },
  );

  constructor() {
    super();
    new ContentLanguageController(this);
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void this.#load();
    void this.#loadSettings();
  }

  override disconnectedCallback(): void {
    this.#refusalResize.disconnect();
    this.#closingReason = undefined;
    this.#limitGeneration++;
    this.#limitScope?.dispose();
    this.#limitScope = undefined;
    this.settings = undefined;
    this.limitLoadError = undefined;
    this.limitDraft = undefined;
    this.#limitRevision = undefined;
    this.limitSaving = false;
    this.#limitFeedback.reset();
    this.limitRefused = undefined;
    this.limitError = undefined;
    this.limitSaved = false;
    this.#reasonScope?.dispose();
    this.#reasonScope = undefined;
    this.#leave = undefined;
    this.#closeGuard = undefined;
    this.editor = undefined;
    this.draft = undefined;
    this.busy = false;
    this.#closeDelete();
    this.#restart();
    this.#moveGeneration++;
    this.#movesOut = 0;
    this.#dragFrom = null;
    this.#readDropped = false;
    super.disconnectedCallback();
  }

  async #loadSettings(initial = !this.#settingsLoaded): Promise<void> {
    this.#settingsLoaded = true;
    try {
      await this.#settingsQueries.watch(
        "settings",
        {
          key: "adjustments:settings",
          dependencies: QUERY_DEPENDENCIES.settings.map((type) => ({ type })),
          refreshMs: 60_000,
          quietWhileConnected: true,
          read: firstReadThenPassive(
            () => this.api,
            (api) => api.getSettings(),
            initial,
          ),
        },
        (settings) => {
          const dirty = this.#limitScope?.isDirty();
          this.settings = settings;
          if (!this.#limitScope) {
            this.#limitScope = draftScopeFor(this, {
              id: {},
              parent: this,
              current: () => this.#limitValue(),
              snapshot: (value) => ({ amount: value.amount }),
              equal: (a, b) => this.#sameLimit(a, b),
              restore: (value) => {
                this.limitDraft = { amount: value.amount };
                this.#limitFeedback.reset();
                this.limitRefused = undefined;
                this.limitError = undefined;
                this.limitSaved = false;
              },
            }).scope;
          } else if (!dirty) {
            this.limitDraft = undefined;
            this.#limitScope.commit(this.#limitValue());
          }
          this.limitLoadError = undefined;
        },
      );
    } catch (error) {
      this.limitLoadError = readFailure(error, t("adjustments.limit.load_error"), "");
    }
  }

  async #load(initial = !this.#loaded): Promise<void> {
    this.#loaded = true;
    try {
      await this.#queries.watch(
        "reasons",
        {
          key: "adjustments:reasons",
          dependencies: QUERY_DEPENDENCIES.reasons.map((type) => ({ type })),
          refreshMs: 60_000,
          quietWhileConnected: true,
          read: firstReadThenPassive(
            () => this.api,
            (api) => api.listReasons(),
            initial,
          ),
        },
        (reasons) => {
          // Applied now, a list would move rows under a held grip or undo an unanswered move.
          if (this.#movesOut > 0 || this.#reorder.void.dragging || this.#reorder.comp.dragging) {
            this.#readDropped = true;
            return;
          }
          this.reasons = reasons;
          this.loadError = undefined;
          this.#restoreAddress();
        },
      );
    } catch (error) {
      this.loadError = readFailure(error, t("adjustments.load_error"), "");
    }
  }

  #move(kind: ReasonKind, id: string, to: number, via: "key" | "pointer"): void {
    const rows = this.reasons!.filter((reason) => reason.kind === kind);
    const ordered = reorder(
      rows,
      rows.findIndex((reason) => reason.id === id),
      to,
    );
    const from = this.reasons!.findIndex((reason) => reason.id === id);
    let next = 0;
    // The route saves every id, so preserve the other kind's existing slots.
    this.reasons = this.reasons!.map((reason) =>
      reason.kind === kind ? ordered[next++]! : reason,
    );
    if (via === "key") this.#saveOrder(kind);
    else this.#dragFrom ??= from;
  }

  #drop(kind: ReasonKind, id: string): void {
    const from = this.#dragFrom;
    this.#dragFrom = null;
    const to = this.reasons!.findIndex((reason) => reason.id === id);
    if (from !== null && to !== from) this.#saveOrder(kind);
    else if (this.#movesOut === 0 && this.#readDropped) this.#readAgain();
  }

  #saveOrder(kind: ReasonKind): void {
    this.#listRefusal.clear();
    const ids = this.reasons!.map((reason) => reason.id);
    const generation = this.#moveGeneration;
    this.#movesOut += 1;
    this.#saving = this.#saving.then(async () => {
      if (generation !== this.#moveGeneration) return;
      try {
        await this.api.reorderReasons(ids);
      } catch {
        if (generation !== this.#moveGeneration) return;
        // Every save waiting behind a refused one names an order built on it.
        this.#moveGeneration++;
        this.#movesOut = 0;
        this.actionError = { kind, message: t("adjustments.reorder_error") };
        this.#readAgain();
        return;
      }
      if (generation !== this.#moveGeneration) return;
      this.#movesOut -= 1;
      if (this.#movesOut === 0 && this.#readDropped) this.#readAgain();
    });
  }

  #readAgain(): void {
    this.#readDropped = false;
    void this.#load();
  }

  #open(editor: Editor, opener?: HTMLElement): void {
    this.#listRefusal.clear();
    if (this.deleting) this.#closeDelete();
    this.#reasonScope?.dispose();
    this.#reasonScope = undefined;
    this.#leave = undefined;
    this.#opener = opener;
    this.editor = editor;
    this.draft = undefined;
    this.#closeGuard = (reason) => this.#beforeClose(editor, reason);
    this.#restart();
    const reason = editor.reason;
    const kind = reason?.kind ?? editor.kind!;
    const always = !reason ? kind === "comp" : alwaysNeedsApproval(reason);
    this.draft = {
      kind,
      name: reason?.name ?? "",
      names: { ...reason?.names },
      actions: kind === "comp" ? [...(reason?.actions ?? OFFERS)] : [],
      approval: always ? "always" : "limits",
      maxPercent:
        always || reason?.maxPercentBp == null
          ? ""
          : localDecimal(String(reason.maxPercentBp / 100)),
      maxAmount: always || reason?.maxAmount == null ? "" : localDecimal(reason.maxAmount),
      noteRequired: reason?.noteRequired ?? editor.noteRequired ?? false,
    };
    const startTranslations = () =>
      this.nameTranslations?.(
        this,
        "adjustment_reason",
        reason?.id,
        reason?.names ?? {},
        this.#languages(),
        editor,
      );
    this.#translations = startTranslations();
    const draft = draftScopeFor(this, {
      id: editor,
      parent: this,
      current: () => this.draft!,
      snapshot: copyDraft,
      equal: (a, b) => this.#comparison(a) === this.#comparison(b),
      restore: (value) => {
        this.draft = copyDraft(value);
        this.#translations = startTranslations();
      },
    });
    this.#leave = draft.coordinator;
    this.#reasonScope = draft.scope;
  }

  #close(): void {
    this.#reasonScope?.dispose();
    this.#reasonScope = undefined;
    this.#leave = undefined;
    this.#closeGuard = undefined;
    this.editor = undefined;
    this.draft = undefined;
    this.busy = false;
    this.#restart();
    const opener = this.#opener;
    void this.updateComplete.then(() => {
      if (this.editor === undefined && opener?.isConnected) opener.focus();
    });
  }

  #restart(): void {
    this.#reasonFeedback.reset();
    this.refusedFields = {};
    this.editorError = undefined;
  }

  #edit(patch: Partial<Draft>, editor: Editor): void {
    if (this.editor !== editor || !this.isConnected) return;
    this.draft = { ...this.draft!, ...patch };
    this.#reasonFeedback.dismiss(...Object.keys(patch));
    if (patch.approval) this.#reasonFeedback.dismiss("maxPercent", "maxAmount");
    this.#reasonScope?.changed();
  }

  #check(): FieldErrors {
    const draft = this.draft!;
    const errors: FieldErrors = {};
    const tooLong = tf("adjustments.error.name_too_long", { max: String(MAX_REASON_NAME_LENGTH) });
    const name = draft.name.trim();
    if (name === "") errors.name = EMPTY_REQUIRED;
    else if (name.length > MAX_REASON_NAME_LENGTH) errors.name = tooLong;
    if (Object.values(draft.names).some(nameTooLong)) {
      errors.names = tooLong;
    }
    if (draft.kind === "void") return errors;
    if (draft.actions.length === 0) errors.actions = EMPTY_REQUIRED;
    if (draft.approval === "always") return errors;
    const percent = percentBp(draft.maxPercent);
    const money = amount(draft.maxAmount);
    if (percent === undefined) {
      errors.maxPercent = t("adjustments.error.maxPercent");
    } else if (percent === 0) {
      errors.maxPercent = t("adjustments.error.zero_limit");
    } else if (percent !== null && percent < 10000 && draft.actions.includes("comp")) {
      errors.maxPercent = t("adjustments.error.free_over_limit");
    }
    if (money === undefined) errors.maxAmount = t("adjustments.error.maxAmount");
    else if (money !== null && Number(money) === 0)
      errors.maxAmount = t("adjustments.error.zero_limit");
    return errors;
  }

  /** The body to send; call it only once `#check` finds nothing. */
  #input(): AdjustmentReasonInput {
    const draft = this.draft!;
    const names = Object.fromEntries(
      Object.entries(draft.names)
        .map(([language, text]) => [language, text.trim()] as const)
        .filter(([, text]) => text !== ""),
    );
    const common = {
      ...this.#translations?.review(names),
      name: draft.name.trim(),
      names,
      noteRequired: draft.noteRequired,
    };
    if (draft.kind === "void") {
      return {
        ...common,
        kind: "void",
        actions: ["cancel"],
        maxPercentBp: null,
        maxAmount: null,
      };
    }
    return {
      ...common,
      kind: "comp",
      actions: OFFERS.filter((action) => draft.actions.includes(action)),
      maxPercentBp: draft.approval === "always" ? null : percentBp(draft.maxPercent)!,
      maxAmount: draft.approval === "always" ? "0" : amount(draft.maxAmount)!,
    };
  }

  #refused(error: unknown): void {
    this.#reasonFeedback.newRefusal();
    const code = codeOf(error);
    const params = (
      error as { params?: { field?: unknown; withNote?: unknown; maxLength?: unknown } }
    ).params;
    const field = params?.field;
    if (code === "adjustment_reason.void_required") {
      const withNote = params?.withNote === true;
      const message = t(
        withNote ? "adjustments.error.void_required_note" : "adjustments.error.void_required",
      );
      this.refusedFields = { [withNote ? "noteRequired" : "kind"]: message };
    } else if (
      (code === "management.request_invalid" || code === "adjustment_reason.invalid") &&
      typeof field === "string" &&
      Object.hasOwn(SERVER_FIELDS, field)
    ) {
      const target = SERVER_FIELDS[field]!;
      const maxLength = params?.maxLength;
      this.refusedFields = {
        [target]:
          typeof maxLength === "number"
            ? tf("adjustments.error.name_too_long", { max: String(maxLength) })
            : t(`adjustments.error.${target}` as StringKey),
      };
    } else if (code === "adjustment_reason.name_taken") {
      this.refusedFields = { name: codeMessage(code) };
    } else {
      this.editorError = codeMessage(code);
      return;
    }
    void this.#focusInvalid();
  }

  /** The screen's shadow root also holds the list, so only the editor is searched. */
  async #focusInvalid(): Promise<void> {
    await this.#reasonFeedback.focus(this.renderRoot.querySelector("wt-modal")!);
  }

  async #write(action: () => Promise<unknown>): Promise<void> {
    if (this.busy) return;
    const editor = this.editor;
    const scope = this.#reasonScope!;
    const submitted = this.draft!;
    this.busy = true;
    try {
      await action();
    } catch (error) {
      if (this.editor === editor && this.isConnected) this.#refused(error);
      return;
    } finally {
      if (this.editor === editor) this.busy = false;
    }
    if (this.editor !== editor || !this.isConnected) return;
    scope.commit(submitted);
    if (!scope.isDirty()) {
      this.renderRoot.querySelector("wt-modal")?.closeAfter("saved");
      this.#dismiss();
    }
    await this.#load();
    if (this.editor !== undefined || !this.isConnected) return;
    await this.updateComplete;
    if (this.#opener?.isConnected === false) this.#addButton(submitted.kind)?.focus();
  }

  #save(editor: Editor): void {
    if (this.editor !== editor || !this.isConnected || this.busy) return;
    if (saveActionState(this.#reasonScope).unchanged) return;
    this.#reasonFeedback.press();
    this.refusedFields = {};
    this.editorError = undefined;
    if (Object.keys(this.#check()).length > 0) {
      void this.#focusInvalid();
      return;
    }
    const input = this.#input();
    const reason = editor.reason;
    void this.#write(() =>
      reason ? this.api.updateReason(reason.id, input) : this.api.createReason(input),
    );
  }

  #openDelete(reason: AdjustmentReason, opener: HTMLElement): void {
    this.#listRefusal.clear();
    this.#closeDelete();
    this.#deletion = {};
    this.deleting = {
      reasonId: reason.id,
      kind: reason.kind,
      reasonName: reason.name,
      noteRequired: reason.noteRequired,
      opener,
      impact: null,
      loading: true,
      readError: "",
      actionError: "",
      busy: false,
    };
    this.#readImpact();
  }

  #closeDelete(): void {
    this.#impactQueries.release("delete-impact");
    this.#deletion = undefined;
    this.deleting = undefined;
  }

  /** Deleted elsewhere: the question closes, the page says so and the list is read again. */
  #reasonGone(): void {
    this.actionError = {
      kind: this.deleting!.kind,
      message: codeMessage("adjustment_reason.not_found"),
    };
    this.#closeDelete();
    void this.#load();
  }

  #readImpact(): void {
    const deletion = this.deleting!;
    this.deleting = { ...deletion, loading: true, readError: "" };
    this.api
      .watchReasonDeleteImpact(this.#impactQueries, deletion.reasonId, (impact) => {
        this.deleting = { ...this.deleting!, impact, loading: false, readError: "" };
      })
      .catch(() => undefined);
  }

  async #delete(reasonId: string): Promise<void> {
    const deletion = this.deleting!;
    if (deletion.busy) return;
    const current = this.#deletion;
    const shown = this.#shown(deletion.kind);
    const at = shown.findIndex((reason) => reason.id === reasonId);
    const focusId = (shown[at + 1] ?? shown[at - 1])?.id;
    this.deleting = { ...deletion, busy: true, actionError: "" };
    try {
      await this.api.deleteReason(reasonId);
    } catch (error) {
      if (current !== this.#deletion) return;
      const code = codeOf(error);
      if (code === "adjustment_reason.not_found") {
        this.#reasonGone();
        return;
      }
      this.deleting = {
        ...this.deleting!,
        busy: false,
        ...(code === "adjustment_reason.void_required"
          ? {
              refusedWithNote:
                (error as { params?: { withNote?: boolean } }).params?.withNote === true,
            }
          : { actionError: tf("adjustments.delete_error", { reason: codeMessage(code) }) }),
      };
      return;
    }
    if (current !== this.#deletion) return;
    this.#closeDelete();
    await this.#load();
    await this.updateComplete;
    if (this.editor) return;
    (
      this.renderRoot.querySelector<HTMLElement>(`tr[data-reason="${focusId}"] wt-row-actions`) ??
      this.#addButton(deletion.kind)
    )?.focus();
  }

  #deleteDialog() {
    const deletion = this.deleting;
    if (!deletion) return nothing;
    const current = this.#deletion;
    const refusal = deletion.impact?.refusals.find(
      ({ code }) => code === "adjustment_reason.void_required",
    );
    const withNote = deletion.refusedWithNote ?? (refusal && Boolean(refusal.params.withNote));
    const blocked = withNote !== undefined;
    const name = deletion.impact?.target.name ?? deletion.reasonName;
    // A refused DELETE carries no impact read, so its one refusal is drawn as if the read had sent it.
    const impact: DeleteImpact | null =
      deletion.refusedWithNote === undefined
        ? deletion.impact
        : {
            target: { id: deletion.reasonId, name },
            refusals: [
              {
                code: "adjustment_reason.void_required",
                params: { withNote: Number(deletion.refusedWithNote) },
                targets: [],
              },
            ],
            ends: [],
            removes: [],
          };
    return keyed(
      current,
      html`<wt-delete-dialog
        data-test="delete-reason"
        .open=${true}
        .impact=${impact}
        .loading=${deletion.loading}
        .submitting=${deletion.busy}
        .readError=${deletion.readError}
        .readUnreachable=${deletion.readUnreachable === true}
        .actionError=${deletion.actionError}
        .copy=${reasonDeleteCopy(name, blocked)}
        .opener=${deletion.opener}
        @wt-delete-confirm=${(event: CustomEvent<{ id: string }>) => {
          event.stopPropagation();
          if (current === this.#deletion) void this.#delete(event.detail.id);
        }}
        @wt-delete-secondary=${(event: Event) => {
          event.stopPropagation();
          if (current !== this.#deletion || !blocked) return;
          this.#closeDelete();
          this.#open(
            { kind: "void", noteRequired: withNote || deletion.noteRequired },
            this.#addButton("void")!,
          );
        }}
        @wt-delete-retry=${(event: Event) => {
          event.stopPropagation();
          if (current === this.#deletion) this.#readImpact();
        }}
        @wt-close=${(event: Event) => {
          event.stopPropagation();
          if (current !== this.#deletion || this.deleting!.busy) return;
          this.#closeDelete();
          this.#restoreAddress();
        }}
      ></wt-delete-dialog>`,
    );
  }

  #limitValue(): LimitDraft {
    if (this.limitDraft !== undefined) return this.limitDraft;
    const saved = this.settings!.maxBillComp;
    return {
      amount: saved === null ? "" : localDecimal(saved),
    };
  }

  #sameLimit(a: LimitDraft, b: LimitDraft): boolean {
    const left = money(a.amount);
    const right = money(b.amount);
    return left === undefined || right === undefined
      ? a.amount.trim() === b.amount.trim()
      : left === right;
  }

  #limitCheck(): LimitErrors {
    const value = this.#limitValue();
    const errors: LimitErrors = {};
    if (money(value.amount) === undefined) errors.maxBillComp = t(LIMIT_MESSAGES.maxBillComp);
    return errors;
  }

  #limitRevision: number | undefined;

  #limitEdit(patch: Partial<LimitDraft>, field: LimitField): void {
    if (this.limitDraft === undefined) this.#limitRevision = this.settings!.revision;
    this.limitDraft = { ...this.#limitValue(), ...patch };
    this.#limitScope?.changed();
    this.#limitFeedback.dismiss(field);
    this.limitSaved = false;
  }

  async #focusLimit(): Promise<void> {
    await this.#limitFeedback.focus(this.renderRoot.querySelector('[data-test="limit"]')!);
  }

  /** A refresh that fails after the save succeeded is a load failure, shown as one. */
  async #saveLimit(): Promise<void> {
    if (this.limitSaving || saveActionState(this.#limitScope).unchanged) return;
    this.#limitFeedback.press();
    this.limitRefused = undefined;
    this.limitError = undefined;
    this.limitSaved = false;
    if (Object.keys(this.#limitCheck()).length > 0) {
      await this.#focusLimit();
      return;
    }
    this.limitSaving = true;
    const generation = this.#limitGeneration;
    const submitted = this.#limitValue();
    let settings: AdjustmentSettings;
    try {
      settings = await this.api.saveSettings({
        revision: this.#limitRevision ?? this.settings!.revision,
        maxBillComp: money(submitted.amount)!,
      });
    } catch (error) {
      if (generation !== this.#limitGeneration || !this.isConnected) return;
      this.#limitFeedback.newRefusal();
      const field = (error as { params?: { field?: unknown } }).params?.field;
      if (
        codeOf(error) === "management.request_invalid" &&
        typeof field === "string" &&
        Object.hasOwn(LIMIT_MESSAGES, field)
      ) {
        this.limitRefused = field as LimitField;
        void this.#focusLimit();
      } else {
        this.limitError = codeMessage(codeOf(error));
        if (codeOf(error) === "settings.out_of_date") {
          this.#limitRevision = (error as { params: { revision: number } }).params.revision;
          await this.#loadSettings();
        }
      }
      return;
    } finally {
      if (generation === this.#limitGeneration) this.limitSaving = false;
    }
    if (generation !== this.#limitGeneration || !this.isConnected) return;
    const unchanged = this.#sameLimit(this.#limitValue(), submitted);
    this.settings = settings;
    if (unchanged) {
      this.limitDraft = undefined;
      this.#limitRevision = undefined;
    } else {
      this.#limitRevision = settings.revision;
    }
    this.#limitScope?.commit(submitted);
    this.#limitFeedback.reset();
    this.limitSaved = true;
    await this.#loadSettings();
  }

  #limitSection() {
    if (!this.settings && this.limitLoadError) return nothing;
    return html`<section class="limit" data-test="limit" aria-labelledby="limit-heading">
      <h2 id="limit-heading">${t("adjustments.limit.heading")}</h2>
      <p class="hint">${t("adjustments.limit.intro")}</p>
      ${this.settings ? this.#limitForm() : this.#limitRead.render("loading-limit", !this.loadError && this.#listRead.view !== "waiting")}
    </section>`;
  }

  #limitForm() {
    const own = this.#limitFeedback.validation(this.#limitCheck());
    const refused = this.#limitFeedback.remaining(
      this.limitRefused ? { [this.limitRefused]: t(LIMIT_MESSAGES[this.limitRefused]) } : {},
    );
    const errors: LimitErrors = { ...refused, ...own };
    const value = this.#limitValue();
    return html`<div class="limit-fields">
        <wt-price-input
          name="maxBillComp"
          class=${value.amount ? "" : "no-limit"}
          fixed-unit
          locale=${currentLocale()}
          label=${t("adjustments.limit.field")}
          placeholder=${t("adjustments.no_limit")}
          .value=${value.amount}
          .error=${errors.maxBillComp ?? ""}
          .disabled=${this.limitSaving}
          @focusout=${() => this.#limitFeedback.leaveNumber("maxBillComp")}
          @wt-change=${(event: CustomEvent<{ value: string }>) => {
            event.stopPropagation();
            this.#limitFeedback.editNumber("maxBillComp");
            this.#limitEdit({ amount: event.detail.value }, "maxBillComp");
          }}
          @keydown=${(event: KeyboardEvent) =>
            submitOnEnter(event, this.renderRoot.querySelector('[data-test="save-limit"]'))}
          ><wt-help-tooltip
            slot="help"
            mode="help-mode"
            data-test="maxBillComp-help"
            aria-label=${t("adjustments.limit.help_label")}
            >${t("adjustments.limit.hint")}</wt-help-tooltip
          ></wt-price-input
        >
        <wt-form-actions .error=${this.limitError ?? ""}
          ><wt-button
            variant=${saveActionState(this.#limitScope).variant}
            slot="start"
            data-test="save-limit"
            ?disabled=${
              saveActionState(this.#limitScope).unchanged ||
              this.limitSaving ||
              Object.keys(own).length > 0
            }
            @click=${() => void this.#saveLimit()}
            >${t("adjustments.limit.save")}</wt-button
          ></wt-form-actions
        >
      </div>
      ${
        this.limitSaved
          ? html`<p role="status" data-test="limit-saved">${t("adjustments.limit.saved")}</p>`
          : nothing
      }`;
  }

  #shown(kind: ReasonKind): AdjustmentReason[] {
    const found = new Set(
      searchBy(this.search, this.reasons!, (reason) => [
        reason.name,
        ...Object.values(reason.names),
      ]),
    );
    return this.reasons!.filter((reason) => reason.kind === kind && found.has(reason));
  }

  #fieldError(errors: FieldErrors, field: Field) {
    const message = errors[field];
    return message
      ? html`<p id=${`error-${field}`} class="field-error" data-field-error=${field}>${message}</p>`
      : nothing;
  }

  #compFields(errors: FieldErrors) {
    const draft = this.draft!;
    const editor = this.editor!;
    const text = (field: "maxPercent" | "maxAmount") => ({
      value: draft[field],
      error: errors[field] ?? "",
      change: (event: CustomEvent<{ value: string }>) => {
        event.stopPropagation();
        this.#reasonFeedback.editNumber(field);
        this.#edit({ [field]: event.detail.value }, editor);
      },
    });
    const percent = text("maxPercent");
    const money = text("maxAmount");
    return html`<fieldset
        class="offers"
        aria-describedby=${errors.actions ? "error-actions" : nothing}
      >
        <legend>
          ${t("adjustments.field.actions")}<span class="required" aria-hidden="true">*</span>
        </legend>
        <div class="offer-choices">
          ${OFFERS.map(
            (action) =>
              html`<label class="choice"
                ><input
                  type="checkbox"
                  name="actions"
                  value=${action}
                  .checked=${live(draft.actions.includes(action))}
                  aria-invalid=${errors.actions !== undefined}
                  ?disabled=${this.busy}
                  @change=${(event: Event) => {
                    if (this.editor !== editor || !this.isConnected) return;
                    const checked = (event.target as HTMLInputElement).checked;
                    const actions = this.draft!.actions.filter((each) => each !== action);
                    this.#edit({ actions: checked ? [...actions, action] : actions }, editor);
                  }}
                />${actionChoice(action)}</label
              >`,
          )}
        </div>
        ${
          errors.actions === EMPTY_REQUIRED
            ? html`<span hidden id="error-actions">${t("adjustments.error.actions")}</span>`
            : this.#fieldError(errors, "actions")
        }
      </fieldset>
      <wt-segmented-control
        name="approval"
        label=${t("adjustments.column.approval")}
        .options=${(["always", "limits"] as const).map((value) => ({
          value,
          label: t(`adjustments.approval.${value}`),
        }))}
        .value=${draft.approval}
        .hint=${t(`adjustments.approval.${draft.approval}_hint`)}
        .disabled=${this.busy}
        @wt-change=${(event: CustomEvent<{ value: Draft["approval"] }>) => {
          event.stopPropagation();
          this.#edit({ approval: event.detail.value }, editor);
        }}
      ></wt-segmented-control>
      ${
        draft.approval === "limits"
          ? html`<div class="reason-limits">
              <wt-price-input
                name="maxPercent"
                decimal-locale=${currentLocale()}
                unit="%"
                fixed-unit
                label=${t("adjustments.field.max_percent")}
                placeholder=${t("adjustments.no_limit")}
                .value=${percent.value}
                .error=${percent.error}
                .disabled=${this.busy}
                @focusout=${() => this.#reasonFeedback.leaveNumber("maxPercent")}
                @wt-change=${percent.change}
                ><wt-help-tooltip
                  slot="help"
                  mode="help-mode"
                  data-test="maxPercent-help"
                  aria-label=${t("adjustments.field.max_percent_help_label")}
                  >${t("adjustments.field.max_percent_hint")}</wt-help-tooltip
                ></wt-price-input
              >
              <wt-price-input
                name="maxAmount"
                fixed-unit
                locale=${currentLocale()}
                label=${t("adjustments.field.max_amount")}
                placeholder=${t("adjustments.no_limit")}
                .value=${money.value}
                .error=${money.error}
                .disabled=${this.busy}
                @focusout=${() => this.#reasonFeedback.leaveNumber("maxAmount")}
                @wt-change=${money.change}
                ><wt-help-tooltip
                  slot="help"
                  mode="help-mode"
                  data-test="maxAmount-help"
                  aria-label=${t("adjustments.field.max_amount_help_label")}
                  >${t("adjustments.field.max_amount_hint")}</wt-help-tooltip
                ></wt-price-input
              >
            </div>`
          : nothing
      }`;
  }

  #reasonForm(errors: FieldErrors) {
    const draft = this.draft!;
    const editor = this.editor!;
    const languages = this.#languages();
    const language = languages[0]!;
    const translationError = (code: string) =>
      nameTooLong(draft.names[code]) ? (errors.names ?? "") : "";
    const showNamesError =
      !!errors.names &&
      (nameTooLong(draft.names[language]) || !languages.slice(1).some(translationError));
    const isVoid = draft.kind === "void";
    return html`<wt-segmented-control
        name="kind"
        label=${t("adjustments.field.kind")}
        .options=${KINDS.map((kind) => ({ value: kind, label: kindName(kind) }))}
        .value=${draft.kind}
        error=${errors.kind ?? ""}
        .disabled=${this.busy}
        @wt-change=${(event: CustomEvent<{ value: string }>) => {
          event.stopPropagation();
          if (this.editor !== editor || !this.isConnected) return;
          const kind = event.detail.value as ReasonKind;
          const discount = kind === "comp";
          const actions = discount && !editor.reason ? [...OFFERS] : [];
          this.#edit(
            { ...COMP_FIELDS_CLEARED, kind, actions, approval: discount ? "always" : "limits" },
            editor,
          );
        }}
      ></wt-segmented-control>
      <wt-input
        name="name"
        required
        label=${t("adjustments.field.name")}
        .value=${draft.name}
        .error=${errors.name ?? ""}
        .disabled=${this.busy}
        @wt-change=${(event: CustomEvent<{ value: string }>) => {
          event.stopPropagation();
          this.#edit({ name: event.detail.value }, editor);
        }}
      ></wt-input>
      <fieldset class="names" aria-describedby=${showNamesError ? "error-names" : nothing}>
        <legend>${t("adjustments.field.names")}</legend>
        <wt-input
          name=${`names-${language}`}
          label=${`${t("adjustments.field.name")} · ${languageName(language)}`}
          .invalid=${showNamesError}
          .value=${draft.names[language] ?? ""}
          .disabled=${this.busy}
          @wt-change=${(event: CustomEvent<{ value: string }>) => {
            event.stopPropagation();
            if (this.editor !== editor || !this.isConnected) return;
            this.#edit({ names: { ...this.draft!.names, [language]: event.detail.value } }, editor);
          }}
        ></wt-input>
        ${this.#translations?.render(
          languages,
          draft.name,
          draft.names,
          this.busy,
          (names) =>
            this.#edit(
              { names, reviewed: !!this.#translations?.review(names).reviewedNames },
              editor,
            ),
          translationError,
        )}
        ${showNamesError ? this.#fieldError(errors, "names") : nothing}
      </fieldset>
      ${isVoid ? nothing : this.#compFields(errors)}
      <div>
        <wt-switch
          name="noteRequired"
          label=${t("adjustments.field.note_required")}
          description=${isVoid ? t("adjustments.field.note_required_void_hint") : ""}
          aria-invalid=${errors.noteRequired ? "true" : nothing}
          .checked=${draft.noteRequired}
          .disabled=${this.busy}
          @wt-change=${(event: CustomEvent<{ checked: boolean }>) => {
            event.stopPropagation();
            this.#edit({ noteRequired: event.detail.checked }, editor);
          }}
        ></wt-switch>
        ${this.#fieldError(errors, "noteRequired")}
      </div>
      ${
        isVoid
          ? html`<p class="hint" data-test="void-rule">${t("adjustments.void_rule")}</p>`
          : nothing
      }`;
  }

  #modal() {
    const editor = this.editor;
    if (editor === undefined) return nothing;
    const kind = this.draft!.kind;
    const heading = t(`adjustments.${editor.reason ? "edit" : "add"}.${kind}`);
    const checked = this.#reasonFeedback.validation(this.#check());
    const errors = { ...this.#reasonFeedback.remaining(this.refusedFields), ...checked };
    const invalid = Object.keys(checked).length > 0;
    return keyed(
      editor,
      html`<wt-modal
        size="standard"
        open
        heading=${heading}
        .beforeClose=${this.#leave ? this.#closeGuard : undefined}
        @wt-close=${(event: Event) => {
          event.stopPropagation();
          if (event.target === event.currentTarget && this.editor === editor) this.#dismiss();
        }}
        .dismissible=${!this.busy}
        @keydown=${(event: KeyboardEvent) => {
          if (this.editor === editor && this.isConnected)
            submitOnEnter(event, this.renderRoot.querySelector('[data-test="save-editor"]'));
        }}
      >
        <div class="form">${this.#reasonForm(errors)}</div>
        <wt-form-actions slot="footer" .error=${this.editorError ?? ""}
          ><wt-button
            slot="cancel"
            variant="secondary"
            data-test="cancel-editor"
            ?disabled=${this.busy}
            @click=${() => this.#cancel(editor)}
            >${t("adjustments.cancel")}</wt-button
          ><wt-button
            variant=${saveActionState(this.#reasonScope).variant}
            data-test="save-editor"
            ?disabled=${saveActionState(this.#reasonScope).unchanged || this.busy || invalid}
            @click=${() => this.#save(editor)}
            >${t("adjustments.save")}</wt-button
          ></wt-form-actions
        >
      </wt-modal>`,
    );
  }

  #addButton(kind: ReasonKind): HTMLElement | null {
    return this.renderRoot.querySelector<HTMLElement>(`[data-test="add-${kind}"]`);
  }

  #renderAdd(kind: ReasonKind) {
    return html`<wt-button
      variant="secondary"
      data-test=${`add-${kind}`}
      aria-label=${t(`adjustments.add.${kind}`)}
      ?disabled=${this.busy}
      @click=${(event: Event) => this.#open({ kind }, event.currentTarget as HTMLElement)}
      ><span class="add-full">${t(`adjustments.add.${kind}`)}</span>
      <span class="add-short">${t("adjustments.add_short")}</span></wt-button
    >`;
  }

  #renderSearch() {
    return html`<wt-input
      data-test="search"
      name="search"
      type="search"
      variant="outlined"
      clear-label=${t("adjustments.clear_search")}
      label=${t("adjustments.search")}
      placeholder=${t("adjustments.search")}
      .value=${this.search}
      @wt-change=${(event: CustomEvent<{ value: string }>) => {
        this.#listRefusal.clear();
        this.search = event.detail.value;
      }}
    ></wt-input>`;
  }

  #positionRefusal(lists: HTMLElement): void {
    const list = lists.querySelector(`[data-kind="${this.actionError?.kind}"]`);
    const heading = list?.querySelector("thead") ?? list?.querySelector("header");
    if (!heading) return;
    const offset = heading.getBoundingClientRect().bottom - lists.getBoundingClientRect().top;
    lists.style.setProperty("--wt-floating-refusal-offset", `${Math.ceil(offset)}px`);
  }

  override updated(): void {
    const lists = this.renderRoot.querySelector<HTMLElement>(".reason-lists");
    if (!lists || !this.actionError) {
      this.#refusalResize.disconnect();
      return;
    }
    this.#positionRefusal(lists);
    this.#refusalResize.observe(lists);
  }

  readonly #listRead = new FirstListRead(this, () => !this.reasons && !this.loadError, {
    locale: currentLocale,
  });
  readonly #limitRead = new FirstListRead(this, () => !this.settings && !this.limitLoadError, {
    locale: currentLocale,
  });

  override render() {
    const failure = panelReadFailure(this.loadError, this.limitLoadError);
    return html`<h1>${t("adjustments.title")}</h1>
      ${failure ? firstReadNotice(failure.unreachable ? "unreachable" : { failed: failure.message }, readStateCopy(currentLocale()), () => Promise.all([this.loadError && this.#load(true), this.limitLoadError && this.#loadSettings(true)]), true) : nothing}
      ${!this.reasons && this.loadError ? nothing : html`<div class="toolbar">${this.#renderSearch()}</div>`}
      ${
        this.reasons
          ? html`<div class="reason-lists">
              ${this.#listRefusal.render(this.actionError?.message ?? null, t("adjustments.close_notice"))}
              ${KINDS.map((kind) =>
                reasonTable({
                  kind,
                  rows: this.#shown(kind),
                  searching: this.#searching,
                  reorder: this.#reorder[kind],
                  add: this.#renderAdd(kind),
                  remove: (reason, opener) => this.#openDelete(reason, opener),
                  open: (reason, opener) => void this.#openSaved(reason, opener),
                  busy: this.busy,
                }),
              )}
            </div>`
          : this.loadError
            ? nothing
            : this.#listRead.render("loading", !this.limitLoadError)
      }
      ${this.#limitSection()} ${this.#modal()} ${this.#deleteDialog()}`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-adjustment-reasons-screen": AdjustmentReasonsScreen;
  }
}
