import { html, nothing } from "lit";
import { t } from "./strings.js";
import type { RotaWeek } from "../staffing-types.js";
import "./rota-figure.js";
import { QueryController } from "@waitron/dashboard-kit";
import type { weekCost } from "@waitron/workforce";
import type { RotaView } from "./rota-view.js";
import type { Show } from "./rota-model.js";

export class RotaCostQuery {
  private readonly queries: QueryController;
  private week?: string;
  private area?: string | null;
  value?: ReturnType<typeof weekCost>;

  constructor(private readonly host: RotaView) {
    this.queries = new QueryController(
      host,
      () => host.api.liveData,
      () => {
        this.value = undefined;
        host.requestUpdate();
      },
    );
    host.addController({ hostDisconnected: () => this.update(undefined) });
  }

  get failed() {
    return this.queries.failing("rota-cost");
  }

  weekFigure(week: RotaWeek, show: Show) {
    if (this.failed)
      return html`<span class="cost-failed" role="status">${t("staffing.cost.failed")}</span>`;
    if (!this.value) return nothing;
    const { totalCents, leftOut } = this.value.week;
    if (!totalCents && !(this.host.narrow && leftOut.length)) return nothing;
    return html`<rota-figure
      ?phone=${this.host.narrow}
      .week=${week}
      .show=${show}
      .cost=${this.value.week}
    ></rota-figure>`;
  }

  update(show: Show | undefined) {
    const week = show && this.host.week;
    const area = show?.kind === "area" ? show.key : null;
    if (week === this.week && area === this.area) return;
    this.week = week;
    this.area = area;
    this.value = undefined;
    this.queries.release("rota-cost");
    if (week) {
      void this.host.api
        .watchRotaCost(this.queries, week, area, (cost) => {
          this.value = cost;
          this.host.requestUpdate();
        })
        .catch(() => undefined);
    }
  }
}
