import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { menuSheetSectionHeadingStyles, type WtRowActions } from "@waitron/ui";
import { helpText } from "../i18n/help-strings.js";
import { fill, t } from "../i18n/t.js";

type Row = TemplateResult | typeof nothing;
export interface FloorMenuLayer {
  key: string;
  parent?: string;
  label: string;
  description: string;
  rows: Row;
  count?: number;
  face?: { name: string; content: TemplateResult };
}

/** For `floorHoursRows`: the count sits before the chevron. */
export const floorHoursRowStyles = css`
  button[data-my-hours] wt-menu-row::part(trailing) {
    order: 1;
  }
  button[data-my-hours] {
    border-radius: 0;
    --wt-menu-row-outer-divider: var(--wt-field-line-width);
  }
`;

export const floorMenuLayerStyles = css`
  till-floor-menu-layers {
    display: block;
  }
  till-floor-menu-layers [data-sheet-heading] {
    ${menuSheetSectionHeadingStyles}
    display: block;
  }
  @media (max-height: 680px) {
    .floor-menu[data-sheet-panel] [data-sheet-heading] {
      padding-block-start: var(--wt-space-1);
    }
  }
  [data-start-tiles] {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  [data-counter-tiles] {
    padding-block: var(--wt-space-2);
  }
  [data-start-tiles],
  [data-counter-tiles] {
    display: grid;
    gap: var(--wt-space-2);
    padding-inline: var(--wt-menu-row-padding-start);
  }
  [data-floor-layer-link] {
    min-block-size: var(--wt-menu-row-height);
    padding-inline: var(--wt-menu-row-padding-start) var(--wt-space-4);
    border-block-end: var(--wt-field-line-width) solid var(--wt-color-border);
    border-radius: 0;
    font-size: var(--wt-menu-row-label-size);
  }
  [data-floor-layer-copy] {
    flex: 1;
    overflow-wrap: anywhere;
  }
  [data-floor-layer-link="you"] > .floor-operator {
    flex: 1;
    padding-inline: 0;
  }
  .floor-menu [data-floor-layer-link="you"] {
    border-block-end: 0;
  }
  .floor-menu [data-floor-layer-link="you"]:has(~ .floor-clock-actions) {
    margin-block-end: var(--wt-space-1);
  }
  .floor-menu section:not(:has(+ [data-sheet-heading], + [data-floor-waiting])),
  .floor-menu [data-floor-layer-heading]:not(:has(+ till-signed-in-account)) {
    border-block-end: var(--wt-field-line-width) solid var(--wt-color-border);
  }
  .floor-menu [data-floor-layer-heading]:not(:has(+ till-signed-in-account)) {
    padding-block-end: var(--wt-space-2);
    margin-block-end: 0;
  }
  [data-floor-layer-copy] small {
    display: block;
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
  [data-floor-layer-copy] small::first-letter {
    text-transform: uppercase;
  }
  [data-floor-layer-trailing] {
    display: flex;
    align-items: center;
    gap: var(--wt-menu-row-gap);
  }
  [data-row-choice] wt-icon[name="open-in-new"] {
    --wt-action-native-icon-color: var(--wt-color-text-muted);
  }
  [data-floor-help] {
    --wt-menu-row-padding-end: calc(
      var(--wt-space-4) - (var(--wt-tap-min) - var(--wt-font-size-lg)) / 2
    );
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
    border-block-end-width: 0;
  }
  [data-floor-waiting] wt-menu-row::part(trailing) {
    order: 1;
  }
  [data-floor-waiting] [data-row-choice] {
    border-radius: 0;
  }
  ${floorHoursRowStyles}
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
      return;
    }
    // Back to the first page as it opens, not as it closes: the sheet slides away as it was. Drawn
    // now, since the menu focuses its first row straight after this event.
    if (this.layer) {
      this.layer = "";
      this.performUpdate();
    }
    if (this.menu) return;
    const rows = this.assignedSlot?.assignedSlot?.parentElement;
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

  openLayer(key: string): Promise<void> {
    this.#popup?.show();
    return this.#show(key, "[data-floor-layer-back]");
  }

  override willUpdate(): void {
    if (this.layer && !this.layers.some(({ key }) => key === this.layer))
      void this.#show("", "[data-floor-layer-link]");
    const approval = this.querySelector("[data-floor-approval]:focus");
    if (approval)
      void this.updateComplete.then(() => {
        if (approval.isConnected) return;
        const next =
          this.querySelector<HTMLElement>("[data-floor-approval]") ??
          this.querySelector<HTMLElement>(
            '[data-floor-layer-link]:not([data-floor-layer-link="you"])',
          );
        next?.focus();
      });
  }

  #link = ({ key, label, description, count = 0, face }: FloorMenuLayer): TemplateResult => html`
    <button
      type="button"
      role=${this.menu ? "menuitem" : nothing}
      data-row-choice
      data-keep-open
      data-floor-layer-link=${key}
      aria-label=${count > 0 && face ? `${face.name}, ${description} ${count}` : nothing}
      @click=${() => void this.#show(key, "[data-floor-layer-back]")}
    >
      ${face?.content ?? html`<span data-floor-layer-copy>${label}${description ? html`<small>${description}</small>` : nothing}</span>`}
      <span data-floor-layer-trailing>
        ${count > 0 ? html`<wt-count-badge tone="warning" .count=${count}></wt-count-badge>` : nothing}
        <wt-icon name="chevron-right" size="lg" aria-hidden="true"></wt-icon>
      </span>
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
              @click=${() => (active.parent ? void this.openLayer(active.parent) : void this.#show("", `[data-floor-layer-link="${CSS.escape(active.key)}"]`))}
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

declare global {
  interface HTMLElementTagNameMap {
    "till-floor-menu-layers": TillFloorMenuLayers;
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
  account: FloorMenuLayer | undefined;
  operator: TemplateResult;
  managerPin?: FloorMenuLayer;
  layout?: FloorMenuLayer;
  findBill: Row;
  cash: Row;
  transfer: Row;
  counters?: TemplateResult;
  settings: TemplateResult;
  information: TemplateResult;
  dashboardHref?: string;
  help: Row;
  logout: TemplateResult;
  poweredBy: Row;
  approvals: number | undefined;
  incoming: number;
  open: (action: "hours-approval" | "open-transfers") => void;
}) {
  const cash: FloorMenuLayer = {
    key: "bills",
    label: t("find_page.cash"),
    description: "",
    rows: options.cash,
  };
  const phone = {
    key: "phone",
    label: t("floor.menu_device"),
    description: t("floor.menu_device_subtitle"),
    rows: html`${options.settings}${options.information}`,
  };
  const approvals = options.approvals ?? 0;
  const approval =
    options.approvals === 0
      ? nothing
      : waitingRow(t("floor.hours_to_approve"), approvals, () => options.open("hours-approval"));
  const pending = approvals > 0 || options.incoming > 0;
  return floorMenuLayers(
    [
      ...(options.account ? [options.account] : []),
      ...(options.cash === nothing ? [] : [cash]),
      ...(options.managerPin ? [options.managerPin] : []),
      ...(options.layout ? [options.layout] : []),
      phone,
      ...(options.counters
        ? [
            {
              key: "counter",
              parent: phone.key,
              label: t("device_zones.named_counter"),
              description: "",
              rows: options.counters,
            },
          ]
        : []),
    ],
    (link) => html`
      <section aria-label=${t("floor.menu_you")}>
        ${options.account ? link(options.account) : nothing}${options.operator}
      </section>
      ${
        pending
          ? html`<span data-sheet-heading>${t("floor.waiting_for_you")}</span>
              <div data-floor-waiting>
                ${approvals > 0 ? approval : nothing}
                ${options.incoming > 0 ? waitingRow(t("department_transfer.title"), options.incoming, () => options.open("open-transfers"), true) : nothing}
              </div>`
          : nothing
      }
      ${options.approvals === undefined ? html`<div data-floor-waiting>${approval}</div>` : nothing}
      ${options.findBill} ${options.cash === nothing ? nothing : link(cash)}
      ${options.incoming > 0 ? nothing : options.transfer}
      ${options.layout ? link(options.layout) : nothing}
      ${options.managerPin ? link(options.managerPin) : nothing} ${link(phone)}
      ${
        options.dashboardHref
          ? html`<a
              data-row-choice
              href=${options.dashboardHref}
              target="_blank"
              rel="noopener"
              aria-label=${fill(t("shell.dashboard_new_tab"), { label: t("shell.dashboard") })}
            >
              <wt-menu-row label=${t("shell.dashboard")}>
                <wt-icon name="open-in-new" size="lg" aria-hidden="true"></wt-icon>
              </wt-menu-row>
            </a>`
          : nothing
      }
      ${options.help === nothing ? nothing : html`<wt-menu-row data-floor-help .label=${helpText("help.label")}>${options.help}</wt-menu-row>`}
      ${options.logout} ${options.poweredBy}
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
    <wt-menu-row label=${label} chevron>
      ${count > 0 ? html`<wt-count-badge tone="warning" .count=${count}></wt-count-badge>` : nothing}
    </wt-menu-row>
  </button>`;
}
