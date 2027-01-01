import { refusalText, refusedLanguage } from "./menu-patch-refusals.js";
import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import { dashboardReadNotice, dashboardReadNoticeStyles } from "./dashboard-read-notice.js";
import { FirstListRead } from "./first-list-read.js";
import { LitElement, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  currentContentLanguages,
  draftScopeFor,
  FormFeedback,
  saveActionState,
  UrlStateController,
  type DraftScope,
  type LeaveCoordinator,
  type LeaveReason,
} from "@waitron/ui";
import { MONEY_SCALE, decimal, formatMoney, textSearch, toScale } from "@waitron/shared";
import { parseMenuPatch, patchFieldValue } from "@waitron/menu/src/menu-patch.js";
import type { MenuDocument } from "@waitron/shared";
import { PATCH_FIELDS } from "@waitron/menu/src/menu-patch-types.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-modal.js";

import type {
  DashboardApi,
  MenuPatchChange,
  MenuPatchResult,
  MenuPatchTarget,
  MenuPublicationsAnswer,
  LiveMenu,
} from "../api/client.js";
import { codeMessage } from "../i18n/codes.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { dashboardPath } from "../navigation.js";
import { MenuPatchItemAddress } from "../screens/menu-window-address.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import {
  languageText,
  translations,
  priceField,
  textField,
  type FieldContext,
} from "./form-fields.js";
import {
  productTranslations,
  translatedField,
  translationAction,
  translationActionStyles,
} from "./form-translations.js";
import { sameValue } from "./product-editor-model.js";
import "./image-upload.js";
import type { ImageUploader } from "./image-upload.js";
import { MenuPatchDraft, patchTree, targetKey } from "./menu-patch-draft.js";
import {
  changeLines,
  FIELD_LABELS,
  itemNames,
  placeRefusal,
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

/** @fires wt-menu-patched - `detail` includes a notice when corrections were left out. */
@customElement("dashboard-menu-patch-dialog")
export class MenuPatchDialog extends LitElement {
  static override styles = [
    menuPatchDialogStyles,
    translationActionStyles,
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

  @state() private live: LiveMenu | null = null;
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
  @state() private queued: MenuPublicationsAnswer["editions"] = [];
  @state() private translating = false;
  #languages = currentContentLanguages();
  #draft: MenuPatchDraft | null = null;
  readonly #feedback = new FormFeedback(this);
  #typed = new Map<string, Typed>();
  #openedMenu: string | null = null;
  #scope: DraftScope<Edit[]> | undefined;
  #leave: LeaveCoordinator | undefined;
  readonly #beforeClose = async (reason: LeaveReason): Promise<boolean> =>
    (await this.#leave!.request({ scopes: [this], reason, proceed() {} })) === "proceeded";
  /** Replaced whenever the dialog opens or closes, so an answer to an earlier opening is ignored. */
  #session = {};
  #imageApi: { api: DashboardApi; uploader: ImageUploader } | null = null;

  constructor() {
    super();
    new LocaleChangeController(this);
  }

  /** Whether a patch is out, when the window must stay for the answer. */
  get sending(): boolean {
    return this.busy;
  }

  get changes(): MenuPatchChange[] {
    return this.#draft?.changes() ?? [];
  }

  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("open") || changed.has("menuId")) this.#openMenu();
    this.#takeScope();
  }

  override updated(): void {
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
    if (this.#scope !== undefined || this.#openedMenu === null || !this.isConnected) return;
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

  #openMenu(): void {
    const wanted = this.open && this.menuId !== "" ? this.menuId : null;
    if (wanted === this.#openedMenu) return;
    this.#openedMenu = wanted;
    this.#session = {};
    this.live = null;
    this.notPublished = false;
    this.readError = null;
    this.search = "";
    this.picked = null;
    this.translating = false;
    this.itemGone = false;
    this.step = "edit";
    this.busy = false;
    this.refusal = null;
    this.queued = [];
    this.#draft = null;
    this.#feedback.reset();
    this.#typed = new Map();
    this.#releaseScope();
    if (wanted !== null) {
      this.#languages = currentContentLanguages();
      void this.#load(wanted);
    }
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
    this.#draft = new MenuPatchDraft(this.live!.document);
    this.#feedback.reset();
    this.#typed = new Map();
    this.step = "edit";
    this.requestUpdate();
  }

  async #load(menuId: string): Promise<void> {
    this.readError = null;
    const session = this.#session;
    try {
      const [answer, publications] = await Promise.all([
        this.api.getLiveMenu(menuId),
        this.api.getMenuPublications(menuId),
      ]);
      if (session !== this.#session) return;
      if (answer === null) {
        this.notPublished = true;
        return;
      }
      this.queued = publications.editions.filter((edition) => edition.state === "queued");
      this.#draft = new MenuPatchDraft(answer.document);
      this.live = answer;
      this.#pickAddressed(answer.document);
    } catch (error) {
      if (session === this.#session) this.readError = { error };
    }
  }

  override connectedCallback(): void {
    super.connectedCallback();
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

  async #putLive(): Promise<void> {
    if (this.busy || saveActionState(this.#scope).unchanged) return;
    const session = this.#session;
    const sent = this.changes;
    const submitted = this.#current();
    this.busy = true;
    this.refusal = null;
    for (const typed of this.#typed.values())
      if (typed.refused) Object.assign(typed, { error: "", language: null, refused: false });
    const outcome = await this.api.patchLiveMenu(this.menuId, { changes: sent }).then(
      (result) => ({ result }),
      (error: unknown) => ({ error }),
    );
    if (session !== this.#session) return;
    this.busy = false;
    if ("error" in outcome) {
      await this.#refused(outcome.error, sent);
      return;
    }
    this.#scope?.commit(submitted);
    const { skipped } = outcome.result;
    let notice;
    if (skipped.length) {
      const items = itemNames(this.live!.document);
      const menu = this.menuName;
      const omitted = skipped.map((index) => {
        const { target, field } = sent[index]!;
        return { name: items.get(targetKey(target))!, field: FIELD_LABELS[field]! };
      });
      const key =
        skipped.length === sent.length ? "menu_patch.all_skipped" : "menu_patch.some_skipped";
      notice = () =>
        fill(key, {
          menu,
          names: conjunctionList(omitted.map(({ name, field }) => `${name} (${t(field)})`)),
        });
    }
    this.dispatchEvent(
      new CustomEvent("wt-menu-patched", {
        detail: { ...outcome.result, notice },
        bubbles: true,
        composed: true,
      }),
    );
    this.renderRoot.querySelector("wt-modal")!.closeAfter("saved");
    this.#close();
  }

  async #refused(error: unknown, sent: readonly MenuPatchChange[]): Promise<void> {
    const placed = placeRefusal(error, sent);
    if ("refusal" in placed) {
      this.refusal = placed.refusal;
      return;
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
    return patchFieldValue(this.live!.document, target, field);
  }

  #shown(target: MenuPatchTarget, field: string): unknown {
    const typed = this.#typed.get(`${targetKey(target)}/${field}`);
    return typed === undefined ? this.#liveValue(target, field) : typed.value;
  }

  #change(target: MenuPatchTarget, field: string, raw: unknown): void {
    this.#check(target, field, raw);
    this.#changed();
  }

  #changed(): void {
    this.#scope!.changed();
    this.requestUpdate();
  }

  #check(target: MenuPatchTarget, field: string, raw: unknown): void {
    const draft = this.#draft!;
    const value = TRANSLATED.has(field)
      ? Object.fromEntries(
          this.#languages.languages.map((language) => [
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
      this.#typed.set(key, { value: raw, error: "", language: null, refused: false });
    } catch (error) {
      draft.clear(target, field);
      this.#typed.set(key, {
        value: raw,
        error: refusalText(field, error, raw),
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
    this.translating = false;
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
      >${this.#renderBody()} ${this.#renderFooter()}</wt-modal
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
    const bottom = [
      this.refusal ? codeMessage(this.refusal.code) : "",
      ...(errors ? [fill("menu_patch.fix_items", { items: conjunctionList(toCorrect) })] : []),
      ...(this.itemGone ? [t("menu_patch.item_unavailable")] : []),
    ]
      .filter(Boolean)
      .join(" ");
    const count = this.#current().length;
    return html`<wt-form-actions slot="footer" .error=${bottom}>
      ${
        this.step === "edit"
          ? html`<wt-button
                slot="cancel"
                variant="secondary"
                data-test="close"
                @click=${() => void this.renderRoot.querySelector("wt-modal")!.requestClose("navigation")}
                >${t("action.close")}</wt-button
              ><wt-button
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
              ><wt-button
                variant=${action.variant}
                data-test="put-live"
                .loading=${this.busy}
                ?disabled=${action.unchanged}
                @click=${() => void this.#putLive()}
                >${t("menu_patch.put_live")}</wt-button
              >`
      }
    </wt-form-actions>`;
  }

  #renderReview(): TemplateResult {
    const languages = this.#languages;
    const { document } = this.live!;
    return html`<div class="review" data-test="review-step">
      <h3 tabindex="-1">${t("menu_patch.review_heading")}</h3>
      <ul class="changes">
        ${changeLines(document, this.changes, languages).map(
          (line) => html`<li data-test="review-line">${line}</li>`,
        )}
      </ul>
      ${reviewNotes(
        this.changes,
        this.queued.map(({ local }) => localTimeWords(local)),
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
    const lastTranslated = fields.filter((key) => TRANSLATED.has(key)).at(-1);
    const offer = target.kind === "offer" ? this.live!.document.offers[target.menuItemId]! : null;
    return html`<div class="form" data-test="form">
      <h3 tabindex="-1">${label}</h3>
      ${fields.map(
        (field) =>
          html`${this.#renderField(target, field)}
          ${
            field === lastTranslated
              ? this.#translations(target, fields.includes("description"))
              : nothing
          }`,
      )}
      ${renderVariants(offer, {
        menuId: this.menuId,
        pick: (target) => this.#pick(target),
        values: (target) => this.#variantValues(target),
      })}
    </div>`;
  }

  #translations(target: MenuPatchTarget, descriptions: boolean) {
    const { languages } = this.#languages;
    if (languages.length < 2) return nothing;
    const field = target.kind === "section" ? "names" : "customerName";
    const texts = (key: string) =>
      translations((this.#shown(target, key) as Record<string, string> | null) ?? {});
    const value = {
      name: this.#shown(target, target.kind === "section" ? "internalName" : "name") as string,
      customerName: texts(field),
      description: descriptions ? texts("description") : undefined,
    };
    const staged = this.changes.some(
      (edit) =>
        targetKey(edit.target) === targetKey(target) &&
        TRANSLATED.has(edit.field) &&
        Object.keys(edit.value as Record<string, string>).some(
          (language) => language !== this.#languages.defaultLanguage,
        ),
    );
    const close = () => {
      this.translating = false;
    };
    const kind =
      target.kind === "list"
        ? target.listKind === "options"
          ? "option_list"
          : "extra_list"
        : target.kind === "offer" || target.kind === "extra"
          ? "product"
          : target.kind;
    return html`${translationAction(
      undefined,
      value,
      this.busy,
      staged,
      () => {
        this.translating = true;
      },
      async () => {},
    )}
    ${
      this.translating
        ? productTranslations(
            this,
            kind,
            languages,
            value,
            undefined,
            undefined,
            (next) => {
              if (!sameValue(next.customerName, value.customerName))
                this.#change(target, field, next.customerName ?? {});
              if (descriptions && !sameValue(next.description, value.description))
                this.#change(target, "description", next.description ?? {});
              close();
            },
            close,
          )
        : nothing
    }`;
  }

  #renderField(target: MenuPatchTarget, field: string): TemplateResult {
    const value = this.#shown(target, field);
    const fieldKey = `${targetKey(target)}/${field}`;
    const typed = this.#typed.get(fieldKey);
    const error = this.#shownError(fieldKey, typed);
    const languages = this.#languages;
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
        return translatedField(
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
          field === "description"
            ? ""
            : (this.#shown(target, field === "names" ? "internalName" : "name") as string),
          field === "description"
            ? () => (this.#shown(target, field) as Record<string, string> | null) ?? {}
            : undefined,
        );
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
    "wt-menu-patched": CustomEvent<MenuPatchResult & { notice?: () => string }>;
  }
}
