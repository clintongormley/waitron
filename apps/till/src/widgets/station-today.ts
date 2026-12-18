import { localRefusals, localRefusalStyles, refusalBox } from "./refusal-box.js";
import { choiceChipStyles } from "@waitron/ui/src/components/choice-chip.js";
import { stationColourDotStyles } from "./station-colour-dot.js";
import type { stationSummary } from "./station-tabs.js";
import { LitElement, css, html, nothing } from "lit";
import { failedReadPanel, firstReadNoticeStyles } from "./first-read-notice.js";
import type { PropertyValues, TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import type { TillApi } from "../api/client.js";
import type { Station, StationDestination, StationTodayWrite } from "../api/kitchen-api.js";
import type { StaffMember } from "../api/device-session-api.js";
import { t } from "../i18n/t.js";
import { codeHasWords, codeMessage } from "../i18n/codes.js";
import { limited, TABLE_REQUEST_LIMIT_MS } from "../state/draft-sync.js";
import "./station-today-dialog.js";
import "./supervisor-override-dialog.js";
import {
  approverRefusal,
  type ApproverRefusal,
  type OverrideConfirmDetail,
} from "./supervisor-override-dialog.js";

@customElement("till-station-today")
export class TillStationToday extends LitElement {
  static override styles = [
    localRefusalStyles,
    firstReadNoticeStyles,
    baseStyles,
    choiceChipStyles,
    stationColourDotStyles,
    css`
      .chip {
        grid-row: 1;
        white-space: nowrap;
      }
      span.chip,
      .chip::part(trigger) {
        min-height: 48px;
        font-size: calc(var(--wt-font-size-md) * 19 / 14 * var(--board-scale, 1));
      }
      .chip [slot="trigger"],
      span.chip,
      .station-heading {
        gap: var(--wt-space-2);
      }
      .chip[data-open]::part(trigger) {
        border-color: currentColor;
        box-shadow: inset 0 0 0 1px currentColor;
      }
      .chip::part(popup) {
        width: min(300px, calc(100vw - var(--wt-space-6)));
        padding: 0;
        white-space: normal;
      }
      .station-heading {
        display: flex;
        align-items: center;
        font-size: calc(var(--wt-font-size-md) * 19 / 14);
        font-weight: var(--wt-font-weight-kitchen-allergy);
        padding: var(--wt-space-4) var(--wt-space-4) var(--wt-space-1);
        overflow-wrap: anywhere;
      }
      .chip p,
      .muted {
        color: var(--wt-color-text-muted);
      }
      .chip p {
        font-size: var(--wt-font-size-lg);
        padding: 0 var(--wt-space-4) var(--wt-space-3);
        border-bottom: 1px solid var(--wt-color-border);
      }
      .chip button[data-action] {
        width: 100%;
        border: none;
        background: none;
        color: inherit;
        font: inherit;
        cursor: pointer;
        padding: 0;
        --wt-menu-row-height: 52px;
      }
    `,

    css`
      .line + [data-first-read-failed] {
        margin-block: var(--wt-space-3);
      }
      .line {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: var(--wt-space-3);
      }
      p {
        margin: 0;
      }
      :host([quiet]) wt-button::part(button) {
        min-block-size: 48px;
        font-size: var(--wt-font-size-lg);
      }
    `,
  ];
  @property({ attribute: false }) reportChipError?: (notice?: TemplateResult | string) => void;
  @property({ attribute: false }) chip?: ReturnType<typeof stationSummary>;
  @property({ attribute: false }) api?: TillApi;
  @property({ attribute: false }) station?: Station;
  @property({ attribute: false }) stations: readonly Pick<Station, "id" | "name">[] = [];
  @property({ type: Boolean }) deviceMode = false;
  @property({ type: Boolean }) quiet = false;
  @property({ type: Boolean }) nameAction = false;
  @state() private busy = false;
  @state() private openDishCount = 0;
  @state() private destinations: StationDestination[] | null = null;
  @state() private refusal: string | null = null;
  @state() private authorizers: StaffMember[] | null = null;
  @state() private pinError: ApproverRefusal | null = null;
  #intent?: StationTodayWrite;
  #deviceAuthorizers: StaffMember[] = [];
  #generation = 0;
  override disconnectedCallback(): void {
    this.#reset();
    super.disconnectedCallback();
  }
  override willUpdate(changed: PropertyValues): void {
    if (!changed.has("station")) return;
    const previous = changed.get("station") as Station | undefined;
    if (previous?.id !== this.station?.id) this.#reset();
    else if (previous?.open !== this.station?.open) this.refusal = null;
  }
  #reset(): void {
    this.#generation++;
    this.busy = false;
    this.destinations = null;
    this.openDishCount = 0;
    this.authorizers = null;
    this.#intent = undefined;
    this.#deviceAuthorizers = [];
    this.refusal = null;
    this.pinError = null;
  }
  #current(generation: number, id: string): boolean {
    return this.isConnected && generation === this.#generation && this.station?.id === id;
  }
  #refuse(code: string): void {
    if (this.reportChipError && this.destinations === null) this.reportChipError(code);
    else this.refusal = code;
  }
  #readMessage(code: string) {
    if (codeHasWords(code)) return codeMessage(code);
    return t("kitchen_screen.destinations_failed");
  }
  #notice(code: string) {
    if (this.station!.open)
      return failedReadPanel(this.#readMessage(code), () => {
        if (this.station?.open) return this.#act();
      });
    return localRefusals(
      refusalBox(
        {
          said: codeMessage(code),
          close: () => {
            this.refusal = null;
          },
        },
        { resting: () => this.renderRoot.querySelector<HTMLElement>("[data-action]") ?? this },
      ),
    );
  }
  #managerFailure(error: unknown) {
    const code = this.#code(error);
    return codeHasWords(code) ? code : "station.managers_unread";
  }
  #code(error: unknown): string {
    return typeof error === "object" &&
      error !== null &&
      "code" in error &&
      typeof error.code === "string"
      ? error.code
      : "network.error";
  }
  async #act(): Promise<void> {
    const station = this.station;
    if (
      !this.isConnected ||
      !this.api ||
      !station ||
      !station.active ||
      station.isDefault ||
      this.busy ||
      this.destinations ||
      this.authorizers
    )
      return;
    if (!station.open && !this.deviceMode) {
      await this.#write({ state: "open" });
      return;
    }
    const generation = ++this.#generation;
    const id = station.id;
    this.busy = true;
    this.refusal = null;
    this.reportChipError?.();
    try {
      const answer = await this.#readToday(id);
      if (this.#current(generation, id)) {
        if (answer.authorizers) this.#deviceAuthorizers = answer.authorizers;
        if (station.open) {
          this.destinations = answer.destinations;
          this.openDishCount = answer.openDishCount;
        } else this.#askDeviceManager({ state: "open" });
      }
    } catch (error) {
      if (!this.#current(generation, id)) return;
      const code = station.open ? this.#code(error) : this.#managerFailure(error);
      if (this.reportChipError)
        this.reportChipError(failedReadPanel(this.#readMessage(code), () => this.#act()));
      else this.refusal = code;
    } finally {
      if (this.#current(generation, id)) this.busy = false;
    }
  }
  async #readToday(id: string): Promise<{
    destinations: StationDestination[];
    authorizers?: StaffMember[];
    openDishCount: number;
  }> {
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    try {
      return this.deviceMode
        ? await this.api!.deviceStationToday(id, { signal: limit.signal })
        : await this.api!.stationToday(id, { signal: limit.signal });
    } finally {
      limit.done();
    }
  }
  #askDeviceManager(intent: StationTodayWrite): void {
    this.#intent = intent;
    this.authorizers = this.#deviceAuthorizers;
  }
  async #write(intent: StationTodayWrite, override?: OverrideConfirmDetail): Promise<void> {
    if (!this.isConnected || !this.api || !this.station || this.busy) return;
    if (this.deviceMode && !override) {
      this.#askDeviceManager(intent);
      return;
    }
    const generation = ++this.#generation;
    const id = this.station.id;
    this.#intent = intent;
    this.busy = true;
    this.refusal = null;
    this.pinError = null;
    try {
      if (this.deviceMode) {
        const { state, sendsToStationId, openDishes } = intent;
        await this.api.deviceSetStationToday(id, {
          state,
          ...(sendsToStationId === undefined ? {} : { sendsToStationId }),
          ...(openDishes === undefined ? {} : { openDishes }),
          authorizer: override!,
        });
      } else await this.api.setStationToday(id, override ? { ...intent, override } : intent);
      if (!this.#current(generation, id)) return;
      this.shadowRoot!.querySelector("till-station-today-dialog")?.commit();
      this.#reset();
      this.dispatchEvent(
        new CustomEvent("station-today-changed", {
          detail: { stationId: id },
          bubbles: true,
          composed: true,
        }),
      );
    } catch (error) {
      if (!this.#current(generation, id)) return;
      const code = this.#code(error);
      if (override && this.authorizers && (code === "pin.invalid" || code === "pin.throttled")) {
        this.pinError = approverRefusal(error, override.personId);
      } else if (code === "authorization.not_permitted") {
        const limit = limited(TABLE_REQUEST_LIMIT_MS);
        try {
          const people = this.deviceMode
            ? (await this.api.deviceStationToday(id, { signal: limit.signal })).authorizers
            : await this.api.serviceDayAuthorizers({ signal: limit.signal });
          if (this.#current(generation, id)) {
            this.authorizers = people;
            if (this.deviceMode) this.#deviceAuthorizers = people;
          }
        } catch (readError) {
          if (this.#current(generation, id))
            this.#refuse(
              this.destinations === null ? this.#managerFailure(readError) : this.#code(readError),
            );
        } finally {
          limit.done();
        }
      } else {
        this.authorizers = null;
        this.#refuse(code);
        const needsDishChoice =
          code === "management.request_invalid" &&
          typeof error === "object" &&
          error !== null &&
          "field" in error &&
          error.field === "openDishes";
        if (
          (code === "station.destination_invalid" || needsDishChoice) &&
          this.destinations !== null
        ) {
          try {
            const answer = await this.#readToday(id);
            if (this.#current(generation, id)) {
              this.destinations = answer.destinations;
              this.openDishCount = answer.openDishCount;
              if (needsDishChoice) this.refusal = null;
              if (answer.authorizers) this.#deviceAuthorizers = answer.authorizers;
            }
          } catch {
            /* Keep the write refusal when the refresh also fails. */
          }
        }
      }
    } finally {
      if (this.#current(generation, id)) this.busy = false;
    }
  }
  #line(): string {
    const s = this.station!;
    if (!s.active) return t("station_today.switched_off");
    if (s.isDefault) return t("station_today.default");
    if (s.open) return t("station_today.open");
    const destination = this.stations.find((d) => d.id === s.sendsTo)?.name;
    return destination
      ? t("station_today.closed_by_hand").replace("{station}", () => destination)
      : t("station_today.closed");
  }
  #stationChip(station: Station, action: string, canChange: boolean) {
    const { count, work, closed, colour } = this.chip!;
    const dot = html`<span class="station-dot" data-station-colour=${colour ?? nothing}></span>`;
    const content = html`${dot}${station.open ? html`${station.name} <span class="muted">${count}</span>` : html`<span class="muted">${closed}</span>`}`;
    const label = station.open ? `${station.name} ${work}` : closed;
    if (!canChange)
      return html`<span class="chip" role="img" aria-label=${label}>${content}</span>`;
    return html`<wt-row-actions
      class="chip"
      align="start"
      opens-below
      stays-below
      label=${label}
      ?disabled=${this.busy}
      @wt-row-actions-toggle=${(event: CustomEvent<{ open: boolean }>) => (event.currentTarget as HTMLElement).toggleAttribute("data-open", event.detail.open)}
    >
      <span slot="trigger"
        >${content}<wt-icon name="chevron-down" aria-hidden="true"></wt-icon
      ></span>
      <div class="station-heading">${dot}${station.name}</div>
      <p>${station.open ? `${t("station_today.open")} · ${work}` : t("station_today.closed")}</p>
      <div role="menu" aria-label=${station.name}>
        <button role="menuitem" type="button" data-action @click=${() => this.#act()}>
          <wt-menu-row .label=${action}></wt-menu-row>
        </button>
      </div>
    </wt-row-actions>`;
  }
  override render() {
    const station = this.station;
    if (!station) return nothing;
    const canChange = station.active && !station.isDefault;
    const action = this.nameAction
      ? t(station.open ? "station_today.dialog_heading" : "station_today.open_named").replace(
          "{station}",
          () => station.name,
        )
      : t(station.open ? "station_today.close" : "station_today.open_action");
    return html`${
      this.chip
        ? this.#stationChip(station, action, canChange)
        : html`<div class="line">
            ${this.quiet && canChange && station.open ? nothing : html`<p data-status>${this.#line()}</p>`}
            ${
              canChange
                ? html`<wt-button
                    data-action
                    variant=${this.quiet || this.destinations !== null || this.authorizers !== null ? "secondary" : "primary"}
                    ?disabled=${this.busy || this.destinations !== null || this.authorizers !== null}
                    @click=${() => this.#act()}
                    >${action}</wt-button
                  >`
                : nothing
            }
          </div>`
    }
    ${this.refusal && this.destinations === null ? this.#notice(this.refusal) : nothing}
    ${
      this.destinations !== null
        ? html`<till-station-today-dialog
            .stationName=${station.name}
            .openDishCount=${this.openDishCount}
            .destinations=${this.destinations}
            .busy=${this.busy || this.authorizers !== null}
            .refusal=${this.refusal}
            @close=${(e: Event) => {
              e.stopPropagation();
              this.#reset();
            }}
            @station-today-confirm=${(
              e: CustomEvent<Pick<StationTodayWrite, "sendsToStationId" | "openDishes">>,
            ) => {
              e.stopPropagation();
              void this.#write({ state: "closed", ...e.detail });
            }}
          ></till-station-today-dialog>`
        : nothing
    }
    ${
      this.authorizers !== null
        ? html`<till-supervisor-override-dialog
            .authorizers=${this.authorizers}
            .error=${this.pinError}
            @override-cancel=${(e: Event) => {
              e.stopPropagation();
              if (!this.busy) {
                this.authorizers = null;
                this.pinError = null;
              }
            }}
            @override-confirm=${(e: CustomEvent<OverrideConfirmDetail>) => {
              e.stopPropagation();
              if (this.#intent) void this.#write(this.#intent, e.detail);
            }}
          ></till-supervisor-override-dialog>`
        : nothing
    }`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "till-station-today": TillStationToday;
  }
}
