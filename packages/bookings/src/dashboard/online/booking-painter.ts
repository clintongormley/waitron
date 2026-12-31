import { format, formatShortDate } from "@waitron/venue-service/dashboard/hours-view";
import { LitElement, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { guidePageHref } from "@waitron/ui/src/guide-page-href.js";
import "@waitron/ui/src/components/wt-help-tooltip.js";
import { currentLocale, codeMessage, codeOf } from "@waitron/dashboard-kit";
import {
  painterViewSwitch,
  painterZonePickerStyles,
  watchPainterZoneStrips,
  seasonStepperStyles,
  type PainterAlternate,
} from "@waitron/venue-service/dashboard/painter-parts";
import { seasonTintStyles } from "@waitron/venue-service/dashboard/season-tint";
import { draftScopeFor } from "@waitron/ui";
import {
  HoursEdit,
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
  pickers?: (disabled: boolean) => unknown;
  views?: PainterAlternate;
  source: Source;
  hours: Hours;
};

@customElement("booking-painter")
export class BookingPainter extends LitElement {
  static override styles = [
    addHoursStyles,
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
  @state() private chosen?: string | null;
  @state() private changes: BookingChanges = new Map();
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
    );
  };
  private source: Source = [];
  private leave?: ReturnType<typeof draftScopeFor<BookingChanges>>;

  override disconnectedCallback() {
    this.chooser.close(false);
    this.closeHours();
    this.leave?.scope.dispose();
    this.leave = undefined;
    super.disconnectedCallback();
  }

  protected override willUpdate(properties: PropertyValues<this>) {
    const previous = properties.get("model") as Model | undefined;
    if (properties.has("model") && previous?.target !== this.model.target) {
      this.closeHours();
      this.source = this.model.source;
      this.chosen = this.model.profiles[0]?.id ?? null;
      this.changes = new Map();
      this.busy = false;
      this.refusal = "";
    } else if (previous && previous.source !== this.model.source && !this.changes.size) {
      this.source = this.model.source;
    }
    if (!this.isConnected || this.leave) return;
    this.leave = draftScopeFor(this, {
      id: {},
      current: () => this.changes,
      snapshot: (value) => value,
      equal: (a, b) => a === b || (!a.size && !b.size),
      restore: (value) => {
        this.changes = value;
        this.refusal = "";
      },
    });
    this.leave.scope.commit(new Map());
    if (this.changes.size) this.leave.scope.changed();
  }

  private edit(key: string, day: readonly Paint[] | null) {
    if (this.readOnly || this.busy) return;
    const { days, following } = bookingDays(this.source);
    const next = new Map(this.changes);
    if (day === null ? following.has(key) : !following.has(key) && samePaint(days.get(key)!, day))
      next.delete(key);
    else next.set(key, day);
    this.changes = next;
    this.refusal = "";
    this.leave!.scope.changed();
  }

  private async save() {
    if (this.readOnly || this.busy || !this.changes.size) return;
    const { model, leave } = this;
    this.busy = true;
    this.refusal = "";
    try {
      const saved = await model.hours.save(this.source, this.changes);
      if (model.target !== this.model.target || leave !== this.leave) return;
      this.source = saved;
      this.changes = new Map();
      leave!.scope.commit(this.changes);
    } catch (error) {
      if (model.target === this.model.target && leave === this.leave)
        this.refusal = codeMessage(codeOf(error));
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
      guide-href=${guidePageHref({ page: "opening-hours", section: "booking-hours" }, currentLocale())}
      guide-label=${format("painter.guide")}
      >${t("booking.paint.help")}</wt-help-tooltip
    >`;
  }

  private phoneView({ days, following }: ReturnType<typeof bookingDays>) {
    const { columns, profiles, cutover } = this.model;
    const editable = !this.readOnly && !this.busy;
    const week = columns.map(({ key, label, cutover: start }) => {
      const source = this.source.find((d) =>
        "dateId" in d ? d.dateId === key : String(d.weekday) === key,
      )!;
      const ranges = days.get(key)!.map((b) => ({ ...b, periodId: b.periodId! }));
      const other = [...days]
        .filter(([id]) => id !== key)
        .flatMap(([, blocks]) => blocks)
        .find((b) => b.periodId === this.chosen);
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
                endsAt ? { startsAt, endsAt, periodId: profiles[0]?.id ?? null } : undefined,
                ranges.find((b) => b.startsAt === startsAt),
              )
          : undefined,
        t("booking.paint.none"),
      );
      return {
        ...data,
        key,
        label:
          "dateId" in source ? formatShortDate(source.date, false) : stripWeekday(source.weekday),
        rows: data.rows.map((row) => ({ ...row, inherited: following.has(key) })),
      };
    });
    const day = week.find((d) => d.key === this.selected) ?? week[0]!;
    return html`<div class="phone-week">
      <div class="day-choices">
        ${this.model.pickers?.(this.busy)}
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
      </div>
      <div>
        <div class="day-heading">
          <h3>${day.title}</h3>
          ${day.add ? html`<wt-button variant="secondary" data-test="add-hours" @click=${day.add}>${format("paint.add_hours")}</wt-button>` : nothing}
          ${
            editable
              ? columnMenu(
                  day.title,
                  {
                    clear: () => this.edit(day.key, []),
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
    </div>`;
  }

  override render() {
    const { profiles, heading } = this.model;
    const { editing } = this;
    const paint = bookingDays(this.source, this.changes);
    return html`<painter-frame
        open
        .phoneList=${this.phone.matches}
        .heading=${heading}
        .scope=${this.leave?.scope}
        .coordinator=${this.leave?.coordinator}
        .dirty=${this.changes.size > 0}
        .readOnly=${this.readOnly}
        .busy=${this.busy}
        .refusal=${this.refusal}
        @painter-save=${this.save}
      >
        ${this.phone.matches ? nothing : this.model.pickers?.(this.busy)}
        ${this.model.views ? painterViewSwitch(this.model.views, "online", this.busy) : nothing}
        ${
          this.readOnly || this.phone.matches
            ? nothing
            : paintRow({
                slot: "row",
                help: this.help(),
                pots: [...profiles, { id: null, name: t("booking.paint.none") }],
                chosen: this.chosen ?? null,
                choose: (id) => {
                  this.chosen = id;
                },
                disabled: this.busy,
              })
        }
        ${
          this.phone.matches
            ? this.phoneView(paint)
            : bookingGrid({
                ...this.model,
                ...paint,
                changeHours: this.changeHours,
                chosen: this.chosen,
                readOnly: this.readOnly || this.busy,
                edit: (key, day) => this.edit(key, day),
                follow:
                  this.source[0] && "dateId" in this.source[0]
                    ? (key) => this.edit(key, null)
                    : undefined,
              })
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
