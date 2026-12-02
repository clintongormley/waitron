import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { menuSheetGroupHeadingStyles, menuSheetGroupStyles, type WtRowActions } from "@waitron/ui";
import { helpText } from "../i18n/help-strings.js";
import { t } from "../i18n/t.js";

type Row = TemplateResult | typeof nothing;
export interface FloorMenuLayer {
  key: string;
  label: string;
  description: string;
  rows: TemplateResult;
}

export const floorMenuLayerStyles = css`
  till-floor-menu-layers {
    display: block;
  }
  till-floor-menu-layers [data-sheet-group] {
    ${menuSheetGroupStyles}
  }
  till-floor-menu-layers [data-sheet-group] + [data-sheet-group] {
    margin-block-start: var(--wt-space-4);
  }
  till-floor-menu-layers [data-sheet-heading] {
    ${menuSheetGroupHeadingStyles}
    display: block;
  }
  .floor-menu :is(.floor-operator, .floor-clock-actions) {
    padding-inline: 0;
  }
  .floor-menu till-floor-menu-layers > section + [data-sheet-group],
  .floor-menu [data-floor-waiting] + [data-sheet-group]:not([data-floor-waiting]) {
    margin-block-start: var(--wt-space-6);
  }
  .floor-menu till-floor-menu-layers > [data-sheet-group]:has(> .logout) {
    margin-block-start: var(--wt-space-5);
  }
  @media (max-height: 680px) {
    .floor-menu[data-sheet-panel] till-floor-menu-layers > section + [data-sheet-group],
    .floor-menu[data-sheet-panel]
      [data-floor-waiting]
      + [data-sheet-group]:not([data-floor-waiting]),
    .floor-menu[data-sheet-panel] till-floor-menu-layers > [data-sheet-group]:has(> .logout) {
      margin-block-start: var(--wt-space-4);
    }
    .floor-menu[data-sheet-panel] [data-sheet-heading] {
      padding-block-start: var(--wt-space-1);
    }
  }
  [data-floor-layer-link] {
    min-block-size: var(--wt-menu-row-height);
    padding-inline: var(--wt-menu-row-padding-start) var(--wt-space-4);
    border-block-end: var(--wt-field-line-width) solid var(--wt-color-border);
    border-radius: 0;
    font-size: var(--wt-menu-row-label-size);
  }
  [data-floor-layer-link]:last-child {
    border-block-end-color: transparent;
  }
  [data-floor-layer-copy] {
    flex: 1;
    overflow-wrap: anywhere;
  }
  [data-floor-layer-copy] small {
    display: block;
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
  [data-floor-layer-copy] small::first-letter {
    text-transform: uppercase;
  }
  .floor-menu wt-segmented-control::part(button) {
    font-weight: var(--wt-font-weight-normal);
    font-size: var(--wt-font-size-md);
  }
  [data-floor-layer-heading] {
    display: flex;
    align-items: center;
    gap: var(--wt-space-2);
    margin-block-end: var(--wt-space-2);
    font-size: var(--wt-font-size-lg);
    font-weight: var(--wt-font-weight-bold);
  }
  [data-floor-layer-back] {
    inline-size: var(--wt-tap-min);
    justify-content: center;
    padding: 0;
  }
  [data-floor-waiting] wt-menu-row::part(trailing) {
    order: 1;
  }
  [data-floor-waiting] [data-row-choice] {
    border-radius: 0;
  }
  [data-menu-item][disabled] wt-menu-row::part(trailing),
  wt-menu-row[data-open-transfers][disabled]::part(trailing) {
    font-size: var(--wt-menu-row-label-size);
  }
`;

@customElement("till-floor-menu-layers")
class TillFloorMenuLayers extends LitElement {
  @property({ attribute: false }) layers: readonly FloorMenuLayer[] = [];
  @property({ attribute: false }) first!: (link: (layer: FloorMenuLayer) => Row) => TemplateResult;
  @property({ type: Boolean }) menu = false;
  @state() private layer = "";
  #popup: WtRowActions | null = null;
  #rows: HTMLElement | null = null;
  readonly #scrollResize = new ResizeObserver(() => this.#updateScrollHints());

