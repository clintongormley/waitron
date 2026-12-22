import { dashboardReadNotice } from "./dashboard-read-notice.js";
import { FirstListRead } from "./first-list-read.js";
import { invalidFieldsMessage, isUnreachableReadError } from "@waitron/dashboard-kit";
import {
  CUSTOMER_MENU_PHOTO_SIZES,
  isCustomerMenuAddress,
  printSectionsFor,
  type CustomerMenuStyleAppearance,
  type CustomerMenuOnlineSettings,
  type CustomerMenuPrintPreferences,
  type CustomerMenuStyle,
  type CustomerMenuPhotoSize,
  type MenuStatus,
  type PrintSection,
} from "@waitron/shared";
import {
  cardFrameStyles,
  draftScopeFor,
  FormFeedback,
  formMessage,
  leaveCoordinatorFor,
  saveActionState,
  type DraftScope,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-switch.js";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-disclosure.js";
import { printEquipmentLabel } from "@waitron/ui/src/print-label.js";
import { customerMenuLink, customerMenuPublicUrl } from "./customer-menu-link.js";
import type { CustomerMenuCloudStatus } from "../api/cloud-api.js";
import {
  css,
  html,
  nothing,
  type LitElement,
  type ReactiveController,
  type TemplateResult,
} from "lit";
import { qrPngDataUrl } from "@waitron/shared/src/qr.js";
import type { DashboardApi } from "../api/client.js";
import { codeMessage, codeOf, fieldOf } from "../i18n/codes.js";
import { fill, t } from "../i18n/t.js";
import { menuPrintStyles, printSectionChoicesChanged } from "./menu-print-editor.js";

export const menuOnlineStyles = css`
  ${FirstListRead.styles}
  ${menuPrintStyles}
  .customer-menu-toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--wt-space-3);
    flex-wrap: wrap;
  }
  .structure-actions {
    position: sticky;
    inset-block-end: 0;
    margin-block-start: auto;
    z-index: 2;
    padding: var(--wt-space-3);
    background: var(--wt-color-surface);
  }
  .online-editor {
    container: online-editor / inline-size;
  }
  .online-settings {
    display: grid;
    align-content: start;
    gap: var(--wt-space-4);
    padding-block: var(--wt-space-4);
    min-inline-size: 0;
  }
  .online-settings p {
    margin: 0;
  }
  .online-card,
  .online-appearance {
    display: grid;
    gap: var(--wt-space-3);
    min-inline-size: 0;
    ${cardFrameStyles}
  }
  .online-card wt-switch {
    --wt-switch-track-width: calc(var(--wt-space-6) + var(--wt-space-1));
  }
  .online-card wt-switch::part(label) {
    margin-inline-start: calc(-1 * var(--wt-space-1));
  }
  .online-address {
    display: grid;
    align-items: start;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--wt-space-2);
  }
  .online-address[data-host] {
    grid-template-columns: minmax(0, max-content) minmax(calc(2 * var(--wt-tap-min)), 1fr);
  }
  .online-address p {
    display: flex;
    align-items: center;
    min-block-size: var(--wt-field-height);
    padding-block: calc(var(--wt-space-3) + var(--wt-font-size-sm)) var(--wt-space-2);
    font-size: var(--wt-text-control-font-size);
    color: var(--wt-color-text-muted);
    overflow-wrap: anywhere;
  }
  @media (pointer: fine) {
    .online-address p {
      font-size: var(--wt-field-text-font-size-fine);
    }
  }
  .online-address wt-input {
    grid-column: 2;
    min-inline-size: 0;
  }
  .online-divider {
    margin: var(--wt-space-1) calc(-1 * var(--wt-space-4));
    border: 0;
    border-block-start: 1px solid var(--wt-color-border);
  }
  .online-copy-result {
    position: absolute;
    clip-path: inset(50%);
  }
  .online-availability,
  .online-draft-hint,
  .online-embed-hint {
    color: var(--wt-color-text-muted);
  }
  .online-draft-hint {
    font-size: var(--wt-font-size-sm);
  }
  .online-availability {
    --wt-action-native-icon-color: var(--wt-color-text-muted);
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: start;
    gap: var(--wt-space-2);
  }
  .online-availability > wt-button {
    grid-column: 2;
    justify-self: start;
  }
  .online-sharing {
    display: grid;
    --qr-plate-size: calc(var(--wt-share-qr-size) + 2 * (var(--wt-space-3) + 1px));
    grid-template-columns: minmax(0, var(--qr-plate-size)) minmax(max-content, 1fr);
    align-items: center;
    gap: var(--wt-space-4);
  }
  .online-qr {
    overflow: clip;
    display: grid;
    align-items: center;
    aspect-ratio: 1;
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    background: var(--wt-color-paper);
    color: var(--wt-color-ink);
    font-size: var(--wt-font-size-sm);
  }
  .online-qr img {
    display: block;
    inline-size: 100%;
    scale: 1.0625;
    image-rendering: pixelated;
  }
  .online-share-actions,
  .online-embed {
    display: grid;
    gap: var(--wt-space-2);
  }
  :is(.online-share-actions, .online-embed) wt-button {
    --wt-action-icon-color: var(--wt-color-text-muted);
  }
  :is(.online-share-actions, .online-embed) wt-button[data-copied] {
    --wt-action-icon-color: var(--wt-color-success);
    --wt-action-border-color: var(--wt-color-border);
    --wt-action-hover: var(--wt-color-surface);
  }
  :is(.online-share-actions, .online-embed)
    wt-button:not([data-copied])::part(button):hover:enabled {
    --wt-action-icon-color: var(--wt-color-primary);
    border-color: var(--wt-color-primary);
    color: var(--wt-color-primary-text);
  }
  .online-embed pre {
    margin: 0;
    padding: var(--wt-space-3);
    border-radius: var(--wt-radius-md);
    background: var(--wt-color-field-fill);
    font: var(--wt-font-size-sm) var(--wt-font-family-mono);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .online-card wt-disclosure::part(section) {
    padding: 0;
  }
  .online-card wt-disclosure::part(header) {
    grid-template: auto auto / minmax(0, 1fr) auto;
    min-block-size: var(--wt-tap-min);
    align-content: center;
  }
  .online-card wt-disclosure::part(chevron) {
    grid-row: 1 / span 2;
    justify-self: end;
  }
  .online-embed {
    padding-block-start: var(--wt-space-3);
  }
  .online-copy-result + .form-message,
  .online-embed > wt-button {
    justify-self: start;
    scroll-margin-block-end: calc(var(--wt-tap-min) + var(--wt-space-6) + var(--wt-space-1));
  }
  .online-live-link wt-icon {
    margin-inline-start: var(--wt-space-1);
    vertical-align: middle;
    --wt-action-native-icon-color: var(--wt-color-primary);
  }
  .online-settings a {
    text-underline-offset: calc(var(--wt-space-1) / 2);
    color: var(--wt-color-primary-text);
    overflow-wrap: anywhere;
  }
  .online-settings-status {
    display: grid;
    gap: var(--wt-space-2);
  }
  wt-segmented-control[name="customer-menu-photos"]::part(button) {
    padding-inline: var(--wt-space-3);
  }
  .customer-menu-editor[data-print] {
    display: flex;
    flex-direction: column;
    min-block-size: var(--print-editor-min-height, auto);
  }
  .customer-menu-editor[data-print] wt-segmented-control[name="customer-menu-mode"] {
    inline-size: min(100%, calc(10 * var(--wt-space-6)));
  }
  .print-settings wt-segmented-control::part(label) {
    font-size: var(--wt-font-size-md);
  }
  .print-settings wt-segmented-control::part(button) {
    padding-inline: var(--wt-space-2);
  }
  .online-workspace {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: var(--wt-space-4);
  }
  .online-view {
    padding-block-start: var(--wt-space-3);
  }
  @container online-editor (inline-size <= 760px) {
    .online-workspace {
      gap: 0;
    }
    .customer-menu-editor[data-print] wt-segmented-control[name="customer-menu-mode"] {
      inline-size: 100%;
      max-inline-size: none;
    }
    .customer-menu-editor[data-print] .customer-menu-toolbar {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: 0;
    }
    .customer-menu-editor[data-print] .online-view {
      max-inline-size: none;
      padding-block-start: var(--wt-space-5);
    }
    .customer-menu-editor[data-print] dashboard-menu-customer-style-dialog {
      margin-block-start: var(--wt-space-4);
      ${cardFrameStyles}
    }
    .customer-menu-editor[data-print][data-view="preview"] dashboard-menu-customer-style-dialog {
      display: none;
    }
    .online-workspace:not([data-print])[data-view="preview"] .online-settings {
      padding-block-end: 0;
    }
    .online-workspace:not([data-print])[data-view="preview"] .online-card {
      display: contents;
    }
    /* The frame needs layout to measure sheets while Settings is visible. */
    .online-workspace[data-print][data-view="settings"] dashboard-menu-online-preview {
      position: absolute;
      visibility: hidden;
      inline-size: 1px;
      block-size: 1px;
      overflow: clip;
    }
    .online-workspace[data-print][data-view="preview"] .online-settings,
    .online-workspace:not([data-print])[data-view="settings"] dashboard-menu-online-preview,
    .online-workspace:not([data-print])[data-view="preview"]
      .online-settings
      > :not(.online-card, .online-settings-status),
    .online-workspace:not([data-print])[data-view="preview"]
      .online-card
      > :not(.online-availability),
    .online-workspace:not([data-print])[data-view="preview"] .online-unpublished,
    .online-workspace:not([data-print])[data-view="preview"] + wt-form-actions {
      display: none;
    }
  }
  @container online-editor (inline-size > 760px) {
    .online-workspace {
      grid-template-columns: minmax(min-content, 1fr) minmax(0, 2fr);
    }
    .online-workspace[data-print] {
      grid-template-columns: calc(11 * var(--wt-space-6) + var(--wt-space-2)) minmax(0, 1fr);
      gap: var(--wt-space-5);
    }
    .online-workspace[data-print] > dashboard-menu-online-preview {
      position: sticky;
      inset-block-start: 0;
      align-self: start;
    }
    wt-segmented-control[name="customer-menu-photos"] {
      inline-size: max-content;
    }
    wt-segmented-control[name="customer-menu-photos"]::part(button) {
      min-inline-size: max-content;
      white-space: nowrap;
    }
    .online-appearance {
      min-inline-size: min-content;
    }
    .online-workspace > dashboard-menu-online-preview {
      --menu-preview-space: var(--wt-space-2);
    }
    .online-workspace:has(.online-unpublished) > dashboard-menu-online-preview {
      --menu-preview-unpublished-display: none;
    }
    .online-view {
      display: none;
    }
  }
`;

export interface CustomerStyleChange {
  action: "pick" | "copy" | "edit";
  styleId: string | null;
  style: CustomerMenuStyle;
}

type CustomerMenuDraft = CustomerMenuOnlineSettings & { print: CustomerMenuPrintPreferences };

type OnlineView = "settings" | "preview";
type CopyTarget = "link" | "embed";

export class MenuOnlineSave implements ReactiveController {
  #menuId: string | null = null;
  readonly #firstRead: FirstListRead;
  #generation = 0;
  #saved: CustomerMenuDraft | null = null;
  #pickedStyle?: { id: string | null; appearance: CustomerMenuStyleAppearance };
  #scope?: DraftScope<boolean>;
  #refusal: unknown;
  #loadError: { error: unknown } | null = null;
  #confirming = false;
  #publicUrl: string | undefined;
  #qr?: string | null;
  #copyFeedback?: { target: CopyTarget; copied: boolean };
  #copyTimer?: number;
  #feedback: FormFeedback;
  pendingWrite?: Promise<void>;
  draft: CustomerMenuDraft | null = null;
  view: OnlineView = "preview";
  mode: "online" | "print" = "online";
  printSections: PrintSection[] = [];

  showPrintSections(sections: PrintSection[]): void {
    this.printSections = sections;
    this.host.requestUpdate();
  }

  constructor(
    private readonly host: LitElement,
    private readonly api: () => DashboardApi,
    private readonly canOpenCloudServices: () => boolean,
    readonly printOnly = false,
  ) {
    this.#feedback = new FormFeedback(host);
    this.#firstRead = new FirstListRead(host, () => this.#menuId !== null && this.loading);
    host.addController(this);
  }

  hostConnected(): void {
    this.#scope = draftScopeFor(this.host, {
      id: this,
      current: () => this.#dirty,
      snapshot: (dirty) => dirty,
      equal: (a, b) => a === b,
      restore: () => this.#restore(),
    }).scope;
    this.#scope.commit(false);
  }

  hostDisconnected(): void {
    this.#scope?.dispose();
    this.#scope = undefined;
    this.show(null);
  }

  get #dirty(): boolean {
    const { draft } = this;
    const saved = this.#saved;
    return (
      draft !== null &&
      saved !== null &&
      (draft.enabled !== saved.enabled ||
        draft.address !== saved.address ||
        draft.photos !== saved.photos ||
        draft.styleId !== saved.styleId ||
        draft.print.layout !== saved.print.layout ||
        draft.print.paper !== saved.print.paper ||
        draft.print.orientation !== saved.print.orientation ||
        draft.print.photos !== saved.print.photos ||
        draft.print.allergens !== saved.print.allergens ||
        draft.print.pageColor !== saved.print.pageColor ||
        printSectionChoicesChanged(draft.print, saved.print))
    );
  }

  get #addressInvalid(): boolean {
    const { draft } = this;
    return (
      draft !== null &&
      (draft.address === null ? draft.enabled : !isCustomerMenuAddress(draft.address))
    );
  }

  get loading(): boolean {
    return this.draft === null && !this.#loadError;
  }

  get settingsConnectionFailed(): boolean {
    return isUnreachableReadError(this.#loadError?.error);
  }

  #changed(): void {
    this.#scope?.changed();
    this.host.requestUpdate();
  }

  #restore(): void {
    this.draft = this.#saved;
    this.#refusal = undefined;
    this.#feedback.reset();
    this.#changed();
  }

  show(menuId: string | null): void {
    if (menuId === this.#menuId) return;
    this.#menuId = menuId;
    this.#generation++;
    this.pendingWrite = undefined;
    this.#saved = null;
    this.#pickedStyle = undefined;
    this.#confirming = false;
    this.#setPublicUrl(undefined);
    this.#loadError = null;
    this.view = "preview";
    this.mode = this.printOnly ? "print" : "online";
    this.printSections = [];
    this.#restore();
    if (menuId !== null) void this.#load(menuId);
  }

  async #load(menuId: string, relatedRead?: unknown): Promise<void> {
    const generation = this.#generation;
    this.host.requestUpdate();
    try {
      const api = this.api();
      const [{ styleId, online, print }] = await Promise.all([
        (api.background ?? api).getCustomerSettings(menuId),
        relatedRead,
      ]);
      if (generation !== this.#generation) return;
      this.#loadError = null;
      this.#saved = { ...online, styleId, print };
      this.#restore();
    } catch (error) {
      if (generation !== this.#generation) return;
      this.#loadError = { error };
      this.host.requestUpdate();
    }
  }

  get savedStyleId(): string | null | undefined {
    return this.#saved?.styleId;
  }

  get draftAppearance(): CustomerMenuStyleAppearance | undefined {
    const id = this.draft?.styleId;
    return id !== this.savedStyleId && this.#pickedStyle?.id === id
      ? this.#pickedStyle?.appearance
      : undefined;
  }

  defaultStyleChanged(appearance: CustomerMenuStyleAppearance): void {
    if (this.draft?.styleId === null) {
      this.#pickedStyle = { id: null, appearance };
      this.host.requestUpdate();
    }
  }

  styleChanged({ action, styleId, style }: CustomerStyleChange): void {
    if (!this.draft || !this.#saved || this.pendingWrite) return;
    this.#pickedStyle = { id: styleId, appearance: style.appearance };
    if (action === "copy") this.#saved = { ...this.#saved, styleId };
    this.#edit({ styleId });
  }

  editPrint(change: Partial<CustomerMenuPrintPreferences>): void {
    if (!this.draft) return;
    const print = { ...this.draft.print, ...change };
    const saved = this.#saved?.print;
    if (change.sections && saved) {
      const menuId = this.#menuId ?? undefined;
      const savedRows = printSectionsFor(this.printSections, saved, menuId);
      const rows = printSectionsFor(this.printSections, print, menuId);
      const panel = new Set(print.sidePanelSections);
      const savedPanel = new Set(saved.sidePanelSections);
      if (
        rows.every(({ id, included, newPage }, i) => {
          const original = savedRows[i]!;
          return (
            id === original.id &&
            included === original.included &&
            newPage === original.newPage &&
            panel.has(id) === savedPanel.has(id)
          );
        })
      ) {
        print.sections = saved.sections;
        print.excludedSections = saved.excludedSections;
        print.pageBreakSections = saved.pageBreakSections;
        print.sidePanelSections = saved.sidePanelSections;
      }
    }
    this.#edit({ print });
  }

  #edit(change: Partial<CustomerMenuDraft>): void {
    if (!this.draft || this.pendingWrite) return;
    this.draft = { ...this.draft, ...change };
    if ("address" in change || "enabled" in change) this.#feedback.dismiss("address");
    this.#feedback.dismiss("_form");
    this.#changed();
  }

  async #save(confirmLinkChange: boolean): Promise<void> {
    const menuId = this.#menuId;
    const { draft } = this;
    if (!menuId || !draft || saveActionState(this.#scope).unchanged || this.pendingWrite) return;
    this.#feedback.press("address", "_form");
    if (this.#addressInvalid) {
      this.mode = "online";
      this.view = "settings";
      await this.#focusAddress();
      return;
    }
    if (
      confirmLinkChange &&
      this.#saved?.enabled &&
      (!draft.enabled || draft.address !== this.#saved.address)
    ) {
      this.#confirming = true;
      this.host.requestUpdate();
      return;
    }
    const generation = this.#generation;
    const { styleId, print, ...online } = draft;
    const write = this.api().saveCustomerSettings(menuId, { styleId, online, print });
    this.pendingWrite = write.then(
      () => undefined,
      () => undefined,
    );
    this.host.requestUpdate();
    try {
      const saved = await write;
      if (generation !== this.#generation) return;
      this.#saved = { ...saved.online, styleId: saved.styleId, print: saved.print };
      this.#restore();
      this.#scope?.commit(false);
    } catch (error) {
      if (generation !== this.#generation) return;
      this.#refusal = error;
      this.#feedback.newRefusal();
      if (fieldOf(error) === "address" || codeOf(error) === "customer_menu.not_published") {
        this.mode = "online";
        this.view = "settings";
      }
    } finally {
      if (generation === this.#generation) {
        this.pendingWrite = undefined;
        this.#changed();
      }
    }
    if (generation === this.#generation && this.#refusal && fieldOf(this.#refusal) === "address")
      await this.#focusAddress();
  }

  async #focusAddress(): Promise<void> {
    this.host.requestUpdate();
    const settings = this.host.renderRoot.querySelector(".online-settings");
    if (settings) await this.#feedback.focus(settings);
  }

  #cancel(): void {
    const leave = leaveCoordinatorFor(this.host);
    if (leave) void leave.request({ scopes: [this], reason: "navigation", proceed() {} });
    else this.#restore();
  }

  #addressError(): string {
    if (this.#addressInvalid && this.#feedback.attempted)
      return this.draft?.address === null
        ? t("customer_menu.address_required")
        : codeMessage("customer_menu.address_invalid");
    return this.#refusal && fieldOf(this.#refusal) === "address" && this.#feedback.shows("address")
      ? codeMessage(codeOf(this.#refusal))
      : "";
  }

  modeControl() {
    if (this.printOnly) return nothing;
    return html`<wt-segmented-control
      name="customer-menu-mode"
      ?equal-width=${this.mode === "print"}
      label=${t("customer_menu.online_view")}
      hide-label
      .options=${[
        { value: "online", label: t("customer_menu.online") },
        { value: "print", label: t("customer_menu.print") },
      ]}
      .value=${this.mode}
      @wt-change=${(event: CustomEvent<{ value: "online" | "print" }>) => {
        event.stopPropagation();
        this.mode = event.detail.value;
        if (this.mode === "print") this.view = "settings";
        this.host.requestUpdate();
      }}
    ></wt-segmented-control>`;
  }

  viewControl() {
    return html`<wt-segmented-control
      class="online-view"
      name="customer-menu-view"
      ?equal-width=${this.mode === "print"}
      label=${t("customer_menu.view_panel")}
      hide-label
      .options=${[
        { value: "settings", label: t("customer_menu.settings") },
        { value: "preview", label: t("menus.tab_preview") },
      ]}
      .value=${this.view}
      @wt-change=${(event: CustomEvent<{ value: OnlineView }>) => {
        event.stopPropagation();
        this.view = event.detail.value;
        this.host.requestUpdate();
      }}
    ></wt-segmented-control>`;
  }

  #availability(
    cloud: CustomerMenuCloudStatus | null,
    failure: { error: unknown } | null,
    retry: () => void,
    unpublished: boolean,
    preview: TemplateResult,
  ) {
    if (failure && !unpublished)
      return dashboardReadNotice(failure.error, retry, t("customer_menu.status_failed"));
    const message = unpublished
      ? html`${t("customer_menu.unpublished")} ${preview}`
      : cloud?.status === "ready" && this.#saved?.enabled === false
        ? t("customer_menu.offline")
        : this.#cloudNotice(cloud);
    return message !== nothing
      ? html`<div
          class=${unpublished ? "online-availability online-unpublished" : "online-availability"}
        >
          <wt-icon name="info" size="sm"></wt-icon>
          <p>${message}</p>
        </div>`
      : nothing;
  }

  #cloudNotice(cloud: CustomerMenuCloudStatus | null) {
    if (!cloud || cloud.status === "ready") return nothing;
    if (cloud.status === "unavailable") return t("customer_menu.not_public");
    const [before, after] = t(`customer_menu.sharing_${cloud.status}`).split("{cloudServices}");
    const label = t("nav.cloud");
    return html`${before}${this.canOpenCloudServices() ? html`<a href="/cloud">${label}</a>` : label}${after}`;
  }

  #setPublicUrl(url: string | undefined): void {
    if (url === this.#publicUrl) return;
    this.#publicUrl = url;
    this.#qr = undefined;
    this.#copyFeedback = undefined;
    window.clearTimeout(this.#copyTimer);
    if (url) {
      const setQr = (value: string | null) => {
        if (url !== this.#publicUrl) return;
        this.#qr = value;
        this.host.requestUpdate();
      };
      void qrPngDataUrl(url, 512).then(setQr, () => setQr(null));
    }
  }

  async #copy(url: string, target: CopyTarget, text: string): Promise<void> {
    const generation = this.#generation;
    let copied = true;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      copied = false;
    }
    if (url !== this.#publicUrl || generation !== this.#generation) return;
    window.clearTimeout(this.#copyTimer);
    this.#copyFeedback = { target, copied };
    this.host.requestUpdate();
    if (!copied) {
      await this.host.updateComplete;
      this.host.shadowRoot
        ?.querySelector(".online-copy-result + .form-message")
        ?.scrollIntoView({ block: "nearest" });
    }
    if (copied)
      this.#copyTimer = window.setTimeout(() => {
        this.#copyFeedback = undefined;
        this.host.requestUpdate();
      }, 2000);
  }

  #copyButton(url: string, target: CopyTarget, text: string) {
    const copied = this.#copyFeedback?.target === target && this.#copyFeedback.copied;
    return html`<wt-button
      variant="secondary"
      align="start"
      icon=${copied ? "check" : "copy"}
      ?data-copied=${copied}
      @click=${() => void this.#copy(url, target, text)}
      >${t(copied ? "customer_menu.copied_button" : target === "link" ? "customer_menu.copy_link" : "customer_menu.copy_embed")}</wt-button
    >`;
  }

  #copyStatus(target: CopyTarget) {
    const feedback = this.#copyFeedback?.target === target ? this.#copyFeedback : undefined;
    return html`<p class="online-copy-result" role="status">
        ${feedback?.copied ? t("customer_menu.copied") : ""}
      </p>
      ${formMessage(feedback?.copied === false ? t("customer_menu.copy_failed") : "")}`;
  }

  #sharingControls(url: string, menuName: string, addressChanged: boolean) {
    const qr = this.#qr;
    const embed = `<iframe src="${url}" title="${t("menus.tab_customer_menu")}" loading="lazy"></iframe>`;
    return html`${
        addressChanged
          ? html`<p class="online-draft-hint">${t("customer_menu.share_on_save")}</p>`
          : nothing
      }
      ${customerMenuLink(url)} ${this.#copyStatus("link")}
      <div class="online-sharing">
        <div class="online-qr">
          ${
            qr
              ? html`<img alt=${fill("customer_menu.qr_for", { address: url })} src=${qr} />`
              : html`<p role="status">
                  ${t(qr === null ? "customer_menu.qr_failed" : "customer_menu.qr_loading")}
                </p>`
          }
        </div>
        <div class="online-share-actions">
          ${this.#copyButton(url, "link", url)}
          <wt-button
            variant="secondary"
            align="start"
            icon="download"
            aria-label=${t("customer_menu.download_qr")}
            .disabled=${!qr}
            @click=${() => {
              if (qr)
                Object.assign(document.createElement("a"), {
                  href: qr,
                  download: `${new URL(url).pathname.slice(1)}-qr.png`,
                }).click();
            }}
            >${t("action.download")}</wt-button
          >
          <wt-button
            variant="secondary"
            align="start"
            icon="print"
            aria-label=${t("customer_menu.print_qr")}
            .disabled=${!qr}
            @click=${() => qr && printEquipmentLabel({ qr, code: url, name: menuName })}
            >${t("equipment.print")}</wt-button
          >
        </div>
      </div>
      <hr class="online-divider" />
      <wt-disclosure
        @wt-toggle=${async (event: CustomEvent<{ open: boolean }>) => {
          if (!event.detail.open) return;
          const disclosure = event.currentTarget as HTMLElementTagNameMap["wt-disclosure"];
          await disclosure.updateComplete;
          await new Promise(requestAnimationFrame);
          await Promise.allSettled(
            disclosure.shadowRoot!.getAnimations().map((effect) => effect.finished),
          );
          if (disclosure.open)
            disclosure.querySelector("wt-button")?.scrollIntoView({ block: "nearest" });
        }}
        heading=${t("customer_menu.embed")}
        summary=${t("customer_menu.embed_summary")}
      >
        <div class="online-embed">
          <p class="online-embed-hint">${t("customer_menu.embed_hint")}</p>
          <pre><code>${embed}</code></pre>
          ${this.#copyButton(url, "embed", embed)} ${this.#copyStatus("embed")}
        </div>
      </wt-disclosure>`;
  }

  settings(
    menuName: string,
    status: MenuStatus | null,
    previewHref: string,
    openPreview: ((event: MouseEvent) => void) | undefined,
    cloud: CustomerMenuCloudStatus | null,
    cloudFailure: { error: unknown } | null,
    retryStatus: () => void,
    retryPreviewConnection: () => unknown,
  ) {
    const { draft } = this;
    const saving = this.pendingWrite !== undefined;
    const unpublished = status?.state === "unpublished";
    const host = cloud?.status === "ready" ? new URL(cloud.origin).hostname : undefined;
    const url =
      status && !unpublished && this.#saved?.enabled
        ? customerMenuPublicUrl(cloud, this.#saved.address)
        : undefined;
    this.#setPublicUrl(url);
    const preview = html`<a href=${previewHref} @click=${openPreview}
      >${t("customer_menu.go_to_preview")}</a
    >`;
    const shareConnection =
      this.mode === "online" &&
      !unpublished &&
      this.settingsConnectionFailed &&
      isUnreachableReadError(cloudFailure?.error);
    const retrySettings = () => {
      const id = this.#menuId;
      const related = id && this.settingsConnectionFailed && retryPreviewConnection();
      return Promise.all([id && this.#load(id, related), shareConnection && retryStatus()]);
    };
    const availability =
      this.mode === "online" && !shareConnection
        ? this.#availability(cloud, cloudFailure, retryStatus, unpublished, preview)
        : nothing;
    return html`<div class="online-settings">
      ${
        draft
          ? html`<div class="online-appearance">
              <wt-segmented-control
                name="customer-menu-photos"
                label=${t("customer_menu.photos")}
                .options=${CUSTOMER_MENU_PHOTO_SIZES.map((value) => ({
                  value,
                  label: t(`customer_menu.photos_${value}`),
                }))}
                .value=${draft.photos}
                .disabled=${saving}
                @wt-change=${(event: CustomEvent<{ value: CustomerMenuPhotoSize }>) =>
                  this.#edit({ photos: event.detail.value })}
              ></wt-segmented-control>
            </div>`
          : nothing
      }
      ${
        draft
          ? html`<div class="online-card">
              <wt-switch
                name="customer-menu-enabled"
                label=${t("customer_menu.online")}
                .checked=${draft.enabled}
                .disabled=${saving}
                @wt-change=${(event: CustomEvent<{ checked: boolean }>) =>
                  this.#edit({ enabled: event.detail.checked })}
              ></wt-switch>
              <div class="online-address" ?data-host=${host !== undefined}>
                ${host ? html`<p>${host}/</p>` : nothing}
                <wt-input
                  name="customer-menu-address"
                  label=${t("customer_menu.address")}
                  placeholder=${t("customer_menu.address_example")}
                  autocorrect="off"
                  spellcheck="false"
                  autocapitalize="none"
                  autocomplete="off"
                  .value=${draft.address ?? ""}
                  .required=${draft.enabled}
                  .disabled=${saving}
                  .error=${this.#addressError()}
                  @wt-change=${(event: CustomEvent<{ value: string }>) =>
                    this.#edit({ address: event.detail.value || null })}
                ></wt-input>
              </div>
              <hr class="online-divider" />
              ${this.#refusal && !unpublished && codeOf(this.#refusal) === "customer_menu.not_published" ? preview : nothing}
              ${url ? this.#sharingControls(url, menuName, draft.address !== this.#saved?.address) : availability}
            </div>`
          : html`<div class="online-settings-status">
              ${
                this.#loadError
                  ? dashboardReadNotice(
                      this.#loadError.error,
                      retrySettings,
                      t("customer_menu.settings_load_error"),
                    )
                  : this.#firstRead.render()
              }
              ${availability}
            </div>`
      }
    </div>`;
  }

  #closeConfirmation(): void {
    this.#confirming = false;
    this.host.requestUpdate();
  }

  actions(blocked: boolean, mayHavePublicLink: boolean) {
    const action = saveActionState(this.#scope);
    const disabled = blocked || this.pendingWrite !== undefined || action.unchanged;
    const address = this.#addressError();
    const form =
      this.#refusal && fieldOf(this.#refusal) !== "address" && this.#feedback.shows("_form")
        ? codeMessage(codeOf(this.#refusal))
        : "";
    const message = this.#feedback.message(
      { address, form },
      new Set(address ? ["address"] : []),
      invalidFieldsMessage,
    );
    return html`<wt-form-actions class="structure-actions" .error=${message}>
        <wt-button
          slot="cancel"
          variant="secondary"
          .disabled=${disabled}
          @click=${() => this.#cancel()}
        >
          ${t("action.cancel")}
        </wt-button>
        <wt-button
          variant=${action.variant}
          .disabled=${disabled || (this.#feedback.attempted && this.#addressInvalid)}
          @click=${() => {
            if (!blocked) void this.#save(mayHavePublicLink);
          }}
          >${t("action.save")}</wt-button
        >
      </wt-form-actions>
      <wt-modal
        size="compact"
        .open=${this.#confirming}
        heading=${t(this.draft?.enabled ? "customer_menu.change_live_link" : "customer_menu.take_offline")}
        description=${t("customer_menu.old_links_stop")}
        @wt-close=${() => this.#closeConfirmation()}
      >
        <wt-form-actions slot="footer">
          <wt-button
            slot="cancel"
            variant="secondary"
            autofocus
            @click=${() => this.#closeConfirmation()}
          >
            ${t("customer_menu.keep_live_link")}
          </wt-button>
          <wt-button
            variant="danger"
            @click=${() => {
              this.#closeConfirmation();
              if (!blocked) void this.#save(false);
            }}
            >${t("action.save")}</wt-button
          >
        </wt-form-actions>
      </wt-modal>`;
  }
}
