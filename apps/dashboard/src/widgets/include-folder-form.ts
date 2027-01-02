import { calendarColourName } from "@waitron/dashboard-kit";
import { LocaleChangeController } from "../state/locale-controller.js";
import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  baseStyles,
  fieldFeedbackStyles,
  CALENDAR_COLOUR_TOKENS,
  currentContentLanguages,
  type ColourUser,
  draftScopeFor,
  focusFirstInvalid,
  FormFeedback,
  saveActionState,
  submitOnEnter,
} from "@waitron/ui";
import type { DraftScope, LeaveCoordinator, LeaveReason } from "@waitron/ui";
import type {
  CalendarColour,
  ContentLanguages,
  IncludeFolder,
  IncludeFolderInput,
  IncludeFolderOverrides,
  Presentation,
} from "@waitron/shared";
import { isCalendarColour, resolveMenuText } from "@waitron/shared";
import {
  FOLLOWING_FOLDER,
  folderOverridesFrom,
  folderPresentation,
} from "@waitron/menu/src/include-folder-presentation.js";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-switch.js";
import "./image-upload.js";
import { sameValue } from "./product-editor-model.js";
import "@waitron/ui/src/components/wt-colour-chooser.js";
import {
  menuColourChoices,
  menuColourUsedByLabel,
  menuSectionColourUsers,
} from "./menu-colour-choices.js";
import {
  NameTranslations,
  translatedField,
  translationActionStyles,
  type TranslationApi,
} from "./form-translations.js";
import type { ImageUploader } from "./image-upload.js";
import { fill, t } from "../i18n/t.js";
import type { MenuStructure, MenuStructureNode } from "../api/menu-api.js";
import { ownPresentation } from "./menu-structure-table.js";

type FolderDraft = IncludeFolderInput & {
  reviewedNames?: import("@waitron/menu").TranslationBatch;
};

const FOLLOW_MENU_COLOUR = "follow";

/** How one include shows the menu it includes: as a folder, with the names, colour and photo it
 * fixes, or with the included menu's sections directly in its place. */
@customElement("dashboard-include-folder-form")
export class IncludeFolderForm extends LitElement {
  constructor() {
    super();
    new LocaleChangeController(this);
  }

