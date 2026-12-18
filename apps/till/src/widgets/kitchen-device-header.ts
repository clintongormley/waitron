import { LitElement, css, html, nothing, unsafeCSS, type TemplateResult } from "lit";
import { customElement, property, query, state } from "lit/decorators.js";
import {
  baseStyles,
  choiceGroupStyles,
  currentHelpMode,
  currentThemeChoice,
  HelpModeController,
  LOCKUP_ASPECT,
  menuChoices,
  setHelpMode,
  THEME_SELECTED_EVENT,
  themeChoices,
  ThemeChoiceController,
  type WtRowActions,
} from "@waitron/ui";
import { languageDisplayName } from "@waitron/shared";
import { registerIcons } from "@waitron/ui/src/components/wt-icon.js";
import "@waitron/ui/src/components/wt-language-chooser.js";
import "@waitron/ui/src/components/wt-lozenge.js";
import "@waitron/ui/src/components/wt-menu-row.js";
import { actionChoiceStyles } from "@waitron/ui/src/components/wt-row-actions.js";
import "@waitron/ui/src/components/wt-waitron-lockup.js";
import type { TillApi } from "../api/client.js";
import { trackDialog } from "./track-dialog.js";
import type { GuideLink } from "../help-guide.js";
import { helpText } from "../i18n/help-strings.js";
import { currentLocale, t } from "../i18n/t.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import { PHONE_WIDTH } from "./chooser-styles.js";
import { oncePerFrame } from "./edge-fade.js";
import { helpBadge, kitchenHelpStyles } from "./help-badge.js";
import { screenMenuIcon, screenMenuIconStyles } from "./screen-menu-icon.js";
import { themeLabels } from "./theme-chooser.js";

export const boardScales = { normal: 1, large: 1.15, extra: 1.3 };
export type BoardSize = keyof typeof boardScales;
export interface KitchenHeaderControls {
  switching?: string;
  size?: BoardSize;
  pickSize?(size: BoardSize): void;
  loadLocales: () => Promise<{ code: string; label: string }[]>;
  canChooseDevice: boolean;
  account?: { api: TillApi; clockingAvailable: boolean; sayDone(words: string): void };
  stations?: { summary: string; open(opener: HTMLElement): void };
}

export interface KitchenHeaderBoard {
  controls: KitchenHeaderControls;
  heading: string;
  columnsGuide?: GuideLink;
  viewOnly?: boolean;
}

registerIcons({
  "kitchen-columns": "M1 3h4v10H1z m1 1v8h2V4z M6 3h4v10H6z m1 1v8h2V4z M11 3h4v10h-4z m1 1v8h2V4z",
});

export function kitchenDeviceHeader(
  board: KitchenHeaderBoard,
  counts: string = "",
  stationAction: TemplateResult | typeof nothing = nothing,
) {
  return html`<till-kitchen-device-header .board=${board} .counts=${counts}>
    ${stationAction}
  </till-kitchen-device-header>`;
}

