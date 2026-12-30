import { watchPainterPhone } from "./painter-frame.js";
import { LitElement, css, html, nothing } from "lit";
import { ref } from "lit/directives/ref.js";
import { chipFade, edgeFadeStyles, markOverflow } from "@waitron/ui/src/edge-fade.js";
import { repeat } from "lit/directives/repeat.js";
import { customElement, property } from "lit/decorators.js";
import { followDayLink } from "./opening-hours-day.js";
import { baseStyles, itemEditLink, visuallyHiddenStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-row-actions.js";
import "@waitron/ui/src/components/wt-help-tooltip.js";
import { guideHref } from "./help-guide.js";
import { format, formatMonthDay } from "./hours-view.js";
import { byStart, type Season } from "../season-rules.js";
import { seasonTints, seasonTintStyles } from "./season-tint.js";
import { t } from "./strings.js";

export type SeasonChip = Season & { lastDay: string };

@customElement("season-chips")
export class SeasonChips extends LitElement {
  readonly #phoneHeader = watchPainterPhone(this);

  static override styles = [
    baseStyles,
    edgeFadeStyles,
    seasonTintStyles,
    css`
      :host {
        display: block;
      }
      .row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--wt-space-2);
      }
      .items {
        display: contents;
      }
      .phone .items {
        flex: none;
        display: flex;
        align-items: center;
        gap: var(--wt-space-2);
        inline-size: max-content;
      }
      .phone {
        container-type: inline-size;
        --fade-width: var(--wt-space-5);
        margin-inline: calc(-1 * var(--wt-space-3));
        scroll-padding-inline: var(--fade-width);
        flex-wrap: nowrap;
        overflow-x: auto;
        padding: var(--wt-space-1) var(--wt-space-3);
        scrollbar-width: none;
      }
      .phone .chip,
      .phone .add {
        flex: none;
        max-inline-size: calc(100cqi - 2 * var(--wt-space-4));
      }
      .phone .spoken {
        ${visuallyHiddenStyles}
      }
      .phone .label {
        position: absolute;
      }
      .phone .label:has(wt-help-tooltip[data-help-on]) {
        position: relative;
      }
      .label {
        position: relative;
        color: var(--wt-color-text-muted);
      }
      .chip,
      .add {
        display: inline-flex;
        box-sizing: border-box;
        align-items: center;
        min-inline-size: 0;
        max-inline-size: 100%;
        min-block-size: var(--wt-tap-min);
        padding: var(--wt-space-1) var(--wt-space-3);
        border: var(--wt-field-line-width) solid;
        border-radius: var(--wt-radius-full);
        font: inherit;
        overflow-wrap: anywhere;
      }
      .chip.managed,
      .chip:has(.read-week) {
        padding: 0;
      }
      wt-row-actions {
        --wt-row-menu-min-width: calc(6 * var(--wt-tap-min));
        min-inline-size: 0;
      }
      wt-row-actions::part(trigger) {
        display: flex;
        align-items: center;
        gap: var(--wt-space-1);
        max-inline-size: 100%;
        min-inline-size: var(--wt-tap-min);
        min-block-size: var(--wt-tap-min);
        padding: var(--wt-space-1) var(--wt-space-3);
        color: inherit;
        border-radius: var(--wt-radius-full);
        text-align: start;
      }
      wt-row-actions::part(trigger):focus-visible,
      .chip:has(wt-row-actions[data-open]) {
        outline: var(--wt-focus-ring);
        outline-offset: var(--wt-focus-offset);
      }
      .chip:has(wt-row-actions[data-open]) {
        outline: var(--wt-state-outline);
      }
      .chip-text {
        min-inline-size: 0;
      }
      .caret::after {
        content: "▾" / "";
      }
      .read-week {
        display: flex;
        align-items: center;
        text-align: center;
        text-decoration: none;
        min-inline-size: var(--wt-tap-min);
        min-block-size: var(--wt-tap-min);
        padding: var(--wt-space-1) var(--wt-space-3);
        border: 0;
        border-radius: var(--wt-radius-full);
        background: transparent;
        color: inherit;
        font: inherit;
        overflow-wrap: anywhere;
        cursor: pointer;
      }
      .read-week:focus-visible,
      .add:focus-visible {
        outline: var(--wt-focus-ring);
        outline-offset: var(--wt-focus-offset);
      }
      .chip[aria-current="true"] {
        outline: var(--wt-field-line-width-active) solid var(--season-tint-line);
        outline-offset: var(--wt-field-line-width-active);
      }
      .chip:has(wt-row-actions[data-open]) {
        outline-offset: calc(-1 * var(--wt-focus-offset));
      }
      .add {
        min-inline-size: var(--wt-tap-min);
        border-style: dashed;
        border-color: var(--wt-color-field-line);
        background: var(--wt-color-surface);
        color: var(--wt-color-text);
        font-weight: var(--wt-font-weight-bold);
        cursor: pointer;
      }
      .delete:not([aria-disabled="true"]) {
        color: var(--wt-color-danger);
      }
      .delete-reason {
        margin: 0;
        padding: 0 var(--wt-space-3) var(--wt-space-2);
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }
      .chip[data-tint] {
        background: var(--season-tint);
        color: var(--season-on-tint);
        border-color: var(--season-tint-line);
      }
    `,
  ];
  /** Each season with its last day as the server reads it, so 29 February in a leap year. */
  @property({ attribute: false }) seasons: readonly SeasonChip[] = [];
  @property({ type: Boolean }) readOnly = false;
  @property({ attribute: false }) editHref!: (seasonId: string) => string;
  @property({ attribute: false }) weekHref!: (seasonId: string) => string;
  readonly #fade = chipFade();
  @property({ type: Boolean }) year = false;
  @property() currentSeason = "";
  /** Draws the chips as a key to the tints alone, with no week to ask for. */
  @property({ type: Boolean }) keyOnly = false;

  private choose(type: string, seasonId = "") {
    this.dispatchEvent(
      new CustomEvent(type, { detail: { seasonId }, bubbles: true, composed: true }),
    );
  }

  focusSeason(seasonId: string) {
    const trigger = seasonId
      ? this.shadowRoot!.querySelector<HTMLElement>(
          `[data-season="${CSS.escape(seasonId)}"] wt-row-actions`,
        )
      : this.shadowRoot!.querySelector<HTMLElement>("[data-test=add-season]");
    (trigger ?? this.shadowRoot!.querySelector<HTMLElement>("[data-test=add-season]"))?.focus();
  }

  private actions(season: SeasonChip, label: string) {
    const last = this.seasons.length === 1;
    return html`<wt-row-actions
      align="start"
      opens-below
      label=${format("season.options", { label })}
      @wt-row-actions-toggle=${(event: CustomEvent<{ open: boolean }>) =>
        (event.currentTarget as HTMLElement).toggleAttribute("data-open", event.detail.open)}
    >
      <span class="chip-text" slot="trigger">${label}</span
      ><span class="caret" slot="trigger" aria-hidden="true"></span>
      ${itemEditLink({
        test: "season-week",
        href: this.weekHref(season.id),
        disabled: false,
        content: html`${t("season.set_hours")}`,
        open: () => this.choose("season-week-open", season.id),
      })}
      ${itemEditLink({
        test: "season-edit",
        href: this.editHref(season.id),
        disabled: false,
        content: html`${t("season.edit_fields")}`,
        open: () => this.choose("season-edit", season.id),
      })}
      <hr />
      <button
        type="button"
        class="delete"
        data-test="season-delete"
        aria-disabled=${last ? "true" : nothing}
        aria-describedby=${last ? "last-season-reason" : nothing}
        @click=${() => {
          if (!last) this.choose("season-delete", season.id);
        }}
      >
        ${format("season.delete_option", { name: season.name })}
      </button>
      ${last ? html`<p class="delete-reason" id="last-season-reason">${t("season.delete_last")}</p>` : nothing}
    </wt-row-actions>`;
  }

  override render() {
    const tints = seasonTints(this.seasons);
    const manages = !this.keyOnly && !this.readOnly;
    const phone = this.#phoneHeader.matches && !this.keyOnly && !this.year;
    const seasons = byStart(this.seasons);
    const first = phone ? seasons.findIndex((s) => s.id === this.currentSeason) : -1;
    const items = html`<span class="label"
        ><span class="spoken">${t("season.seasons")}</span>${
          manages
            ? html`<wt-help-tooltip
                mode="help-mode"
                placement=${phone ? "inline" : nothing}
                aria-label=${t("season.help_label")}
                guide-href=${guideHref("seasons")}
                guide-label=${t("season.guide")}
                >${t("season.help")}</wt-help-tooltip
              >`
            : nothing
        }</span
      >
      ${repeat(
        first > 0 ? [...seasons.slice(first), ...seasons.slice(0, first)] : seasons,
        (season) => season.id,
        (season) => {
          const range = {
            from: formatMonthDay(season.startsOn),
            to: formatMonthDay(season.lastDay),
          };
          const label = format("season.chip", { name: season.name, ...range });
          return html`<span
            class=${manages ? "chip managed" : "chip"}
            data-season=${season.id}
            data-tint=${tints.get(season.id)}
            aria-current=${!this.keyOnly && season.id === this.currentSeason ? "true" : nothing}
          >
            ${
              this.keyOnly
                ? label
                : manages
                  ? this.actions(season, label)
                  : html`<a
                      href=${this.weekHref(season.id)}
                      data-own-click
                      class="read-week"
                      data-test="season-week"
                      aria-label=${format("season.week_shown", { name: season.name, ...range })}
                      @click=${followDayLink(() => this.choose("season-week-open", season.id))}
                    >
                      ${label}
                    </a>`
            }
          </span>`;
        },
      )}
      ${
        manages
          ? html`<button
              type="button"
              class="add"
              data-test="add-season"
              @click=${() => this.choose("season-edit")}
            >
              + ${t("season.add")}
            </button>`
          : nothing
      }
      <slot></slot>`;
    return html`<div
      class=${phone ? "row phone edge-fade" : "row"}
      @scroll=${phone ? (event: Event) => markOverflow(event.currentTarget as HTMLElement) : nothing}
    >
      <div class="items" ${phone ? ref(this.#fade) : nothing}>${items}</div>
    </div>`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "season-chips": SeasonChips;
  }
}
