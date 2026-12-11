import { dashboardReadNotice, dashboardReadNoticeStyles } from "./dashboard-read-notice.js";
import { FirstListRead } from "./first-list-read.js";
import {
  menuFontFamily,
  prepareMenuAppearance,
  staffMenuFontUrl,
} from "@waitron/customer-menu/appearance";
import {
  CUSTOMER_MENU_FONT_FIELDS,
  CUSTOMER_MENU_FONT_MAX_BYTES,
  formatBytes,
  isCustomerMenuFontFile,
  isStoredColor,
  type CustomerMenuFontField,
  type CustomerMenuFontReference,
  type CustomerMenuStyleInput,
  type CustomerMenuPrintPreferences,
  type CustomerMenuPhotoSize,
  type CustomerMenuStyle,
  type CustomerMenuStyleCommand,
} from "@waitron/shared";
import {
  baseStyles,
  draftScopeFor,
  FormFeedback,
  leaveCoordinatorFor,
  saveActionState,
  submitOnEnter,
  type DraftScope,
  type LeaveReason,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-delete-dialog.js";
import "@waitron/ui/src/components/wt-file-input.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-icon.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-segmented-control.js";
import { contrastRatio } from "@waitron/ui-core/theme";
import { WAITRON_DEFAULTS } from "@waitron/ui-core/theme/waitron";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property, query, state } from "lit/decorators.js";
import { live } from "lit/directives/live.js";
import type { MenuApi } from "../api/menu-api.js";
import { codeMessage, codeOf, fieldOf } from "../i18n/codes.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { colourValueField, colourValueStyles } from "./color-field.js";
import { fixLineStyles } from "./fix-line-styles.js";
import type { ImageUploader } from "./image-upload.js";
import "./image-upload.js";
import type { CustomerStyleChange } from "./menu-online-save.js";
import "./menu-online-preview.js";

function fontLimit(): string {
  return formatBytes(CUSTOMER_MENU_FONT_MAX_BYTES, currentLocale());
}

function formatNames(names: string[]): string {
  return new Intl.ListFormat(currentLocale(), { type: "conjunction" }).format(names);
}

const defaultChoice = "venue-default";
const colors = ["pageColor", "textColor", "headingColor"] as const;
const fonts = ["headingFont", "textFont"] as const;
type Color = (typeof colors)[number];
type Font = (typeof fonts)[number];
type DisplayChoice = "uppercaseNames" | "dishLines";
type DraftFont = CustomerMenuFontReference & { file?: File; base64?: string };
type Draft = {
  -readonly [K in keyof CustomerMenuStyleInput]: K extends CustomerMenuFontField
    ? DraftFont | null
    : CustomerMenuStyleInput[K];
};

@customElement("dashboard-menu-customer-style-dialog")
export class MenuCustomerStyleDialog extends LitElement {
  static override styles = [
    dashboardReadNoticeStyles,
    baseStyles,
    colourValueStyles,
    fixLineStyles,
    css`
      .style-card {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        align-items: center;
        gap: var(--wt-space-2);
      }
      .style-label {
        display: block;
        font-size: var(--wt-font-size-sm);
        color: var(--wt-color-text-muted);
      }
      .style-choice {
        display: grid;
        gap: var(--wt-space-2);
      }
      .style-controls,
      .style-name,
      .swatches {
        display: inline-flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--wt-space-2);
      }
      .swatches span {
        inline-size: var(--wt-space-4);
        block-size: var(--wt-space-4);
        border-radius: var(--wt-radius-full);
        border: 1px solid var(--wt-color-border);
      }
      .layout {
        display: grid;
        gap: var(--wt-space-4);
      }
      .fields {
        display: grid;
        align-content: start;
        gap: var(--wt-space-3);
      }
      .logo-field {
        border: 0;
        margin: 0;
        min-inline-size: 0;
        padding: 0;
      }
      .logo-field legend {
        padding: 0;
        margin-block-end: var(--wt-space-1);
        font-size: var(--wt-font-size-sm);
        font-weight: var(--wt-font-weight-medium);
      }
      .fields[inert] {
        opacity: var(--wt-opacity-disabled);
      }
      .paper-name {
        inline-size: calc(6 * var(--wt-space-6));
        max-inline-size: 100%;
      }
      .fields p:not(.warning) {
        margin: 0;
      }
      .error {
        color: var(--wt-color-danger);
        font-size: var(--wt-font-size-sm);
      }
      .fonts {
        display: grid;
        gap: var(--wt-space-3);
      }
      .fonts wt-combobox::part(value) {
        text-wrap: wrap;
        overflow-wrap: anywhere;
      }
      .preview {
        min-inline-size: 0;
        container: online-editor / inline-size;
        --menu-preview-space: 0;
      }
      @media (min-width: 900px) {
        .preview {
          --menu-preview-computer-width: 0;
        }
        .layout {
          grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
        }
        .fonts {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
      }
    `,
  ];