  override createRenderRoot() {
    return this;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.#popup = this.closest("wt-row-actions");
    this.#popup?.addEventListener("wt-row-actions-toggle", this.#onToggle);
  }

  override disconnectedCallback(): void {
    this.#popup?.removeEventListener("wt-row-actions-toggle", this.#onToggle);
    this.#stopScrollHints();
    this.layer = "";
    super.disconnectedCallback();
  }

  #onToggle = (event: Event) => {
    if (event.target !== this.#popup) return;
    if (!(event as CustomEvent<{ open: boolean }>).detail.open) {
      this.#stopScrollHints();
      this.layer = "";
      return;
    }
    if (this.menu) return;
    const rows = this.assignedSlot?.parentElement;
    if (!rows) return;
    this.#rows = rows;
    rows.addEventListener("scroll", this.#updateScrollHints, { passive: true });
    this.#scrollResize.observe(rows);
    this.#scrollResize.observe(this);
  };

  #updateScrollHints = () => {
    if (!this.#rows) return;
    // Measure the content itself so spare padding does not suggest a hidden action.
    const content = this.getBoundingClientRect();
    const visible = this.#rows.getBoundingClientRect();
    this.#popup?.toggleAttribute("data-more-above", content.top < visible.top - 1);
    this.#popup?.toggleAttribute("data-more-below", content.bottom > visible.bottom + 1);
  };

  #stopScrollHints(): void {
    this.#scrollResize.disconnect();
    this.#rows?.removeEventListener("scroll", this.#updateScrollHints);
    this.#rows = null;
    this.#popup?.removeAttribute("data-more-above");
    this.#popup?.removeAttribute("data-more-below");
  }

