import { floorLayoutBanner } from "./till-floor-map-panel.js";
import type { TillFloorScreen } from "./till-floor-screen.js";
import type { TillApi } from "../api/client.js";
import type { SeatBookings } from "../api/floor-api.js";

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
