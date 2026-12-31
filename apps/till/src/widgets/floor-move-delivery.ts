import { html, nothing } from "lit";
import "@waitron/ui/src/components/wt-choice-tile.js";
import "@waitron/ui/src/components/wt-step-sheet.js";
import { emptyReadMessage } from "@waitron/ui/src/empty-read-message.js";
import type { TillApi } from "../api/client.js";
import type { TableState } from "../api/floor-api.js";
import { codeMessage } from "../i18n/codes.js";
import { countText, fill, t } from "../i18n/t.js";
import { asRefusal } from "../state/draft-sync.js";
import { withJoinedBookings } from "../state/floor-look.js";
import { shownName } from "../state/floor-today.js";
import { floorMoveConfirm, floorMoveTargets } from "./floor-move-steps.js";
import { tableTarget } from "./table-targets.js";
import { trackDialog } from "./track-dialog.js";

type Delivery = NonNullable<TableState["movableDeliveries"]>[number];

function orderDetail({ dish, paid }: Delivery): string {
  const payment = t(paid ? "floor.delivery_paid" : "find_page.unpaid");
  if (dish === null) return payment;
  return [
    dish.name,
    countText(dish.count, "floor.line_count", "floor.line_count_one"),
    payment,
  ].join(" · ");
}

interface Move {
  source: TableState;
  order?: Delivery;
  target?: TableState;
  session: number;
  busy?: boolean;
  refusal?: string;
}

interface FloorMoveHost {
  api?: TillApi;
  tables: readonly TableState[];
  canChangeToday: boolean;
  operatorSession: number;
  requestUpdate(): void;
}

export class FloorDeliveryMove {
  #move?: Move;

  constructor(
    private host: FloorMoveHost,
    private refresh: () => void,
  ) {}

  readonly open = (source: TableState): void => {
    if (!this.host.canChangeToday || !source.movableDeliveries?.length) return;
    this.#set({ source, session: this.host.operatorSession });
  };

  #set(move?: Move): void {
    this.#move = move;
    this.host.requestUpdate();
  }

  #current(move: Move): boolean {
    return (
      this.#move === move && move.session === this.host.operatorSession && this.host.canChangeToday
    );
  }

  async #send(move: Move, order: Delivery, target: TableState): Promise<void> {
    const api = this.host.api;
    if (!this.#current(move) || move.busy || api === undefined) return;
    this.#set({ ...move, busy: true, refusal: undefined });
    const sending = this.#move!;
    try {
      await api.moveDelivery(move.source.id, order.id, target.id);
      if (!this.#current(sending)) return;
      this.#set();
      this.refresh();
    } catch (error) {
      if (this.#current(sending))
        this.#set({
          ...move,
          refusal: codeMessage(asRefusal(error)?.refused ?? "server.internal"),
        });
    }
  }

  render() {
    const move = this.#move;
    if (move === undefined || !this.#current(move)) return nothing;
    const { source, order, target } = move;
    const targets = withJoinedBookings(this.host.tables).filter(
      (table) =>
        table.id !== source.id && table.zoneId === source.zoneId && table.today?.takenOff !== true,
    );
    const orderName = (each: Delivery) =>
      fill(t("floor.delivery_order"), { number: String(each.orderNumber) });
    return html`<wt-step-sheet
      ${trackDialog()}
      data-delivery-move
      open
      modal
      ?busy=${move.busy === true}
      heading=${t(target ? "floor.delivery_confirm" : order ? "floor.delivery_table" : "floor.choose_delivery")}
      back-label=${order === undefined ? "" : target === undefined ? t("floor.choose_delivery") : t("floor.delivery_table")}
      @wt-step-sheet-dismiss=${() => {
        if (!move.busy) this.#set();
      }}
      @wt-step-sheet-back=${() => {
        if (!move.busy)
          this.#set(
            target === undefined
              ? { ...move, order: undefined }
              : { ...move, target: undefined, refusal: undefined },
          );
      }}
    >
      ${
        order === undefined
          ? source.movableDeliveries!.map(
              (each) =>
                html`<wt-choice-tile
                  check-position="none"
                  label=${orderName(each)}
                  @click=${() => this.#set({ ...move, order: each })}
                  ><span slot="detail">${orderDetail(each)}</span></wt-choice-tile
                >`,
            )
          : target === undefined
            ? floorMoveTargets(
                orderName(order),
                targets,
                emptyReadMessage(t("floor.delivery_no_tables")),
                (table) =>
                  tableTarget(table, undefined, (selected) =>
                    this.#set({ ...move, target: selected }),
                  ),
              )
            : floorMoveConfirm(
                fill(t("floor.delivery_destination"), {
                  number: String(order.orderNumber),
                  source: shownName(source),
                  table: shownName(target),
                }),
                t("floor.move_delivery"),
                move.busy === true,
                () => void this.#send(move, order, target),
                move.refusal ?? "",
              )
      }
    </wt-step-sheet>`;
  }
}
