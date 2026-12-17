import { dashboardReadNotice, dashboardReadNoticeStyles } from "./dashboard-read-notice.js";
import { FirstListRead } from "./first-list-read.js";
import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  formMessage,
  formMessageStyles,
  baseStyles,
  fieldFeedbackStyles,
  draftScopeFor,
  FormFeedback,
  saveActionState,
} from "@waitron/ui";
import type { DraftScope, LeaveCoordinator, LeaveReason } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-modal.js";
import type { MenuSummary, MenuStructure, MenuStructureNode } from "../api/menu-api.js";
import { fill, t } from "../i18n/t.js";

export interface PlacementSection {
  id: string;
  /** The section's internal name. */
  name: string;
  /** The other menus that reach this section, by name. */
  sharedWith: string[];
  children: PlacementSection[];
}

export interface PlacementMenu {
  id: string;
  name: string;
  rootSectionId: string;
  sharedWith?: string[];
  sections: PlacementSection[];
}

export interface PlacementFailure {
  sectionId: string;
  reason: string;
}

/** Each menu's sections as its structure nests them; `structures[i]` is `menus[i]`'s. */
export function placementMenus(
  menus: readonly MenuSummary[],
  structures: readonly MenuStructure[],
): PlacementMenu[] {
  const build = (nodes: readonly MenuStructureNode[], menuIndex: number): PlacementSection[] =>
    nodes.flatMap((node) => {
      if (node.ref.kind !== "section" || node.includedMenuId) return [];
      return [
        {
          id: node.ref.sectionId,
          name: node.internalName ?? t("members.missing"),
          sharedWith: (structures[menuIndex]?.includedBy ?? []).map(({ name }) => name),
          children: build(node.children ?? [], menuIndex),
        },
      ];
    });
  return menus.flatMap((menu, index) => {
    const structure = structures[index];
    return structure && menu.active
      ? [
          {
            id: menu.id,
            name: menu.name,
            rootSectionId: structure.rootSectionId,
            sharedWith: structure.includedBy.map(({ name }) => name),
            sections: build(structure.nodes, index),
          },
        ]
      : [];
  });
}

@customElement("dashboard-add-to-menus")
export class AddToMenus extends LitElement {
  static override styles = [
    FirstListRead.styles,
    dashboardReadNoticeStyles,
    baseStyles,
    fieldFeedbackStyles,
    formMessageStyles,
    css`
      :host {
        display: block;
      }
      p {
        margin: 0 0 var(--wt-space-3);
      }
      fieldset {
        min-width: 0;
        margin: 0 0 var(--wt-space-4);
        padding: var(--wt-space-3) var(--wt-space-4);
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
      }
      legend {
        padding-inline: var(--wt-space-1);
        font-weight: var(--wt-font-weight-bold);
      }
      ul {
        margin: 0;
        padding: 0;
        list-style: none;
      }
      ul ul {
        padding-inline-start: var(--wt-space-5);
        border-inline-start: 1px solid var(--wt-color-border);
      }
      label.pick {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--wt-space-2);
        min-height: var(--wt-tap-min);
        padding-block: var(--wt-space-1);
        cursor: pointer;
      }
      input[type="checkbox"] {
        margin: 0;
        accent-color: var(--wt-color-primary);
      }
      .name {
        overflow-wrap: anywhere;
      }
      .mark {
        padding: 0 var(--wt-space-2);
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-sm);
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }
      .notice {
        color: var(--wt-color-text-muted);
      }
      .failed-places {
        max-height: 35dvh;
        overflow: auto;
        --wt-form-message-margin: 0 0 var(--wt-space-3);
      }
    `,
  ];

