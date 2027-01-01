import { pageToast, pageToastStyles, syncPageToast } from "@waitron/ui/src/page-toast.js";
import { rememberChoice, rotaChoice } from "./rota-choice.js";
import { staffingLink } from "./staffing-link.js";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import "@waitron/ui/src/components/wt-segmented-control.js";
import { keyed } from "lit/directives/keyed.js";
import { hoursText, bookingDates } from "@waitron/workforce/hours-strings";
import {
  currentLocale,
  t as translate,
  codeMessage,
  type DashboardCalendarPainter,
} from "@waitron/dashboard-kit";
import {
  DialogEntryHistory,
  ListRefusalActions,
  baseStyles,
  navigationGuardFor,
  pageTitleStyles,
  UrlStateController,
} from "@waitron/ui";
import { businessDateToday } from "@waitron/venue-service/dashboard/business-date";
import { FIRST_MONTH, LAST_MONTH, mondayOf } from "@waitron/venue-service/dashboard/calendar-grid";
import { browserToday } from "@waitron/venue-service/dashboard/hours-view";
import type { OpeningHoursApi } from "@waitron/venue-service/dashboard/opening-hours-client";
import {
  closeLinkedPainter,
  keepPainterOrigin,
  seasonPainterPath,
  specialDayPainterPath,
} from "@waitron/venue-service/dashboard/opening-hours-paths";
import type { StaffingApi } from "./client.js";
import { rotaFields, rotaPath, type RotaViewName } from "./rota-path.js";
import "./rota-view.js";
import type { RotaView } from "./rota-view.js";
import "./staffing-month.js";
import "./rota-year.js";
import "./staffing-season-painter.js";
import "./staffing-special-day-painter.js";
import { t } from "./strings.js";

@customElement("dashboard-rota-screen")
export class RotaScreen extends LitElement {
  static override styles = [
    ListRefusalActions.styles,
    baseStyles,
    pageTitleStyles,
    pageToastStyles,
    css`
      :host {
        display: block;
        min-width: 0;
      }
      header {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--wt-space-3);
        margin-block-end: var(--wt-space-3);
      }
      h1 {
        margin: 0;
      }
    `,
  ];

  @property({ attribute: false }) api!: StaffingApi;
  @property({ attribute: false }) hours!: OpeningHoursApi;
  @property({ attribute: false }) painters: readonly DashboardCalendarPainter[] = [];
  @property({ attribute: false }) permissions: readonly string[] = [];
  @state() private today?: string;
  @state() private currentSeason?: string;
  private stopHours?: () => void;
  private picked?: { month: string; day: string };

  readonly url = new UrlStateController(this, () => this.requestUpdate(), {
    basePath: "",
    primary: "page",
    children: { rota: rotaFields },
  });

  @property({ attribute: false }) editHistory = new DialogEntryHistory(this.url, "shift");

  blocksNavigation() {
    if (this.renderRoot.querySelector("wt-change-leave")?.submitting) return true;
    return this.renderRoot.querySelector<RotaView>("staffing-rota")?.blocksNavigation() ?? false;
  }

  private get linkParams() {
    const area = this.url.read("area");
    const by = this.url.read("by");
    const params: Record<string, string> = {};
    if (area) params.area = area;
    if (by) params.by = by;
    return params;
  }

  private get choice() {
    return rotaChoice(this.url.read("area"), this.url.read("by"));
  }

  private readonly openShift = async (id: string, week: string, area: string) => {
    this.refusal = "";
    await this.editHistory.writeStep(
      id,
      { view: "week", week, area, by: this.choice.by, month: null },
      { start: true },
    );
    this.requestUpdate();
  };

  private async closeShift() {
    const id = this.url.read("shift");
    if (id) await this.editHistory.close(id);
    this.requestUpdate();
  }

  @state() private refusal = "";
  private readonly notices = new ListRefusalActions(this, "staffing-rota", () => {
    this.refusal = "";
  });

