import { refusalText, refusedLanguage } from "./menu-patch-refusals.js";
import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import { dashboardReadNotice, dashboardReadNoticeStyles } from "./dashboard-read-notice.js";
import { FirstListRead } from "./first-list-read.js";
import { LitElement, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { live } from "lit/directives/live.js";
import {
  ContentLanguageController,
  currentContentLanguages,
  draftScopeFor,
  FormFeedback,
  saveActionState,
  setContentLanguages,
  subscribeContentLanguages,
  UrlStateController,
  type DraftScope,
  type LeaveCoordinator,
  type LeaveReason,
  type WtButton,
} from "@waitron/ui";
import {
  MONEY_SCALE,
  decimal,
  formatMoney,
  textSearch,
  toScale,
  type AppError,
} from "@waitron/shared";
import { fixedLanguages, parseMenuPatch, patchFieldValue } from "@waitron/menu/src/menu-patch.js";
import type { MenuDocument } from "@waitron/shared";
import { PATCH_FIELDS } from "@waitron/menu/src/menu-patch-types.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-modal.js";
import { DashboardQueries } from "../api/query-controller.js";
import type {
  DashboardApi,
  MenuPatchChange,
  MenuPatchResult,
  MenuPatchTarget,
  MenuPublicationsAnswer,
  PatchDraftAnswer,
} from "../api/client.js";
import { codeMessage } from "../i18n/codes.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { dashboardPath } from "../navigation.js";
import { MenuPatchItemAddress } from "../screens/menu-window-address.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import {
  languageText,
  optionalTextFields,
  priceField,
  textField,
  type FieldContext,
} from "./form-fields.js";
import "./image-upload.js";
import type { ImageUploader } from "./image-upload.js";
import {
  MenuPatchDraft,
  patchTree,
  scheduledCorrections,
  targetKey,
  type ScheduledChoices,
  type ScheduledCorrection,
} from "./menu-patch-draft.js";
import {
  anyDeclarations,
  changeLines,
  itemNames,
  onlyDeclarations,
  placeRefusal,
  refusalWords,
  renderScheduled,
  reviewNotes,
  type Refusal,
} from "./menu-patch-review.js";
import { conjunctionList } from "../i18n/list.js";
import { localTimeWords } from "./menu-publications.js";
import { menuPatchDialogStyles } from "./menu-patch-dialog-styles.js";
import { matching, findNode, renderPatchTree, renderVariants } from "./menu-patch-tree.js";

const TRANSLATED = new Set(["customerName", "names", "description"]);

/** The input name each patch field is drawn under; a translated one adds `-<language>`. */
const INPUT_NAMES: Record<string, string> = {
  name: "name",
  internalName: "internal-name",
  customerName: "customer-name",
  names: "names",
  kitchenName: "kitchen-name",
  description: "description",
  price: "price",
};

interface Typed {
  target: MenuPatchTarget;
  value: unknown;
  /** The form's own check's sentence, or a refused send's when `refused`; "" when neither. */
  error: string;
  language: string | null;
  /** Whether `error` is a refused send's: its change stays staged, and it never holds back
   * Review. */
  refused: boolean;
}

/** One edited field, as the draft scope compares them. */
interface Edit {
  key: string;
  value: unknown;
}

const changeKey = (change: MenuPatchChange) => `${targetKey(change.target)}/${change.field}`;

/** The target key of a `changeKey`; field names hold no "/". */
const targetOf = (key: string) => key.slice(0, key.lastIndexOf("/"));

/** @fires wt-menu-patched - `detail` is the `MenuPatchResult`, after a patch is put live. */
@customElement("dashboard-menu-patch-dialog")
export class MenuPatchDialog extends LitElement {
  static override styles = [
    menuPatchDialogStyles,
    dashboardReadNoticeStyles,
    emptyReadMessageStyles,
  ];

