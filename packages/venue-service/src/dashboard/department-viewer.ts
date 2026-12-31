import { keyed } from "lit/directives/keyed.js";
import { LitElement, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { currentLocale, type DashboardPanelRenderer } from "@waitron/dashboard-kit";
import { UrlStateController } from "@waitron/ui";
import { FirstListRead } from "@waitron/ui/src/first-list-read.js";
import { firstReadNoticeStyles } from "@waitron/ui/src/first-read-notice.js";
import { ListRefusalActions } from "@waitron/ui/src/list-refusal-actions.js";
import type { OpeningHoursModel } from "../menu-timetable-types.js";
import type { FloorPlanSetsModel } from "../floor-plan-set-types.js";
import type { VenueServiceApi } from "./client.js";
import { DepartmentPage, departmentHeading } from "./department-page.js";
import { resolveDepartmentTab, venueReadPanel } from "./venue-departments-shell.js";
import { t } from "./strings.js";

@customElement("department-viewer")
export class DepartmentViewer extends LitElement {
  static override styles = [
    ...DepartmentPage.styles,
    ListRefusalActions.styles,
    FirstListRead.styles,
    firstReadNoticeStyles,
  ];
  @property({ attribute: false }) api!: VenueServiceApi;
  @property({ attribute: false }) renderPanel?: DashboardPanelRenderer;
  @state() private missing = false;
  readonly #refusals = new ListRefusalActions(this, "departments-list", () => {
    this.missing = false;
  });
  @state() private hours?: OpeningHoursModel;
  @state() private plans?: FloorPlanSetsModel;
  @state() private error: { error: unknown } | null = null;
  @state() private plansError: { error: unknown } | null = null;
  readonly #url = new UrlStateController(this, () => this.requestUpdate(), {
    basePath: "",
    primary: "dashboard",
    children: {
      "venue-operations": {
        department: "department",
        view: "view",
        period: "period",
        rename: "rename",
        "table-type": "table-type",
      },
    },
  });
  readonly #first = new FirstListRead(this, () => !this.hours && !this.error, {
    locale: currentLocale,
  });
  #detach?: () => void;
  override connectedCallback() {
    super.connectedCallback();
    this.requestUpdate();
  }
  protected override willUpdate() {
    if (!this.isConnected || this.#detach) return;
    const hours = this.api.openingHours.watchOpeningHours(
      (value) => {
        this.hours = value;
      },
      (error) => {
        this.error = { error };
      },
      () => {
        this.error = null;
      },
    );
    const plans = this.api.watchFloorPlanSets(
      (value) => {
        this.plans = value;
      },
      (error) => {
        this.plansError = { error };
      },
      () => {
        this.plansError = null;
      },
    );
    this.#detach = () => {
      hours();
      plans();
    };
  }
  protected override updated() {
    if (!this.hours || this.#url.read("dashboard") !== "venue-operations") return;
    if (resolveDepartmentTab(this.#url, this.hours.departments)) return;
    if (this.#url.read("department")) {
      this.missing = !this.department;
      if (this.missing) void this.#show(null, null, true);
    }
  }
  override disconnectedCallback() {
    this.#detach?.();
    this.#detach = undefined;
    super.disconnectedCallback();
  }
  async #show(department: string | null, view: string | null, replace = false) {
    await this.#url.write(
      { department, view, period: null, rename: null, "table-type": null },
      replace,
    );
    this.requestUpdate();
  }
  private get department() {
    return this.hours?.departments.find((d) => d.active && d.id === this.#url.read("department"));
  }
  override render() {
    const department = this.department;
    const notice = venueReadPanel(
      department ? this.plansError : null,
      () => {
        this.api.openingHours.rereadWatches();
        this.api.rereadFloorPlanSets();
      },
      this.error,
      t("floor_plans.load_error"),
    );
    if (!this.hours) return this.error ? notice : this.#first.render();
    if (!department)
      return html`<departments-list
        .viewerHours=${this.hours}
        @open-department=${(e: CustomEvent<{ departmentId: string }>) => this.#show(e.detail.departmentId, "periods")}
      >
        ${notice}
        ${this.#refusals.render(this.missing ? t("venue.department_link_unavailable") : null, t("venue.close_notice"), "row-refusal")}</departments-list
      >`;
    const { id, name } = department;
    const tables = this.plans?.departments.find((d) => d.id === id)?.zones.length;
    const booking = tables
      ? this.renderPanel?.("department-online-booking-view", { id, name })
      : null;
    const view = this.#url.read("view");
    const items = [{ key: "periods", label: t("period.title") }];
    if (tables) items.push({ key: "floor-plans", label: t("floor_plans.title") });
    if (booking)
      items.push({ key: "online-booking", label: t("venue.department_tab.online-booking") });
    const selected = items.find((item) => item.key === view)?.key ?? "periods";
    return keyed(
      id,
      html`${departmentHeading(name, () => void this.#show(null, null))} ${notice}
        <wt-tabs
          sticky
          label=${t("venue.department")}
          .items=${items}
          .value=${selected}
          @wt-tab-change=${(e: CustomEvent<{ value: string }>) => this.#show(id, e.detail.value)}
        >
          ${
            selected === "online-booking"
              ? html`<div slot="online-booking">${booking}</div>`
              : selected === "floor-plans"
                ? html`<dashboard-floor-plans-screen
                    slot="floor-plans"
                    .pageReadFailed=${notice !== nothing}
                    .api=${this.api}
                    .departmentId=${id}
                    .readOnly=${true}
                  ></dashboard-floor-plans-screen>`
                : html`<periods-list
                    slot="periods"
                    .pageReadFailed=${notice !== nothing}
                    .api=${this.api.openingHours}
                    .departmentId=${id}
                    .readOnly=${true}
                  ></periods-list>`
          }
        </wt-tabs>`,
    );
  }
}