  @property({ type: Boolean }) open = false;
  readonly #firstRead = new FirstListRead(
    this,
    () => this.open && this.menus === null && this.loadError === null,
  );
  @property({ type: Boolean }) busy = false;
  /** The product's staff name. */
  @property() productName = "";
  /** Null while the menus are loading. */
  @property({ attribute: false }) menus: PlacementMenu[] | null = null;
  @property({ attribute: false }) loadError: { error: unknown } | null = null;
  @property({ attribute: false }) retryLoad?: () => Promise<void>;
  @property({ attribute: false }) failures: PlacementFailure[] = [];
  @state() private selected: ReadonlySet<string> = new Set();
  readonly #feedback = new FormFeedback(this);
  /** Every place in the order shown, each section once. */
  #placeIds: string[] = [];
  #places = new Map<string, { name: string; topLevel: boolean }>();
  #hasShared = false;
  #scope?: DraftScope<string[]>;
  #baseline?: string[];
  #leave?: LeaveCoordinator;
  readonly #beforeClose = async (reason: LeaveReason): Promise<boolean> =>
    !this.busy &&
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

  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("menus")) this.#flatten();
    if (changed.has("open") && this.open) {
      this.#scope?.dispose();
      this.#scope = undefined;
      this.#baseline = undefined;
      this.selected = new Set();
      this.#feedback.reset();
    }
    if (changed.has("failures") && this.failures.length) {
      this.selected = new Set(this.failures.map(({ sectionId }) => sectionId));
      this.#scope?.changed();
    }
    if (!this.open) {
      this.#scope?.dispose();
      this.#scope = undefined;
      this.#leave = undefined;
    } else if (this.isConnected && !this.#scope) {
      const { coordinator, scope } = draftScopeFor<string[]>(this, {
        id: this,
        current: () => [...this.selected].sort(),
        snapshot: (value) => [...value],
        equal: (a, b) => a.length === b.length && a.every((id, index) => id === b[index]),
        restore: (value) => {
          this.selected = new Set(value);
        },
      });
      this.#leave = coordinator;
      this.#scope = scope;
      this.#baseline ??= [...this.selected].sort();
      scope.commit(this.#baseline);
    }
  }

  #flatten(): void {
    const places = new Map<string, { name: string; topLevel: boolean }>();
    let hasShared = false;
    const add = (id: string, name: string, topLevel: boolean) => {
      if (!places.has(id)) places.set(id, { name, topLevel });
    };
    const walk = (sections: readonly PlacementSection[]) => {
      for (const section of sections) {
        add(section.id, section.name, false);
        hasShared ||= section.sharedWith.length > 0;
        walk(section.children);
      }
    };
    for (const menu of this.menus ?? []) {
      add(menu.rootSectionId, menu.name, true);
      hasShared ||= Boolean(menu.sharedWith?.length);
      walk(menu.sections);
    }
    this.#places = places;
    this.#placeIds = [...places.keys()];
    this.#hasShared = hasShared;
  }

  get #noneChosen(): boolean {
    return this.#feedback.attempted && this.selected.size === 0;
  }

  #placeName(sectionId: string): string {
    const place = this.#places.get(sectionId);
    if (!place) return t("members.missing");
    return place.topLevel ? fill("add_to_menus.place_top_level", { menu: place.name }) : place.name;
  }

  #toggle(event: Event, sectionId: string): void {
    event.stopPropagation();
    const selected = new Set(this.selected);
    if (!selected.delete(sectionId)) selected.add(sectionId);
    this.selected = selected;
    this.#scope?.changed();
  }

  #confirm(event: Event): void {
    event.stopPropagation();
    if (this.busy) return;
    if (saveActionState(this.#scope).unchanged) return;
    this.#feedback.press();
    const sectionIds = this.#placeIds.filter((id) => this.selected.has(id));
    if (!sectionIds.length) {
      void this.#feedback.focus(this.shadowRoot!);
      return;
    }
    this.dispatchEvent(
      new CustomEvent("wt-submit", { detail: { sectionIds }, bubbles: true, composed: true }),
    );
  }

  #cancel(event: Event): void {
    event.stopPropagation();
    if (this.busy) return;
    if (this.#leave) void this.shadowRoot!.querySelector("wt-modal")!.requestClose("navigation");
    else this.#emitCancel();
  }

  commitAdded(sectionIds: readonly string[]): void {
    const accepted = new Set(sectionIds);
    this.selected = new Set([...this.selected].filter((id) => !accepted.has(id)));
    this.#baseline = [];
    this.#scope?.commit([]);
  }

  #emitCancel(): void {
    this.dispatchEvent(new CustomEvent("wt-cancel", { detail: {}, bubbles: true, composed: true }));
  }

  #pick(sectionId: string, name: string, sharedWith: readonly string[] = []) {
    return html`<label class="pick">
      <input
        type="checkbox"
        name="section"
        value=${sectionId}
        .checked=${this.selected.has(sectionId)}
        .disabled=${this.busy}
        aria-invalid=${this.#noneChosen ? "true" : "false"}
        @change=${(event: Event) => this.#toggle(event, sectionId)}
      />
      <span class="name">${name}</span>
      ${
        sharedWith.length
          ? html`<span class="mark" data-test="shared"
              >${fill("add_to_menus.shared", { menus: sharedWith.join(", ") })}</span
            >`
          : nothing
      }
    </label>`;
  }

  #tree(sections: readonly PlacementSection[]): TemplateResult {
    return html`<ul>
      ${sections.map(
        (section) =>
          html`<li>
            <div>${this.#pick(section.id, section.name, section.sharedWith)}</div>
            ${section.children.length ? this.#tree(section.children) : nothing}
          </li>`,
      )}
    </ul>`;
  }

  #failures() {
    if (!this.failures.length) return nothing;
    return html`<div slot="above" class="failed-places" data-test="placement-error">
      ${this.failures.map(({ sectionId, reason }) =>
        formMessage(
          fill("add_to_menus.failed", {
            name: this.productName,
            place: this.#placeName(sectionId),
            reason,
          }),
        ),
      )}
    </div>`;
  }

  #body() {
    if (this.loadError !== null)
      return html`<div data-test="load-error">
        <p>${fill("add_to_menus.load_error", { name: this.productName })}</p>
        ${dashboardReadNotice(this.loadError.error, this.retryLoad, t("menus.load_error"))}
      </div>`;
    if (this.menus === null) return this.#firstRead.render();
    return html`<p>${fill("add_to_menus.intro", { name: this.productName })}</p>
      ${this.#hasShared ? html`<p class="notice">${t("add_to_menus.shared_note")}</p>` : nothing}
      ${this.menus.map(
        (menu) =>
          html`<fieldset
            data-menu=${menu.id}
            aria-describedby=${this.#noneChosen ? "none-chosen" : nothing}
          >
            <legend>${menu.name}</legend>
            ${this.#pick(menu.rootSectionId, t("add_to_menus.top_level"), menu.sharedWith)}
            ${menu.sections.length ? this.#tree(menu.sections) : nothing}
          </fieldset>`,
      )}
      ${
        this.#noneChosen
          ? html`<p class="error" id="none-chosen" data-test="none-chosen">
              ${t("add_to_menus.none_chosen")}
            </p>`
          : nothing
      }`;
  }

  override render() {
    const choosing = this.menus !== null && this.loadError === null;
    const failed = this.failures.length > 0 || this.loadError !== null;
    const addAction = saveActionState(this.#scope);
    return html`<wt-modal
      size="standard"
      .open=${this.open}
      .dismissible=${!this.busy}
      .beforeClose=${this.#leave ? this.#beforeClose : undefined}
      heading=${fill("add_to_menus.heading", { name: this.productName })}
      @keydown=${(event: KeyboardEvent) => {
        if (this.busy && event.key === "Escape") event.preventDefault();
      }}
      @wt-close=${(event: Event) => {
        if (event.target !== event.currentTarget) event.stopPropagation();
        else if (this.open && !this.busy) this.#emitCancel();
      }}
    >
      ${this.open ? this.#body() : nothing}
      <wt-form-actions slot="footer">
        ${this.#failures()}<wt-button
          slot="cancel"
          variant="secondary"
          data-test="skip"
          .disabled=${this.busy}
          @click=${(event: Event) => this.#cancel(event)}
          >${failed ? t("action.close") : t("add_to_menus.skip")}</wt-button
        >${
          choosing
            ? html`<wt-button
                variant=${addAction.variant}
                data-test="add-to-menus"
                .loading=${this.busy}
                .disabled=${addAction.unchanged || this.busy || this.#noneChosen}
                @click=${(event: Event) => this.#confirm(event)}
                >${t("add_to_menus.confirm")}</wt-button
              >`
            : nothing
        }</wt-form-actions
      >
    </wt-modal>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-add-to-menus": AddToMenus;
  }
}