  @property({ attribute: false }) api!: Pick<MenuApi, "saveCustomerStyle" | "manageCustomerStyle"> &
    ImageUploader;
  @property({ attribute: false }) readApi!: Pick<
    MenuApi,
    "getCustomerPreview" | "getCustomerStyles"
  >;
  @property({ attribute: false }) menuId = "";
  @property({ attribute: false }) styleId: string | null = null;
  @property({ attribute: false }) savedStyleId: string | null = null;
  @property({ attribute: false }) disabled = false;
  @property({ attribute: false }) defaultLanguage = "en";
  @property({ attribute: false }) print?: CustomerMenuPrintPreferences;
  @property({ attribute: false }) standaloneSet = false;
  @property({ attribute: false }) photos: CustomerMenuPhotoSize = "large";
  @property({ attribute: false }) previewHref = "";
  @property({ attribute: false }) openPreview?: (event: MouseEvent) => void;

  @query("wt-modal") private modal!: HTMLElementTagNameMap["wt-modal"];
  @state() private styles?: CustomerMenuStyle[] | null;
  @state() private loadError: unknown;
  @state() private choice: string | null = null;
  @state() private copyName: string | null = null;
  @state() private managing?: CustomerMenuStyleCommand["action"];
  @state() private open = false;
  readonly #firstRead = new FirstListRead(this, () => this.open && this.styles === undefined);
  @state() private draft: Draft = {};
  @state() private busy = false;
  @state() private refusal?: unknown;
  @state() private fontErrors: Partial<Record<CustomerMenuFontField, string>> = {};
  readonly #fontRequests = new Map<CustomerMenuFontField, symbol>();
  readonly #fontSource = (hash: string) => {
    const upload = CUSTOMER_MENU_FONT_FIELDS.map((key) => this.draft[key]).find(
      (font) => font?.hash === hash && font.base64 !== undefined,
    );
    return upload ? `data:font/woff2;base64,${upload.base64}` : staffMenuFontUrl(hash);
  };
  readonly #feedback = new FormFeedback(this);
  #scope?: DraftScope<{ appearance: Draft; name: string }>;
  #previewDraft?: { source: Draft; appearance: Draft };
  #namingWithPaper = false;

  get #showingPaper() {
    return this.renderRoot.querySelector("dashboard-menu-online-preview")?.showingPaper === true;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.#scope = draftScopeFor(this, {
      id: this,
      current: () => this.#snapshot(),
      snapshot: (draft) => draft,
      equal: (a, b) =>
        a.name === b.name &&
        colors.every((key) => a.appearance[key] === b.appearance[key]) &&
        (a.appearance.logoImage ?? null) === (b.appearance.logoImage ?? null) &&
        (a.appearance.uppercaseNames ?? false) === (b.appearance.uppercaseNames ?? false) &&
        (a.appearance.dishLines ?? false) === (b.appearance.dishLines ?? false) &&
        fonts.every((key) => (a.appearance[key] ?? "system") === (b.appearance[key] ?? "system")) &&
        CUSTOMER_MENU_FONT_FIELDS.every(
          (key) => a.appearance[key]?.hash === b.appearance[key]?.hash,
        ),
      restore: ({ appearance, name }) => {
        this.draft = appearance;
        if (this.copyName !== null) this.copyName = name;
      },
    }).scope;
    void this.#load();
  }

  override disconnectedCallback(): void {
    this.#fontRequests.clear();
    this.#scope?.dispose();
    super.disconnectedCallback();
  }

  #styleFor(id: string | null): CustomerMenuStyle | undefined {
    return this.styles?.find((style) => (id === null ? style.isDefault : style.id === id));
  }

  get #selected(): CustomerMenuStyle | undefined {
    return this.#styleFor(this.choice);
  }

  #snapshot() {
    return { appearance: this.draft, name: this.copyName ?? "" };
  }

  #reset(choice: string | null): void {
    this.#fontRequests.clear();
    this.fontErrors = {};
    this.choice = choice;
    this.draft = this.#selected?.appearance ?? {};
    this.copyName = null;
    this.managing = undefined;
    this.refusal = undefined;
    this.#feedback.reset();
    this.#scope?.commit(this.#snapshot());
  }

  async #load(): Promise<void> {
    this.styles = undefined;
    this.loadError = undefined;
    try {
      const styles = await this.readApi.getCustomerStyles(this.menuId);
      if (!this.isConnected) return;
      this.styles = styles;
      if (this.open) this.#reset(this.styleId);
    } catch (error) {
      if (this.isConnected) {
        this.loadError = error;
        this.styles = null;
      }
    }
  }

  async #choose(value: string): Promise<void> {
    const choice = value === defaultChoice ? null : value;
    if (this.busy || this.choice === choice) return;
    const proceed = () => this.#reset(choice);
    const leave = leaveCoordinatorFor(this);
    if (leave) await leave.request({ scopes: [this], reason: "navigation", proceed });
    else proceed();
    this.requestUpdate();
  }

  #edit<K extends keyof Draft>(key: K, value: Draft[K]): void {
    if (this.busy) return;
    this.draft = { ...this.draft, [key]: value };
    this.#feedback.dismiss(key, "_form");
    this.#scope?.changed();
  }

  #invalid(key: Color): boolean {
    const value = this.draft[key];
    return value !== undefined && !isStoredColor(value);
  }

  readonly #beforeClose = async (reason: LeaveReason): Promise<boolean> => {
    if (this.busy) return false;
    const leave = leaveCoordinatorFor(this);
    return (
      !leave || (await leave.request({ scopes: [this], reason, proceed() {} })) === "proceeded"
    );
  };

  async #checkColours(): Promise<boolean> {
    this.#feedback.press(...colors, "_form");
    if (!colors.some((key) => this.#invalid(key))) return true;
    await this.#feedback.focus(this.renderRoot);
    return false;
  }

  #use(): void {
    const style = this.#selected;
    if (!style || this.busy || this.choice === this.styleId) return;
    this.#finish({ action: "pick", styleId: this.choice, style });
  }

  async #startCopy(): Promise<void> {
    if (this.#fontRequests.size || this.busy || !(await this.#checkColours())) return;
    this.refusal = undefined;
    this.#namingWithPaper = this.#showingPaper;
    this.copyName = "";
    await this.updateComplete;
    this.renderRoot
      .querySelector<HTMLElement>('[name="name"]')
      ?.focus({ preventScroll: this.#namingWithPaper });
  }

  async #startManaging(action: CustomerMenuStyleCommand["action"]): Promise<void> {
    const style = this.#selected;
    if (this.busy || !style) return;
    if (action === "delete" && this.styleId !== this.savedStyleId && style.id === this.styleId) {
      this.refusal = { code: "customer_menu.style_staged" };
      this.#feedback.newRefusal();
      return;
    }
    const proceed = () => {
      this.#namingWithPaper = action === "rename" && this.#showingPaper;
      this.managing = action;
      this.copyName = action === "rename" ? style.name : null;
      this.refusal = undefined;
      this.#feedback.reset();
      this.#scope?.commit(this.#snapshot());
    };
    const leave = leaveCoordinatorFor(this);
    if (
      leave &&
      (await leave.request({ scopes: [this], reason: "navigation", proceed })) !== "proceeded"
    )
      return;
    if (!leave) proceed();
    if (action === "delete") return;
    await this.updateComplete;
    this.renderRoot
      .querySelector<HTMLElement>(action === "rename" ? '[name="name"]' : "[data-style-cancel]")
      ?.focus({ preventScroll: this.#namingWithPaper });
  }

  async #manage(): Promise<void> {
    const action = this.managing;
    const style = this.#selected;
    if (this.busy || !action || !style) return;
    const name = this.copyName?.trim() ?? "";
    if (action === "rename" && (!name || style.name === name)) return;
    this.busy = true;
    this.refusal = undefined;
    let styles: CustomerMenuStyle[];
    try {
      styles = await this.api.manageCustomerStyle(
        this.menuId,
        style.id,
        action === "rename" ? { action, name } : { action },
      );
    } catch (error) {
      if (this.isConnected) {
        this.refusal = error;
        this.#feedback.newRefusal();
        if (fieldOf(error) === "name") await this.#feedback.focus(this.renderRoot);
      }
      return;
    } finally {
      this.busy = false;
    }
    if (!this.isConnected) return;
    this.styles = styles;
    this.#reset(action === "delete" ? this.styleId : this.choice);
    if (action === "make-default") {
      this.dispatchEvent(
        new CustomEvent("customer-style-default-changed", {
          detail: this.#styleFor(null)?.appearance ?? style.appearance,
          bubbles: true,
          composed: true,
        }),
      );
    }
    await this.updateComplete;
    this.renderRoot.querySelector<HTMLElement>('[name="customer-menu-style"]')?.focus();
  }

  #managementMessage(): string {
    const name = this.#selected?.name ?? "";
    const names =
      this.styles?.find(({ isDefault }) => isDefault)?.defaultMenus?.map(({ name }) => name) ?? [];
    return names.length
      ? fill("customer_menu.style.default_prompt_menus", { name, menus: formatNames(names) })
      : fill("customer_menu.style.default_prompt", { name });
  }

  #formRefusal(): string {
    const code = codeOf(this.refusal);
    if (code === "customer_menu.style_staged")
      return fill("customer_menu.style.delete_staged", { name: this.#selected?.name ?? "" });
    const names = (this.refusal as { params?: { menus?: unknown } }).params?.menus;
    if (
      Array.isArray(names) &&
      names.length &&
      (code === "customer_menu.style_in_use" || code === "customer_menu.style_is_default")
    )
      return fill(
        code === "customer_menu.style_is_default"
          ? "customer_menu.style.delete_default_used"
          : "customer_menu.style.delete_in_use",
        {
          menus: formatNames(names),
        },
      );
    return codeMessage(code);
  }

  async #save(): Promise<void> {
    const style = this.#selected;
    if (this.#fontRequests.size || this.busy || !style) return;
    const name = this.copyName?.trim();
    if (name === undefined) {
      if (saveActionState(this.#scope).unchanged || !(await this.#checkColours())) return;
    } else if (!name) return;
    this.busy = true;
    this.refusal = undefined;
    let saved: CustomerMenuStyle;
    try {
      const { headingFontFile, textFontFile, ...appearance } = this.draft;
      const upload = (font: DraftFont | null | undefined) =>
        font === null
          ? null
          : font?.base64 === undefined
            ? undefined
            : { name: font.name, base64: font.base64 };
      const heading = upload(headingFontFile);
      const text = upload(textFontFile);
      saved = await this.api.saveCustomerStyle(
        this.menuId,
        style.id,
        {
          ...appearance,
          ...(heading !== undefined && { headingFontFile: heading }),
          ...(text !== undefined && { textFontFile: text }),
        },
        name,
      );
    } catch (error) {
      this.busy = false;
      if (this.isConnected) {
        this.refusal = error;
        this.#feedback.newRefusal();
        const field = fieldOf(error);
        if (
          field === "name" ||
          (name === undefined &&
            (field === "logoImage" || CUSTOMER_MENU_FONT_FIELDS.some((key) => key === field)))
        )
          await this.#feedback.focus(this.renderRoot);
      }
      return;
    }
    this.busy = false;
    if (!this.isConnected) return;
    const styles = this.styles ?? [];
    this.styles =
      name === undefined
        ? styles.map((row) => (row.id === saved.id ? saved : row))
        : [...styles, saved];
    this.#finish({
      action: name === undefined ? "edit" : "copy",
      styleId: name === undefined ? this.choice : saved.id,
      style: saved,
    });
  }

  #finish(change: CustomerStyleChange): void {
    this.#scope?.commit(this.#snapshot());
    this.dispatchEvent(
      new CustomEvent("customer-style-change", {
        detail: change,
        bubbles: true,
        composed: true,
      }),
    );
    this.modal.closeAfter("saved");
  }

  #color(key: Color, color: string, error: string, warning?: string) {
    const label = t(`customer_menu.style.${key}`);
    return html`<div>
      ${colourValueField({
        colour: color,
        code: this.draft[key] ?? "",
        name: key,
        pickerName: `${key}-picker`,
        label: fill("appearance.pick_colour", { value: label }),
        codeLabel: label,
        defaultHint: fill("appearance.default_colour", { value: color.toUpperCase() }),
        clearLabel: fill("appearance.clear_colour", { value: label }),
        error,
        busy: this.busy,
        clear: () => this.#edit(key, undefined),
        pick: (value) => this.#edit(key, value),
        type: (text) => this.#edit(key, text.toLowerCase() || undefined),
      })}
      <div role="status">
        ${warning ? html`<p class="warning"><wt-icon name="warning"></wt-icon><span>${warning}</span></p>` : nothing}
      </div>
    </div>`;
  }

  async #loadFont(key: CustomerMenuFontField, file?: File): Promise<void> {
    if (!file || this.busy) return;
    const request = Symbol();
    this.#fontRequests.set(key, request);
    this.fontErrors = { ...this.fontErrors, [key]: undefined };
    this.#feedback.dismiss(key, "_form");
    const refuse = (reason: "too_large" | "invalid" | "unreadable") => {
      if (this.#fontRequests.get(key) === request)
        this.fontErrors = {
          ...this.fontErrors,
          [key]:
            reason === "too_large"
              ? fill("customer_menu.style.font_too_large", { size: fontLimit() })
              : t(`customer_menu.style.font_${reason}`),
        };
    };
    try {
      if (file.size > CUSTOMER_MENU_FONT_MAX_BYTES) {
        refuse("too_large");
        return;
      }
      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      if (!isCustomerMenuFontFile(bytes)) {
        refuse("invalid");
        return;
      }
      const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", buffer));
      const hash = Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
      await new FontFace(menuFontFamily(hash), buffer).load();
      if (this.#fontRequests.get(key) !== request) return;
      const base64 = btoa(bytes.reduce((text, byte) => text + String.fromCharCode(byte), ""));
      this.#edit(key, { hash, name: file.name, file, base64 });
    } catch {
      refuse("unreadable");
    } finally {
      if (this.#fontRequests.get(key) === request) this.#fontRequests.delete(key);
      this.requestUpdate();
    }
  }

  #font(key: Font, refusal = "") {
    const field = `${key}File` as const;
    const font = this.draft[field];
    return html`<div>
      <wt-combobox
        name=${key}
        label=${t(`customer_menu.style.${key}`)}
        .value=${font ? "uploaded" : (this.draft[key] ?? "system")}
        .options=${[
          { value: "system", label: t("appearance.typeface.system") },
          { value: "serif", label: t("appearance.typeface.serif") },
          { value: "noto-sans", label: "Noto Sans" },
          ...(font ? [{ value: "uploaded", label: font.name }] : []),
        ]}
        search="never"
        ?disabled=${this.busy}
        @wt-change=${(event: CustomEvent<{ value: Draft[Font] | "uploaded" }>) => {
          event.stopPropagation();
          if (event.detail.value === "uploaded") return;
          this.#fontRequests.delete(field);
          this.fontErrors = { ...this.fontErrors, [field]: undefined };
          if (font) this.#edit(field, null);
          this.#edit(key, event.detail.value);
        }}
      ></wt-combobox>
      <wt-file-input
        compact
        name=${field}
        label=${t(`customer_menu.style.${key}Upload`)}
        accept=".woff2,font/woff2"
        .locale=${currentLocale()}
        .copy=${{
          drop: t("customer_menu.style.font_drop"),
          choose: t(font ? "customer_menu.style.font_replace" : "customer_menu.style.font_choose"),
          replace: t("customer_menu.style.font_replace"),
          previewAlt: "",
        }}
        .hint=${fill("customer_menu.style.font_format", { size: fontLimit() })}
        .error=${this.fontErrors[field] ?? refusal}
        .files=${font?.file ? [font.file] : []}
        ?disabled=${this.busy}
        @wt-change=${(event: CustomEvent<{ files: File[] }>) => {
          event.stopPropagation();
          void this.#loadFont(field, event.detail.files[0]);
        }}
      ></wt-file-input>
    </div>`;
  }

  #displayChoice(key: DisplayChoice, off: string, on: string) {
    return html`<wt-segmented-control
      name=${key}
      label=${t(`customer_menu.style.${key}`)}
      .value=${this.draft[key] ? "on" : "off"}
      .options=${[
        { value: "off", label: off },
        { value: "on", label: on },
      ]}
      ?disabled=${this.busy}
      @wt-change=${(event: CustomEvent<{ value: string }>) => {
        event.stopPropagation();
        this.#edit(key, event.detail.value === "on");
      }}
    ></wt-segmented-control>`;
  }

  #content(
    errors: Partial<Record<Color | CustomerMenuFontField, string>>,
    logoError: string,
    paperNaming: boolean,
  ) {
    const selected = this.#selected;
    if (!selected) {
      return this.styles !== undefined
        ? dashboardReadNotice(
            this.loadError,
            () => this.#load(),
            t("customer_menu.style.load_error"),
          )
        : this.#firstRead.render();
    }
    if (this.#previewDraft?.source !== this.draft) {
      const appearance = { ...this.draft };
      for (const key of colors) if (this.#invalid(key)) delete appearance[key];
      this.#previewDraft = { source: this.draft, appearance };
    }
    const valid = this.#previewDraft.appearance;
    const prepared = prepareMenuAppearance(WAITRON_DEFAULTS, valid)!;
    const tokens = prepared.tokens;
    const page = tokens["--wt-color-bg"]!;
    const text = tokens["--wt-color-text"]!;
    const heading = tokens["--wt-menu-heading-color"] ?? tokens["--wt-color-primary-text"]!;
    const affected = selected.affectedMenus.map(({ name }) => name);
    const names = formatNames(affected);
    return html`<div class="layout">
      <div class="fields" ?inert=${paperNaming}>
        <div class="style-choice">
          <wt-combobox
            name="customer-menu-style"
            label=${t("customer_menu.style.open")}
            search="never"
            .value=${live(this.choice ?? defaultChoice)}
            .options=${[
              { value: defaultChoice, label: t("customer_menu.style.venue_default"), fixed: true },
              ...(this.styles ?? []).map((style) => ({ value: style.id, label: style.name })),
            ]}
            ?disabled=${this.busy}
            @wt-change=${(event: CustomEvent<{ value: string }>) => {
              event.stopPropagation();
              void this.#choose(event.detail.value);
            }}
          ></wt-combobox>
          <div class="style-controls">
            <wt-button
              variant="secondary"
              ?disabled=${this.busy}
              @click=${() => void this.#startManaging("rename")}
              >${t("customer_menu.style.rename_open")}</wt-button
            >
            <wt-button
              variant="secondary"
              ?disabled=${this.busy || selected.isDefault}
              @click=${() => void this.#startManaging("make-default")}
              >${t("customer_menu.style.make_default")}</wt-button
            >
            <wt-button
              variant="secondary"
              ?disabled=${this.busy}
              @click=${() => void this.#startManaging("delete")}
              >${t("customer_menu.style.delete_open")}</wt-button
            >
          </div>
          ${this.#swatches(tokens)}
          ${names ? html`<span class="style-label">${fill("customer_menu.style.affected", { menus: names })}</span>` : nothing}
        </div>
        <fieldset class="logo-field">
          <legend>${t("appearance.logo")}</legend>
          <dashboard-image-upload
            name="logoImage"
            venue-logo
            .api=${this.api}
            .image=${this.draft.logoImage ?? null}
            .draftParent=${this.#scope?.id}
            .disabled=${this.busy}
            .invalid=${Boolean(logoError)}
            @image-changed=${(event: CustomEvent<{ image: string | null }>) => {
              event.stopPropagation();
              this.#edit("logoImage", event.detail.image);
            }}
          ></dashboard-image-upload>
          ${logoError ? html`<p class="error" data-field-error="logoImage">${logoError}</p>` : nothing}
        </fieldset>
        <div class="fonts">
          ${this.#font("headingFont", errors.headingFontFile)}
          ${this.#font("textFont", errors.textFontFile)}
        </div>
        <p>${t("customer_menu.style.font_license")}</p>
        ${this.#color("pageColor", page, errors.pageColor ?? "")}
        ${this.#color("textColor", text, errors.textColor ?? "", contrastRatio(text, page) < 4.5 ? t("customer_menu.style.text_contrast") : undefined)}
        ${this.#color("headingColor", heading, errors.headingColor ?? "", contrastRatio(heading, page) < 4.5 ? t("customer_menu.style.heading_contrast") : undefined)}
        ${this.#displayChoice("uppercaseNames", t("customer_menu.style.plain"), t("customer_menu.style.capitals"))}
        ${this.#displayChoice("dishLines", t("customer_menu.style.no_lines"), t("customer_menu.style.between_dishes"))}
      </div>
      <dashboard-menu-online-preview
        class="preview"
        .api=${this.readApi}
        .menuId=${this.menuId}
        .defaultLanguage=${this.defaultLanguage}
        .photos=${this.photos}
        .print=${this.print}
        .standaloneSet=${this.standaloneSet}
        .printAppearance=${valid}
        .fontSource=${this.#fontSource}
        .previewHref=${this.previewHref}
        .openPreview=${this.openPreview}
        .draftAppearance=${prepared}
      ></dashboard-menu-online-preview>
    </div>`;
  }

  #swatches(tokens: Readonly<Record<string, string>>) {
    const swatches = [
      tokens["--wt-color-bg"],
      tokens["--wt-menu-heading-color"] ?? tokens["--wt-color-primary-text"],
      tokens["--wt-color-text"],
    ];
    return html`<span class="swatches" aria-hidden="true">
      ${swatches.map((color) => html`<span style=${`background-color: ${color}`}></span>`)}
    </span>`;
  }

  #card() {
    const style = this.#styleFor(this.styleId);
    const tokens =
      prepareMenuAppearance(WAITRON_DEFAULTS, style?.appearance)?.tokens ?? WAITRON_DEFAULTS.light;
    return html`<div class="style-card">
      <div>
        <span class="style-label">${t("customer_menu.style.open")}</span>
        ${
          style
            ? html`<div class="style-name">
                <strong>${style.name}</strong>${this.#swatches(tokens)}
              </div>`
            : nothing
        }
      </div>
      <wt-button
        variant="secondary"
        ?disabled=${this.disabled || this.styles === undefined}
        @click=${() => {
          this.#reset(this.styleId);
          this.open = true;
          if (this.styles) void this.#load();
        }}
        >${t("customer_menu.style.change")}</wt-button
      >
    </div>`;
  }

  override render() {
    return html`${this.#card()}${this.open ? this.#editor() : nothing}${this.#deleteQuestion()}`;
  }

  #deleteQuestion() {
    const target = this.managing === "delete" ? this.#selected : undefined;
    const code = codeOf(this.refusal);
    const blocked =
      code === "customer_menu.style_in_use" || code === "customer_menu.style_is_default";
    return html`<wt-delete-dialog
      .open=${target !== undefined}
      .impact=${
        target
          ? {
              target,
              ends: [],
              removes: [],
              refusals: blocked ? [{ code, params: {}, targets: [] }] : [],
            }
          : null
      }
      .copy=${{
        heading: fill("customer_menu.style.delete_prompt", { name: target?.name ?? "" }),
        summary: () => ({
          sentence: "",
          ends: [],
          irreversible: blocked ? undefined : t("action.delete_warning"),
        }),
        ends: "",
        refusals: t("action.delete_blocked"),
        cancel: t("action.cancel"),
        confirm: t("action.delete"),
        retry: "",
        loading: "",
        refusal: () => this.#formRefusal(),
      }}
      .actionError=${target && this.refusal && !blocked ? this.#formRefusal() : ""}
      .confirmDisabled=${blocked}
      .submitting=${this.busy}
      @wt-close=${() => this.#reset(this.choice)}
      @wt-delete-confirm=${() => void this.#manage()}
    ></wt-delete-dialog>`;
  }

  #editor() {
    const action = saveActionState(this.#scope);
    const editorRefusal = this.managing === "delete" ? undefined : this.refusal;
    const refusalField = editorRefusal ? fieldOf(editorRefusal) : undefined;
    const colorRefusal = colors.find((key) => key === refusalField);
    const fontField = CUSTOMER_MENU_FONT_FIELDS.find((key) => key === refusalField);
    const fontError =
      fontField && this.#feedback.shows(fontField) ? t("customer_menu.style.font_invalid") : "";
    const fontHidden = this.copyName !== null && !this.#namingWithPaper;
    const errors = Object.fromEntries(
      colors.flatMap((key) =>
        this.#feedback.attempted && this.#invalid(key)
          ? [[key, t("form.invalid_colour_code")]]
          : key === colorRefusal && this.#feedback.shows(key)
            ? [[key, codeMessage(codeOf(this.refusal))]]
            : [],
      ),
    );
    if (fontField && fontError && !fontHidden) errors[fontField] = fontError;
    const nameError =
      refusalField === "name" && this.#feedback.shows("name")
        ? codeMessage(codeOf(this.refusal))
        : "";
    const logoError =
      refusalField === "logoImage" && this.#feedback.shows("logoImage")
        ? t("customer_menu.style.logo_missing")
        : "";
    const logoFieldError = this.copyName === null ? logoError : "";
    const formError =
      logoError && this.copyName !== null
        ? logoError
        : fontError && fontHidden
          ? fontError
          : editorRefusal &&
              !colorRefusal &&
              !logoError &&
              !fontField &&
              refusalField !== "name" &&
              this.#feedback.shows("_form")
            ? this.#formRefusal()
            : undefined;
    const error = this.#feedback.message(
      { ...errors, name: nameError, logoImage: logoFieldError, _form: formError },
      new Set([
        ...Object.keys(errors),
        ...(nameError ? ["name"] : []),
        ...(logoFieldError ? ["logoImage"] : []),
      ]),
    );
    const renaming = this.managing === "rename";
    const naming = this.copyName !== null;
    const paperNaming = naming && this.#namingWithPaper;
    const confirming = this.managing === "make-default";
    const use = !naming && !confirming && action.unchanged && this.choice !== this.styleId;
    const invalid = this.#feedback.attempted && colors.some((key) => this.#invalid(key));
    const name = this.copyName?.trim();
    const labels = {
      "make-default": "customer_menu.style.make_default",
      rename: "customer_menu.style.rename",
    } as const;
    const submitLabel =
      this.managing && this.managing !== "delete"
        ? labels[this.managing]
        : naming
          ? "customer_menu.style.create"
          : use
            ? "customer_menu.style.use"
            : "customer_menu.style.save";
    const cannotSubmit =
      this.#fontRequests.size > 0 ||
      (naming
        ? !name || (renaming && this.#selected?.name === name)
        : !confirming && !use && (action.unchanged || invalid));
    const variant = confirming || use || (naming && !renaming && name) ? "primary" : action.variant;
    const nameField = naming
      ? html`<wt-input
          name="name"
          class=${paperNaming ? "paper-name" : nothing}
          slot=${paperNaming ? "secondary" : nothing}
          label=${t("customer_menu.style.name")}
          required
          .value=${this.copyName ?? ""}
          .error=${nameError}
          ?disabled=${this.busy}
          @wt-change=${(event: CustomEvent<{ value: string }>) => {
            event.stopPropagation();
            this.copyName = event.detail.value;
            this.#feedback.dismiss("name", "_form");
            this.#scope?.changed();
          }}
        ></wt-input>`
      : nothing;
    return html`<wt-modal
      open
      size=${(confirming || renaming) && !(renaming && this.#namingWithPaper) ? "compact" : nothing}
      heading=${t("customer_menu.style.heading")}
      .beforeClose=${this.#beforeClose}
      .dismissible=${!this.busy}
      @keydown=${(event: KeyboardEvent) => {
        if (!confirming) submitOnEnter(event, this.renderRoot.querySelector("[data-save-style]"));
      }}
      @wt-close=${(event: Event) => {
        if (event.target !== event.currentTarget) return;
        event.stopPropagation();
        this.open = false;
        this.#reset(this.choice);
        this.#previewDraft = undefined;
      }}
    >
      ${
        confirming
          ? html`<p role="status">${this.#managementMessage()}</p>`
          : naming && !paperNaming
            ? nameField
            : this.#content(errors, logoFieldError, paperNaming)
      }
      <wt-form-actions slot="footer" .error=${error}>
        ${paperNaming ? nameField : nothing}
        <wt-button
          slot="cancel"
          data-style-cancel
          variant="secondary"
          ?disabled=${this.busy}
          @click=${() => {
            if (this.managing) this.#reset(this.choice);
            else if (!naming) void this.modal.requestClose("cancel");
            else {
              this.copyName = null;
              this.refusal = undefined;
              this.#feedback.reset();
              this.#scope?.changed();
            }
          }}
          >${t("action.cancel")}</wt-button
        >
        ${
          !naming && !confirming
            ? html`<wt-button
                variant=${!action.unchanged && this.#selected?.affectedMenus.length ? "primary" : "secondary"}
                ?disabled=${!this.#selected || this.busy || invalid}
                @click=${() => void this.#startCopy()}
                >${t("customer_menu.style.new")}</wt-button
              >`
            : nothing
        }
        <wt-button
          data-save-style
          variant=${variant}
          ?loading=${this.busy}
          ?disabled=${!this.#selected || this.busy || cannotSubmit}
          @click=${() => (this.managing ? void this.#manage() : use ? this.#use() : void this.#save())}
          >${t(submitLabel)}</wt-button
        >
      </wt-form-actions>
    </wt-modal>`;
  }
}
