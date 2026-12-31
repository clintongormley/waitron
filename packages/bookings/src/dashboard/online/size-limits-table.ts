import { currentLocale } from "@waitron/dashboard-kit";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-number-stepper.js";
import "@waitron/ui/src/components/wt-icon.js";
import type { BookingProfile } from "../../online/profile.js";
import { sizeRows, type SizeRange } from "../../online/size-rows.js";
import { guestsText, t, tf } from "../strings.js";

import { typedCount, type Editable, type Feedback } from "./accept-section.js";
type Zones = Editable<NonNullable<BookingProfile["zones"]>>;
type Change = CustomEvent<{ value: string }>;

@customElement("booking-size-limits")
export class SizeLimitsTable extends LitElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
        min-width: 0;
      }
      div {
        overflow-x: auto;
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-lg);
        background: var(--wt-color-surface);
      }
      table {
        width: 100%;
        border-spacing: 0;
        table-layout: fixed;
      }
      th,
      td {
        padding: var(--wt-space-1);
        text-align: start;
        overflow-wrap: anywhere;
        border-bottom: 1px solid var(--wt-color-border);
      }
      tbody td:has(wt-combobox) {
        padding-inline: calc(var(--wt-space-1) / 2);
      }
      th:first-child {
        position: sticky;
        left: 0;
        background: var(--wt-color-surface);
        z-index: 1;
        padding-inline: var(--wt-space-4) var(--wt-space-1);
      }
      thead th {
        font-size: var(--wt-font-size-sm);
        color: var(--wt-color-text-muted);
        vertical-align: bottom;
        padding-block: var(--wt-space-3);
      }
      tbody th,
      tfoot th {
        font-weight: normal;
      }
      tfoot :is(th, td) {
        border-bottom: 0;
        border-top: 1px solid var(--wt-color-border);
      }
      button {
        display: flex;
        align-items: center;
        gap: var(--wt-space-1);
        min-height: 44px;
        background: none;
        border: 0;
        color: inherit;
        font: inherit;
        text-align: start;
        padding: 0;
        cursor: pointer;
      }
      tbody th {
        overflow-wrap: normal;
      }
      wt-icon {
        flex: none;
        color: var(--wt-color-text-muted);
      }
      tbody td:not(:has(wt-combobox)) {
        padding-inline-start: var(--wt-space-3);
      }
      @media (max-width: 500px) {
        th:first-child {
          padding-inline: var(--wt-space-1);
          &:has(.child) {
            padding-inline-end: 0;
          }
        }
      }
      button[aria-expanded="false"] wt-icon {
        transform: rotate(-90deg);
      }
      span {
        display: block;
        padding-inline-start: var(--wt-space-4);
      }
      .child {
        padding-inline-start: var(--wt-space-5);
      }
      @media (min-width: 650px) {
        thead th:first-child:nth-last-child(3) {
          width: 40%;
        }
        tbody td:has(wt-combobox) {
          padding-inline: var(--wt-space-2);
        }
        .child {
          padding-inline-start: var(--wt-space-6);
        }
      }
      wt-number-stepper {
        --wt-stepper-field-width: 100%;
        width: 100%;
      }
      strong {
        color: var(--wt-color-danger);
      }
    `,
  ];
  @property({ attribute: false }) zones: Zones = [];
  @property({ attribute: false }) names: ReadonlyMap<string, string> = new Map();
  @property({ type: Boolean }) disabled = false;
  @property({ attribute: false }) feedback?: Feedback;
  @state() private open: SizeRange[] = [];

  private change(zone: Zones[number], patch: Partial<Zones[number]>) {
    this.zones = this.zones.map((z) => (z === zone ? { ...z, ...patch } : z));
    this.dispatchEvent(new CustomEvent("limits-change", { detail: this.zones }));
  }

  override render() {
    const options = [
      { value: "all", label: t("booking.unlimited") },
      { value: "0", label: t("booking.none") },
      ...Array.from({ length: 20 }, (_, i) => ({ value: String(i + 1), label: String(i + 1) })),
    ];
    const name = (z: Zones[number]) => this.names.get(z.zoneId);
    const single = (partySize: number, child = false) => {
      const text = guestsText({ partySize });
      return html`<tr>
        <th scope="row"><span class=${child ? "child" : ""}>${text}</span></th>
        ${this.zones.map(
          (z) =>
            html`<td>
              <wt-combobox
                hide-label
                .label=${text + " · " + name(z)}
                .options=${options}
                .value=${String(z.sizes[partySize - 1] ?? "all")}
                ?disabled=${this.disabled}
                @wt-change=${(e: Change) => {
                  if (!child && !this.open.some(([first]) => first === partySize))
                    this.open = [...this.open, [partySize, partySize]];
                  const sizes = [...z.sizes];
                  sizes[partySize - 1] = e.detail.value === "all" ? null : Number(e.detail.value);
                  this.change(z, { sizes });
                }}
              ></wt-combobox>
            </td>`,
        )}
      </tr>`;
    };
    return html`<div>
      <table
        aria-label=${t("booking.sizes")}
        style=${"min-width:" + (this.zones.length + 1) * (currentLocale() === "eu-ES" ? 140 : 120) + "px"}
      >
        <thead>
          <tr>
            <th scope="col">${t("booking.simultaneous")}</th>
            ${this.zones.map((z) => html`<th scope="col">${name(z)}</th>`)}
          </tr>
        </thead>
        <tbody>
          ${sizeRows(
            this.zones.map((z) => z.sizes),
            this.open,
          ).map(([first, last]) => {
            if (first === last) return single(first);
            const expanded = this.open.some(([start]) => start === first);
            return html`<tr>
                <th scope="row">
                  <button
                    type="button"
                    aria-expanded=${String(expanded)}
                    @click=${() => {
                      this.open = expanded
                        ? this.open.filter(([start]) => start !== first)
                        : [...this.open, [first, last]];
                    }}
                  >
                    <wt-icon name="chevron-down" size="sm"></wt-icon
                    >${tf("booking.party_range", { first: String(first), last: String(last) })}
                  </button>
                </th>
                ${this.zones.map((z) => html`<td>${expanded ? nothing : z.sizes[first - 1] === 0 ? t("booking.none") : t("booking.unlimited")}</td>`)}
              </tr>
              ${expanded ? Array.from({ length: last - first + 1 }, (_, i) => single(first + i, true)) : nothing}`;
          })}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">${t("booking.walk_ins")} <strong>*</strong></th>
            ${this.zones.map(
              (z) =>
                html`<td>
                  <wt-number-stepper
                    hide-label
                    required
                    .label=${t("booking.walk_ins") + " · " + name(z)}
                    .value=${String(z.walkInTables)}
                    max="99"
                    .error=${this.feedback?.errors["walk-" + z.zoneId] ?? ""}
                    @focusout=${() => this.feedback?.leave("walk-" + z.zoneId)}
                    .increaseLabel=${(label: string) => tf("booking.increase", { label })}
                    .decreaseLabel=${(label: string) => tf("booking.decrease", { label })}
                    ?disabled=${this.disabled}
                    @wt-change=${(e: Change) => this.change(z, { walkInTables: typedCount(e.detail.value) })}
                  ></wt-number-stepper>
                </td>`,
            )}
          </tr>
        </tfoot>
      </table>
    </div>`;
  }
}
