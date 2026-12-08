import { html, nothing } from "lit";
import "@waitron/ui/src/components/wt-step-sheet.js";
import { emptyReadMessage } from "@waitron/ui/src/empty-read-message.js";
import { watchFirstRead, type FirstReadView } from "@waitron/ui/src/first-read.js";
import { listReadShapes } from "@waitron/ui/src/first-read-notice.js";
import type { TillApi } from "../api/client.js";
import type { FloorBookingMoveRead, TableState } from "../api/floor-api.js";
import { codeMessage } from "../i18n/codes.js";
import { countText, fill, t } from "../i18n/t.js";
import { asRefusal } from "../state/draft-sync.js";
import { FloorBookingWarnings, type FloorBookingHost } from "../state/floor-booking-warning.js";
import type { FloorOtherJob } from "../state/floor-jobs.js";
import { needsMovingToday, tableTitle } from "../state/floor-today.js";
import { firstReadNotice } from "./first-read-notice.js";
import { floorMoveConfirm, floorMoveTargets } from "./floor-move-steps.js";
import {
  approverRefusal,
  type ApproverRefusal,
  type OverrideConfirmDetail,
} from "./supervisor-override-dialog.js";
import { tableChoice } from "./table-targets.js";
import { trackDialog } from "./track-dialog.js";

interface Move {
  api: TillApi;
  source: TableState;
  time: string;
  session: number;
  details?: FloorBookingMoveRead;
  target?: TableState;
  checking?: FirstReadView;
  busy?: boolean;
  refusal?: string;
  approval?: boolean;
  pinError?: ApproverRefusal;
}

export class FloorBookingMove {
  #move?: Move;
  #stopRead?: () => void;
  readonly warnings: FloorBookingWarnings;

  constructor(
    private host: FloorBookingHost,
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
    this.#stopRead?.();
    this.#stopRead = undefined;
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
    const reading: Move = {
      ...move,
      checking: "quiet",
      refusal: undefined,
    };
    this.#set(reading);
    const stop = watchFirstRead((stage) => {
      if (!this.#current(reading) || (target !== undefined && stage !== "waiting")) return;
      reading.checking = stage;
      this.host.requestUpdate();
    });
    this.#stopRead = stop;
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
      this.#set({
        ...move,
        details: { ...move.details, ...details },
        target,
        refusal: undefined,
      });
    } catch (error) {
      if (this.#current(reading))
        this.#set({ ...move, refusal: asRefusal(error)?.refused ?? "server.internal" });
    } finally {
      stop();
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
    const { details, target, approval, refusal, checking } = move;
    const busy = move.busy === true;
    const label = t("floor.move_booking");
    const choose = t("floor.delivery_table");
    return html`<wt-step-sheet
        ${trackDialog()}
        data-booking-move
        open
        modal
        ?busy=${busy || approval === true || (details !== undefined && checking !== undefined)}
        heading=${target !== undefined ? t("floor.delivery_confirm") : details === undefined && refusal !== undefined ? label : choose}
        back-label=${target === undefined ? "" : choose}
        message=${refusal === undefined ? "" : codeMessage(refusal)}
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
    const { details, source, target, checking } = move;
    if (details === undefined && checking !== undefined)
      return html`<div class="first-content-read">
        ${checking === "quiet" ? nothing : listReadShapes()} ${firstReadNotice(checking)}
      </div>`;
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
      const bookings = new Map(details.destinationBookings?.map((row) => [row.tableId, row]));
      return html`${floorMoveTargets(
        summary,
        tables,
        emptyReadMessage(t("floor.booking_no_tables")),
        (table) => {
          const reserved = bookings.get(table.id);
          const time = reserved?.time ?? table.nextReservation?.time;
          const status =
            time === undefined ? t("floor.free") : fill(t("seat.booked_for"), { time });
          const hint =
            reserved === undefined
              ? status
              : [
                  status,
                  reserved.name,
                  countText(
                    reserved.partySize,
                    "seat.booking_guests_many",
                    "seat.booking_guests_one",
                  ),
                ].join(" · ");
          return tableChoice(table, hint, () => void this.#read(move, table));
        },
      )}${
        checking === "waiting"
          ? html`<div data-booking-check-notice>${firstReadNotice(checking, undefined, true)}</div>`
          : nothing
      }`;
    }
    return floorMoveConfirm(
      fill(t("floor.booking_move_destination"), {
        booking: summary,
        source: tableTitle(source),
        table: tableTitle(target),
      }),
      label,
      move.busy === true || move.approval === true,
      () => void this.#send(move),
    );
  }
}
