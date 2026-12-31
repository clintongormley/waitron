import { isCalendarDate } from "@waitron/shared";
import { html } from "lit";
import "@waitron/ui/src/components/wt-input.js";
import { hoursText } from "../hours-ui/strings.js";
import { bookingDates, holidayPreview } from "../hours-ui/hours-totals-dialog.js";

type Dates = { startsOn: string; endsOn: string };
type Preview = Parameters<typeof holidayPreview>[0];
type Selection = {
  lastDay: string | null;
  edit?: Dates & { lastDay: string | null; changeId: string };
  preview?: Preview;
  conflict?: boolean;
};

export class LeaveDraft {
  private shortening: Selection;
  private cancellation?: Selection;

  constructor(
    private dates: Dates,
    private read: (day: string | null) => Promise<Dates & { preview?: Preview }>,
  ) {
    this.shortening = { lastDay: dates.endsOn };
  }

  fields(locale: string, cardYear: number, todayLabel: string, select: (day: string) => void) {
    const { startsOn, endsOn } = this.dates;
    if (startsOn === endsOn) return null;
    const dates = bookingDates(startsOn, endsOn, locale);
    const [from, to] = dates.split(/\s*–[\s\u2060]*/);
    const error = !this.invalid
      ? ""
      : this.lastDay && isCalendarDate(this.lastDay)
        ? hoursText(locale, "hours.leave_outside", { dates, from: from!, to: to! })
        : hoursText(locale, "attendance.date_required");
    return html`<wt-input
        type="date"
        name="lastDay"
        required
        .label=${hoursText(locale, "hours.leave_last")}
        .value=${this.lastDay}
        .error=${error}
        @wt-change=${(event: CustomEvent<{ value: string }>) => {
          event.stopPropagation();
          select(event.detail.value);
        }}
      ></wt-input>
      ${holidayPreview(this.shortening.preview ?? [], cardYear, locale, todayLabel)}`;
  }

  get lastDay() {
    return this.shortening.lastDay;
  }

  get invalid() {
    const day = this.lastDay;
    return !day || !isCalendarDate(day) || day < this.dates.startsOn || day > this.dates.endsOn;
  }

  get edit() {
    return (this.cancellation ?? this.shortening).edit;
  }

  get conflict() {
    return (this.cancellation ?? this.shortening).conflict === true;
  }

  get preview() {
    return (this.cancellation ?? this.shortening).preview;
  }

  back() {
    this.cancellation = undefined;
  }

  async select(lastDay: string | null) {
    const selection: Selection = { lastDay };
    const { startsOn, endsOn } = this.dates;
    if (lastDay === null) this.cancellation = selection;
    else {
      this.shortening = selection;
      if (this.invalid || lastDay === endsOn) return;
    }
    const result = await this.read(lastDay);
    selection.conflict = result.startsOn !== startsOn || result.endsOn !== endsOn;
    if (!selection.conflict) selection.preview = result.preview;
    selection.edit = { startsOn, endsOn, lastDay, changeId: crypto.randomUUID() };
  }
}