  @property({ attribute: false }) api!: DashboardApi;
  @property() menuId = "";
  @property() menuName = "";
  @property({ type: Boolean }) open = false;
  @state() private wideEdit = false;
  #layout: Element | null = null;
  #resizeFrame = 0;
  #addressedRowPending = false;
  readonly #resize = new ResizeObserver(([entry]) => {
    cancelAnimationFrame(this.#resizeFrame);
    this.#resizeFrame = requestAnimationFrame(() => {
      this.wideEdit = entry!.contentRect.width >= 768;
      void this.#showAddressedRow();
    });
  });

  @state() private live: PatchDraftAnswer | null = null;
  @state() private notPublished = false;
  @state() private readError: { error: unknown } | null = null;
  readonly #firstRead = new FirstListRead(
    this,
    () => this.open && this.live === null && !this.notPublished && this.readError === null,
  );
  @state() private search = "";
  @state() private picked: string | null = null;
  /** The address named an item the live menu does not hold. */
  @state() private itemGone = false;
  readonly #itemAddress = new MenuPatchItemAddress(
    new UrlStateController(this, () => {}, dashboardPath),
  );
  @state() private step: "edit" | "review" = "edit";
  @state() private busy = false;
  /** A refusal that names no field the form shows. */
  @state() private refusal: Refusal | null = null;
  /** Why the last Reload failed, shown beside the refusal that offered it. */
  @state() private reloadFailure: { error: unknown } | null = null;
  @state() private dropped = 0;
  /** The `changeKey`s of the edited fields, staged or failing their own check, that have let go of
   * text typed in a language removed since the dialog opened. */
  @state() private trimmed = new Set<string>();
  /** The `changeKey`s of the edited fields, staged or failing their own check, whose text typed in
   * a name language gave way to the text a newer version's folders fix it to. */
  @state() private refixed = new Set<string>();
  @state() private queued: MenuPublicationsAnswer["editions"] = [];
  @state() private choices: ScheduledChoices = new Map();
  /** The newest live version delivered while the draft held work; the draft stays on `live` until
   * Reload, or until a later delivery finds nothing staged and no field failing its check. */
  @state() private newer: PatchDraftAnswer | null = null;

  #draft: MenuPatchDraft | null = null;
  readonly #feedback = new FormFeedback(this);
  /** What each field shows, keyed `<target key>/<field>`, once the person has edited it, with its
   * error and, for a translated field, the language the error belongs under. A refresh never
   * replaces text the person typed; in a translated field, a language they left alone shows the
   * stored text of the version shown, judged by the base the draft keeps for the field. A value failing its own
   * check is not staged, and the draft keeps its base all the same (`MenuPatchDraft.hold`). */
  #typed = new Map<string, Typed>();
  #watching: string | null = null;
  /** A live version or language change that arrived while a patch was being sent. Applying it then
   * could drop a change the answer's refusal still has to place, so it waits for the answer. */
  #held: { answer?: PatchDraftAnswer | null; languages: boolean; reload?: boolean } | null = null;
  /** The `changeKey` of the change a bottom "no longer fits" refusal names. */
  #refusedKey: string | null = null;
  #scope: DraftScope<Edit[]> | undefined;
  #leave: LeaveCoordinator | undefined;
  readonly #beforeClose = async (reason: LeaveReason): Promise<boolean> =>
    (await this.#leave!.request({ scopes: [this], reason, proceed() {} })) === "proceeded";
  /** Replaced whenever the dialog opens or closes, so an answer to an earlier opening is ignored. */
  #session = {};
  #imageApi: { api: DashboardApi; uploader: ImageUploader } | null = null;

  readonly #queries = new DashboardQueries(
    this,
    () => this.api,
    (error) => {
      this.readError = { error };
    },
    () => {
      this.readError = null;
    },
  );

  constructor() {
    super();
    new LocaleChangeController(this);
    new ContentLanguageController(this);
    // The venue's content languages decide what a patch may hold, so the draft follows them.
    let unsubscribe: (() => void) | undefined;
    this.addController({
      hostConnected: () => {
        unsubscribe = subscribeContentLanguages(() => {
          if (this.live === null) return;
          if (this.busy) this.#held = { ...this.#held, languages: true };
          else this.#revalidate();
        });
      },
      hostDisconnected: () => unsubscribe!(),
    });
  }

  /** Whether a patch is out, when the window must stay for the answer. */
  get sending(): boolean {
    return this.busy;
  }

  get changes(): MenuPatchChange[] {
    return this.#draft?.changes() ?? [];
  }

  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("open") || changed.has("menuId")) this.#follow();
    this.#takeScope();
  }

  override updated(): void {
    this.#leaveDisabledPutLive();
    if (this.live !== null) this.#itemAddress.follow(this.menuId, this.picked);
    const layout = this.renderRoot.querySelector(".layout");
    if (layout === this.#layout) return;
    this.#resize.disconnect();
    cancelAnimationFrame(this.#resizeFrame);
    this.#layout = layout;
    if (layout !== null) this.#resize.observe(layout);
  }

  /** Taken only while on the page: disposing the scope redraws the dialog, and a scope taken while
   * detached is not the page's to ask about. */
  #takeScope(): void {
    if (this.#scope !== undefined || this.#watching === null || !this.isConnected) return;
    const { coordinator, scope } = draftScopeFor<Edit[]>(this, {
      id: this,
      current: () => this.#current(),
      snapshot: (value) => structuredClone(value),
      equal: (a, b) => JSON.stringify(a) === JSON.stringify(b),
      restore: () => this.#discard(),
    });
    // The baseline is always no changes, also for edits made before the dialog was put back.
    scope.commit([]);
    this.#scope = scope;
    this.#leave = coordinator;
  }

  #follow(): void {
    const wanted = this.open && this.menuId !== "" ? this.menuId : null;
    if (wanted === this.#watching) return;
    this.#queries.release("getLiveMenu");
    this.#queries.release("getMenuPublications");
    this.#watching = wanted;
    this.#session = {};
    this.live = null;
    this.notPublished = false;
    this.readError = null;
    this.search = "";
    this.picked = null;
    this.itemGone = false;
    this.step = "edit";
    this.busy = false;
    this.refusal = null;
    this.reloadFailure = null;
    this.dropped = 0;
    this.trimmed = new Set();
    this.refixed = new Set();
    this.queued = [];
    this.choices = new Map();
    this.newer = null;
    this.#held = null;
    this.#refusedKey = null;
    this.#draft = null;
    this.#feedback.reset();
    this.#typed = new Map();
    this.#releaseScope();
    if (wanted !== null) void this.#load(wanted);
  }

  #releaseScope(): void {
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#leave = undefined;
  }

  /** Each edited field — staged, or holding text its own check refuses — in a fixed order, so two
   * drafts holding the same edits compare equal. */
  #current(): Edit[] {
    const staged = this.changes.map((change) => ({ key: changeKey(change), value: change.value }));
    const failing = this.#failing().map(([key, typed]) => ({ key, value: typed.value }));
    return [...staged, ...failing].sort((a, b) => a.key.localeCompare(b.key));
  }

  /** The baseline is always no changes: the scope starts on an empty draft and the dialog closes
   * once it commits. */
  #discard(): void {
    this.#draft = new MenuPatchDraft(this.live!.document, currentContentLanguages());
    this.#feedback.reset();
    this.#typed = new Map();
    this.choices = new Map();
    this.step = "edit";
    this.requestUpdate();
  }

  async #load(menuId: string): Promise<void> {
    this.readError = null;
    // Each query's error callback records its own failure.
    await Promise.all([
      this.#queries
        .watch("getLiveMenu", [menuId], (answer) => this.#applyLive(answer))
        .catch(() => undefined),
      this.#queries
        .watch("getMenuPublications", [menuId], (answer) => {
          this.queued = answer.editions.filter((edition) => edition.state === "queued");
        })
        .catch(() => undefined),
    ]);
  }

  /** Takes a live read from the subscription or, with `reload`, from Reload, which moves the draft
   * even when it holds work. A later live version has a higher number (`nextNumber`,
   * `refuseOvertaken` and `requeueAfter`, `packages/menu/src/menu-publication.ts`), so an
   * answer numbered below the newest one known is a late read and is ignored. One of the version
   * shown may hold other declarations or scheduled versions: it is followed, except that
   * without `reload` a review of declarations refuses one of another revision. */
  #applyLive(answer: PatchDraftAnswer | null, reload = false): void {
    if (this.busy) {
      const held = this.#held;
      const late = answer !== null && held?.answer != null && answer.number < held.answer.number;
      this.#held = {
        languages: false,
        ...held,
        ...(late ? {} : { answer }),
        reload: held?.reload === true || reload,
      };
      return;
    }
    if (answer === null) {
      this.notPublished = true;
      return;
    }
    this.notPublished = false;
    if (this.#draft === null) {
      this.#draft = new MenuPatchDraft(answer.document, currentContentLanguages());
      this.live = answer;
      this.#pickAddressed(answer.document);
      return;
    }
    const offered =
      this.refusal?.code === "menu_patch.base_changed"
        ? (this.refusal.params.liveNumber as number)
        : 0;
    if (answer.number > Math.max(this.newer?.number ?? 0, this.live!.number, offered))
      this.reloadFailure = null;
    const newest = this.newer !== null && this.newer.number > answer.number ? this.newer : answer;
    if (newest.number > this.live!.number) {
      if (!reload && (this.changes.length > 0 || this.#hasErrors())) {
        this.newer = newest;
        return;
      }
      // A failed Reload offered the version a refused send named, and the refusal still stands
      // while the draft is short of it.
      if (newest.number >= offered) {
        this.reloadFailure = null;
        if (this.refusal?.code === "menu_patch.base_changed") this.refusal = null;
      }
      if (this.refusal?.code === "menu_patch.declarations_changed") this.refusal = null;
      this.newer = null;
      this.live = newest;
    } else {
      if (answer.number === this.live!.number) this.#sameVersion(answer, reload);
      if (!reload) return;
    }
    // Reload checks the draft again even on the version shown: the venue's languages may differ.
    this.#revalidate(reload);
  }

  /** Takes an answer of the version shown, or says it differs from what is under review. A refusal
   * saying so stays while the answer is of the revision it refused. */
  #sameVersion(answer: PatchDraftAnswer, reload: boolean): void {
    if (answer.revision !== this.live!.revision) {
      if (!reload && this.step === "review" && anyDeclarations(this.changes)) {
        if (this.refusal?.code !== "menu_patch.base_changed")
          this.refusal = { code: "menu_patch.declarations_changed", params: {} };
        return;
      }
      if (this.refusal?.code === "menu_patch.declarations_changed") this.refusal = null;
    }
    this.live = answer;
  }

  #revalidate(clearIfEmpty = false): void {
    const { document } = this.live!;
    const { dropped, trimmed, fixed } = this.#draft!.rebase(document, currentContentLanguages());
    if (trimmed.length > 0) this.trimmed = new Set([...this.trimmed, ...trimmed]);
    if (fixed.length > 0) this.refixed = new Set([...this.refixed, ...fixed]);
    this.#typeSettled();
    this.#followHeld();
    const losses = dropped + this.#forgetSettled(document);
    if (losses > 0 || clearIfEmpty) this.dropped = losses;
    this.#retireRefusal();
    this.#scope?.changed();
    this.requestUpdate();
    // A review left with nothing to put live goes back to the form, where the bottom message says
    // what the languages took.
    if (this.step === "review" && this.changes.length === 0)
      void this.#toStep(
        "edit",
        this.#reviewBlocked() ? '[data-test="close"]' : '[data-test="review"]',
      );
  }

  /** After a rebase a staged translated change can hold text the person did not type (stored text
   * in a language they left alone, or a fixed name), so its field takes the change's text and shows
   * what a send carries. */
  #typeSettled(): void {
    const languages = currentContentLanguages();
    for (const change of this.#draft!.changes()) {
      const typed = this.#typed.get(changeKey(change));
      if (!TRANSLATED.has(change.field) || typed === undefined) continue;
      const value = change.value as Record<string, string>;
      typed.value = Object.fromEntries(
        languages.languages.map((language) => [language, value[language] ?? ""]),
      );
    }
  }

  /** A translated field failing its own check follows the version shown as a staged change does. */
  #followHeld(): void {
    for (const [key, typed] of this.#failing()) {
      const field = key.slice(key.lastIndexOf("/") + 1);
      if (!TRANSLATED.has(field)) continue;
      const { value, lost, fixed } = this.#draft!.follow(
        typed.target,
        field,
        typed.value as Record<string, string>,
      );
      typed.value = value;
      if (lost) this.trimmed = new Set([...this.trimmed, key]);
      if (fixed) this.refixed = new Set([...this.refixed, key]);
    }
  }

  /** A "no longer fits" refusal goes once the change it names is no longer staged. */
  #retireRefusal(): void {
    if (
      this.refusal?.code === "menu_patch.invalid" &&
      !this.#draft!.changes().some((change) => changeKey(change) === this.#refusedKey)
    )
      this.refusal = null;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    // The query controller released the watch when the dialog left the page; the draft stays.
    if (this.#watching !== null) void this.#load(this.#watching);
    // Lit runs no update on reconnect, and the scope is taken in one.
    this.requestUpdate();
  }

  override disconnectedCallback(): void {
    this.#resize.disconnect();
    cancelAnimationFrame(this.#resizeFrame);
    this.#layout = null;
    this.#releaseScope();
    super.disconnectedCallback();
  }

  /** An unstaged field keeps its typed spelling while it still means the live value.
   * A failing field whose failing language is removed, or now set by every folder, is checked again
   * in the text `#followHeld` has left it, which counted what that took. A failing field the form
   * can no longer draw is forgotten too, or nothing could clear it; returns how many of those there
   * were. A refusal the form can no longer draw goes, and its change stays staged. */
  #forgetSettled(document: MenuDocument): number {
    const items = itemNames(document);
    const languages = currentContentLanguages();
    let lost = 0;
    const forget = (key: string, typed: Typed, field: string) => {
      this.#typed.delete(key);
      this.#draft!.clear(typed.target, field);
    };
    for (const [key, held] of this.#typed) {
      const field = key.slice(key.lastIndexOf("/") + 1);
      const shown =
        items.has(targetOf(key)) &&
        patchFieldValue(document, held.target, field, languages) !== undefined;
      const inLanguage = (typed: Typed) =>
        typed.language === null || languages.languages.includes(typed.language);
      const editable = (typed: Typed) =>
        typed.language === null ||
        (languages.languages.includes(typed.language) &&
          !fixedLanguages(document, typed.target, field, languages).includes(typed.language));
      if (shown && !held.refused && held.error !== "" && !editable(held))
        this.#check(held.target, field, held.value);
      const typed = this.#typed.get(key)!;
      const drawn = shown && inLanguage(typed);
      const staged = this.#draft!.changes().some((change) => changeKey(change) === key);
      if (typed.refused) {
        // A refused change is staged, so the rebase does any counting.
        if (!staged) forget(key, typed, field);
        else if (!shown || !editable(typed))
          Object.assign(typed, { error: "", language: null, refused: false });
        continue;
      }
      if (typed.error !== "" && !drawn) lost += 1;
      if (
        !staged &&
        (!drawn ||
          (typed.error === "" &&
            !this.#draft!.isLive({ target: typed.target, field, value: typed.value })))
      )
        forget(key, typed, field);
    }
    return lost;
  }

  #shownError(key: string, typed: Typed | undefined): string {
    return typed !== undefined && (typed.refused || this.#feedback.checksNumber(key))
      ? typed.error
      : "";
  }

  #keysToCorrect(): string[] {
    const keys = [...this.#typed]
      .filter(([key, typed]) => this.#shownError(key, typed) !== "")
      .map(([key]) => targetOf(key));
    return [...new Set(keys)];
  }

  #itemsToCorrect(): string[] {
    const items = itemNames(this.live!.document);
    return this.#keysToCorrect().map((key) => items.get(key)!);
  }

  #close(): void {
    this.open = false;
  }

  #failing(): [string, Typed][] {
    return [...this.#typed].filter(([, typed]) => typed.error !== "" && !typed.refused);
  }

  #hasErrors(): boolean {
    return this.#failing().length > 0;
  }

  #reviewBlocked(): boolean {
    return (
      saveActionState(this.#scope).unchanged ||
      this.#failing().some(([key]) => this.#feedback.checksNumber(key))
    );
  }

  async #review(): Promise<void> {
    if (this.#reviewBlocked()) return;
    this.#feedback.attempted = true;
    this.requestUpdate();
    if (!this.#hasErrors()) return this.#toStep("review", "h3");
    const failing = this.#failing();
    if (!failing.some(([key]) => targetOf(key) === this.picked))
      this.picked = targetOf(failing[0]![0]);
    await this.updateComplete;
    await this.#feedback.focus(this.renderRoot.querySelector('[data-test="form"]')!);
  }

  /** The button pressed to change step is gone afterwards; without a new focus inside the dialog,
   * Escape and Tab start from the page behind it. */
  async #toStep(step: "edit" | "review", focus: string): Promise<void> {
    this.step = step;
    await this.updateComplete;
    this.renderRoot.querySelector<HTMLElement>(focus)?.focus();
  }

  /** Disabled, Put live now would drop the focus it holds to the page behind the dialog. */
  #leaveDisabledPutLive(): void {
    const focused = (this.renderRoot as ShadowRoot).activeElement;
    if (!this.#reviewOutdated() || focused?.getAttribute("data-test") !== "put-live") return;
    const reload = this.renderRoot.querySelector<WtButton>('[data-test="reload"]')!;
    void reload.updateComplete.then(() => reload.focus());
  }

  /** Whether what was reviewed is out of date, so only Reload leads on. */
  #reviewOutdated(): boolean {
    return this.refusal?.code === "menu_patch.declarations_changed";
  }

  async #putLive(): Promise<void> {
    if (this.busy || this.#reviewOutdated() || saveActionState(this.#scope).unchanged) return;
    const session = this.#session;
    const sent = this.changes;
    const submitted = this.#current();
    const queued = this.#scheduled().flatMap(({ versionId, ticked }) =>
      ticked ? [versionId] : [],
    );
    const { versionId: baseVersionId, revision: reviewed } = this.live!;
    this.busy = true;
    this.refusal = null;
    this.reloadFailure = null;
    for (const typed of this.#typed.values())
      if (typed.refused) Object.assign(typed, { error: "", language: null, refused: false });
    const outcome = await this.api
      .patchLiveMenu(this.menuId, {
        baseVersionId,
        changes: sent,
        ...(queued.length === 0 ? {} : { queued }),
        ...(anyDeclarations(sent) ? { reviewed } : {}),
      })
      .then(
        (result) => ({ result }),
        (error: unknown) => ({ error }),
      );
    if (session !== this.#session) return;
    this.busy = false;
    if ("error" in outcome) {
      const onField = await this.#refused(outcome.error, sent);
      const held = this.#held;
      this.#held = null;
      if (held?.reload && held.answer !== undefined) await this.#reloaded(held.answer, !onField);
      else {
        if (held?.languages) this.#revalidate();
        if (held?.answer !== undefined) this.#applyLive(held.answer);
      }
      return;
    }
    this.#scope?.commit(submitted);
    this.dispatchEvent(
      new CustomEvent("wt-menu-patched", { detail: outcome.result, bubbles: true, composed: true }),
    );
    this.renderRoot.querySelector("wt-modal")!.closeAfter("saved");
    this.#close();
  }

  /** Returns whether the refusal went under a field, which then has focus while the form is drawn.
   * A failed read draws no form; the refusal stays under its field for when the read succeeds. */
  async #refused(error: unknown, sent: readonly MenuPatchChange[]): Promise<boolean> {
    const placed = placeRefusal(error, sent);
    if ("change" in placed && TRANSLATED.has(placed.change.field)) {
      const { target, field, value } = placed.change;
      if (
        (error as AppError<"menu_patch.invalid">).params.reason === "content.translation_invalid" &&
        refusedLanguage(target, field, value as Record<string, string>) === undefined
      ) {
        this.refusal = {
          code: "menu_patch.invalid",
          params: (error as AppError<"menu_patch.invalid">).params,
        };
        this.#refusedKey = changeKey(placed.change);
        return false;
      }
    }
    if ("refusal" in placed) {
      this.refusal = placed.refusal;
      const named = sent[placed.refusal.params.change as number];
      this.#refusedKey =
        placed.refusal.code === "menu_patch.invalid" && named !== undefined
          ? changeKey(named)
          : null;
      return false;
    }
    const { change, message } = placed;
    // Every staged change was typed into its field.
    Object.assign(this.#typed.get(changeKey(change))!, {
      error: message,
      language: TRANSLATED.has(change.field)
        ? (refusedLanguage(change.target, change.field, change.value as Record<string, string>) ??
          Object.keys(change.value as Record<string, string>)[0]!)
        : null,
      refused: true,
    });
    this.picked = targetKey(change.target);
    this.step = "edit";
    await this.updateComplete;
    const form = this.renderRoot.querySelector('[data-test="form"]');
    if (form !== null) await this.#feedback.focus(form);
    return true;
  }

  /** Moves the draft onto the newest live version known: the one read now, or a newer one the
   * subscription delivered while the read was out. */
  async #reload(): Promise<void> {
    const session = this.#session;
    const read = await Promise.all([
      this.api.getLiveMenu(this.menuId),
      this.api.getContentLanguages(),
    ]).then(
      ([answer, languages]) => ({ answer, languages }),
      (error: unknown) => ({ error }),
    );
    if (session !== this.#session) return;
    if ("error" in read) {
      this.reloadFailure = read;
      await this.updateComplete;
      this.shadowRoot
        ?.querySelector("[data-first-read-failed]")
        ?.scrollIntoView({ block: "nearest" });
      return;
    }
    setContentLanguages(read.languages);
    // A read answered during a send waits for the send's answer, still as a Reload.
    if (this.busy) this.#applyLive(read.answer, true);
    else {
      this.refusal = null;
      await this.#reloaded(read.answer);
    }
  }

  /** The Reload button is usually gone afterwards, so with `focus` focus moves to Review, or to
   * Close while Review is unavailable. Without it, focus stays on the refused field unless the
   * version moved onto removed that field. */
  async #reloaded(answer: PatchDraftAnswer | null, focus = true): Promise<void> {
    this.reloadFailure = null;
    this.#applyLive(answer, true);
    if (!focus) {
      await this.updateComplete;
      if ((this.renderRoot as ShadowRoot).activeElement !== null) return;
    }
    await this.#toStep(
      "edit",
      this.#reviewBlocked() ? '[data-test="close"]' : '[data-test="review"]',
    );
  }

  /** A variant's price as putting the draft live would leave it. */
  #variantValues(target: MenuPatchTarget): string {
    return formatMoney(this.#putValue(target, "price") as string, currentLocale());
  }

  /** The field's value as putting the draft live would leave it: its staged change's, else the
   * live one. */
  #putValue(target: MenuPatchTarget, field: string): unknown {
    const key = `${targetKey(target)}/${field}`;
    const staged = this.changes.find((change) => changeKey(change) === key);
    return staged === undefined ? this.#liveValue(target, field) : staged.value;
  }

  #liveValue(target: MenuPatchTarget, field: string): unknown {
    return patchFieldValue(this.live!.document, target, field, currentContentLanguages());
  }

  /** What the field shows: the person's own text, which every staged value has, else the live one;
   * a name language every folder fixes always shows the live text, which no patch changes. */
  #shown(target: MenuPatchTarget, field: string): unknown {
    const typed = this.#typed.get(`${targetKey(target)}/${field}`);
    if (typed === undefined) return this.#liveValue(target, field);
    const languages = currentContentLanguages();
    const fixed = fixedLanguages(this.live!.document, target, field, languages);
    if (fixed.length === 0) return typed.value;
    const live = (this.#liveValue(target, field) ?? {}) as Record<string, string>;
    return {
      ...(typed.value as Record<string, string>),
      ...Object.fromEntries(fixed.map((language) => [language, live[language] ?? ""])),
    };
  }

  #change(target: MenuPatchTarget, field: string, raw: unknown): void {
    this.#check(target, field, raw);
    this.#changed();
  }

  #changed(): void {
    this.#retireRefusal();
    this.#scope!.changed();
    this.requestUpdate();
  }

  /** Stages `raw`, the field's text as the form holds it, or holds it with its own check's
   * sentence. */
  #check(target: MenuPatchTarget, field: string, raw: unknown): void {
    const draft = this.#draft!;
    const value = TRANSLATED.has(field)
      ? Object.fromEntries(
          currentContentLanguages().languages.map((language) => [
            language,
            languageText(raw as Record<string, string>, language),
          ]),
        )
      : raw;
    const key = `${targetKey(target)}/${field}`;
    try {
      const [checked] = parseMenuPatch([{ target, field, value }]);
      draft.set({
        target,
        field,
        value:
          field === "price"
            ? toScale(decimal(checked!.value as string), MONEY_SCALE)
            : checked!.value,
      });
      this.#typed.set(key, { target, value: raw, error: "", language: null, refused: false });
    } catch (error) {
      draft.hold(target, field);
      this.#typed.set(key, {
        target,
        value: raw,
        error: refusalText(field, error),
        language: TRANSLATED.has(field)
          ? (refusedLanguage(target, field, value as Record<string, string>) ??
            Object.keys(value as Record<string, string>)[0]!)
          : null,
        refused: false,
      });
    }
  }

  #pickAddressed(document: MenuDocument): void {
    const key = this.#itemAddress.read(this.menuId);
    if (key === null) return;
    const target = findNode(patchTree(document, ""), key)?.target;
    this.#addressedRowPending = target !== undefined;
    if (target) void this.#pick(target);
    else this.itemGone = true;
  }

  /** Called once the layout is measured: only the wide one makes the list its own scrolling box. */
  async #showAddressedRow(): Promise<void> {
    if (!this.#addressedRowPending) return;
    this.#addressedRowPending = false;
    await this.updateComplete;
    this.renderRoot.querySelector(".wide nav [aria-current]")?.scrollIntoView({ block: "nearest" });
  }

  /** Where the form is stacked under the tree, it is scrolled to. Focus stays on a pressed tree
   * item; a pressed variant link goes with its dish's form, so focus moves to the new form's
   * heading. */
  async #pick(target: MenuPatchTarget): Promise<void> {
    const pressed = (this.renderRoot as ShadowRoot).activeElement;
    this.picked = targetKey(target);
    this.itemGone = false;
    await this.updateComplete;
    const form = this.renderRoot.querySelector('[data-test="form"]');
    if (form === null) return;
    if (this.wideEdit) form.scrollTop = 0;
    else form.scrollIntoView({ block: "nearest" });
    if (pressed !== null && !pressed.isConnected)
      form.querySelector("h3")!.focus({ preventScroll: this.wideEdit });
  }

  get #uploader(): ImageUploader {
    if (this.#imageApi?.api !== this.api)
      this.#imageApi = {
        api: this.api,
        uploader: { imageLibraryRequest: this.api.imageLibraryRequest },
      };
    return this.#imageApi.uploader;
  }

  override render() {
    const heading =
      this.live === null
        ? ""
        : fill("menu_patch.heading", { number: String(this.live.number), menu: this.menuName });
    return html`<wt-modal
      size="wide"
      ?wide-edit=${this.wideEdit && this.step === "edit" && this.#showsDraft()}
      .open=${this.open}
      heading=${heading}
      aria-label=${this.menuName}
      .dismissible=${!this.busy}
      .beforeClose=${this.#leave ? this.#beforeClose : undefined}
      @wt-close=${(event: Event) => {
        if (event.target !== event.currentTarget) return;
        this.#close();
      }}
      >${this.#renderBody()}
      ${this.reloadFailure ? dashboardReadNotice(this.reloadFailure.error, () => this.#reload(), t("menus.structure_error")) : nothing}
      ${this.#renderFooter()}</wt-modal
    >`;
  }

  #showsDraft(): boolean {
    return !this.notPublished && this.readError === null && this.live !== null;
  }

  #renderFooter(): TemplateResult | typeof nothing {
    if (!this.#showsDraft()) return nothing;
    const action = saveActionState(this.#scope);
    const toCorrect = this.#itemsToCorrect();
    const errors = toCorrect.length > 0;
    const refusals = this.#refusals();
    const outdated = this.#reviewOutdated();
    const bottom = [
      ...refusals.map(refusalWords),
      ...(errors ? [fill("menu_patch.fix_items", { items: conjunctionList(toCorrect) })] : []),
      ...this.#lostNotes(),
      ...(this.itemGone ? [t("menu_patch.item_unavailable")] : []),
    ].join(" ");
    const count = this.#current().length;
    const reload = refusals.some(
      ({ code }) =>
        code === "menu_patch.base_changed" ||
        code === "menu_patch.declarations_changed" ||
        code === "menu_patch.invalid",
    )
      ? html`<wt-button
          slot="secondary"
          variant=${outdated && this.step === "review" ? "primary" : "secondary"}
          data-test="reload"
          ?disabled=${this.busy}
          @click=${() => void this.#reload()}
          >${t("menu_patch.reload")}</wt-button
        >`
      : nothing;
    return html`<wt-form-actions slot="footer" .error=${bottom}>
      ${
        this.step === "edit"
          ? html`<wt-button
                slot="cancel"
                variant="secondary"
                data-test="close"
                @click=${() => void this.renderRoot.querySelector("wt-modal")!.requestClose("navigation")}
                >${t("action.close")}</wt-button
              >${reload}<wt-button
                variant=${action.variant}
                data-test="review"
                ?disabled=${this.#reviewBlocked()}
                @click=${() => void this.#review()}
                >${
                  count === 1
                    ? t("menu_patch.review_one")
                    : fill("menu_patch.review_many", { count: String(count) })
                }</wt-button
              >`
          : html`<wt-button
                slot="cancel"
                variant="secondary"
                data-test="keep-editing"
                ?disabled=${this.busy}
                @click=${() => void this.#toStep("edit", '[data-test="review"]')}
                >${t("menu_patch.keep_editing")}</wt-button
              >${reload}<wt-button
                variant=${outdated ? "secondary" : action.variant}
                data-test="put-live"
                .loading=${this.busy}
                ?disabled=${outdated || action.unchanged}
                @click=${() => void this.#putLive()}
                >${t("menu_patch.put_live")}</wt-button
              >`
      }
    </wt-form-actions>`;
  }

  /** The bottom refusals: the last save's, and a `menu_patch.base_changed` for a newer live version
   * the subscription delivered, which takes the place of a refused save's own unless that names a
   * later version. */
  #refusals(): Refusal[] {
    const newer: Refusal[] =
      this.newer === null
        ? []
        : [{ code: "menu_patch.base_changed", params: { liveNumber: this.newer.number } }];
    if (this.refusal === null) return newer;
    if (this.refusal.code === "menu_patch.base_changed" && newer.length > 0)
      return (this.refusal.params.liveNumber as number) > this.newer!.number
        ? [this.refusal]
        : newer;
    return [this.refusal, ...newer];
  }

  /** What newer versions and removed languages took from the draft, said beside the buttons,
   * where it is seen however far down the form the person is working. */
  #lostNotes(): string[] {
    return [
      ...(this.dropped === 0
        ? []
        : [
            this.dropped === 1
              ? t("menu_patch.dropped_one")
              : fill("menu_patch.dropped_many", { count: String(this.dropped) }),
          ]),
      ...(this.trimmed.size === 0
        ? []
        : [
            this.trimmed.size === 1
              ? t("menu_patch.trimmed_one")
              : fill("menu_patch.trimmed_many", { count: String(this.trimmed.size) }),
          ]),
      ...(this.refixed.size === 0
        ? []
        : [
            this.refixed.size === 1
              ? t("menu_patch.refixed_one")
              : fill("menu_patch.refixed_many", { count: String(this.refixed.size) }),
          ]),
    ];
  }

  /** The scheduled versions the review lists; only these are ever sent. */
  #scheduled(): ScheduledCorrection[] {
    return scheduledCorrections(this.live!, this.changes, this.choices);
  }

  #renderReview(): TemplateResult {
    const languages = currentContentLanguages();
    const { document, declarations } = this.live!;
    const names = itemNames(document);
    const scheduled = this.#scheduled();
    // A version not among `scheduled` needs none of the staged declarations: it agrees with the
    // products already, or holds none of the items.
    const without = this.queued.filter(({ activatesAt }) => {
      const row = scheduled.find((listed) => listed.activatesAt === activatesAt);
      return row === undefined ? !onlyDeclarations(this.changes) : !row.ticked;
    });
    return html`<div class="review" data-test="review-step">
      <h3 tabindex="-1">${t("menu_patch.review_heading")}</h3>
      <ul class="changes">
        ${changeLines(document, this.changes, languages, declarations, names).map(
          (line) => html`<li data-test="review-line">${line}</li>`,
        )}
      </ul>
      ${renderScheduled(scheduled, names, declarations, this.busy, (row, ticked) => {
        this.choices = new Map(this.choices).set(row.versionId, ticked && row.deliberate);
      })}
      ${reviewNotes(
        this.changes,
        without.map(({ local }) => localTimeWords(local)),
        scheduled.flatMap(({ ticked, local }) => (ticked ? [localTimeWords(local)] : [])),
      ).map((note) => html`<p class="note" data-test="review-note">${note}</p>`)}
    </div>`;
  }

  #renderBody(): TemplateResult | typeof nothing {
    if (this.notPublished) return emptyReadMessage(codeMessage("menu_patch.not_published"));
    if (this.readError !== null)
      return html`<div data-test="read-error">
        ${dashboardReadNotice(this.readError.error, () => this.#load(this.menuId), t("menus.structure_error"))}
      </div>`;
    if (this.live === null) return this.#firstRead.render();
    if (this.step === "review") return this.#renderReview();
    const tree = patchTree(this.live.document, t("menu_patch.lists"));
    const search = textSearch(this.search);
    const shown = search === undefined ? tree : matching(tree, search);
    const picked = this.picked === null ? undefined : findNode(tree, this.picked);
    const marked = new Set(this.#keysToCorrect());
    return html`<div class=${this.wideEdit ? "layout wide" : "layout"}>
      <div class="side">
        <wt-input
          name="menu-patch-search"
          type="search"
          variant="outlined"
          clear-label=${t("search.clear")}
          placeholder=${t("menu_patch.search_placeholder")}
          .value=${this.search}
          @wt-change=${(event: CustomEvent<{ value: string }>) => {
            event.stopPropagation();
            this.search = event.detail.value;
          }}
        ></wt-input>
        ${
          shown.length === 0
            ? emptyReadMessage(t("menu_patch.no_matches"))
            : html`<nav aria-label=${t("menu_patch.tree")} data-test="tree">
                ${renderPatchTree(shown, { menuId: this.menuId, picked: this.picked, marked, changed: (target) => this.#draft!.changed(target), pick: (target) => this.#pick(target) })}
              </nav>`
        }
      </div>
      ${
        picked === undefined
          ? html`<p class="message" data-test="pick-prompt">${t("menu_patch.pick")}</p>`
          : this.#renderForm(picked.target!, picked.label)
      }
    </div>`;
  }

  #renderForm(target: MenuPatchTarget, label: string): TemplateResult {
    const fields = PATCH_FIELDS[target.kind].filter(
      (field) => this.#liveValue(target, field) !== undefined,
    );
    const offer = target.kind === "offer" ? this.live!.document.offers[target.menuItemId]! : null;
    return html`<div class="form" data-test="form">
      <h3 tabindex="-1">${label}</h3>
      ${fields.map((field) => this.#renderField(target, field))}
      ${renderVariants(offer, {
        menuId: this.menuId,
        pick: (target) => this.#pick(target),
        values: (target) => this.#variantValues(target),
      })}
    </div>`;
  }

  #declared(target: MenuPatchTarget): boolean {
    const key = `${targetKey(target)}/declarations`;
    return this.changes.some((change) => changeKey(change) === key);
  }

  /** A dish's change corrects its variants too, so ticking it takes back theirs. */
  #declare(target: MenuPatchTarget, variants: readonly MenuPatchTarget[], ticked: boolean): void {
    for (const cleared of ticked ? variants : [target]) {
      this.#draft!.clear(cleared, "declarations");
      this.#typed.delete(`${targetKey(cleared)}/declarations`);
    }
    if (ticked) this.#check(target, "declarations", "product");
    this.#changed();
  }

  #renderDeclarations(target: MenuPatchTarget, error: string): TemplateResult {
    const variants =
      target.kind === "offer"
        ? this.live!.document.offers[target.menuItemId]!.variants.map(
            ({ id }): MenuPatchTarget => ({ ...target, kind: "variant", variantId: id }),
          )
        : [];
    const byDish =
      target.kind === "variant" && this.#declared({ kind: "offer", menuItemId: target.menuItemId });
    const note = byDish
      ? html`<p class="locked-note" id="declarations-note">
          ${t("menu_patch.declarations_by_dish")}
        </p>`
      : error === ""
        ? nothing
        : html`<p class="error" id="declarations-note">${error}</p>`;
    return html`<div data-test="declarations">
      <label class="tick">
        <input
          type="checkbox"
          name="declarations"
          .checked=${live(byDish || this.#declared(target))}
          ?disabled=${byDish}
          aria-invalid=${error === "" ? "false" : "true"}
          aria-describedby=${note === nothing ? nothing : "declarations-note"}
          @change=${(event: Event) =>
            this.#declare(target, variants, (event.target as HTMLInputElement).checked)}
        />
        <span
          >${t(variants.length === 0 ? "menu_patch.declarations" : "menu_patch.declarations_variants")}</span
        >
      </label>
      ${note}
    </div>`;
  }

  #renderField(target: MenuPatchTarget, field: string): TemplateResult {
    const value = this.#shown(target, field);
    const fieldKey = `${targetKey(target)}/${field}`;
    const typed = this.#typed.get(fieldKey);
    const error = this.#shownError(fieldKey, typed);
    const languages = currentContentLanguages();
    const name = INPUT_NAMES[field];
    const errorKey =
      typed === undefined || typed.language === null ? name : `${name}-${typed.language}`;
    const context: FieldContext = {
      busy: false,
      locales: languages.languages,
      fallbackAsInherited: true,
      error: (key) => (key === errorKey ? error : ""),
    };
    const change = (next: unknown) => this.#change(target, field, next);
    switch (field) {
      case "name":
        return textField(context, "name", t("editor.name"), value as string, change, true);
      case "internalName":
        return textField(
          context,
          "internal-name",
          t("sections.internal_name"),
          value as string,
          change,
          true,
        );
      case "customerName":
      case "names":
      case "description": {
        const fixed = fixedLanguages(this.live!.document, target, field, languages);
        return html`${optionalTextFields(
          context,
          name!,
          t(
            field === "customerName"
              ? "editor.customer_name"
              : field === "names"
                ? "sections.customer_name"
                : "editor.description",
          ),
          (value as Record<string, string> | null) ?? {},
          change,
          field === "customerName" ? (this.#shown(target, "name") as string) : "",
          languages.defaultLanguage,
          { locked: (locale) => (fixed.includes(locale) ? t("menu_patch.folder_fixed") : "") },
        )}`;
      }
      case "kitchenName":
        return textField(
          context,
          "kitchen-name",
          t("editor.kitchen_name"),
          (value as string | null) ?? "",
          change,
          false,
          this.#shown(target, "name") as string,
        );
      case "price":
        return priceField(
          { ...context, numberFeedback: this.#feedback, numberKey: fieldKey },
          "price",
          t("editor.price"),
          value as string,
          change,
          true,
        );
      case "declarations":
        return this.#renderDeclarations(target, error);
      default:
        return html`<dashboard-image-upload
          label=${t("image.label")}
          .api=${this.#uploader}
          .image=${value as string | null}
          .invalid=${error !== ""}
          .error=${error}
          @image-changed=${(event: CustomEvent<{ image: string | null }>) => {
            event.stopPropagation();
            change(event.detail.image);
          }}
        ></dashboard-image-upload>`;
    }
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-menu-patch-dialog": MenuPatchDialog;
  }
  interface HTMLElementEventMap {
    "wt-menu-patched": CustomEvent<MenuPatchResult>;
  }
}
