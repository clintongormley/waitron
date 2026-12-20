import type { AllergyPatch, AllergyMoveRead } from "@waitron/module";
import type { AllergyConfirmDetail, AllergyFieldRefusal } from "./party-allergy-dialog.js";
import "./party-allergy-dialog.js";
import { allergenList, checkSheetRows } from "./party-allergy-steps.js";
import { LitElement, css, html, nothing, unsafeCSS } from "lit";
import type { ClosedZoneQuestion, StationStop } from "../state/late-send.js";
import { customElement, property, state } from "lit/decorators.js";
import { trackDialog } from "./track-dialog.js";
import { live } from "lit/directives/live.js";
import { styleMap } from "lit/directives/style-map.js";
import { conjunctionList, PARTY_NAME_MAX, type Dining } from "@waitron/shared";
import "@waitron/ui/src/components/wt-choice-tile.js";
import "@waitron/ui/src/components/wt-step-sheet.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-foot-button-bar.js";
import {
  orderSheetPlacement,
  type OrderSheetInsets,
} from "../screens/table-action-panel-placement.js";
import { FormFeedback, baseStyles, MediaQueryController, type WtDialog } from "@waitron/ui";
import "@waitron/ui/src/components/wt-form-actions.js";
import { clockTime, currentLocale, fill, t } from "../i18n/t.js";
import { PHONE_WIDTH } from "./chooser-styles.js";
import "@waitron/ui/src/components/wt-icon.js";
import "./notice-warning-icon.js";
import { dishQuantityText } from "./dish-format.js";

export type LateSendPurpose = "send" | "save" | "extras" | "stored";

export interface LateSendDish {
  quantity: string;
  name: string;
  unitName?: Record<string, string> | null;
  soldInEach?: boolean;
  /** The extras a change adds to the dish, by name; absent on a dish asked about itself. */
  extras?: readonly string[];
}

/** A station that stopped taking orders and its dishes; `stationId` null: dishes no station makes,
 * `name` being their period's. `stopped`: when it stopped, when known. */
export interface LateSendStation {
  stationId: string | null;
  name: string;
  stopped: StationStop | null;
  dishes: readonly LateSendDish[];
}

export interface SendCheck {
  closedCount?: number;
  scopeKey?: string;
  back?: (() => void) | undefined;
  heading: string;
  action: string;
  allergy?: Pick<AllergyMoveRead, "partyId" | "snapshot" | "dishes">;
  patch?: AllergyPatch;
  askName?: boolean;
  counters?: readonly { id: string; name: string }[];
  counterId?: string;
  label?: string;
  dining?: Dining;
  numberedSend?: boolean;
  insets?: OrderSheetInsets;
}

let sectionIds = 0;

/**
 * Lists dishes whose station stopped (or, without `stations`, whose period ended) and changes
 * nothing itself: Remove (Don't add them, for extras; Don't send them, for stored dishes) sends
 * `wt-late-send-removed`, Send the rest `wt-late-send-rest`, the agreement `wt-late-send-agreed`,
 * and dismissing it `wt-late-send-cancelled`.
 */