  private refusing?: string;
  private readonly refuseShift = async (message: string) => {
    const id = this.url.read("shift");
    if (!id || id === this.refusing) return;
    this.refusing = id;
    this.refusal = message;
    // A published week closes the editor. Let it release its draft before navigating.
    await this.renderRoot.querySelector<RotaView>("staffing-rota")?.editorUpdated();
    if (this.url.read("shift") === id) await this.closeShift();
    await this.updateComplete;
    if (document.activeElement === document.body) this.renderRoot.querySelector("h1")?.focus();
  };

  private readonly leaveHistory = new DialogEntryHistory(this.url, "leave");
  @state() private leave?: { id: string; booking?: Awaited<ReturnType<StaffingApi["readLeave"]>> };
  @state() private saved = "";

  private async closeLeave(id: string) {
    await this.leaveHistory.close(id);
    this.requestUpdate();
  }

  private async syncLeave() {
    const id = this.view === "week" && !this.url.read("shift") ? this.url.read("leave") : null;
    if (!id || !this.canWeek) {
      const person = this.leave?.booking?.personId;
      this.leave = undefined;
      if (person) void this.restorePerson(person);
      return;
    }
    if (this.leave?.id === id) return;
    const week = this.renderRoot.querySelector<RotaView>("staffing-rota")?.loadedWeek;
    if (week?.week !== this.shownWeek) return;
    this.leave = { id };
    this.refusal = "";
    const absence = week.absences.find((a) => a.id === id);
    const person = week.people.find((p) => p.personId === absence?.personId);
    if (absence && person) {
      this.leave = { id, booking: { ...absence, displayName: person.name } };
    } else {
      this.refusal = codeMessage("absence.not_found");
      await this.closeLeave(id);
    }
  }

  private async restorePerson(person: string) {
    await this.updateComplete;
    const grid = this.renderRoot
      .querySelector("staffing-rota")
      ?.shadowRoot?.querySelector("rota-day,rota-by-person");
    const trigger = grid?.shadowRoot
      ?.querySelector(`[data-person="${CSS.escape(person)}"] wt-row-actions`)
      ?.shadowRoot?.querySelector<HTMLElement>('[part="trigger"]');
    (trigger ?? this.renderRoot.querySelector("h1"))?.focus();
  }

  private leaveEditor() {
    if (!this.leave?.booking || !this.canWeek) return nothing;
    const { id, booking } = this.leave;
    const locale = currentLocale();
    type Edit = Parameters<StaffingApi["changeLeave"]>[1];
    return keyed(
      id,
      html`<wt-change-leave
        .booking=${booking}
        .locale=${locale}
        .cardYear=${Number(this.todayDate.slice(0, 4))}
        .todayLabel=${translate("hours.holidays_today")}
        .read=${(day?: string | null) => this.api.readLeave(id, day)}
        .save=${(edit: Edit) => this.api.changeLeave(id, edit)}
        @wt-close=${() => this.closeLeave(id)}
        @saved=${({ detail }: CustomEvent<Edit>) => {
          this.saved =
            booking.kind === "holiday"
              ? hoursText(
                  locale,
                  detail.lastDay ? "hours.leave_changed" : "hours.leave_cancelled",
                  {
                    name: booking.displayName,
                    dates: bookingDates(detail.startsOn, detail.lastDay ?? detail.endsOn, locale),
                  },
                )
              : hoursText(locale, "hours.pay_saved");
          void this.closeLeave(id);
        }}
      ></wt-change-leave>`,
    );
  }

  override updated() {
    const toast = this.renderRoot.querySelector("wt-toast");
    if (toast && this.saved) {
      const foot = this.renderRoot
        .querySelector("staffing-rota")
        ?.shadowRoot?.querySelector<HTMLElement>(".foot");
      toast.style.marginBottom = `${foot?.offsetHeight ?? 0}px`;
    }
    syncPageToast(toast);
    if (!this.url.read("shift")) {
      this.refusing = undefined;
      return;
    }
    if (!this.canWeek) void this.refuseShift(codeMessage("authorization.not_permitted"));
    else if (!validWeek(this.url.read("week")))
      void this.refuseShift(t("staffing.rota.week_unavailable"));
  }

  private get canWeek() {
    return this.permissions.includes("schedule.manage");
  }

