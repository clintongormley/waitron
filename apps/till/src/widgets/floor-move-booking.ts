import { html, nothing } from "lit";
import "@waitron/ui/src/components/wt-step-sheet.js";
import type { TillApi } from "../api/client.js";
import type { FloorBookingMoveRead, TableState } from "../api/floor-api.js";
import { codeMessage } from "../i18n/codes.js";
import { countText, fill, t } from "../i18n/t.js";
import { asRefusal } from "../state/draft-sync.js";
import { FloorBookingWarnings, type FloorBookingHost } from "../state/floor-booking-warning.js";
import type { FloorOtherJob } from "../state/floor-jobs.js";
import { needsMovingToday, shownName } from "../state/floor-today.js";
import { floorMoveConfirm, floorMoveTargets } from "./floor-move-steps.js";
import {
  approverRefusal,
  type ApproverRefusal,
  type OverrideConfirmDetail,
} from "./supervisor-override-dialog.js";
import { trackDialog } from "./track-dialog.js";

interface Move {
  api: TillApi;
  source: TableState;
  time: string;
  session: number;
  details?: FloorBookingMoveRead;
  target?: TableState;
  checking?: boolean;
  busy?: boolean;
  refusal?: string;
  approval?: boolean;
  pinError?: ApproverRefusal;
}

interface FloorBookingMoveHost extends FloorBookingHost {
  tables: readonly TableState[];
}

export class FloorBookingMove {
  #move?: Move;
  readonly warnings: FloorBookingWarnings;

  constructor(
    private host: FloorBookingMoveHost,
    private refresh: () => void,
  ) {
    this.warnings = new FloorBookingWarnings(host);
  }

  forJobs(rows: readonly FloorOtherJob[]): this {
    this.warnings.observe(rows);
    return this;
  }

  readonly open = (source: TableState): void => {
    const { api, canChangeToday, operatorSession } = this.host;
    if (!canChangeToday || api === undefined || source.nextReservation?.due !== true) return;
    void this.#read({ api, source, time: source.nextReservation.time, session: operatorSession });
  };

  #set(move?: Move): void {
    this.#move = move;
    this.host.requestUpdate();
  }

  #current(move: Move): boolean {
    return (
      this.#move === move &&
      move.session === this.host.operatorSession &&
      move.api === this.host.api &&
      this.host.canChangeToday
    );
  }

  async #read(move: Move, target?: TableState): Promise<void> {
    const reading = { ...move, checking: true, refusal: undefined };
    this.#set(reading);
    try {
      const details = await reading.api.getMoveBooking(reading.source.id, reading.time, target?.id);
      if (!this.#current(reading)) return;
      if (
        details === null ||
        (move.details !== undefined && details.booking.id !== move.details.booking.id)
      ) {
        this.#set({ ...move, details: undefined, refusal: "booking.invalid_transition" });
        return;
      }
      this.#set({ ...move, details, target, refusal: undefined });
    } catch (error) {
      if (this.#current(reading))
        this.#set({ ...move, refusal: asRefusal(error)?.refused ?? "server.internal" });
    }
  }

  async #send(move: Move, override?: OverrideConfirmDetail): Promise<void> {
    const { details, target, api } = move;
    if (!this.#current(move) || move.busy || details === undefined || target === undefined) return;
    const sending = { ...move, busy: true, refusal: undefined, pinError: undefined };
    this.#set(sending);
    try {
      await api.moveBooking(move.source.id, details.booking.id, move.time, target.id, override);
      if (!this.#current(sending)) return;
      this.#set();
      this.warnings.clear();
      this.refresh();
    } catch (error) {
      if (!this.#current(sending)) return;
      const refusal = asRefusal(error)?.refused ?? "server.internal";
      if (
        override &&
        ["pin.invalid", "pin.throttled", "authorization.not_permitted"].includes(refusal)
      ) {
        this.#set({ ...move, pinError: approverRefusal(error, override.personId) });
      } else if (refusal === "authorization.not_permitted" && details.authorizers.length > 0) {
        this.#set({ ...move, approval: true });
      } else {
        this.#set({ ...move, approval: false, refusal });
      }
    }
  }

  render() {
    const move = this.#move;
    if (move === undefined || !this.#current(move)) return nothing;
    const { details, target, approval, refusal } = move;
    const busy = move.busy === true;
    const label = t("floor.move_booking");
    const choose = t("floor.delivery_table");
    const destinationBooking = details?.destinationBooking;
    const message =
      refusal !== undefined
        ? codeMessage(refusal)
        : target !== undefined && destinationBooking != null
          ? fill(t("floor.booking_destination_warning"), {
              table: shownName(target),
              time: destinationBooking.time,
              name: destinationBooking.name,
              guests: String(destinationBooking.partySize),
            })
          : "";
    return html`<wt-step-sheet
        ${trackDialog()}
        data-booking-move
        open
        modal
        ?busy=${busy || approval === true}
        heading=${target === undefined ? choose : t("floor.delivery_confirm")}
        back-label=${target === undefined ? "" : choose}
        message=${message}
        message-tone=${refusal === undefined ? "" : "danger"}
        @wt-step-sheet-dismiss=${() => {
          if (!busy && !approval) this.#set();
        }}
        @wt-step-sheet-back=${() => {
          if (!busy && !approval) this.#set({ ...move, target: undefined, refusal: undefined });
        }}
        >${this.#steps(move, label)}
      </wt-step-sheet>
      ${
        approval && details !== undefined
          ? html`<till-supervisor-override-dialog
              .authorizers=${details.authorizers}
              .error=${move.pinError ?? null}
              @override-cancel=${(event: Event) => {
                event.stopPropagation();
                if (!busy) this.#set({ ...move, approval: false, pinError: undefined });
              }}
              @override-confirm=${(event: CustomEvent<OverrideConfirmDetail>) => {
                event.stopPropagation();
                void this.#send(move, event.detail);
              }}
            ></till-supervisor-override-dialog>`
          : nothing
      }`;
  }

  #steps(move: Move, label: string) {
    if (move.checking) return html`<p data-sheet-question role="status">${t("table.loading")}</p>`;
    const { details, source, target } = move;
    if (details === undefined) return nothing;
    const { booking } = details;
    const summary = `${booking.name} · ${countText(booking.partySize, "floor.job_guests", "floor.job_guest")}`;
    if (target === undefined) {
      const tables = this.host.tables.filter(
        (table) =>
          table.id !== source.id &&
          table.party === null &&
          table.condition === "free" &&
          table.today?.takenOff !== true &&
          !needsMovingToday(table),
      );
      return floorMoveTargets(
        summary,
        tables,
        t("floor.booking_no_tables"),
        (table) => void this.#read(move, table),
      );
    }
    return floorMoveConfirm(
      fill(t("floor.booking_move_destination"), {
        booking: summary,
        source: shownName(source),
        table: shownName(target),
      }),
      label,
      move.busy === true || move.approval === true,
      () => void this.#send(move),
    );
  }
}
