import { isCalendarDate } from "@waitron/shared";
import type { holidayPreview } from "../hours-ui/hours-totals-dialog.js";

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