  private get canMonth() {
    return this.permissions.includes("venue.view");
  }

  override willUpdate(changed: Map<string, unknown>): void {
    void this.syncLeave();
    const previous = changed.get("permissions") as readonly string[] | undefined;
    const readAccessChanged =
      changed.has("permissions") && (previous?.includes("venue.view") ?? false) !== this.canMonth;
    if (!changed.has("hours") && !readAccessChanged) return;
    this.stopHours?.();
    this.stopHours = undefined;
    this.today = undefined;
    this.currentSeason = undefined;
    if (!this.canMonth) return;
    this.stopHours = this.hours.watchOpeningHours(
      (model) => {
        this.today = businessDateToday(model) || browserToday();
        this.currentSeason = model.currentSeasonId ?? undefined;
      },
      () => {
        this.today = browserToday();
      },
      () => undefined,
    );
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate("hours");
  }

  override disconnectedCallback(): void {
    this.stopHours?.();
    this.stopHours = undefined;
    super.disconnectedCallback();
  }

  private write(destination: string | URL, replace = false) {
    this.refusal = "";
    const guard = navigationGuardFor(window);
    if (guard) void guard.write(destination, replace);
    else {
      if (replace) history.replaceState(history.state, "", destination);
      else history.pushState(history.state, "", destination);
      this.requestUpdate();
    }
  }

  private keepWeekForBack() {
    // A later choice changes the defaults even for earlier history entries.
    if (this.view === "week" && (!this.url.read("area") || !this.url.read("by")))
      void this.url.write(this.choice, true);
  }

  private readonly open = (
    view: string,
    params: Record<string, string>,
    options?: { replace?: boolean },
  ) => {
    const current = new URL(navigationGuardFor(window)?.href ?? location.href);
    const replace = options?.replace ?? false;
    const painterOpen = this.url.read("painter") !== null;
    const by = this.url.read("by");
    const origin =
      painterOpen && !current.searchParams.has("back")
        ? new URL(rotaPath("month", { month: this.shownMonth, ...this.linkParams }), current)
        : current;
    if (view === "rota" && this.canWeek) {
      if (!replace) this.keepWeekForBack();
      if (params.area && (params.by === "person" || params.by === "role")) {
        rememberChoice({ area: params.area, by: params.by });
      }
      this.write(
        rotaPath("week", {
          ...params,
          area: params.area ?? "everyone",
          by: params.by ?? this.choice.by,
        }),
        replace,
      );
    } else if (view === "staffing" && this.canMonth) {
      if (
        painterOpen &&
        !params.painter &&
        replace &&
        closeLinkedPainter(current, (destination) => this.write(destination, true))
      )
        return;
      const destination = new URL(rotaPath("month", { ...params, ...(by ? { by } : {}) }), current);
      this.write(params.painter ? keepPainterOrigin(destination, origin) : destination, replace);
    } else if (this.canMonth && (view === "season" || view === "special-day")) {
      const path =
        view === "season"
          ? seasonPainterPath({
              seasonId: params.season,
              departmentId: params.department,
              month: this.shownMonth,
            })
          : specialDayPainterPath({
              specialDayId: params["special-day"] ?? null,
              occurrence: params.date,
              departmentId: params.department,
              month: this.shownMonth,
            });
      this.write(keepPainterOrigin(new URL(path, current), origin), true);
    } else if (this.canMonth) {
      const painter = this.painters.find((p) => p.id === view);
      const kind = params.season ? "season" : "special-day";
      if (!painter || !params[kind]) return;
      const destination = new URL(
        painter.path({
          kind,
          id: params[kind],
          date: params.date,
          month: this.shownMonth,
          departmentId: params.department,
        }),
        current,
      );
      if (destination.origin === current.origin)
        this.write(keepPainterOrigin(destination, origin), true);
    }
  };

  private get view(): RotaViewName {
    if (this.canWeek && this.url.read("view") === "year") return "year";
    return this.canWeek && (this.url.read("view") !== "month" || !this.canMonth) ? "week" : "month";
  }

  private get todayDate() {
    return this.today ?? (this.canMonth ? "" : browserToday());
  }