@customElement("till-late-send-dialog")
export class TillLateSendDialog extends LitElement {
  static override styles = [
    baseStyles,
    checkSheetRows,
    css`
      .check,
      .answers {
        display: grid;
        gap: var(--wt-space-3);
      }
      .answers {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
      .check > div:only-of-type > .answers:has([data-allergy-add]) {
        grid-template-columns: minmax(0, 1fr) minmax(
            min(var(--wt-till-settlement-action-min-width), 56%),
            1fr
          );
      }
      wt-choice-tile[data-late-agreed]::part(button) {
        padding-inline: calc(var(--wt-space-2) - var(--wt-choice-border-width));
      }
      wt-choice-tile[data-late-agreed]::part(button),
      [data-allergy-add]::part(button) {
        gap: var(--wt-space-1);
      }
      .summary {
        margin-block-start: var(--wt-space-2);
        color: var(--wt-color-text-muted);
        overflow-wrap: anywhere;
      }
      .summary span {
        white-space: nowrap;
      }
      .summary wt-button {
        margin-block: calc((1lh - var(--wt-tap-min)) / 2);
        vertical-align: middle;
      }
      .summary strong {
        color: var(--wt-color-text);
      }
      wt-foot-button-bar::part(footer) {
        padding: 0;
        border: 0;
        margin-block-start: var(--wt-space-3);
      }
      h2 {
        margin: 0;
        padding: var(--wt-space-3) calc(var(--wt-space-4) + var(--wt-space-1)) 0;
        font-size: var(--wt-font-size-xl);
        font-weight: var(--wt-font-weight-bold);
      }
      h2.with-back {
        padding: 0;
      }
      .check {
        padding-inline: var(--wt-space-1);
        gap: var(--wt-space-4);
      }
      .check h3 {
        display: flex;
        align-items: center;
        gap: var(--wt-space-1);
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
        font-weight: var(--wt-font-weight-bold);
        letter-spacing: var(--wt-letter-spacing-caps);
        text-transform: uppercase;
        margin-bottom: var(--wt-space-2);
      }
      .check h3.closed {
        color: var(--wt-color-warning);
      }
      .closed wt-icon {
        color: inherit;
      }
      .check li {
        display: inline;
      }
      .check li + li::before {
        content: " · ";
      }
      .check ul {
        padding: 0;
        margin-bottom: var(--wt-space-2);
      }
      p {
        margin: 0 0 var(--wt-space-2);
      }

      ul {
        margin: 0;
        padding-left: var(--wt-space-5);
      }

      ul + p,
      section + section,
      section + p {
        margin-top: var(--wt-space-4);
      }

      li {
        margin-bottom: var(--wt-space-1);
      }

      h3 {
        margin: 0 0 var(--wt-space-1);
        font-size: var(--wt-font-size-md);
      }

      /* The width is the till's other windows' on a phone (the station choice's). */
      @media ${unsafeCSS(PHONE_WIDTH)} {
        .actions {
          width: min(
            var(--wt-form-max-width),
            calc(var(--wt-dialog-max-width) - 2 * var(--wt-space-5))
          );
        }
      }
    `,
  ];

  readonly #phone = new MediaQueryController(this, PHONE_WIDTH);

  @property({ attribute: false }) dishes: readonly LateSendDish[] = [];

  /** In the order they first appear among the dishes. */
  @property({ attribute: false }) periodNames: readonly string[] = [""];
  @property({ attribute: false }) closedZone?: ClosedZoneQuestion;

  /** When given, the dishes by the station that asks them, which replaces the periods' wording. */
  @property({ attribute: false }) stations: readonly LateSendStation[] = [];

  /** Offers Send the rest. */
  @property({ type: Boolean }) rest = false;

  readonly #sectionId = `late-send-${++sectionIds}`;

  /** `save`: a Park, which stores the order without sending it to the kitchen. `extras`: a change
   * adding extras to a sent dish, which the secondary choice abandons. `stored`: a Place of dishes
   * already stored on the order, which the secondary choice leaves there unsent. */
  @property() purpose: LateSendPurpose = "send";

