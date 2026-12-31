import "@waitron/ui/src/components/wt-card.js";
import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import { formatTimeRange } from "@waitron/shared";
import { format, formatShortDate } from "@waitron/venue-service/dashboard/hours-view";
import { LitElement, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { guidePageHref } from "@waitron/ui/src/guide-page-href.js";
import "@waitron/ui/src/components/wt-help-tooltip.js";
import { FirstListRead } from "@waitron/ui/src/first-list-read.js";
import { firstReadNotice, firstReadNoticeStyles } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { readFailure, currentLocale, codeMessage, codeOf } from "@waitron/dashboard-kit";
import {
  painterViewSwitch,
  painterGridStyles,
  painterZonePickerStyles,
  watchPainterZoneStrips,
  seasonStepperStyles,
  type PainterAlternate,
} from "@waitron/venue-service/dashboard/painter-parts";
import { seasonTintStyles } from "@waitron/venue-service/dashboard/season-tint";
import { draftScopeFor, navigationGuardFor } from "@waitron/ui";
import {
  HoursEdit,
  joinPlacedRanges,
  stepSpan,
  formatDateRuns,
  phoneStyles,
  paintPopupStyles,
  phoneDay,
  stripWeekday,
  columnMenu,
  watchPainterPhone,
  dateChooser,
  copyDayRefusal,
  addHoursStyles,
  paintRow,
  paintRowStyles,
  periodColourStyles,
  samePaint,
  type Paint,
} from "@waitron/venue-service/painter";
import {
  bookingDays,
  blockDetail,
  bookingGrid,
  type bookingHours,
  type BookingChanges,
} from "./booking-paint.js";
import { t } from "../strings.js";

type Hours = ReturnType<typeof bookingHours>;
type Source = Awaited<ReturnType<Hours["read"]>>;
type Model = Pick<
  Parameters<typeof bookingGrid>[0],
  "target" | "cutover" | "columns" | "profiles" | "periods" | "underlay"
> & {
  heading: string;
  departmentName: string;
  initialDay?: string;
  addProfile?: string;
  band?: HTMLElementTagNameMap["painter-frame"]["band"];
  pickers?: (disabled: boolean, phone?: boolean) => unknown;
  views?: () => PainterAlternate | undefined;
  source: Source;
  hours: Hours;
};

type Draft = { name: string; hours: Hours; source: Source; changes: BookingChanges };
type Drafts = ReadonlyMap<string, Draft>;

@customElement("booking-painter")
export class BookingPainter extends LitElement {
  static override styles = [
    FirstListRead.styles,
    firstReadNoticeStyles,
    emptyReadMessageStyles,
    addHoursStyles,
    painterGridStyles,
    phoneStyles,
    paintPopupStyles,
    paintRowStyles,
    periodColourStyles,
    painterZonePickerStyles,
    seasonStepperStyles,
    seasonTintStyles,
  ];

  constructor() {
    super();
    watchPainterZoneStrips(this);
  }
  @property({ attribute: false }) model!: Model;
  @property({ type: Boolean }) readOnly = false;
  @property({ attribute: false }) load?: () => Promise<Model>;
  @state() private pending = false;
  @state() private failed?: ReturnType<typeof readFailure>;
  private readonly reading = new FirstListRead(this, () => this.pending, { locale: currentLocale });
  private async refresh() {
    const load = this.load!;
    this.pending = true;
    this.failed = undefined;
    this.closeHours();
    try {
      const model = await load();
      if (load === this.load) this.model = model;
    } catch (error) {
      if (load === this.load)
        this.failed = readFailure(error, format("calendar.booking_load_error"));
    } finally {
      if (load === this.load) this.pending = false;
    }
  }
  @state() private chosen?: string | null;
  @state() private drafts: Drafts = new Map();
  private get changes(): BookingChanges {
    return this.drafts.get(this.model?.target)?.changes ?? new Map();
  }
  @state() private busy = false;
  @state() private refusal = "";
  @state() private editing?: HoursEdit;
  private closeHours() {
    this.editing?.dispose();
    this.editing = undefined;
  }
  private readonly changeHours = (
    key: string,
    _start: string,
    addition?: Paint,
    existing?: Paint,
  ) => {
    const block = addition ?? existing;
    if (!block || this.readOnly || this.busy || this.editing) return;
    this.editing = new HoursEdit(
      this,
      this.leave?.scope.id,
      this.model.target,
      key,
      block,
      this.model.columns.find((c) => c.key === key)?.cutover ?? this.model.cutover,
      () => this.closeHours(),
      !!addition,
      false,
      true,
    );
  };
  private source: Source = [];
  private leave?: ReturnType<typeof draftScopeFor<Drafts>>;

  override disconnectedCallback() {
    this.chooser.close(false);
    this.closeHours();
    this.leave?.scope.dispose();
    this.leave = undefined;
    super.disconnectedCallback();
  }

  protected override update(changed: PropertyValues<this>) {
    const active = this.shadowRoot?.activeElement;
    const step = active?.getAttribute("data-test");
    super.update(changed);
    if (!this.phone.matches || active?.isConnected) return;
    if (step === "next-season" || step === "previous-season") {
      const button = this.shadowRoot?.querySelector(`[data-test="${step}"]`);
      queueMicrotask(() => button?.shadowRoot?.querySelector("button")?.focus());
    }
  }

  protected override willUpdate(properties: PropertyValues<this>) {
    if (properties.has("load") && this.load) void this.refresh();
    const previous = properties.get("model") as Model | undefined;
    if (
      properties.has("model") &&
      this.model.initialDay &&
      previous?.initialDay !== this.model.initialDay
    )
      this.selected = this.model.initialDay;
    if (properties.has("model") && previous?.target !== this.model.target) {
      this.closeHours();
      this.source = this.drafts.get(this.model.target)?.source ?? this.model.source;
      this.chosen = this.model.profiles[0]?.id ?? null;
      this.busy = false;
      this.refusal = "";
    } else if (previous && previous.source !== this.model.source && !this.changes.size) {
      this.source = this.model.source;
    }
    if (!this.isConnected || this.leave) return;
    this.leave = draftScopeFor(this, {
      id: {},
      current: () => this.drafts,
      snapshot: (value) => value,
      equal: (a, b) => a === b || (!a.size && !b.size),
      restore: (value) => {
        this.drafts = value;
        this.refusal = "";
      },
    });
    this.leave.scope.commit(new Map());
    if (this.drafts.size) this.leave.scope.changed();
  }

  private edit(key: string, day: readonly Paint[] | null, clear = false) {
    if (this.readOnly || this.busy) return;
    const { days, following } = bookingDays(this.source);
    const current = bookingDays(this.source, this.changes);
    if (day && !clear && current.following.has(key) && samePaint(current.days.get(key)!, day))
      return;
    const next = new Map(this.changes);
    if (day === null ? following.has(key) : !following.has(key) && samePaint(days.get(key)!, day))
      next.delete(key);
    else next.set(key, day);
    const drafts = new Map(this.drafts);
    if (next.size)
      drafts.set(this.model.target, {
        name: this.model.departmentName,
        hours: this.model.hours,
        source: this.source,
        changes: next,
      });
    else drafts.delete(this.model.target);
    this.drafts = drafts;
    this.refusal = "";
    this.leave!.scope.changed();
  }

  private async save() {
    if (this.readOnly || this.busy || !this.drafts.size) return;
    const { model, leave } = this;
    const multiple = this.drafts.size > 1;
    const savedNames: string[] = [];
    let prefix = "";
    this.busy = true;
    this.refusal = "";
    try {
      for (const [target, draft] of this.drafts) {
        prefix = multiple || target !== model.target ? draft.name + ": " : "";
        const saved = await draft.hours.save(draft.source, draft.changes);
        if (model.target !== this.model.target || leave !== this.leave) return;
        if (target === model.target) this.source = saved;
        const remaining = new Map(this.drafts);
        remaining.delete(target);
        savedNames.push(format("period.saved_in_week", { name: draft.name }));
        this.drafts = remaining;
      }
      leave!.scope.commit(this.drafts);
    } catch (error) {
      if (model.target === this.model.target && leave === this.leave)
        this.refusal = [prefix + codeMessage(codeOf(error)), ...savedNames].join(" ");
    } finally {
      if (model.target === this.model.target) this.busy = false;
    }
  }

  private readonly phone = watchPainterPhone(this, true);
  @state() private selected = "";
  private readonly chooser = dateChooser(this, {
    columns: () => this.model.columns,
    days: () => bookingDays(this.source, this.changes).days,
    refusal: (day, column) => copyDayRefusal(day, column, this.model.cutover),
    apply: (key, day) => this.edit(key, day),
  });

  private help() {
    return html`<wt-help-tooltip
      mode="help-mode"
      aria-label=${format("painter.help")}
      guide-href=${guidePageHref({ page: "opening-hours" }, currentLocale())}
      guide-label=${format("painter.guide")}
      >${t("booking.paint.help")}${this.source.some((day) => "dateId" in day) ? " " + t("booking.paint.special") : " " + t("booking.paint.repeat")}</wt-help-tooltip
    >`;
  }

  private addProfile = () => {
    const address = this.model.addProfile!;
    const guard = navigationGuardFor(window);
    if (guard) void guard.write(address);
    else location.assign(address);
  };

  private phoneView(dates: string, { days, following }: ReturnType<typeof bookingDays>) {
    const { columns, profiles, cutover } = this.model;
    const editable = !this.readOnly && !this.busy;
    const week = columns.map(({ key, label, cutover: start }) => {
      const source = this.source.find((d) =>
        "dateId" in d ? d.dateId === key : String(d.weekday) === key,
      )!;
      const ranges = days.get(key)!.map((b) => ({ ...b, periodId: b.periodId! }));
      const selected = this.chosen ?? profiles[0]?.id ?? null;
      const other = [...days]
        .filter(([id]) => id !== key)
        .flatMap(([, blocks]) => blocks)
        .find((b) => b.periodId === selected);
      const data = phoneDay(
        { dayCutover: start ?? cutover, ranges, closures: [] },
        { periods: profiles },
        label,
        false,
        other?.periodId ? { ...other, periodId: other.periodId } : undefined,
        undefined,
        editable
          ? (startsAt, endsAt) =>
              this.changeHours(
                key,
                startsAt,
                endsAt ? { startsAt, endsAt, periodId: selected } : undefined,
                ranges.find((b) => b.startsAt === startsAt),
              )
          : undefined,
        following.has(key) && !ranges.length ? t("booking.paint.follows") : t("booking.paint.none"),
        true,
      );
      return {
        ...data,
        key,
        label:
          "dateId" in source ? formatShortDate(source.date, false) : stripWeekday(source.weekday),
        rows: data.rows.map((row) => {
          const block = ranges.find((b) => b.startsAt === row.startsAt);
          const arrivals = profiles.find((p) => p.id === block?.periodId)?.arrivals;
          const sittings =
            block &&
            arrivals?.kind === "sittings" &&
            blockDetail(block, start ?? cutover, arrivals, ranges, false);
          return {
            ...row,
            times: sittings === "" ? t("booking.paint.no_sittings") : sittings || row.times,
            inherited: following.has(key),
          };
        }),
      };
    });
    const day = week.find((d) => d.key === this.selected) ?? week[0]!;
    const picker = this.model.pickers?.(this.busy, true);
    const special = html`<div class="staffing-hours">
      <h3>${this.model.heading}</h3>
      ${dates}
    </div>`;
    const hours = joinPlacedRanges(
      (this.model.underlay.get(day.key) ?? []).map((b) => {
        const [start, end] = stepSpan(
          b,
          columns.find((c) => c.key === day.key)?.cutover ?? cutover,
        );
        return { ...b, start, end };
      }),
    ).map((b, i) => html`${i ? " · " : ""}<span>${formatTimeRange(b.startsAt, b.endsAt)}</span>`);
    return html`<div class="phone-week">
      <div class="day-choices">
        ${dates ? special : picker}
        <div class="day-help">
          ${
            week.length > 1
              ? html`<painter-day-strip
                  .days=${week}
                  .selected=${day.key}
                  @day-pick=${(e: CustomEvent<string>) => {
                    this.selected = e.detail;
                  }}
                ></painter-day-strip>`
              : nothing
          }${editable ? this.help() : nothing}
        </div>
        ${dates ? picker : nothing}
      </div>
      <div>
        <div class="day-heading">
          <div class="staffing-hours">
            <h3>${day.title}</h3>
            ${hours.length ? html`${format("special.open")} ${hours}` : format("hours.closed")}
          </div>
          ${day.add ? html`<wt-button variant="secondary" data-test="add-hours" @click=${day.add}>${format("paint.add_hours")}</wt-button>` : nothing}
          ${
            editable
              ? columnMenu(
                  day.title,
                  {
                    clear: () => this.edit(day.key, [], true),
                    copy: week.length > 1 ? () => void this.chooser.open(day.key) : undefined,
                  },
                  this.source[0] && "dateId" in this.source[0]
                    ? [
                        {
                          icon: "menu-follow-season",
                          label: format("paint.follow_season"),
                          select: () => this.edit(day.key, null),
                        },
                      ]
                    : [],
                )
              : nothing
          }
        </div>
        ${this.chooser.render()}<painter-day-list .rows=${day.rows}></painter-day-list>
      </div>
      ${editable && this.model.addProfile ? html`<wt-button variant="secondary" data-test="add-profile" @click=${this.addProfile}>${t("booking.paint.add")}</wt-button>` : nothing}
    </div>`;
  }

  override render() {
    const views = this.model?.views?.();
    const waiting = this.pending || !!this.failed;
    const { profiles, heading, band } = this.model ?? {
      profiles: [],
      heading: t("booking.paint.online"),
    };
    const dates =
      band === "special"
        ? formatDateRuns(this.source.flatMap((day) => ("date" in day ? [day.date] : [])))
        : "";
    const title =
      band === "special"
        ? format(dates ? "painter.special_day" : "painter.special_day_undated", {
            name: heading,
            dates,
          })
        : band
          ? format("painter.week", { season: heading })
          : heading;
    const { editing } = this;
    const paint = bookingDays(this.source, this.changes);
    return html`<painter-frame
        open
        .phoneList=${this.phone.matches}
        phoneFooter
        .band=${band ?? ""}
        .heading=${this.phone.matches && dates ? format("special.edit") : title}
        .scope=${this.leave?.scope}
        .coordinator=${this.leave?.coordinator}
        .dirty=${this.drafts.size > 0}
        .readOnly=${this.readOnly || (waiting && this.phone.matches)}
        .invalid=${waiting}
        .busy=${this.busy}
        .refusal=${this.refusal}
        @painter-save=${this.save}
      >
        ${views ? painterViewSwitch(views, "online", this.busy) : nothing}
        ${this.phone.matches ? nothing : this.model?.pickers?.(this.busy)}
        ${
          waiting
            ? html`<div
                slot="row"
                style="display:grid; gap:var(--wt-space-3); padding-top:${this.phone.matches ? 0 : "var(--wt-space-3)"}"
              >
                ${this.phone.matches ? this.model?.pickers?.(this.busy, true) : nothing}
                ${
                  this.failed
                    ? firstReadNotice(
                        this.failed.unreachable ? "unreachable" : { failed: this.failed.message },
                        readStateCopy(currentLocale()),
                        () => this.refresh(),
                        true,
                      )
                    : this.reading.render()
                }
              </div>`
            : html`
                ${
                  this.readOnly || this.phone.matches || !this.model.columns.length
                    ? nothing
                    : paintRow({
                        slot: "row",
                        help: this.help(),
                        newPeriod: this.model.addProfile ? this.addProfile : undefined,
                        newTestId: "add-profile",
                        newLabel: t("booking.paint.add"),
                        pots: [...profiles, { id: null, name: t("booking.paint.none") }],
                        chosen: this.chosen ?? null,
                        choose: (id) => {
                          this.chosen = id;
                        },
                        disabled: this.busy,
                      })
                }
                ${
                  !this.model.columns.length
                    ? html`<wt-card>${emptyReadMessage(t("booking.paint.no_dates"))}</wt-card>`
                    : this.phone.matches
                      ? this.phoneView(dates, paint)
                      : bookingGrid({
                          ...this.model,
                          ...paint,
                          changeHours: this.changeHours,
                          chosen: this.chosen,
                          readOnly: this.readOnly || this.busy,
                          edit: (key, day, clear) => this.edit(key, day, clear),
                          follow:
                            this.source[0] && "dateId" in this.source[0]
                              ? (key) => this.edit(key, null)
                              : undefined,
                        })
                }
              `
        }
      </painter-frame>
      ${editing?.render(
        this.model.columns.find((c) => c.key === editing.key)!.label,
        paint.days.get(editing.key) ?? [],
        profiles,
        false,
        { label: t("booking.paint.profile"), empty: t("booking.paint.none") },
        (day) => this.edit(editing.key, day),
      )}`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "booking-painter": BookingPainter;
  }
}