  static override styles = [
    baseStyles,
    fieldFeedbackStyles,
    translationActionStyles,
    css`
      .fields {
        display: grid;
        gap: var(--wt-space-4);
      }
      .appearance {
        display: grid;
        gap: var(--wt-space-2);
      }
      .appearance wt-button {
        justify-self: start;
      }
      .hint {
        margin: var(--wt-space-2) 0 0;
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }
      .names {
        display: grid;
        gap: var(--wt-space-3);
        min-width: 0;
        margin: 0;
        padding: 0;
        border: 0;
      }
      legend {
        margin-bottom: var(--wt-space-2);
        padding: 0;
      }
    `,
  ];
  @property({ type: Boolean }) open = false;
  @property({ attribute: false }) placementId?: string;
  @property({ type: Boolean }) busy = false;
  @property({ attribute: false }) api?: ImageUploader & TranslationApi;
  @property({ attribute: false }) reviewedNames?: FolderDraft["reviewedNames"];
  @property({ attribute: false }) languages: ContentLanguages = {
    defaultLanguage: "en",
    languages: ["en"],
  };
  /** The included menu's staff name. */
  @property() menuName = "";
  /** The included menu's own customer-facing presentation. */
  @property({ attribute: false }) own: Presentation = { names: {}, image: null, color: null };
  @property({ attribute: false }) colourUsers: readonly ColourUser[] = [];
  @property({ attribute: false }) value: IncludeFolder | null = null;
  @property({ attribute: false }) fieldErrors: Record<string, string> = {};
  @property({ attribute: false }) draftParent?: object;
  @state() private showAsFolder = true;
  @state() private names: Record<string, string> = {};
  @state() private image: string | null = null;
  @state() private color: CalendarColour | null | undefined;
  @state() private imageReleased = false;
  readonly #feedback = new FormFeedback(this);
  @state() private pickerOpen = false;
  @property({ type: Boolean }) unsaved = false;
  #translations = new NameTranslations(this, "included_menu");
  readonly #load = () =>
    this.#translations.load(
      this.api,
      this.languages.languages,
      this.unsaved ? undefined : this.placementId,
    );
  readonly #change = (names: Record<string, string>) => {
    const changed = this.languages.languages.filter(
      (language) => names[language] !== this.names[language],
    );
    this.names = names;
    this.#scope?.changed();
    this.#feedback.dismiss("names", ...changed.map((language) => `names-${language}`));
  };
  #scope?: DraftScope<FolderDraft>;
  #baseline?: IncludeFolderInput;
  #leave?: LeaveCoordinator;
  readonly #beforeClose = async (reason: LeaveReason): Promise<boolean> =>
    !this.busy &&
    !this.pickerOpen &&
    (await this.#leave!.request({ scopes: [this], reason, proceed() {} })) === "proceeded";

  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
  }

  override disconnectedCallback(): void {
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#leave = undefined;
    super.disconnectedCallback();
  }

  /** The included menu's presentation and the stored folder as the dialog opened on them: what
   * follows the menu and what is fixed is decided against these, not a later refresh. */
  #loaded: { own: Presentation; stored: IncludeFolder } = {
    own: { names: {}, image: null, color: null },
    stored: FOLLOWING_FOLDER,
  };

  #show(showAsFolder: boolean, overrides: IncludeFolderOverrides): void {
    const shown = folderPresentation(this.#loaded.own, { showAsFolder: true, overrides });
    this.showAsFolder = showAsFolder;
    this.names = { ...overrides.names };
    this.image = shown.image;
    this.color = overrides.color;
    this.imageReleased =
      overrides.image === undefined && this.#loaded.stored.overrides.image !== undefined;
  }

  protected override willUpdate(changes: PropertyValues<this>): void {
    if (this.open && (changes.has("open") || changes.has("placementId"))) {
      this.#scope?.dispose();
      this.#scope = undefined;
      this.#baseline = undefined;
      this.#loaded = structuredClone({ own: this.own, stored: this.value ?? FOLLOWING_FOLDER });
      this.#show(this.#loaded.stored.showAsFolder, this.#loaded.stored.overrides);
      this.#translations = new NameTranslations(
        this,
        "included_menu",
        this.names,
        this.#loaded.own.names,
      );
      this.#translations.reviewedNames = this.reviewedNames;
      void this.#load();
      this.#feedback.newRefusal();
    }
    if (changes.has("fieldErrors")) this.#feedback.newRefusal();
    if (!this.open) {
      this.#scope?.dispose();
      this.#scope = undefined;
      this.#leave = undefined;
    } else if (!this.#scope && this.isConnected) {
      this.#baseline ??= structuredClone(this.#submissionValue());
      const { coordinator, scope } = draftScopeFor<FolderDraft>(this, {
        id: this,
        parent: this.draftParent,
        current: () => this.#submissionValue(),
        snapshot: (value) => structuredClone(value),
        equal: sameValue,
        restore: (value) => {
          this.#translations.reviewedNames = value.reviewedNames;
          this.#show(
            value.showAsFolder,
            value.showAsFolder ? value.overrides! : this.#loaded.stored.overrides,
          );
        },
      });
      this.#leave = coordinator;
      this.#scope = scope;
      scope.commit(this.#baseline);
    }
  }
  protected override updated(changes: PropertyValues<this>): void {
    if (changes.has("fieldErrors") && this.#fieldKeys(this.fieldErrors).length > 0)
      void focusFirstInvalid(this.shadowRoot!);
  }

  /** The keys of `errors` that a field this form shows displays. */
  #fieldKeys(errors: Record<string, string>): string[] {
    const shown = new Set(
      this.showAsFolder
        ? [
            "color",
            "image",
            "names",
            ...this.languages.languages.map((locale) => `names-${locale}`),
          ]
        : [],
    );
    return Object.entries(errors)
      .filter(([key, message]) => Boolean(message) && shown.has(key))
      .map(([key]) => key);
  }
  #errors(): Record<string, string> {
    return this.#feedback.remaining(this.fieldErrors);
  }
  #emit(
    event: Event,
    type: "wt-submit" | "wt-cancel",
    detail: IncludeFolderInput | Record<string, never>,
  ): void {
    event.stopPropagation();
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }
  #submit(event: Event): void {
    event.stopPropagation();
    if (this.busy || this.pickerOpen) return;
    if (saveActionState(this.#scope).unchanged) return;
    this.#feedback.dismiss(...Object.keys(this.fieldErrors));
    this.#emit(event, "wt-submit", this.#submissionValue());
  }
  #placeholderFor(overrides: IncludeFolderOverrides): (locale: string) => string {
    const { names } = folderPresentation(this.#loaded.own, {
      showAsFolder: true,
      overrides: {
        ...overrides,
        names: Object.fromEntries(
          Object.entries(overrides.names ?? {}).filter(([, text]) => text.trim() !== ""),
        ),
      },
    });
    return (locale) => {
      const resolved = resolveMenuText(
        names,
        this.menuName,
        { kind: "customer", language: locale },
        this.languages,
      );
      return locale === this.languages.defaultLanguage || resolved.origin === "requested"
        ? resolved.text
        : "";
    };
  }
  #overrides(): IncludeFolderOverrides {
    const stored = { ...this.#loaded.stored.overrides };
    if (this.imageReleased) delete stored.image;
    const names = { ...this.#loaded.own.names };
    for (const language of this.languages.languages) {
      if (this.names[language]?.trim() || stored.names?.[language] !== undefined)
        names[language] = this.names[language] ?? "";
    }
    return folderOverridesFrom(
      this.#loaded.own,
      { names, image: this.image, color: this.color },
      this.languages.languages,
      stored,
    );
  }
  #submissionValue(): FolderDraft {
    if (!this.showAsFolder) {
      const names = Object.fromEntries(
        Object.entries(this.#loaded.stored.overrides.names ?? {}).filter(
          ([language]) => !this.languages.languages.includes(language),
        ),
      );
      return {
        showAsFolder: false,
        ...(Object.keys(names).length ? { overrides: { names } } : {}),
      };
    }
    const overrides = this.#overrides();
    return { showAsFolder: true, overrides, ...this.#translations.review(overrides.names ?? {}) };
  }
  commitSaved(submitted: IncludeFolderInput): void {
    this.#baseline = structuredClone(submitted);
    this.#scope?.commit(submitted);
  }
  closeSaved(submitted: IncludeFolderInput): void {
    this.commitSaved(submitted);
    this.open = false;
    this.shadowRoot!.querySelector("wt-modal")!.closeAfter("saved");
  }
  #cancel(event: Event): void {
    event.stopPropagation();
    if (this.busy || this.pickerOpen || !this.open) return;
    if (this.#leave) void this.shadowRoot!.querySelector("wt-modal")!.requestClose("cancel");
    else this.#emit(event, "wt-cancel", {});
  }
  #changeImage(value: string | null): void {
    this.image = value;
    this.#scope?.changed();
    this.#feedback.dismiss("image");
  }
  async #followMenuImage(event: Event): Promise<void> {
    const focused = this.shadowRoot!.activeElement === event.currentTarget;
    this.imageReleased = true;
    this.#changeImage(this.#loaded.own.image);
    if (!focused) return;
    await this.updateComplete;
    const target = saveActionState(this.#scope).unchanged ? "cancel" : "save";
    const button = this.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
      `[data-test="${target}"]`,
    );
    await button?.updateComplete;
    if (this.open) button?.focus();
  }
  #followImageButton(overrides: IncludeFolderOverrides) {
    if (overrides.image === undefined) return nothing;
    return html`<wt-button
      variant="link"
      size="sm"
      .disabled=${this.busy}
      @click=${(event: Event) => void this.#followMenuImage(event)}
      >${t("menus.include_use_image")}</wt-button
    >`;
  }
  #colourChoices() {
    const colour = this.#loaded.own.color;
    return [
      {
        value: FOLLOW_MENU_COLOUR,
        label: t("menus.include_use_color"),
        inherited: true as const,
        selectedLabel:
          colour === null ? undefined : `${calendarColourName(colour)} · ${t("inherit.suffix")}`,
        fill: colour === null ? undefined : CALENDAR_COLOUR_TOKENS[colour].fill,
      },
      ...menuColourChoices(this.colourUsers),
    ];
  }
  #folderFields(errors: Record<string, string>) {
    const overrides = this.#overrides();
    const context = {
      busy: this.busy,
      locales: this.languages.languages,
      error: (key: string) => errors[key] ?? "",
    };
    return html`<fieldset class="names">
        <legend class="group-label" data-test="customer-names-heading">
          ${t("sections.customer_names")}
        </legend>
        ${translatedField(
          { ...context, fallbackAsInherited: true },
          "names",
          t("sections.customer_name"),
          this.names,
          this.#change,
          this.#placeholderFor(overrides),
          undefined,
          this.#translations.read,
          this.#translations.reviewedNames,
          this.#translations.keep(() => this.#change(this.names)),
        )}
        ${this.#translations.actions(this.languages.languages, this.menuName, this.names, this.busy, this.#change, this.#load)}
        ${errors.names ? html`<p class="error">${errors.names}</p>` : nothing}
      </fieldset>
      <wt-colour-chooser
        name="include-color"
        label=${t("editor.color")}
        .value=${this.color === undefined ? FOLLOW_MENU_COLOUR : (this.color ?? "")}
        .choices=${this.#colourChoices()}
        .usedByLabel=${menuColourUsedByLabel}
        .disabled=${this.busy}
        .error=${errors.color ?? ""}
        @wt-change=${(event: CustomEvent<{ value: string }>) => {
          event.stopPropagation();
          const { value } = event.detail;
          this.color =
            value === FOLLOW_MENU_COLOUR ? undefined : isCalendarColour(value) ? value : null;
          this.#scope?.changed();
          this.#feedback.dismiss("color");
        }}
      ></wt-colour-chooser>
      <div class="appearance">
        <dashboard-image-upload
          name="include-image"
          .draftParent=${this}
          aria-describedby="include-image-error"
          .api=${this.api}
          .invalid=${Boolean(errors.image)}
          .image=${this.image}
          @image-picker-state=${(event: CustomEvent<{ open: boolean }>) => {
            event.stopPropagation();
            this.pickerOpen = event.detail.open;
          }}
          @image-changed=${(event: CustomEvent<{ image: string | null }>) => {
            event.stopPropagation();
            this.#changeImage(event.detail.image);
          }}
        ></dashboard-image-upload>
        <p class="error" id="include-image-error" ?hidden=${!errors.image}>
          ${errors.image ?? nothing}
        </p>
        ${this.#followImageButton(overrides)}
      </div>`;
  }
  override render() {
    const errors = this.#errors();
    const fieldKeys = new Set(this.#fieldKeys(errors));
    const bottom = this.#feedback.message(errors, fieldKeys);
    const hint = t("menus.include_direct_hint");
    const action = saveActionState(this.#scope);
    return html`<wt-modal
      size="standard"
      height="medium"
      .open=${this.open}
      .dismissible=${!this.busy}
      .beforeClose=${this.#leave ? this.#beforeClose : undefined}
      heading=${fill("menus.include_edit_heading", { name: this.menuName })}
      @keydown=${(event: KeyboardEvent) => {
        if (this.busy && event.key === "Escape") event.preventDefault();
      }}
      @wt-close=${(event: Event) => {
        if (!this.busy && !this.pickerOpen && this.open) this.#emit(event, "wt-cancel", {});
        else event.stopPropagation();
      }}
    >
      <div
        ?inert=${this.busy}
        class="fields"
        @keydown=${(event: KeyboardEvent) => submitOnEnter(event, this.shadowRoot!.querySelector<HTMLElement>('[data-test="save"]'))}
      >
        <div>
          <wt-switch
            name="show-as-folder"
            label=${t("menus.include_show_as_folder")}
            description=${hint}
            .checked=${this.showAsFolder}
            .disabled=${this.busy}
            @wt-change=${(event: CustomEvent<{ checked: boolean }>) => {
              event.stopPropagation();
              this.showAsFolder = event.detail.checked;
              this.#scope?.changed();
            }}
          ></wt-switch>
          <p class="hint" aria-hidden="true">${hint}</p>
        </div>
        ${this.showAsFolder ? this.#folderFields(errors) : nothing}
      </div>
      <wt-form-actions slot="footer" .error=${this.open ? bottom : ""}
        ><wt-button
          slot="cancel"
          data-test="cancel"
          variant="secondary"
          .disabled=${this.busy}
          @click=${this.#cancel}
          >${t("action.cancel")}</wt-button
        >
        <wt-button
          data-test="save"
          variant=${action.variant}
          .disabled=${action.unchanged || this.busy || this.pickerOpen}
          @click=${(event: Event) => this.#submit(event)}
          >${t("action.save")}</wt-button
        ></wt-form-actions
      >
    </wt-modal>`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "dashboard-include-folder-form": IncludeFolderForm;
  }
}

export function renderIncludeEditor(options: {
  node?: MenuStructureNode & Pick<FolderDraft, "reviewedNames">;
  unsaved: boolean;
  structure: MenuStructure | null;
  menuId: string | null;
  menuName: string;
  busy: boolean;
  api: ImageUploader;
  closed(): void;
  save(input: IncludeFolderInput): void;
  cancel(): void;
}) {
  const { node, structure, menuId, menuName, busy, api, closed, save, cancel } = options;
  return html`<dashboard-include-folder-form
    data-test="include-folder-form"
    .open=${node !== undefined}
    .unsaved=${options.unsaved}
    .placementId=${node?.memberId}
    .reviewedNames=${node?.reviewedNames}
    .busy=${busy}
    .api=${api}
    .languages=${currentContentLanguages()}
    menuName=${menuName}
    .own=${node ? ownPresentation(node) : { names: {}, image: null, color: null }}
    .value=${node?.folder ?? null}
    .colourUsers=${node ? menuSectionColourUsers(structure, menuId, undefined, node.memberId) : []}
    @wt-close=${{ handleEvent: closed, capture: true }}
    @wt-submit=${(event: CustomEvent<IncludeFolderInput>) => {
      event.stopPropagation();
      save(event.detail);
    }}
    @wt-cancel=${(event: Event) => {
      event.stopPropagation();
      cancel();
    }}
  ></dashboard-include-folder-form>`;
}
