import { invalidFieldsMessage } from "@waitron/dashboard-kit";
import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { keyed } from "lit/directives/keyed.js";
import {
  bottomMessage,
  baseStyles,
  draftScopeFor,
  focusFirstInvalid,
  leftToBrowser,
  saveActionState,
  submitOnEnter,
  type DraftScope,
  type LeaveCoordinator,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-icon.js";
import "@waitron/ui/src/components/wt-lozenge.js";
import "@waitron/ui/src/components/wt-segmented-control.js";
import "@waitron/ui/src/components/wt-slider.js";
import "@waitron/ui/src/components/wt-venue-logo.js";
import { liveMediaImage } from "@waitron/ui/src/live-media-image.js";
import {
  BACKGROUNDS,
  BUILT_IN_THEME_NAME,
  CORNER_CHOICES,
  MODES,
  THEME_COLOURS,
  WAITRON_CHOICES,
  canFixAll,
  fixAll,
  isTextScale,
  isTextWarning,
  normaliseChoices,
  sameText,
  type Background,
  type Corners,
  type DerivedTheme,
  type Mode,
  type TextSizeKey,
  type ThemeChoices,
  type ColourWarning,
  type ThemeColour,
  type ThemeLogo,
  type ThemeWarning,
} from "@waitron/ui-core/theme";
import { WAITRON_DEFAULTS, deriveTheme } from "@waitron/ui-core/theme/waitron";
import type { DashboardApi } from "../api/client.js";
import type { ThemeList, ThemeView } from "../api/email-theme-api.js";
import { guideHref } from "../help-guide.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { fill, t } from "../i18n/t.js";
import { colourValueField, colourValueStyles } from "../widgets/color-field.js";
import { fixLineStyles } from "../widgets/fix-line-styles.js";
import { repaintVenueTheme } from "../widgets/venue-theme-repaint.js";
import {
  codeInvalid,
  invalidHandCodes,
  TEXT_FIELDS,
  invalidTextCodes,
  isWaitronLook,
  openDraft,
  pickBrand,
  resetAllHand,
  setLogo,
  sameDraft,
  setBackground,
  setCorners,
  setHand,
  setTextScale,
  setTextSize,
  setTypeface,
  setWeight,
  typeCode,
  typeHandCode,
  typeTextSize,
  useWorkedOut,
  useWorkedOutText,
  waitronLook,
  type HandField,
  type TextField,
  type LookDraft,
} from "../widgets/look-draft.js";
import "../widgets/theme-advanced.js";
import "../widgets/theme-logo-field.js";
import type { HandAction, HandFixed, ThemeAdvanced } from "../widgets/theme-advanced.js";
import type { TextAction } from "../widgets/theme-text.js";
import { copyName } from "../widgets/theme-names.js";
import { settingsCard, settingsCardStyles, settingsRows } from "../widgets/settings-card.js";
import "../widgets/hard-to-read-dialog.js";
import "../widgets/theme-name-dialog.js";
import type { ThemeNameDialog } from "../widgets/theme-name-dialog.js";
import "../widgets/theme-preview.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import { themeHref, type ThemeEdit, type ThemesChanged } from "./themes-card.js";
import {
  brandFixLabel,
  brandFixedText,
  brandWarningText,
  fixAllText,
  handNames,
  keptNote,
  saveDialogLine,
  saveFixValue,
  savedWarningLine,
  textScaleLabel,
  textScaleRow,
  textNames,
  textScaleSpoken,
  textSizesLine,
} from "../widgets/theme-words.js";

const PRIMARY = "--wt-color-primary";

function fontFile({ upload }: LookDraft) {
  return upload && { name: upload.file.name, base64: upload.base64 };
}

type Editing = { id: string; name: string } | { id: null; from: "in-use" | "new" };
export interface LookEditing {
  id: string | null;
  saved?: true;
}

type Target = "save" | "save-as-new";
type LogoRefusal = { field: "logo.light" | "logo.dark"; message: string };
type LogoErrors = { light?: string; dark?: string };

function chip(colour: string): TemplateResult {
  return html`<span class="chip" aria-hidden="true" style="background:${colour}"></span>`;
}

function brandRow(view: ThemeView | undefined, choices: ThemeChoices): TemplateResult {
  const { brandColor } = choices;
  const brand =
    brandColor === null
      ? html`${chip(WAITRON_DEFAULTS.light[PRIMARY]!)}${t("appearance.brand_waitron")}`
      : html`${chip(brandColor)}${brandColor}`;
  const versions = MODES.flatMap((mode: Mode) => {
    const hand = choices.handSet[mode].primary;
    if (hand !== undefined) {
      const set = fill("appearance.saved_hand", { colour: hand });
      return [html` · ${t(`appearance.saved_fix_${mode}`)} ${chip(hand)}${set}`];
    }
    const shade =
      brandColor !== null && choices.brandFix[mode] ? view?.[mode]?.[PRIMARY] : undefined;
    return shade === undefined
      ? []
      : [html` · ${t(`appearance.saved_fix_${mode}`)} ${chip(shade)}${shade}`];
  });
  return html`${brand}${versions}`;
}

function logoRow(logo: ThemeLogo | null): TemplateResult | string {
  if (logo === null) return t("appearance.none");
  return html`<span class="logo-value"
    ><wt-venue-logo
      size="banner"
      alt=""
      light=${liveMediaImage(logo.light, "display")}
      dark=${logo.dark ? liveMediaImage(logo.dark, "display") : nothing}
    ></wt-venue-logo>
    <span class="logo-note"
      >${t(logo.dark ? "appearance.logo_dark_own" : "appearance.logo_dark_plate")}</span
    ></span
  >`;
}

const HAND_FIELDS: ReadonlySet<unknown> = new Set(
  MODES.flatMap((mode) => THEME_COLOURS.map((key): HandField => `handSet.${mode}.${key}`)),
);

function isHandField(field: unknown): field is HandField {
  return HAND_FIELDS.has(field);
}

type HandErrors = Readonly<Partial<Record<HandField, string>>>;
type TextErrors = Readonly<Partial<Record<TextField, string>>>;
type HandFixes = Readonly<Partial<Record<HandField, HandFixed>>>;

function sameErrors<K extends string>(
  a: Readonly<Partial<Record<K, string>>>,
  b: Readonly<Partial<Record<K, string>>>,
): boolean {
  const keys = Object.keys(a) as K[];
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
}

function withoutField(fixes: HandFixes, field: HandField): HandFixes {
  return Object.fromEntries(Object.entries(fixes).filter(([key]) => key !== field));
}

function isTextField(field: unknown): field is TextField {
  return (TEXT_FIELDS as readonly unknown[]).includes(field);
}

interface TextRefusal {
  readonly field: TextField;
  readonly message: string;
}

function savePromptLine(warning: ThemeWarning, choices: ThemeChoices, fixed?: ThemeChoices) {
  const line = saveDialogLine(warning, choices);
  const value = fixed === undefined ? undefined : saveFixValue(warning, choices, fixed);
  if (value === undefined) return line;
  const [before, after] = fill("appearance.dialog_fix_value", { value }).split("{action}");
  return html`${line} ${before}<strong>${t("appearance.fix_and_save")}</strong>${after}`;
}

@customElement("dashboard-look-card")
export class LookCard extends LitElement {
  static override styles = [
    baseStyles,
    settingsCardStyles,
    colourValueStyles,
    fixLineStyles,
    css`
      :host {
        display: block;
        min-width: 0;
      }
      .chip {
        display: inline-block;
        vertical-align: middle;
        width: var(--wt-space-4);
        height: var(--wt-space-4);
        margin-inline-end: var(--wt-space-2);
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-sm);
      }
      .chip:not(:first-child) {
        margin-inline-start: var(--wt-space-1);
      }
      wt-button.link::part(button) {
        font-weight: var(--wt-font-weight-normal);
        text-decoration: underline;
      }
      /* A link starting a line of its own lines its words up with the line above. */
      wt-button.link.flush::part(button) {
        padding-inline: 0;
      }
      /* The dark-screens link sits right under the "Buttons on dark screens" line. */
      .dark-lines {
        display: grid;
        min-width: 0;
      }
      .shows-on {
        border-block-start: 1px solid var(--wt-color-border);
        margin-block-start: var(--wt-space-4);
        padding-block-start: var(--wt-space-4);
      }
      .shows-on h3 {
        margin: 0;
        font-size: var(--wt-font-size-md);
      }
      .shows-on ul {
        display: flex;
        flex-wrap: wrap;
        gap: var(--wt-space-2);
        list-style: none;
        margin: var(--wt-space-2) 0;
        padding: 0;
      }
      .shows-on p {
        margin: var(--wt-space-2) 0;
        color: var(--wt-color-text-muted);
      }
      .shows-on a {
        color: var(--wt-color-primary-text);
        font-weight: var(--wt-font-weight-bold);
      }
      .guide-link {
        display: inline-flex;
        align-items: center;
        gap: var(--wt-space-1);
      }
      .guide-link wt-icon {
        flex: none;
        width: var(--wt-help-badge-target);
        height: var(--wt-help-badge-target);
        color: inherit;
      }
      /* The note moves under the logo whole rather than breaking around it. */
      .logo-value {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--wt-space-1) var(--wt-space-2);
      }
      .logo-note {
        color: var(--wt-color-text-muted);
      }
      .kept {
        margin: 0;
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }
      .sizes {
        margin: 0;
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }
      .editing-line {
        margin: 0 0 var(--wt-space-4);
        color: var(--wt-color-text-muted);
      }
      form {
        container-type: inline-size;
      }
      .fields {
        margin-block-end: var(--wt-space-4);
      }
      .editor {
        display: grid;
        gap: var(--wt-space-5);
        align-items: start;
      }
      .choices {
        display: grid;
        gap: var(--wt-space-4);
        min-width: 0;
      }
      dashboard-theme-preview {
        --wt-theme-preview-picker: block;
        --wt-theme-preview-other: none;
        --wt-theme-preview-columns: minmax(0, 1fr);
      }
      form > .reset {
        margin-block-end: var(--wt-space-2);
      }
      wt-form-actions > .reset {
        display: none;
      }
      /* Room on a phone for fonts wider than macOS's system font, such as Linux's DejaVu Sans. */
      @container (width < 300px) {
        form > wt-button::part(button),
        form > wt-form-actions > wt-button::part(button) {
          padding-inline: var(--wt-space-2);
        }
      }
      @container (min-width: 880px) {
        form > .reset {
          display: none;
        }
        wt-form-actions > .reset {
          display: inline-block;
        }
      }
      @container (min-width: 980px) {
        .editor {
          grid-template-columns: calc(8 * var(--wt-tap-min) + 2 * var(--wt-space-5)) minmax(0, 1fr);
        }
        .choices {
          grid-column: 1;
          grid-row: 1;
        }
        dashboard-theme-preview {
          --wt-theme-preview-picker: none;
          --wt-theme-preview-other: block;
          --wt-theme-preview-columns: repeat(2, minmax(0, 1fr));
          grid-column: 2;
          grid-row: 1;
        }
        @container (min-height: 700px) {
          dashboard-theme-preview {
            position: sticky;
            inset-block-start: var(--wt-space-4);
          }
        }
      }
    `,
  ];
  @property({ attribute: false }) api!: DashboardApi;
  @property({ attribute: false }) list: ThemeList | undefined;
  @property({ attribute: false }) canEdit = false;
  @property({ attribute: false }) editTheme?: (id: string) => void;
  @property({ attribute: false }) legalName = "";
  @property({ attribute: false }) canOpen: (screen: string) => boolean = () => false;
  @state() private draft?: LookDraft;
  @state() private submitted = false;
  @state() private refusedCode = "";
  @state() private refusedHand: HandField | "" = "";
  @state() private refusedLogo: LogoRefusal | null = null;
  @state() private refusedTextScale = "";
  @state() private refusedText: TextRefusal | null = null;
  @state() private actionError = "";
  @state() private submitting = false;
  @state() private asking = false;
  /** A fix taken under a row or by Fix all, per value, until the editor closes (Undo puts `from` back). */
  @state() private handFixed: HandFixes = {};
  @state() private showKeptNote = false;
  #handErrors: HandErrors = {};
  #textErrors: TextErrors = {};
  #logoErrorsFrom: LogoRefusal | null = null;
  #logoErrorsShown: LogoErrors = {};
  #editing?: Editing;
  #expected?: LookDraft;
  #derived?: DerivedTheme;
  #derivedFrom?: ThemeChoices;
  #scope?: DraftScope<LookDraft>;
  #leave?: LeaveCoordinator;
  #generation = 0;
  #target: Target = "save";
  /** Keys the Advanced section, so every edit session starts with it closed. */
  #session = 0;

  constructor() {
    super();
    new LocaleChangeController(this);
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.#generation++;
    this.#registerDraft();
  }
  override disconnectedCallback(): void {
    this.#generation++;
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#leave = undefined;
    this.submitting = false;
    super.disconnectedCallback();
  }
  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("canEdit") && !this.canEdit) this.#cancel();
    if (changed.has("list")) {
      this.#followName();
      this.#adopt();
    }
    this.#theme();
  }
  /** The draft's theme, derived again only when its choices have changed since the last call. */
  #theme(): DerivedTheme {
    const choices = this.draft?.choices;
    if (choices && choices !== this.#derivedFrom) {
      this.#derivedFrom = choices;
      this.#derived = deriveTheme(choices);
    }
    return this.#derived!;
  }
  get editing(): boolean {
    return this.#editing !== undefined;
  }

  closeFromAddress(): void {
    this.#cancel();
  }

  edit(target: ThemeEdit, opened?: () => void): void {
    if (!this.canEdit || this.submitting) return;
    let open: () => void;
    if ("kind" in target) {
      open = () => this.#begin({ id: null, from: "new" }, null);
    } else {
      const view = this.list?.themes.find((theme) => theme.id === target.id);
      if (!view) return;
      if (this.draft && this.#editing?.id === view.id) {
        this.#scrollIntoPlace();
        if (!this.#leave?.isDirty([this])) opened?.();
        return;
      }
      open = () => {
        // Deleted while the question was open, it still opens as last read (D19).
        const latest = this.list?.themes.find((theme) => theme.id === view.id) ?? view;
        this.#begin({ id: latest.id, name: latest.name }, latest.choices, latest.fontName);
      };
    }
    const leave = this.#leave;
    if (!this.#scope || !leave) {
      open();
      this.#scrollIntoPlace();
      opened?.();
      return;
    }
    // A Discard closes the editor through the scope's restore before `proceed`; closing it any
    // other way while the question is open disposes the scope, and the coordinator drops the answer.
    void leave.request({
      scopes: [this],
      reason: "navigation",
      proceed: () => {
        open();
        this.#scrollIntoPlace();
        opened?.();
      },
    });
  }
  #scrollIntoPlace(): void {
    this.scrollIntoView({ block: "start" });
  }
  #begin(editing: Editing, choices: ThemeChoices | null, fontName?: string): void {
    this.renderRoot.querySelector<ThemeAdvanced>("dashboard-theme-advanced")?.discardPending();
    this.#nameDialog()?.dismiss();
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#editing = editing;
    this.#expected = openDraft(choices, fontName, editing.id ?? undefined);
    this.draft = this.#expected;
    this.#session++;
    this.submitted = false;
    this.refusedCode = "";
    this.refusedHand = "";
    this.refusedLogo = null;
    this.refusedTextScale = "";
    this.refusedText = null;
    this.actionError = "";
    this.asking = false;
    this.handFixed = {};
    this.showKeptNote = false;
    this.#registerDraft();
    this.#announce({ id: editing.id });
  }
  #announce(detail: LookEditing): void {
    this.dispatchEvent(
      new CustomEvent<LookEditing>("look-editing", {
        detail,
        bubbles: true,
        composed: true,
      }),
    );
  }
  #changed(detail: ThemesChanged): void {
    this.dispatchEvent(
      new CustomEvent<ThemesChanged>("themes-changed", { detail, bubbles: true, composed: true }),
    );
  }
  #nameDialog(): ThemeNameDialog | null {
    return this.shadowRoot?.querySelector("dashboard-theme-name-dialog") ?? null;
  }
  /** Whether the editor's theme is the one every screen shows, by the latest read. */
  #inUse(editing: Editing): boolean {
    const inUse = this.list?.inUse;
    return editing.id === null ? editing.from === "in-use" && inUse === null : inUse === editing.id;
  }
  /** Keeps the last name the list gave the open theme, which outlives its deletion elsewhere (D19). */
  #followName(): void {
    const editing = this.#editing;
    if (!editing || editing.id === null) return;
    const name = this.list?.themes.find((theme) => theme.id === editing.id)?.name;
    if (name !== undefined) editing.name = name;
  }
  #adopt(): void {
    const editing = this.#editing;
    const expected = this.#expected;
    if (!this.draft || !editing || editing.id === null || !expected) return;
    if (!sameDraft(this.draft, expected)) return;
    const view = this.list?.themes.find((theme) => theme.id === editing.id);
    if (!view) return;
    const next = openDraft(view.choices, view.fontName, view.id);
    if (sameDraft(next, expected)) return;
    this.#expected = next;
    this.draft = next;
    this.#scope?.commit(next);
  }
  #registerDraft(): void {
    if (!this.isConnected || !this.draft || !this.#expected || this.#scope) return;
    const { coordinator, scope } = draftScopeFor<LookDraft>(this, {
      id: this,
      current: () => {
        const pick = this.renderRoot.querySelector<ThemeAdvanced>(
          "dashboard-theme-advanced",
        )?.pendingPick;
        return pick ? setHand(this.draft!, pick.mode, pick.key, pick.colour) : this.draft!;
      },
      snapshot: (value) => value,
      equal: sameDraft,
      restore: () => this.#cancel(),
    });
    this.#leave = coordinator;
    this.#scope = scope;
    scope.commit(this.#expected);
  }
  #cancel(saved?: true): void {
    const wasEditing = this.#editing !== undefined;
    this.#nameDialog()?.dismiss();
    this.#scope?.dispose();
    this.#scope = undefined;
    this.draft = undefined;
    this.#expected = undefined;
    this.#editing = undefined;
    this.submitted = false;
    this.refusedCode = "";
    this.refusedHand = "";
    this.refusedLogo = null;
    this.refusedTextScale = "";
    this.refusedText = null;
    this.actionError = "";
    this.asking = false;
    this.handFixed = {};
    this.showKeptNote = false;
    if (wasEditing) this.#announce(saved ? { id: null, saved } : { id: null });
  }
  #requestCancel(): void {
    if (this.submitting) return;
    this.#advanced().flush();
    const scope = this.#scope;
    if (!scope || !this.#leave) {
      this.#cancel();
      return;
    }
    void this.#leave.request({
      scopes: [this],
      reason: "cancel",
      proceed: () => {
        if (this.#scope === scope) this.#cancel();
      },
    });
  }
  /**
   * None is made while a save is under way. A pick still waiting for its frame goes first, so the
   * change lands on it (D17); that pick comes back through here with nothing left waiting.
   */
  #change(
    next: (draft: LookDraft) => LookDraft,
    {
      code = false,
      hand = false,
      notifyScope = true,
    }: { code?: boolean; hand?: boolean; notifyScope?: boolean } = {},
  ): void {
    if (!this.draft || this.submitting) return;
    this.#advanced().flush();
    const before = this.draft;
    const after = next(before);
    this.draft =
      after.upload && after.choices.text.family !== after.upload.face.family
        ? { ...after, upload: undefined, fontName: undefined }
        : after;
    if (code) this.refusedCode = "";
    if (hand && after !== before) this.refusedHand = "";
    if (after.choices.logo !== before.choices.logo) this.refusedLogo = null;
    if (after.choices.textScale !== before.choices.textScale) this.refusedTextScale = "";
    if (
      !sameText(after.choices.text, before.choices.text) ||
      !sameErrors(after.textCodes, before.textCodes)
    ) {
      this.refusedText = null;
    }
    if (handNames(after.choices).length === 0) this.showKeptNote = false;
    else if (
      after.choices.brandColor !== before.choices.brandColor ||
      after.choices.background !== before.choices.background
    ) {
      this.showKeptNote = true;
    }
    this.actionError = "";
    if (notifyScope) this.#scope?.changed();
  }
  #shown(draft: LookDraft, mode: Mode, key: ThemeColour): string {
    return draft.choices.handSet[mode][key]!;
  }
  #handNext(draft: LookDraft, action: HandAction): [LookDraft, HandFixes] {
    const fixes = this.handFixed;
    switch (action.kind) {
      case "pick":
        return [
          setHand(draft, action.mode, action.key, action.colour),
          withoutField(fixes, `handSet.${action.mode}.${action.key}`),
        ];
      case "type":
        return [
          typeHandCode(draft, action.mode, action.key, action.text),
          withoutField(fixes, `handSet.${action.mode}.${action.key}`),
        ];
      case "worked-out":
        return [
          useWorkedOut(draft, action.mode, action.key),
          withoutField(fixes, `handSet.${action.mode}.${action.key}`),
        ];
      case "fix": {
        const { mode, key, fix } = action;
        const record = { from: this.#shown(draft, mode, key), to: fix.toLowerCase() };
        return [setHand(draft, mode, key, fix), { ...fixes, [`handSet.${mode}.${key}`]: record }];
      }
      case "undo": {
        const field: HandField = `handSet.${action.mode}.${action.key}`;
        const record = fixes[field];
        if (record === undefined) return [draft, fixes];
        return [setHand(draft, action.mode, action.key, record.from), withoutField(fixes, field)];
      }
      case "reset-all":
        return [resetAllHand(draft), {}];
    }
  }
  #hand(action: HandAction): void {
    this.#change(
      (draft) => {
        const [next, fixes] = this.#handNext(draft, action);
        this.handFixed = fixes;
        return next;
      },
      // A frame only materialises the pick already counted by hand-pending; another changed()
      // would cancel a leave question that already includes it.
      { hand: true, notifyScope: action.kind !== "pick" },
    );
  }
  #textNext(draft: LookDraft, action: TextAction): LookDraft {
    switch (action.kind) {
      case "family":
        return {
          ...setTypeface(draft, action.family),
          upload: action.upload,
          fontName: action.upload?.file.name,
        };
      case "size":
        return typeTextSize(draft, action.key, action.text);
      case "weight":
        return setWeight(draft, action.key, action.weight);
      case "worked-out":
        return useWorkedOutText(draft, action.field);
      case "fix":
        return setTextSize(draft, action.key, action.px);
    }
  }
  #text(action: TextAction): void {
    this.#change((draft) => this.#textNext(draft, action));
  }
  /** Fix all, and Fix and save: each hand value it changes is recorded, keeping an earlier `from`. */
  #takeAllFixes(): void {
    this.#change((draft) => this.#allFixed(draft), { hand: true });
  }
  #allFixed(draft: LookDraft): LookDraft {
    const choices = fixAll(WAITRON_DEFAULTS, draft.choices);
    let fixes = this.handFixed;
    const handCodes = { light: { ...draft.handCodes.light }, dark: { ...draft.handCodes.dark } };
    for (const mode of MODES) {
      for (const key of THEME_COLOURS) {
        const to = choices.handSet[mode][key];
        if (to === undefined || to === draft.choices.handSet[mode][key]?.toLowerCase()) continue;
        const field: HandField = `handSet.${mode}.${key}`;
        fixes = {
          ...fixes,
          [field]: { from: fixes[field]?.from ?? this.#shown(draft, mode, key), to },
        };
        delete handCodes[mode][key];
      }
    }
    this.handFixed = fixes;
    const textCodes = Object.fromEntries(
      Object.entries(draft.textCodes).filter(
        ([key]) =>
          choices.text.size?.[key as TextSizeKey] === draft.choices.text.size?.[key as TextSizeKey],
      ),
    );
    return { ...draft, choices, handCodes, textCodes };
  }
  /** The same object while its content holds, so the 44-value section is not redrawn for nothing. */
  #errorsFor(draft: LookDraft): HandErrors {
    const errors: Partial<Record<HandField, string>> = {};
    if (this.submitted) {
      for (const field of invalidHandCodes(draft)) errors[field] = t("form.invalid_colour_code");
    }
    if (this.refusedHand) errors[this.refusedHand] = t("form.invalid_colour_code");
    if (!sameErrors(errors, this.#handErrors)) this.#handErrors = errors;
    return this.#handErrors;
  }
  /** The same object while its content holds, as `#errorsFor`. */
  #textErrorsFor(draft: LookDraft): TextErrors {
    const errors: Partial<Record<TextField, string>> = {};
    if (this.submitted) {
      for (const field of invalidTextCodes(draft)) errors[field] = t("appearance.bad_text_px");
    }
    if (this.refusedText) errors[this.refusedText.field] = this.refusedText.message;
    if (!sameErrors(errors, this.#textErrors)) this.#textErrors = errors;
    return this.#textErrors;
  }
  /** The same object while the refusal holds, so the field is not redrawn for nothing. */
  #logoErrors(): LogoErrors {
    const refused = this.refusedLogo;
    if (refused !== this.#logoErrorsFrom) {
      this.#logoErrorsFrom = refused;
      this.#logoErrorsShown =
        refused === null
          ? {}
          : { [refused.field === "logo.light" ? "light" : "dark"]: refused.message };
    }
    return this.#logoErrorsShown;
  }
  #advanced(): ThemeAdvanced {
    return this.renderRoot.querySelector<ThemeAdvanced>("dashboard-theme-advanced")!;
  }
  #setBrandFix(mode: Mode, taken: boolean): void {
    this.#change((d) => {
      const brandFix = Object.fromEntries(
        MODES.filter((m) => (m === mode ? taken : d.choices.brandFix[m])).map((m) => [m, true]),
      ) as ThemeChoices["brandFix"];
      return { ...d, choices: { ...d.choices, brandFix } };
    });
  }
  #brandLines(draft: LookDraft, busy: boolean): TemplateResult[] {
    const derived = this.#derived!;
    const lines = MODES.flatMap((mode: Mode) => {
      if (draft.choices.brandFix[mode]) {
        const fixed = html`<p class="undo-line">
          <span class="fixed-text" data-test="brand-fixed-${mode}"
            >${brandFixedText(mode, derived[mode][PRIMARY]!)} </span
          ><span class="dot" aria-hidden="true">· </span
          ><wt-button
            data-test="brand-undo-${mode}"
            class="link"
            variant="ghost"
            size="sm"
            ?disabled=${busy}
            @click=${() => this.#setBrandFix(mode, false)}
            >${t("appearance.undo")}</wt-button
          >
        </p>`;
        return [
          mode === "dark"
            ? html`<div class="dark-lines">${fixed}${this.#darkLine(draft, busy)}</div>`
            : fixed,
        ];
      }
      const warning = derived.warnings.find(
        (w): w is ColourWarning => w.field === "brandColor" && w.mode === mode,
      );
      if (!warning) return [];
      return [
        html`<p class="warning" data-test="brand-warning-${mode}">
            <wt-icon name="warning"></wt-icon><span>${brandWarningText(mode)}</span>
          </p>
          ${
            warning.fix === null
              ? nothing
              : html`<p class="fixed">
                  <wt-button
                    data-test="brand-fix-${mode}"
                    ?disabled=${busy}
                    @click=${() => this.#setBrandFix(mode, true)}
                    >${brandFixLabel(mode, warning.fix)}</wt-button
                  >
                </p>`
          }`,
      ];
    });
    return draft.choices.brandFix.dark ? lines : [...lines, this.#darkLine(draft, busy)];
  }
  /** The dark version's own Main buttons colour, or the way to pick one (D13). */
  #darkLine(draft: LookDraft, busy: boolean): TemplateResult {
    const own = draft.choices.handSet.dark.primary;
    if (own === undefined) {
      return html`<p class="fixed">
        <wt-button
          data-test="pick-dark"
          class="link flush"
          variant="ghost"
          ?disabled=${busy}
          @click=${() => void this.#advanced().reveal("dark", "primary")}
          >${t("appearance.pick_dark")}</wt-button
        >
      </p>`;
    }
    return html`<p class="undo-line">
      <span class="fixed-text" data-test="dark-own"
        >${fill("appearance.dark_own", { colour: own })} </span
      ><span class="dot" aria-hidden="true">· </span
      ><wt-button
        data-test="use-brand"
        class="link"
        variant="ghost"
        size="sm"
        ?disabled=${busy}
        @click=${() => this.#hand({ kind: "worked-out", mode: "dark", key: "primary" })}
        >${t("appearance.use_brand")}</wt-button
      >
    </p>`;
  }
  #keptNote(draft: LookDraft): TemplateResult | typeof nothing {
    const note = this.showKeptNote ? keptNote(draft.choices) : "";
    return note === "" ? nothing : html`<p class="kept" data-test="kept-note">${note}</p>`;
  }
  #useWaitronLook(): void {
    this.#change(
      () => {
        this.handFixed = {};
        this.showKeptNote = false;
        return waitronLook();
      },
      { code: true, hand: true },
    );
  }
  #fixAllLine(busy: boolean): TemplateResult | typeof nothing {
    const warnings = this.#derived!.warnings;
    if (warnings.filter((warning) => warning.fix !== null).length < 2) return nothing;
    const sizes = warnings.filter(isTextWarning).length;
    return html`<p class="warning">
      <wt-icon name="warning"></wt-icon
      ><span data-test="fix-all-line">${fixAllText(warnings.length - sizes, sizes)}</span>
      <wt-button
        data-test="fix-all"
        size="sm"
        ?disabled=${busy}
        @click=${() => this.#takeAllFixes()}
        >${t("appearance.fix_all")}</wt-button
      >
    </p>`;
  }
  async #save(target: Target): Promise<void> {
    if (!this.submitting) this.#advanced().flush();
    const draft = this.draft;
    if (this.submitting || !draft || !this.#editing) return;
    if (target === "save" && saveActionState(this.#scope).unchanged) return;
    this.#target = target;
    this.submitted = true;
    this.refusedCode = "";
    this.refusedHand = "";
    this.refusedLogo = null;
    this.refusedTextScale = "";
    this.refusedText = null;
    this.actionError = "";
    if (
      codeInvalid(draft) ||
      invalidHandCodes(draft).length > 0 ||
      invalidTextCodes(draft).length > 0
    ) {
      await this.#focusInvalid();
      return;
    }
    if (this.#theme().warnings.length > 0) this.asking = true;
    else await this.#send();
  }
  #fixAndSave(): void {
    if (this.submitting) return;
    this.#takeAllFixes();
    void this.#send();
  }
  async #send(): Promise<void> {
    const draft = this.draft;
    const editing = this.#editing;
    this.asking = false;
    if (this.submitting || !draft || !editing) return;
    if (editing.id === null || this.#target === "save-as-new") {
      this.#askName(draft, editing);
      return;
    }
    const generation = this.#generation;
    const scope = this.#scope;
    this.submitting = true;
    try {
      const choices = normaliseChoices(draft.choices);
      const file = fontFile(draft);
      const answer = file
        ? await this.api.saveTheme(editing.id, choices, file)
        : await this.api.saveTheme(editing.id, choices);
      if (generation !== this.#generation) return;
      if (this.list?.inUse === editing.id) repaintVenueTheme(this.api);
      this.#changed({ kind: "saved", theme: answer });
      if (scope === this.#scope) this.#cancel(true);
    } catch (error) {
      if (generation !== this.#generation || scope !== this.#scope) return;
      const code = codeOf(error);
      const field = (error as { params?: { field?: unknown } } | null)?.params?.field;
      this.submitting = false;
      const reason = (error as { params?: { reason?: unknown } } | null)?.params?.reason;
      const logoMessage =
        reason === "image_not_found"
          ? "appearance.logo_not_found"
          : reason === "dark_without_light"
            ? "appearance.logo_dark_without_light"
            : null;
      if (
        code === "theme.invalid" &&
        (field === "logo.light" || field === "logo.dark") &&
        logoMessage
      ) {
        this.refusedLogo = { field, message: t(logoMessage) };
        await this.#focusInvalid();
      } else if (code === "theme.invalid" && field === "textScale") {
        this.refusedTextScale = t("appearance.bad_text_size");
        await this.#focusInvalid();
      } else if (code === "theme.invalid" && isTextField(field)) {
        this.refusedText = {
          field,
          message: t(
            field.startsWith("text.size.")
              ? "appearance.bad_text_px"
              : "appearance.bad_text_choice",
          ),
        };
        await this.#focusInvalid();
      } else if (code === "theme.invalid" && field === "brandColor") {
        this.refusedCode = t("form.invalid_colour_code");
        await this.#focusInvalid();
      } else if (code === "theme.invalid" && isHandField(field)) {
        this.refusedHand = field;
        await this.#focusInvalid();
      } else this.actionError = codeMessage(code);
    } finally {
      if (generation === this.#generation) this.submitting = false;
    }
  }
  #askName(draft: LookDraft, editing: Editing): void {
    const choices = normaliseChoices(draft.choices);
    const scope = this.#scope;
    const asNew = editing.id !== null;
    this.#nameDialog()?.show({
      kind: asNew ? "save-as-new" : "first-save",
      name: asNew ? copyName(this.#name(editing)) : "",
      inUse: this.#inUse(editing),
      warningLines: deriveTheme(draft.choices).warnings.map((warning) =>
        saveDialogLine(warning, draft.choices),
      ),
      opener: this.#targetButton(),
      submit: async ({ name, inUse }) => {
        const generation = this.#generation;
        this.submitting = true;
        try {
          const created = await this.api.createTheme({
            name,
            theme: choices,
            inUse,
            ...(draft.upload && { fontFile: fontFile(draft)! }),
          });
          if (generation !== this.#generation) return;
          if (inUse) repaintVenueTheme(this.api);
          this.#changed({ kind: "created", theme: created, inUse });
          if (scope === this.#scope) this.#cancel(true);
        } finally {
          if (generation === this.#generation) this.submitting = false;
        }
      },
    });
  }
  #targetButton(): HTMLElement | null {
    return this.shadowRoot?.querySelector<HTMLElement>(`[data-test=${this.#target}]`) ?? null;
  }
  async #focusInvalid(): Promise<void> {
    await this.updateComplete;
    const form = this.shadowRoot!.querySelector("form");
    if (form) await focusFirstInvalid(form);
  }
  #dialog(draft: LookDraft): TemplateResult {
    const warnings = this.asking ? this.#derived!.warnings : [];
    const canFix = this.asking && canFixAll(WAITRON_DEFAULTS, draft.choices);
    const fixed = canFix ? fixAll(WAITRON_DEFAULTS, draft.choices) : undefined;
    return html`<dashboard-hard-to-read-dialog
      .open=${this.asking}
      .lines=${warnings.map((warning) => savePromptLine(warning, draft.choices, fixed))}
      .canFix=${canFix}
      .opener=${this.#targetButton()}
      @hard-to-read-back=${() => {
        this.asking = false;
      }}
      @hard-to-read-save-anyway=${() => void this.#send()}
      @hard-to-read-fix-and-save=${() => this.#fixAndSave()}
    ></dashboard-hard-to-read-dialog>`;
  }
  #resetButton(draft: LookDraft, busy: boolean, slot?: "start") {
    return html`<wt-button
      class="reset"
      slot=${slot ?? nothing}
      data-test="use-waitron"
      variant="secondary"
      ?disabled=${busy || isWaitronLook(draft)}
      @click=${() => this.#useWaitronLook()}
      >${t("appearance.use_waitron")}</wt-button
    >`;
  }
  #form(draft: LookDraft): TemplateResult {
    const editing = this.#editing!;
    const inUse = this.#inUse(editing);
    const name = this.#name(editing);
    const invalidBrand = codeInvalid(draft);
    const badForm =
      this.submitted &&
      (invalidBrand || invalidHandCodes(draft).length > 0 || invalidTextCodes(draft).length > 0);
    const codeError =
      this.submitted && invalidBrand ? t("form.invalid_colour_code") : this.refusedCode;
    const heldNote = invalidBrand
      ? fill("appearance.preview_held", {
          colour: draft.choices.brandColor ?? t("appearance.preview_waitron_colour"),
        })
      : "";
    const handErrors = this.#errorsFor(draft);
    const textErrors = this.#textErrorsFor(draft);
    const marked =
      Number(Boolean(codeError)) +
      Object.keys(handErrors).length +
      Object.keys(textErrors).length +
      Number(this.refusedLogo !== null) +
      Number(Boolean(this.refusedTextScale));
    const message = bottomMessage(this.actionError, invalidFieldsMessage(marked));
    const saveAction = saveActionState(this.#scope);
    const busy = this.submitting;
    return html`<p class="editing-line" data-test="editing-line">
        ${inUse ? fill("appearance.editing_in_use", { name }) : t("appearance.editing_not_in_use")}
      </p>
      <form
        @submit=${(event: Event) => {
          event.preventDefault();
          void this.#save("save");
        }}
        @keydown=${(event: KeyboardEvent) =>
          submitOnEnter(event, this.shadowRoot!.querySelector<HTMLElement>("[data-test=save]"))}
      >
        <div class="fields">
          <div class="editor">
            <dashboard-theme-preview
              .theme=${this.#derived!}
              .name=${name}
              .logo=${draft.choices.logo}
              .legalName=${this.legalName}
              .heldNote=${heldNote}
            ></dashboard-theme-preview>
            <div class="choices">
              <dashboard-theme-logo-field
                .api=${this.api}
                .logo=${draft.choices.logo}
                ?busy=${busy}
                .errors=${this.#logoErrors()}
                .draftParent=${this}
                @logo-change=${(event: CustomEvent<{ logo: ThemeLogo | null }>) => {
                  event.stopPropagation();
                  this.#change((d) => setLogo(d, event.detail.logo));
                }}
              ></dashboard-theme-logo-field>
              ${colourValueField({
                colour: draft.choices.brandColor ?? WAITRON_DEFAULTS.light[PRIMARY]!,
                code: draft.code,
                busy,
                error: codeError,
                name: "brandColor",
                pickerName: "brandColorPicker",
                label: fill("appearance.pick_colour", { value: t("appearance.brand") }),
                codeLabel: t("appearance.brand"),
                defaultHint: fill("appearance.default_brand_colour", {
                  colour: WAITRON_DEFAULTS.light[PRIMARY]!.toUpperCase(),
                }),
                clearLabel: fill("appearance.clear_colour", { value: t("appearance.brand") }),
                clear: () =>
                  this.#change((d) => pickBrand(d, null, this.#expected), { code: true }),
                pick: (colour) =>
                  this.#change((d) => pickBrand(d, colour, this.#expected), { code: true }),
                type: (text) =>
                  this.#change((d) => typeCode(d, text, this.#expected), { code: true }),
              })}
              ${invalidBrand ? this.#darkLine(draft, busy) : this.#brandLines(draft, busy)}
              ${this.#keptNote(draft)}
              <wt-segmented-control
                name="background"
                label=${t("appearance.background")}
                .options=${BACKGROUNDS.map((value) => ({
                  value,
                  label: t(`appearance.background.${value}`),
                }))}
                .value=${draft.choices.background}
                ?disabled=${busy}
                @wt-change=${(event: CustomEvent<{ value: Background }>) => {
                  event.stopPropagation();
                  this.#change((d) => setBackground(d, event.detail.value));
                }}
              ></wt-segmented-control>
              <wt-segmented-control
                name="corners"
                label=${t("appearance.corners")}
                .options=${CORNER_CHOICES.map((value) => ({
                  value,
                  label: t(`appearance.corners.${value}`),
                }))}
                .value=${draft.choices.corners}
                ?disabled=${busy}
                @wt-change=${(event: CustomEvent<{ value: Corners }>) => {
                  event.stopPropagation();
                  this.#change((d) => setCorners(d, event.detail.value));
                }}
              ></wt-segmented-control>
              <wt-slider
                name="textScale"
                label=${t("appearance.text_size")}
                min="100"
                max="130"
                step="5"
                marks
                continuous
                .value=${draft.choices.textScale}
                .format=${textScaleLabel}
                .markFormat=${String}
                .valueText=${textScaleSpoken}
                hint=${t("appearance.text_size_hint")}
                .error=${this.refusedTextScale}
                ?disabled=${busy}
                @wt-change=${(event: CustomEvent<{ value: number }>) => {
                  event.stopPropagation();
                  const { value } = event.detail;
                  if (!isTextScale(value)) return;
                  this.#change((d) => setTextScale(d, value));
                }}
              ></wt-slider>
              <p class="sizes" data-test="text-sizes">${textSizesLine(this.#derived!)}</p>
            </div>
          </div>
          ${keyed(
            this.#session,
            html`<dashboard-theme-advanced
              .draft=${draft}
              .derived=${this.#derived!}
              .errors=${handErrors}
              .textErrors=${textErrors}
              .fixed=${this.handFixed}
              ?busy=${busy}
              @hand-pending=${() => this.#scope?.changed()}
              @hand-change=${(event: CustomEvent<HandAction>) => {
                event.stopPropagation();
                this.#hand(event.detail);
              }}
              @text-change=${(event: CustomEvent<TextAction>) => {
                event.stopPropagation();
                this.#text(event.detail);
              }}
            ></dashboard-theme-advanced>`,
          )}
          ${invalidBrand ? nothing : this.#fixAllLine(busy)}
        </div>
        ${this.#resetButton(draft, busy)}
        <wt-form-actions .error=${message}>
          ${this.#resetButton(draft, busy, "start")}
          ${
            editing.id === null
              ? nothing
              : html`<wt-button
                  slot="secondary"
                  data-test="save-as-new"
                  variant="secondary"
                  ?disabled=${busy || badForm}
                  @click=${() => void this.#save("save-as-new")}
                  >${t("appearance.save_as_new")}</wt-button
                >`
          }
          <wt-button
            slot="secondary"
            data-test="cancel"
            variant="secondary"
            ?disabled=${busy}
            @click=${() => this.#requestCancel()}
            >${t("action.cancel")}</wt-button
          >
          <wt-button
            data-test="save"
            variant=${saveAction.variant}
            ?loading=${busy}
            ?disabled=${saveAction.unchanged || busy || badForm}
            @click=${() => void this.#save("save")}
            >${t("action.save")}</wt-button
          >
        </wt-form-actions>
      </form>
      ${this.#dialog(draft)}`;
  }

  #name(editing: Editing): string {
    if (editing.id === null) {
      return editing.from === "in-use" ? BUILT_IN_THEME_NAME : t("appearance.add_theme");
    }
    return editing.name;
  }
  #heading(editing: Editing): string {
    if (this.#inUse(editing)) return t("appearance.look");
    if (editing.id === null) return t("appearance.add_theme");
    return fill("appearance.edit_theme_heading", { name: this.#name(editing) });
  }

  override render() {
    const list = this.list;
    if (list === undefined) return nothing;
    return html`${this.#card(list)}<dashboard-theme-name-dialog></dashboard-theme-name-dialog>`;
  }
  #showsOn(): TemplateResult {
    const [before, after] = t("appearance.customer_menu_steps").split("{menus}");
    return html`<section class="shows-on" aria-labelledby="look-shows-on" data-test="look-shows-on">
      <h3 id="look-shows-on">${t("appearance.shows_on")}</h3>
      <ul role="list">
        <li><wt-lozenge tone="neutral">${t("appearance.shows_dashboard")}</wt-lozenge></li>
        <li><wt-lozenge tone="neutral">${t("appearance.shows_tills")}</wt-lozenge></li>
        <li><wt-lozenge tone="neutral">${t("appearance.shows_stations")}</wt-lozenge></li>
        <li><wt-lozenge tone="neutral">${t("appearance.shows_print")}</wt-lozenge></li>
      </ul>
      <p>${t("appearance.screen_choice")}</p>
      <p data-test="look-customer-menus">
        ${t("appearance.customer_menus")}${
          this.canOpen("menus")
            ? html` ${before}<a href="/menus">${t("nav.menus")}</a>${after}`
            : nothing
        }
      </p>
      <a class="guide-link" href=${guideHref("appearance.look")}
        ><wt-icon name="help" aria-hidden="true"></wt-icon>${t("help.guide_link")}</a
      >
    </section>`;
  }
  #card(list: ThemeList): TemplateResult {
    const draft = this.draft;
    if (draft) {
      return settingsCard({
        id: "look-card",
        heading: this.#heading(this.#editing!),
        editing: true,
        action: nothing,
        body: this.#form(draft),
      });
    }
    const view =
      list.inUse === null ? undefined : list.themes.find((theme) => theme.id === list.inUse);
    const choices = view?.choices ?? WAITRON_CHOICES;
    const warnings = view?.warnings ?? [];
    const colours = handNames(choices);
    const text = textNames(choices);
    return settingsCard({
      id: "look-card",
      heading: t("appearance.look"),
      editing: false,
      action: this.canEdit
        ? html`<wt-button
            data-test="edit"
            .href=${view && this.editTheme ? themeHref(view) : undefined}
            data-own-click
            @click=${(event: MouseEvent) => {
              if (view && this.editTheme) {
                if (leftToBrowser(event)) return;
                event.preventDefault();
                this.editTheme(view.id);
              } else if (view)
                this.#begin({ id: view.id, name: view.name }, view.choices, view.fontName);
              else this.#begin({ id: null, from: "in-use" }, WAITRON_CHOICES);
            }}
            >${t("action.edit")}</wt-button
          >`
        : nothing,
      body: html`
        ${settingsRows([
          {
            label: t("appearance.theme_in_use"),
            value: view?.name ?? BUILT_IN_THEME_NAME,
            dataTest: "saved-theme",
          },
          {
            label: t("appearance.logo"),
            value: logoRow(choices.logo),
            dataTest: "saved-logo",
          },
          {
            label: t("appearance.brand"),
            value: brandRow(view, choices),
            dataTest: "saved-brand",
          },
          {
            label: t("appearance.background"),
            value: t(`appearance.background.${choices.background}`),
            dataTest: "saved-background",
          },
          {
            label: t("appearance.corners"),
            value: t(`appearance.corners.${choices.corners}`),
            dataTest: "saved-corners",
          },
          {
            label: t("appearance.text_size"),
            value: textScaleRow(choices.textScale),
            dataTest: "saved-text-size",
          },
          ...(colours.length
            ? [
                {
                  label: t("appearance.colours_by_hand"),
                  value: colours.join(", "),
                  dataTest: "saved-hand",
                },
              ]
            : []),
          ...(text.length
            ? [
                {
                  label: t("appearance.text_by_hand"),
                  value: text.join(", "),
                  dataTest: "saved-text",
                },
              ]
            : []),
        ])}
        ${warnings.map(
          (warning) =>
            html`<p class="warning" data-test="saved-warning">
              <wt-icon name="warning"></wt-icon><span>${savedWarningLine(warning, choices)}</span>
            </p>`,
        )}
        ${this.#showsOn()}
      `,
    });
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-look-card": LookCard;
  }
}