  async #show(key: string, focus: string): Promise<void> {
    this.layer = key;
    await this.updateComplete;
    if (this.layer === key) this.querySelector<HTMLElement>(focus)?.focus();
  }

  override willUpdate(): void {
    if (this.layer && !this.layers.some(({ key }) => key === this.layer))
      void this.#show("", '[aria-checked="true"]');
    const approval = this.querySelector("[data-floor-approval]:focus");
    if (approval)
      void this.updateComplete.then(() => {
        if (approval.isConnected) return;
        const next =
          this.querySelector<HTMLElement>("[data-floor-approval]") ??
          this.querySelector<HTMLElement>("[data-floor-layer-link]");
        next?.focus();
      });
  }

  #link = ({ key, label, description }: FloorMenuLayer): TemplateResult => html`
    <button
      type="button"
      role=${this.menu ? "menuitem" : nothing}
      data-row-choice
      data-keep-open
      data-floor-layer-link=${key}
      @click=${() => void this.#show(key, "[data-floor-layer-back]")}
    >
      <span data-floor-layer-copy>${label}<small>${description}</small></span>
      <wt-icon name="chevron-right" size="lg" aria-hidden="true"></wt-icon>
    </button>
  `;

  override render(): TemplateResult {
    const active = this.layers.find(({ key }) => key === this.layer);
    return active === undefined
      ? this.first(this.#link)
      : html`<div data-floor-layer-heading>
            <button
              type="button"
              role=${this.menu ? "menuitem" : nothing}
              data-row-choice
              data-floor-layer-back
              data-keep-open
              aria-label=${t("action.back")}
              @click=${() => void this.#show("", `[data-floor-layer-link="${CSS.escape(active.key)}"]`)}
            >
              <wt-icon name="chevron-left" size="lg" aria-hidden="true"></wt-icon>
            </button>
            <span role=${this.menu ? nothing : "heading"} aria-level=${this.menu ? nothing : 2}
              >${active.label}</span
            >
          </div>
          ${active.rows}`;
  }
}

export function floorMenuLayers(
  layers: readonly FloorMenuLayer[],
  first: TillFloorMenuLayers["first"],
  menu = false,
) {
  return html`<till-floor-menu-layers
    .layers=${layers}
    .first=${first}
    .menu=${menu}
  ></till-floor-menu-layers>`;
}

export function floorMoreLayers(options: {
  operator: TemplateResult;
  bills: readonly [findBill: Row, cash: Row, closeDrawer: Row];
  transfer: (hasOtherActions: boolean) => Row;
  time: readonly [hours: Row, schedule: Row];
  settings: TemplateResult;
  information: TemplateResult;
  help: TemplateResult;
  logout: TemplateResult;
  poweredBy: Row;
  approvals: number | undefined;
  incoming: number;
  open: (action: "hours-approval" | "open-transfers") => void;
}) {
  const billRows: Row[] = [
    ...options.bills,
    options.transfer(options.bills.some((row) => row !== nothing)),
  ];
  const bills = billRows.filter((row) => row !== nothing);
  const time = options.time.filter((row) => row !== nothing);
  const layer = (
    key: string,
    label: string,
    rows: readonly Row[],
    description: string[],
  ): FloorMenuLayer => ({
    key,
    label,
    description: description.join(", "),
    rows: html`<div data-sheet-group>${rows}</div>`,
  });
  const billCopy = (
    [
      "find_bill.open",
      "floor.cash_subtitle",
      "floor.drawer_subtitle",
      "floor.transfer_subtitle",
    ] as const
  )
    .filter((_, index) => billRows[index] !== nothing)
    .map((key) => t(key));
  const billsLayer = layer("bills", t("floor.menu_bills_cash"), bills, billCopy);
  const timeLayer = layer("time", t("floor.menu_time"), time, [
    t("hours.mine"),
    t("floor.schedule_subtitle"),
  ]);
  const phone = {
    key: "phone",
    label: t("floor.menu_device"),
    description: t("floor.menu_device_subtitle"),
    rows: html`<div data-sheet-group>${options.settings}</div>
      <div data-sheet-group>${options.information}</div>`,
  };
  const approvals = options.approvals ?? 0;
  const approval =
    options.approvals === 0
      ? nothing
      : waitingRow(t("floor.hours_to_approve"), approvals, () => options.open("hours-approval"));
  const pending = approvals > 0 || options.incoming > 0;
  return floorMenuLayers(
    [billsLayer, timeLayer, phone].filter(
      ({ key }) => key === "phone" || (key === "bills" ? bills : time).length > 1,
    ),
    (link) => html`
      <section aria-label=${t("floor.menu_you")}>${options.operator}</section>
      ${
        pending
          ? html`<span data-sheet-heading>${t("floor.waiting_for_you")}</span>
              <div data-sheet-group data-floor-waiting>
                ${approvals > 0 ? approval : nothing}
                ${options.incoming > 0 ? waitingRow(t("floor.incoming_transfers"), options.incoming, () => options.open("open-transfers"), true) : nothing}
              </div>`
          : nothing
      }
      ${options.approvals === undefined ? html`<div data-sheet-group data-floor-waiting>${approval}</div>` : nothing}
      <div data-sheet-group>
        ${bills.length > 1 ? link(billsLayer) : (bills[0] ?? nothing)}
        ${time.length > 1 ? link(timeLayer) : (time[0] ?? nothing)} ${link(phone)}<wt-menu-row
          .label=${helpText("help.label")}
          >${options.help}</wt-menu-row
        >
      </div>
      <div data-sheet-group>${options.logout}</div>
      ${options.poweredBy}
    `,
  );
}

function waitingRow(label: string, count: number, open: () => void, transfers = false) {
  return html`<button
    type="button"
    data-row-choice
    ?data-floor-approval=${!transfers}
    ?data-open-transfers=${transfers}
    aria-label=${count > 0 ? `${label} ${count}` : label}
    @click=${open}
  >
    <wt-menu-row label=${label} chevron divider>
      ${count > 0 ? html`<wt-count-badge tone="warning" .count=${count}></wt-count-badge>` : nothing}
    </wt-menu-row>
  </button>`;
}