  #emit(
    type:
      | "wt-late-send-removed"
      | "wt-late-send-rest"
      | "wt-late-send-agreed"
      | "wt-late-send-cancelled",
  ): void {
    this.dispatchEvent(new CustomEvent(type, { bubbles: true, composed: true }));
  }

  #heading(): string {
    if (this.periodNames.length === 1)
      return t("late_send.heading").replace("{period}", () => this.periodNames[0]!);
    const periods = conjunctionList(this.periodNames, currentLocale());
    return t("late_send.heading_many").replace("{periods}", () => periods);
  }

  #stationHeading({ stationId, name, stopped }: LateSendStation): string {
    if (stationId === null) return fill(t("late_send.heading"), { period: name });
    return stopped === null
      ? fill(t("last_orders.closed"), { station: name })
      : fill(t("late_send.station_closed_at"), {
          station: name,
          time: clockTime(stopped.at, stopped.timeZone),
        });
  }

  #dishList(dishes: readonly LateSendDish[]) {
    return dishes.length === 0
      ? nothing
      : html`<ul>
          ${dishes.map(
            (dish) =>
              html`<li>
                ${dishQuantityText(dish.name, dish.quantity, dish.soldInEach ? null : dish.unitName)}${dish.extras?.length ? ` + ${dish.extras.join(", ")}` : ""}
              </li>`,
          )}
        </ul>`;
  }

  /** `sections`: each station under its own heading even when it is the only one. */
  #byStation(sections: boolean) {
    const [only, ...more] = this.stations;
    if (!sections && only !== undefined && more.length === 0) return this.#dishList(only.dishes);
    return this.stations.map((station, index) => {
      const id = `${this.#sectionId}-${index}`;
      return html`<section aria-labelledby=${id}>
        <h3 id=${id}>${this.#stationHeading(station)}</h3>
        ${this.#dishList(station.dishes)}
      </section>`;
    });
  }

  #agreedWords(): string {
    const save = this.purpose === "save";
    const [only, ...more] = this.stations;
    if (only === undefined) return t(save ? "late_send.agreed_save" : "late_send.agreed");
    const ending = save ? "_save" : this.purpose === "send" ? "" : "_send";
    if (more.length > 0) return t(`late_send.stations_agreed${ending}`);
    return fill(t(`late_send.station_agreed${ending}`), { station: only.name });
  }

  #removeWords(): string {
    if (this.purpose === "extras") return t("late_send.dont_add");
    if (this.purpose === "stored") return t("late_send.dont_send");
    return t(this.dishes.length === 1 ? "late_send.remove_one" : "late_send.remove");
  }

  @property({ attribute: false }) check?: SendCheck;
  @property({ type: Boolean }) busy = false;
  @property({ type: Boolean }) unanswered = false;
  @property() refusal = "";
  @property({ attribute: false }) fieldRefusal: AllergyFieldRefusal | null = null;

  override willUpdate(changed: Map<PropertyKey, unknown>): void {
    if (changed.has("fieldRefusal") && this.fieldRefusal) this.allergyStep = "editing";
  }
  @state() private agreed = false;
  readonly #feedback = new FormFeedback(this);

  @state() private allergyStep: "initial" | "editing" | "returned" = "initial";

  #allergyQuestion(check: SendCheck) {
    return html`<div>
      <h3>${t("allergy.ask")}</h3>
      <div class="answers">
        <wt-choice-tile
          data-allergy-none
          .label=${t("allergy.no")}
          .selected=${check.patch?.party?.answer === "none"}
          @click=${() => {
            check.patch = { party: { answer: "none", guests: [] }, ticks: [] };
            this.requestUpdate();
          }}
        ></wt-choice-tile>
        <wt-choice-tile
          data-allergy-add
          ?data-sheet-start=${this.allergyStep === "returned"}
          .label=${t("allergy.add")}
          .selected=${check.patch?.party?.answer === "allergies"}
          @click=${() => {
            this.allergyStep = "editing";
          }}
        ></wt-choice-tile>
      </div>
      ${
        check.patch?.party?.answer === "allergies"
          ? html`<div class="summary">
              ${check.patch.party.guests.map(({ who, allergens }, index) => html`${index ? " · " : ""}<strong>${who}</strong>: ${allergenList(allergens)}`)}
              <span
                >·
                <wt-button
                  variant="link"
                  @click=${() => {
                    this.allergyStep = "editing";
                  }}
                  >${t("allergy.change")}</wt-button
                ></span
              >
            </div>`
          : nothing
      }
    </div>`;
  }

  #sheet(check: SendCheck) {
    const count = check.closedCount ?? this.dishes.length;
    const savedGuests = check.allergy?.snapshot?.answer === "allergies";
    const name = check.label?.trim() ?? "";
    const error = !check.askName
      ? ""
      : !name
        ? t("counter_check.required")
        : name.length > PARTY_NAME_MAX
          ? t("table.name_too_long")
          : "";
    const shownError = this.#feedback.attempted ? error : "";
    const ready =
      !this.busy &&
      (!check.counters || !!check.counterId) &&
      (!check.allergy || !!check.patch) &&
      !shownError &&
      (!this.dishes.length || this.agreed);
    const cancel = () => this.#emit("wt-late-send-cancelled");
    const back = () => {
      cancel();
      check.back?.();
    };
    const questions = html`
      <h2 slot="heading" class=${check.back ? "with-back" : ""}>${check.heading}</h2>
      <div class="check">
        ${
          check.askName
            ? html`<wt-input
                name="label"
                required
                .label=${t("counter_check.name")}
                .value=${live(check.label ?? "")}
                .error=${shownError}
                @wt-change=${(event: CustomEvent<{ value: string }>) => {
                  event.stopPropagation();
                  check.label = event.detail.value;
                  this.requestUpdate();
                }}
              ></wt-input>`
            : nothing
        }
        ${
          check.counters
            ? html`<div>
                <h3>${t("floor.destination_counter")}</h3>
                <div class="answers">
                  ${check.counters.map(
                    ({ id, name }) =>
                      html`<wt-choice-tile
                        .label=${name}
                        .selected=${check.counterId === id}
                        @click=${() => {
                          check.counterId = id;
                          this.requestUpdate();
                        }}
                      ></wt-choice-tile>`,
                  )}
                </div>
              </div>`
            : nothing
        }
        ${
          check.dining
            ? html`<div>
                <h3>${t("counter_check.dining")}</h3>
                <div class="answers">
                  ${(["eat_in", "takeaway"] as const).map(
                    (choice) =>
                      html` <wt-choice-tile
                        .label=${t(`dining.${choice}`)}
                        .selected=${check.dining === choice}
                        @click=${() => {
                          check.dining = choice;
                          this.requestUpdate();
                        }}
                      ></wt-choice-tile>`,
                  )}
                </div>
              </div>`
            : nothing
        }
        ${check.allergy && !savedGuests ? this.#allergyQuestion(check) : nothing}
        ${
          this.dishes.length
            ? html`<div>
                <h3 class="closed">
                  <wt-icon name="staff-notice-warning" aria-hidden="true"></wt-icon
                  >${t("counter_check.closed")}
                </h3>
                ${this.#dishList(this.dishes)}
                <div class="answers">
                  <wt-choice-tile
                    data-late-remove
                    .disabled=${this.busy || this.unanswered}
                    check-position="none"
                    .label=${count === 1 ? t("late_send.remove_one") : fill(t("counter_check.remove"), { n: String(count) })}
                    @click=${() => this.#emit("wt-late-send-removed")}
                  ></wt-choice-tile>
                  <wt-choice-tile
                    data-late-agreed
                    .label=${t("counter_check.anyway")}
                    .selected=${this.agreed}
                    @click=${() => (this.agreed = true)}
                  ></wt-choice-tile>
                </div>
              </div>`
            : nothing
        }
        ${check.numberedSend ? html`<p>${t("counter_check.slip")}</p>` : nothing}
        <wt-foot-button-bar>
          ${this.refusal ? html`<wt-form-actions slot="message" .error=${this.refusal}></wt-form-actions>` : nothing}
          <wt-button
            data-confirm
            variant="primary"
            ?disabled=${!ready}
            @click=${() => {
              this.#feedback.press();
              if (error) {
                void this.#feedback.focus(this.shadowRoot!);
                return;
              }
              if (!ready) return;
              if (check.askName) check.label = name;
              this.#emit("wt-late-send-agreed");
            }}
            >${check.action}</wt-button
          >
          <wt-button slot="link" variant="link" @click=${cancel}>${t("action.cancel")}</wt-button>
        </wt-foot-button-bar>
      </div>
    `;
    if (check.allergy) {
      const editing = this.allergyStep === "editing" || (savedGuests && !check.patch);
      return html`<till-party-allergy-dialog
        mode="check"
        .insets=${check.insets}
        .checkHeading=${editing ? undefined : check.heading}
        .backLabel=${check.back ? t("action.back") : ""}
        @check-back=${back}
        @check-cancel=${cancel}
        .view=${check.allergy}
        .staged=${check.patch}
        .busy=${this.busy}
        .fieldRefusal=${editing ? this.fieldRefusal : null}
        .refusal=${this.refusal}
        .scopeKey=${check.scopeKey ?? "counter-pay"}
        @allergy-cancel=${() => {
          if (savedGuests) return this.#emit("wt-late-send-cancelled");
          this.allergyStep = "returned";
        }}
        @allergy-confirm=${(event: CustomEvent<AllergyConfirmDetail>) => {
          check.patch = event.detail.patch;
          if (savedGuests) {
            if (!check.askName && !check.dining && !this.dishes.length)
              return this.#emit("wt-late-send-agreed");
            this.requestUpdate();
          }
          this.allergyStep = "returned";
        }}
        >${editing ? nothing : questions}</till-party-allergy-dialog
      >`;
    }
    return html`<wt-step-sheet
      ${trackDialog()}
      modal
      open
      heading-back
      .backLabel=${check.back ? t("action.back") : ""}
      @wt-step-sheet-back=${back}
      aria-label=${check.heading}
      style=${styleMap(check.insets ? orderSheetPlacement(check.insets) : {})}
      @wt-step-sheet-dismiss=${cancel}
    >
      ${questions}
    </wt-step-sheet>`;
  }

  override render() {
    if (this.check) return this.#sheet(this.check);
    const zone = this.closedZone;
    const byStation = this.stations.length > 0;
    const heading =
      zone !== undefined
        ? fill(t("late_send.zone_closed_at"), { time: zone.closesAt, zone: zone.closedZoneName })
        : !byStation
          ? this.#heading()
          : this.stations.length === 1
            ? this.#stationHeading(this.stations[0]!)
            : t("late_send.stations_closed");
    return html`<wt-dialog
      ${trackDialog()}
      .open=${true}
      .heading=${heading}
      dismiss-on-backdrop
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        this.#emit("wt-late-send-cancelled");
      }}
    >
      ${
        zone !== undefined && !byStation && this.periodNames.length > 0
          ? html`<p>${this.#heading()}</p>`
          : nothing
      }
      ${byStation ? this.#byStation(zone !== undefined) : this.#dishList(this.dishes)}
      ${zone === undefined ? nothing : html`<p>${t("late_send.do_anyway")}</p>`}
      <wt-form-actions slot="footer" class="actions" ?stacked=${this.#phone.matches}>
        <wt-button
          slot="cancel"
          variant="secondary"
          @click=${(event: Event) => void (event.currentTarget as HTMLElement).closest<WtDialog>("wt-dialog")!.requestClose("cancel")}
          >${t("action.cancel")}</wt-button
        >
        ${
          zone !== undefined
            ? nothing
            : html`<wt-button
                data-late-remove
                variant="secondary"
                @click=${() => this.#emit("wt-late-send-removed")}
                >${this.#removeWords()}</wt-button
              >`
        }
        ${
          zone !== undefined || !this.rest
            ? nothing
            : html`<wt-button
                data-late-rest
                variant="secondary"
                @click=${() => this.#emit("wt-late-send-rest")}
                >${t("late_send.rest")}</wt-button
              >`
        }
        <wt-button
          data-late-agreed
          variant="primary"
          @click=${() => this.#emit("wt-late-send-agreed")}
          >${
            zone !== undefined && this.periodNames.length === 0
              ? t("late_send.continue")
              : this.#agreedWords()
          }</wt-button
        >
      </wt-form-actions>
    </wt-dialog>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-late-send-dialog": TillLateSendDialog;
  }
}