@customElement("till-kitchen-device-header")
export class TillKitchenDeviceHeader extends LitElement {
  static override styles = [
    baseStyles,
    actionChoiceStyles,
    kitchenHelpStyles,
    choiceGroupStyles,
    screenMenuIconStyles,
    css`
      :host {
        display: block;
        margin-block-end: var(--wt-space-1);
      }
      till-lock-screen {
        --wt-color-surface: var(--wt-dialog-surface);
        --wt-color-bg: var(--wt-dialog-surface);
      }
      [data-switching] {
        display: grid;
        align-items: center;
        min-height: 52px;
        padding-inline: var(--wt-space-5);
        margin-block-end: var(--wt-space-3);
        border-radius: var(--wt-radius-md);
        background: var(--wt-color-badge-neutral-tint);
        font-size: var(--wt-font-size-lg);
        font-weight: var(--wt-font-weight-bold);
      }
      header {
        display: grid;
        grid-template-columns: auto minmax(0, auto) minmax(0, 1fr) repeat(3, auto);
        grid-template-rows: minmax(68px, auto);
        grid-template-areas: "logo title info station columns menu";
        align-items: center;
        column-gap: var(--wt-space-4);
      }
      header:where([data-count-below]) {
        grid-template-areas: "logo title . station columns menu" "info info info info info info";
      }
      header[data-title-below] {
        grid-template-areas: "logo . . station columns menu" "title title title title title title" "info info info info info info";
      }
      wt-waitron-lockup {
        grid-area: logo;
        block-size: 26px;
        inline-size: calc(26px * ${unsafeCSS(LOCKUP_ASPECT)});
      }
      h1 {
        grid-area: title;
        margin: 0;
        font-size: var(--wt-font-size-kitchen-dish);
        white-space: nowrap;
        overflow: hidden;
      }
      header[data-title-below] h1 {
        white-space: normal;
        overflow-wrap: anywhere;
      }
      .info {
        grid-area: info;
        margin: 0;
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-lg);
        white-space: nowrap;
        overflow: hidden;
      }
      .station {
        grid-area: station;
      }
      .columns {
        grid-area: columns;
        --wt-action-font-size: var(--wt-font-size-lg);
      }
      .view-only {
        grid-area: columns;
        justify-self: end;
      }
      .columns wt-button::part(button),
      wt-row-actions::part(trigger) {
        min-block-size: 48px;
        min-inline-size: 48px;
      }
      wt-row-actions {
        grid-area: menu;
        --wt-row-menu-min-width: 300px;
      }
      wt-row-actions::part(trigger) {
        border: var(--wt-field-line-width) solid var(--wt-color-border);
        background: var(--wt-color-surface);
      }
      wt-row-actions::part(popup) {
        width: min(300px, calc(100vw - 2 * var(--wt-space-2)));
      }
      till-lock-screen {
        --wt-page-padding: 0px;
        max-block-size: 80dvh;
        overflow: auto;
      }
      .size-choices-panel .choice-group {
        padding-inline: 0;
      }
      wt-segmented-control[name="size"]::part(button) {
        --wt-segmented-inline-padding: var(--wt-space-2);
      }
      .choices {
        padding: var(--wt-space-2);
      }
      @media ${unsafeCSS(PHONE_WIDTH)} {
        header {
          grid-template-columns: auto minmax(0, 1fr) auto auto;
          grid-template-rows: minmax(60px, auto);
          grid-template-areas: "logo title columns menu" "info info info info" "station station station station";
          column-gap: var(--wt-space-2);
        }
        header[data-title-below] {
          grid-template-areas: "logo . columns menu" "title title title title" "info info info info" "station station station station";
        }
        wt-waitron-lockup {
          block-size: 18px;
          inline-size: calc(18px * ${unsafeCSS(LOCKUP_ASPECT)});
        }
        h1 {
          font-size: var(--wt-font-size-xl);
        }
        .columns-label {
          display: none;
        }
      }
    `,
  ];

  @property({ attribute: false }) board!: KitchenHeaderBoard;
  @property() counts = "";
  @state() private visiting = false;
  @state() private choices?: "language" | "theme" | "size";
  @query("wt-row-actions") private menu!: WtRowActions;
  @query("header") private header!: HTMLElement;
  @query("h1") private titleElement!: HTMLElement;
  @query(".info") private countElement!: HTMLElement | null;

