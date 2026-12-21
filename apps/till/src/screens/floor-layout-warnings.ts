import { html, nothing } from "lit";
import { bookingWarning } from "../widgets/seat-dialog.js";
import { firstReadNotice } from "../widgets/first-read-notice.js";
import { dismissibleWarning } from "../widgets/table-status.js";
import { floorLayoutBanner } from "./till-floor-map-panel.js";
import type { TillFloorScreen } from "./till-floor-screen.js";
import type { TillApi } from "../api/client.js";
import type { SeatBookings, TableParty } from "../api/floor-api.js";

export class LayoutWarnings {
  rows: SeatBookings["warnings"] | null = [];
  loading = false;

  constructor(
    private api: TillApi,
    private zoneId: string,
    readonly revision: number | null,
    readonly update?: () => void,
  ) {}

  async read() {
    this.loading = true;
    try {
      this.rows = await this.api.getLayoutWarnings(this.zoneId, this.update ? "update" : "reset");
    } catch {
      this.rows = null;
    } finally {
      this.loading = false;
    }
  }
}

export function checkedBanner(
  host: TillFloorScreen,
  period: string | null,
  apply: (event: Event, revision: number | null) => void,
) {
  const menu = () => host.shadowRoot?.querySelector("till-floor-zone-menu");
  return floorLayoutBanner(period, host.offlineAt !== undefined || !!menu()?.updating, (event) => {
    const current = menu();
    if (!current) return;
    const sent = current.revision;
    void current.checkLayout(() => apply(event, sent));
  });
}

export class JoinWarnings {
  #notice: (() => ReturnType<typeof html>) | undefined;
  #current: (() => boolean) | undefined;

  constructor(private update: () => void) {}

  clear() {
    if (!this.#current) return;
    this.#current = undefined;
    this.#notice = undefined;
    this.update();
  }

  retireStale() {
    if (this.#current && !this.#current()) this.clear();
  }

  joined(
    api: TillApi,
    id: string,
    party: TableParty,
    other: TableParty | null | undefined,
    current: () => boolean,
  ) {
    const ids = [...party.tableIds, ...(other?.tableIds ?? [])].filter((key) => key !== id);
    this.show(api, id, ids, current);
  }

  show(api: TillApi, id: string, others: string[], current: () => boolean) {
    this.clear();
    this.#current = current;
    const read = async () => {
      let result: SeatBookings | null | undefined;
      try {
        result = await api.getSeatBooking(id, others, "warningsOnly");
      } catch {
        result = undefined;
      }
      if (this.#current !== current || !current()) return;
      if (result !== undefined && !result?.warnings.length) return this.clear();
      let remaining = result?.warnings;
      this.#notice = () =>
        html`<div class="table-warning-bands">
          ${
            remaining
              ? remaining.map((warning) =>
                  dismissibleWarning(
                    html`<div role="status">${bookingWarning(warning)}</div>`,
                    () => {
                      remaining = remaining!.filter((row) => row !== warning);
                      if (remaining.length) this.update();
                      else this.clear();
                    },
                  ),
                )
              : dismissibleWarning(
                  firstReadNotice({ failed: "seat.bookings_failed" }, read, true),
                  () => this.clear(),
                )
          }
        </div>`;
      this.update();
    };
    void read();
  }

  render() {
    return this.#notice?.() ?? nothing;
  }
}