  private get shownMonth() {
    const year = this.url.read("year");
    if (
      this.view === "year" &&
      year &&
      /^\d{4}$/.test(year) &&
      year >= FIRST_MONTH.slice(0, 4) &&
      year <= LAST_MONTH.slice(0, 4)
    )
      return this.todayDate.startsWith(year)
        ? this.todayDate.slice(0, 7)
        : year === FIRST_MONTH.slice(0, 4)
          ? FIRST_MONTH
          : year + "-01";
    const month = this.url.read("month") ?? this.url.read("week")?.slice(0, 7);
    if (
      month &&
      /^\d{4}-(0[1-9]|1[0-2])$/.test(month) &&
      month >= FIRST_MONTH &&
      month <= LAST_MONTH
    )
      return month;
    return this.todayDate.slice(0, 7);
  }

  private get shownWeek() {
    const date = this.url.read("week");
    if (validWeek(date)) return date;
    if (date !== null || this.url.read("month") !== null)
      return this.shownMonth ? mondayOf(`${this.shownMonth}-01`) : "";
    return this.todayDate ? mondayOf(this.todayDate) : "";
  }

  private switchView(view: RotaViewName, area: string | null) {
    this.keepWeekForBack();
    this.picked = this.view === "month" ? this.picked : undefined;
    const chosen =
      view === "month" && area === "everyone"
        ? "all"
        : view === "week" && area === "all"
          ? "everyone"
          : area;
    const params: Record<string, string> = { area: chosen ?? "everyone", by: this.choice.by };
    if (view === "year") {
      const currentWeek =
        this.view === "week" && this.todayDate && this.shownWeek === mondayOf(this.todayDate);
      this.write(
        rotaPath("year", {
          year: (currentWeek ? this.todayDate : this.shownMonth).slice(0, 4),
          ...params,
        }),
      );
    } else if (view === "month" && this.view === "year") {
      this.write(rotaPath("month", { month: this.shownMonth, ...params }));
    } else if (view === "month") {
      const week = this.shownWeek;
      this.write(rotaPath("month", { month: week.slice(0, 7), week, ...params }));
    } else {
      const month = this.shownMonth;
      const date = this.picked?.month === month ? this.picked?.day : undefined;
      const week = date
        ? mondayOf(date)
        : this.url.read("week") !== null
          ? this.shownWeek
          : this.todayDate.startsWith(month)
            ? mondayOf(this.todayDate)
            : mondayOf(`${month}-01`);
      this.write(rotaPath("week", { week, ...params }));
    }
  }

