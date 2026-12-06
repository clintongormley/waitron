import { LitElement, css, html, nothing, unsafeCSS } from "lit";
import type { ClosedZoneQuestion, StationStop } from "../state/late-send.js";
import { customElement, property } from "lit/decorators.js";
import { trackDialog } from "./track-dialog.js";
import { baseStyles, type WtDialog } from "@waitron/ui";
import { clockTime, currentLocale, fill, t } from "../i18n/t.js";
import { PHONE_WIDTH } from "./chooser-styles.js";
import { dishLine } from "./dish-format.js";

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
    css`
      p {
        margin: 0 0 var(--wt-space-2);
      }

      ul {
        margin: 0 0 var(--wt-space-4);
        padding-left: var(--wt-space-5);
      }

      li {
        margin-bottom: var(--wt-space-1);
      }

      h3 {
        margin: 0 0 var(--wt-space-1);
        font-size: var(--wt-font-size-md);
      }

      .actions {
        flex: 1 1 auto;
        display: flex;
        flex-wrap: wrap;
        justify-content: flex-end;
        gap: var(--wt-space-2);
      }

      /* The width is the till's other windows' on a phone (the station choice's). */
      @media ${unsafeCSS(PHONE_WIDTH)} {
        .actions {
          flex-direction: column-reverse;
          align-items: stretch;
          width: min(
            var(--wt-form-max-width),
            calc(var(--wt-dialog-max-width) - 2 * var(--wt-space-5))
          );
        }
      }
    `,
  ];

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
    const periods = new Intl.ListFormat(currentLocale(), { type: "conjunction" }).format(
      this.periodNames,
    );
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

  #stationCheck({ stationId, name }: LateSendStation): string {
    return stationId === null
      ? t("late_send.check")
      : fill(t("late_send.check_station"), { station: name });
  }

  #dishList(dishes: readonly LateSendDish[]) {
    return dishes.length === 0
      ? nothing
      : html`<ul>
          ${dishes.map(
            (dish) =>
              html`<li>
                ${dishLine(dish, dish.name)}${dish.extras?.length ? ` + ${dish.extras.join(", ")}` : ""}
              </li>`,
          )}
        </ul>`;
  }

  /** `sections`: each station under its own heading even when it is the only one. */
  #byStation(sections: boolean) {
    const [only, ...more] = this.stations;
    if (!sections && only !== undefined && more.length === 0)
      return html`<p>${this.#stationCheck(only)}</p>
        ${this.#dishList(only.dishes)}`;
    return this.stations.map((station, index) => {
      const id = `${this.#sectionId}-${index}`;
      return html`<section aria-labelledby=${id}>
        <h3 id=${id}>${this.#stationHeading(station)}</h3>
        <p>${this.#stationCheck(station)}</p>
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

  override render() {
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
      ${
        byStation
          ? this.#byStation(zone !== undefined)
          : html`${this.periodNames.length === 0 ? nothing : html`<p>${t("late_send.check")}</p>`}
            ${this.#dishList(this.dishes)}`
      }
      ${zone === undefined ? nothing : html`<p>${t("late_send.do_anyway")}</p>`}
      <div slot="footer" class="actions">
        <wt-button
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
      </div>
    </wt-dialog>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-late-send-dialog": TillLateSendDialog;
  }
}