  readonly #placeText = oncePerFrame(() => {
    this.header.removeAttribute("data-title-below");
    this.header.removeAttribute("data-count-below");
    const title = this.titleElement;
    const count = this.countElement;
    const titleBelow = title.scrollWidth > title.clientWidth;
    this.header.toggleAttribute(
      "data-count-below",
      !titleBelow && count !== null && count.scrollWidth > count.clientWidth,
    );
    this.header.toggleAttribute("data-title-below", titleBelow);
  });
  readonly #resize = new ResizeObserver(this.#placeText.schedule);

  constructor() {
    super();
    new LocaleChangeController(this);
    new ThemeChoiceController(this);
    new HelpModeController(this);
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.#resize.observe(this);
  }

  override disconnectedCallback(): void {
    this.#resize.disconnect();
    this.#placeText.cancel();
    super.disconnectedCallback();
  }

  override updated(): void {
    this.#placeText.schedule();
  }

  #emit(type: string, detail?: unknown): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  #columns(guide: GuideLink) {
    const label = t("station.columns");
    return html`<span class="columns help-anchor help-inset">
      <wt-button
        data-columns-open
        variant="secondary"
        icon="kitchen-columns"
        aria-label=${label}
        @click=${(event: Event) => this.#emit("open-columns", { opener: event.currentTarget })}
        ><span class="columns-label">${label}</span></wt-button
      >${helpBadge("help.kitchen.columns", label, { guide })}
    </span>`;
  }

  #settings() {
    const locale = currentLocale();
    const theme = currentThemeChoice();
    const size = this.board.controls.size ?? "normal";
    const label = t("kitchen.size");
    const labels = themeLabels();
    return html`<wt-row-actions
      label=${t("shell.more")}
      opens-below
      stays-below
      @wt-row-actions-toggle=${(event: CustomEvent<{ open: boolean }>) => {
        if (!event.detail.open) this.choices = undefined;
      }}
    >
      ${screenMenuIcon}
      ${
        this.board.controls.account && !this.board.viewOnly
          ? html`<wt-menu-row
                action
                chevron
                data-kitchen-you
                label=${t("floor.menu_you")}
                description=${t("visit.kitchen")}
                @click=${() => (this.visiting = true)}
              ></wt-menu-row>
              <hr />`
          : nothing
      }
      <wt-menu-row
        action
        chevron
        data-keep-open
        data-kitchen-language
        label=${t("shell.language")}
        value=${languageDisplayName(locale, locale)}
        @click=${() => (this.choices = this.choices === "language" ? undefined : "language")}
      ></wt-menu-row>
      ${
        this.choices === "language"
          ? html`<div class="choices" data-keep-open>
              <wt-language-chooser
                layout="group"
                label=${t("shell.language")}
                active=${locale}
                .loadLocales=${this.board.controls.loadLocales}
                @wt-locale-selected=${() => this.menu.hide({ restoreFocus: true })}
              ></wt-language-chooser>
            </div>`
          : nothing
      }
      <wt-menu-row
        action
        chevron
        data-keep-open
        data-kitchen-theme
        label=${labels.theme}
        value=${labels[theme]}
        @click=${() => (this.choices = this.choices === "theme" ? undefined : "theme")}
      ></wt-menu-row>
      ${
        this.choices === "theme"
          ? html`<div class="choices" data-keep-open>
              ${themeChoices({
                active: theme,
                labels,
                shortDeviceLabel: t("theme.device_short"),
                layout: "group",
                onPick: (choice) => {
                  this.menu.hide({ restoreFocus: true });
                  this.#emit(THEME_SELECTED_EVENT, { choice });
                },
              })}
            </div>`
          : nothing
      }
      <wt-menu-row
        action
        chevron
        data-keep-open
        data-kitchen-size
        label=${label}
        value=${t(`kitchen.${size}`)}
        @click=${() => (this.choices = this.choices === "size" ? undefined : "size")}
      ></wt-menu-row>
      ${
        this.choices === "size"
          ? html`<div class="choices size-choices-panel" data-keep-open>
              ${menuChoices<BoardSize>({
                name: "size",
                label,
                active: size,
                layout: "group",
                reselect: true,
                choices: (Object.keys(boardScales) as BoardSize[]).map((value) => ({
                  value,
                  label: t(`kitchen.${value}`),
                })),
                onPick: (choice) => {
                  this.menu.hide({ restoreFocus: true });
                  this.board.controls.pickSize?.(choice);
                },
              })}
            </div>`
          : nothing
      }
      ${
        this.board.controls.stations
          ? html`<wt-menu-row
              action
              chevron
              data-kitchen-stations
              data-keep-open
              .label=${t("station.title")}
              .value=${this.board.controls.stations.summary}
              @click=${() => this.board.controls.stations!.open(this.menu)}
            ></wt-menu-row>`
          : nothing
      }
      <hr />
      <button
        type="button"
        data-row-choice
        data-kitchen-help
        aria-pressed=${String(currentHelpMode())}
        @click=${() => setHelpMode(!currentHelpMode())}
      >
        <wt-menu-row label=${helpText("help.label")} .check=${currentHelpMode()}></wt-menu-row>
      </button>
      <wt-menu-row
        action
        data-kitchen-about
        label=${t("about.title")}
        @click=${() => this.#emit("kitchen-about", { opener: this.menu })}
      ></wt-menu-row>
      ${
        this.board.controls.canChooseDevice
          ? html`<wt-menu-row
              action
              data-switch-device
              label=${t("device.switch")}
              @click=${() => this.#emit("switch-device")}
            ></wt-menu-row>`
          : nothing
      }
    </wt-row-actions>`;
  }

  override render() {
    const { heading, columnsGuide, viewOnly } = this.board;
    return html`<header>
        <wt-waitron-lockup></wt-waitron-lockup>
        <h1>${heading}</h1>
        ${this.counts ? html`<p class="info">${this.counts}</p>` : nothing}
        <div class="station"><slot></slot></div>
        ${viewOnly ? html`<wt-lozenge class="view-only">${t("expo.view_only")}</wt-lozenge>` : nothing}
        ${columnsGuide === undefined ? nothing : this.#columns(columnsGuide)} ${this.#settings()}
      </header>
      ${this.board.controls.switching ? html`<div data-switching>${this.board.controls.switching}</div>` : nothing}
      ${
        this.visiting && !viewOnly && this.board.controls.account
          ? html`<wt-dialog
              ${trackDialog()}
              form-width
              .open=${true}
              aria-label=${t("floor.menu_you")}
              .dismissible=${false}
              ><till-lock-screen
                .api=${this.board.controls.account.api}
                .clockingAvailable=${this.board.controls.account.clockingAvailable}
                .closeKitchenVisit=${(pinConfirmation?: string) => {
                  this.visiting = false;
                  if (pinConfirmation) this.board.controls.account?.sayDone(pinConfirmation);
                }}
              ></till-lock-screen
            ></wt-dialog>`
          : nothing
      }`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-kitchen-device-header": TillKitchenDeviceHeader;
  }
}