  override render() {
    const view = this.view;
    const month = this.shownMonth;
    const week = this.shownWeek;
    const area = this.url.read("area");
    const params = this.linkParams;
    const painter = this.url.read("painter");
    const season = this.url.read("season");
    const special = this.url.read("special-day");
    const missing = () => {
      this.write(rotaPath("month", { month, ...params }), true);
      this.refusal = t(
        painter === "season"
          ? "staffing.rota.season_unavailable"
          : "staffing.rota.special_unavailable",
      );
    };
    const needs =
      this.canMonth && this.currentSeason
        ? {
            ...params,
            month: this.todayDate.slice(0, 7),
            painter: "season",
            season: this.currentSeason,
          }
        : undefined;
    const notice = this.notices.render(this.refusal, t("staffing.role.close_notice"));
    return html`<header>
        <h1 tabindex="-1">${t("staffing.rota.tab")}</h1>
        ${
          this.canWeek
            ? html`<wt-segmented-control
                name="rotaView"
                hide-label
                .label=${t("staffing.rota.tab")}
                .value=${view}
                .options=${[
                  { value: "week", label: t("staffing.rota.week_view") },
                  ...(this.canMonth
                    ? [{ value: "month", label: t("staffing.rota.month_view") }]
                    : []),
                  { value: "year", label: t("staffing.year.view") },
                ]}
                ?disabled=${!month || !week}
                @wt-change=${(event: CustomEvent<{ value: RotaViewName }>) => {
                  (event.currentTarget as HTMLElementTagNameMap["wt-segmented-control"]).value =
                    view;
                  this.switchView(event.detail.value, view === "week" ? this.choice.area : area);
                }}
              ></wt-segmented-control>`
            : nothing
        }
        ${
          needs
            ? staffingLink(
                needs,
                this.open,
                t("staffing.rota.needs"),
                "secondary",
                "staffing-needs",
              )
            : nothing
        }
      </header>
      ${this.leaveEditor()}
      ${pageToast(!!this.saved, this.saved, () => (this.saved = ""), t("staffing.role.close_notice"))}
      ${
        view === "week" && this.canWeek && week
          ? html`<staffing-rota
              .api=${this.api}
              .week=${week}
              .layout=${this.choice.by}
              .linkedShift=${validWeek(this.url.read("week")) ? this.url.read("shift") : null}
              .refuseShift=${this.refuseShift}
              .moveShiftLink=${(area: string) => {
                void this.url.write({ area }, true);
                this.requestUpdate();
              }}
              @week-read=${() => this.requestUpdate()}
              @open-leave=${async ({ detail }: CustomEvent<string>) => {
                this.saved = "";
                await this.leaveHistory.writeStep(
                  detail,
                  { view: "week", week, area: this.choice.area, by: "person", month: null },
                  { start: true },
                );
                this.requestUpdate();
              }}
              .openShift=${this.openShift}
              .clearShiftRefusal=${this.notices.clear}
              @focus-rota-heading=${() => this.renderRoot.querySelector("h1")?.focus()}
              @shift-link-close=${() => void this.closeShift()}
              .today=${this.todayDate}
              .canOpenUsers=${this.canMonth}
              .openSetupPage=${(page: string) => this.write(page)}
              .params=${{ area: this.choice.area }}
              .canWrite=${this.canWeek}
              .canSeePay=${this.permissions.includes("staff_pay.manage")}
              .canWriteStaffing=${this.canMonth && this.canWeek}
              .canOpenStaffing=${this.canMonth}
              .open=${this.open}
              >${notice}</staffing-rota
            >`
          : nothing
      }
      ${
        view === "year" && month
          ? html`<staffing-year
              .api=${this.api}
              .needsHref=${
                this.canMonth
                  ? (season: string, month: string) => {
                      const current = new URL(navigationGuardFor(window)?.href ?? location.href);
                      return keepPainterOrigin(
                        new URL(
                          rotaPath("month", { ...params, month, painter: "season", season }),
                          current,
                        ),
                        current,
                      ).href;
                    }
                  : undefined
              }
              .year=${month.slice(0, 4)}
              .today=${this.todayDate.slice(0, 4)}
              .go=${(year: string) => this.write(rotaPath("year", { year, ...params }))}
            ></staffing-year>`
          : nothing
      }
      ${
        view === "month" && this.canMonth && month
          ? html`<staffing-month
                .api=${this.api}
                .month=${month}
                .today=${this.todayDate}
                .pickDate=${(day: string) => {
                  this.picked = { month, day };
                }}
                .params=${params}
                .canWrite=${this.canWeek}
                .canOpenRota=${this.canWeek}
                .open=${this.open}
                >${notice}</staffing-month
              >
              ${
                painter === "season" && season
                  ? html`<staffing-season-painter
                      .api=${this.api}
                      .seasonId=${season}
                      .area=${area ?? ""}
                      .month=${month}
                      .painters=${this.painters}
                      .missing=${missing}
                      .readOnly=${!this.canWeek}
                      .open=${this.open}
                    ></staffing-season-painter>`
                  : painter === "special-day" && special
                    ? html`<staffing-special-day-painter
                        .api=${this.api}
                        .specialDayId=${special}
                        .date=${this.url.read("date") ?? ""}
                        .area=${area ?? ""}
                        .month=${month}
                        .painters=${this.painters}
                        .missing=${missing}
                        .readOnly=${!this.canWeek}
                        .open=${this.open}
                      ></staffing-special-day-painter>`
                    : nothing
              }`
          : nothing
      }`;
  }
}

function validWeek(value: string | null): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return (
    Number.isFinite(date.getTime()) &&
    date.toISOString().slice(0, 10) === value &&
    date.getUTCDay() === 1
  );
}
