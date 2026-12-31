import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import { formatTimeRange } from "@waitron/shared";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { baseStyles, formMessage, formMessageStyles } from "@waitron/ui";
import type { RotaWeek } from "../staffing-types.js";
import { dateLabel } from "./format.js";
import type { WorkRulesData } from "@waitron/workforce/work-rules";
import { candidateWarnings, breachText } from "./rota-warnings.js";
import { openSlots, type OpenSlot } from "./rota-model.js";
import { t, tf } from "./strings.js";
import "@waitron/ui/src/components/wt-button.js";

/** "Fri 4 Dec · Marc" */
export function openHeading(week: RotaWeek, personId: string, businessDay: string): string {
  return tf("staffing.rota.open_heading", {
    day: dateLabel(businessDay),
    name: week.people.find((p) => p.personId === personId)!.name,
  });
}

/** A person's day in Everyone: that day's open slots, theirs first, then Another shift. */
@customElement("rota-open-slots")
export class OpenSlotsMenu extends LitElement {
  static override styles = [
    baseStyles,
    emptyReadMessageStyles,
    formMessageStyles,
    css`
      /* The two foot buttons share the last row; everything else takes a row of its own. */
      :host {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0 var(--wt-space-2);
        min-width: 0;
        max-width: calc(var(--wt-tap-min) * 8);
      }
      .title,
      section,
      p {
        flex: 0 0 100%;
      }
      [data-test="cancel"] {
        margin-inline-start: auto;
      }
      .title {
        margin: 0 0 var(--wt-space-2);
        font-size: var(--wt-font-size-md);
        font-weight: var(--wt-font-weight-bold);
      }
      h3 {
        margin: var(--wt-space-2) 0;
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
        font-weight: var(--wt-font-weight-medium);
      }
      button {
        display: block;
        width: 100%;
        text-align: start;
        font: inherit;
        color: var(--wt-color-text);
        background: var(--wt-color-surface);
        border: 1px dashed var(--wt-color-text-muted);
        border-radius: var(--wt-radius-sm);
        padding: var(--wt-space-2);
        margin-block-end: var(--wt-space-2);
        cursor: pointer;
        overflow-wrap: anywhere;
      }
      section:has(+ .form-message) button:last-child {
        margin-block-end: 0;
      }
      button:hover {
        border-color: var(--wt-color-primary);
      }
      button:focus-visible {
        outline: var(
          --pointer-focus-ring,
          var(--wt-field-line-width-active) solid var(--wt-color-focus)
        );
        outline-offset: var(--wt-focus-offset);
      }
      button:disabled {
        cursor: wait;
      }
      strong {
        font-weight: var(--wt-font-weight-medium);
      }
      small {
        font-size: var(--wt-font-size-sm);
        display: block;
        color: var(--wt-color-text-muted);
      }
      small.over {
        color: var(--wt-color-danger);
      }
      small.outside {
        color: var(--wt-color-warning);
      }
    `,
  ];
  @property({ attribute: false }) week!: RotaWeek;
  @property({ attribute: false }) rules: WorkRulesData | null = null;
  @property() personId = "";
  @property() businessDay = "";
  @property({ type: Boolean }) busy = false;
  @property() error = "";
  @property({ type: Boolean, attribute: false }) showCancel = false;
  #emit(name: string, detail: unknown) {
    if (!this.busy)
      this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }
  #weeklyWarning(slot: OpenSlot["slot"]) {
    const limit = candidateWarnings(this.week, slot, this.personId, this.rules).find(
      (b) => b.kind === "exceeds_weekly_max",
    );
    return limit && breachText(limit);
  }
  #row({ slot, areaName }: OpenSlot, outside: boolean) {
    const role = this.week.staffRoles.find((r) => r.id === slot.staffRoleId)!;
    const warning = this.#weeklyWarning(slot);
    return html`<button
      data-slot=${slot.key}
      ?disabled=${this.busy}
      @click=${() => this.#emit("choose-slot", { slot })}
    >
      <strong>${formatTimeRange(slot.startsAt, slot.endsAt)} · ${areaName} · ${role.name}</strong>${
        outside ? html`<small class="outside">${t("staffing.rota.outside_role")}</small>` : nothing
      }${warning ? html`<small class="over" data-test="would-make">${warning}</small>` : nothing}
    </button>`;
  }
  override render() {
    if (!this.week) return nothing;
    const { own, other } = openSlots(this.week, this.personId, this.businessDay);
    const name = this.week.people.find((p) => p.personId === this.personId)!.name;
    // The popup it sits in carries this text as its heading, which is what a screen reader hears.
    return html`<p class="title" data-test="open-title" aria-hidden="true">
        ${openHeading(this.week, this.personId, this.businessDay)}
      </p>
      ${
        own.length
          ? html`<section>
              <h3>${tf("staffing.rota.open_in_roles", { name })}</h3>
              ${own.map((o) => this.#row(o, false))}
            </section>`
          : nothing
      }
      ${
        other.length
          ? html`<section>
              <h3>${t("staffing.rota.open_other")}</h3>
              ${other.map((o) => this.#row(o, true))}
            </section>`
          : nothing
      }
      ${own.length + other.length === 0 ? emptyReadMessage(t("staffing.rota.no_open")) : nothing}
      ${formMessage(this.error)}
      <wt-button
        variant="link"
        data-test="another-shift"
        ?disabled=${this.busy}
        @click=${() =>
          this.#emit("another-shift", { personId: this.personId, businessDay: this.businessDay })}
        >${t("staffing.rota.another_shift")}</wt-button
      >
      ${
        this.showCancel
          ? html`<wt-button
              variant="secondary"
              data-test="cancel"
              ?disabled=${this.busy}
              @click=${() => this.#emit("close-menu", {})}
              >${t("staffing.role.cancel")}</wt-button
            >`
          : nothing
      }`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rota-open-slots": OpenSlotsMenu;
  }
}
