import { LitElement, html, nothing, type TemplateResult, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { cutoverForBusinessDay, formatAbsoluteDate } from "@waitron/shared";
import { codeOf, currentLocale, readFailure } from "@waitron/dashboard-kit";
import {
  baseStyles,
  bottomMessage,
  draftScopeFor,
  EMPTY_REQUIRED,
  FormFeedback,
  saveActionState,
  type DraftScope,
  type LeaveCoordinator,
} from "@waitron/ui";
import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import { watchFirstRead, type FirstReadView } from "@waitron/ui/src/first-read.js";
import {
  firstReadNotice,
  firstReadNoticeStyles,
  listReadShapes,
} from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-card.js";
import "@waitron/ui/src/components/wt-delete-dialog.js";
import { layerPaint, layerZonePaint } from "../day-paint.js";
import { holidayDateName, holidayDateNames } from "../holiday-naming.js";
import type { CalendarColour, HolidayFact, LocalDate } from "../hours-types.js";
import { isLocalDate, rangeDates } from "../hours-rules.js";
import type { OpeningHoursModel } from "../menu-timetable-types.js";
import type { ServiceRange } from "../service-day.js";
import type { OpeningHoursMonth, SeasonDays } from "../opening-hours-calendar.js";
import type { Paint } from "../paint-model.js";
import { rebaseDays, refill, samePaint, savedBlocks, withoutPeriods } from "../paint-model.js";
import type { SpecialDayDetail, SpecialDayInput, SpecialDaySummary } from "../special-days.js";
import { phoneArea, phoneStyles } from "./season-painter-phone.js";
import { HoursEdit } from "./paint-hours-dialog.js";
import { addHoursStyles } from "./paint-grid-add-hours.js";
import { byStart, joinedHours } from "./special-day-hours.js";
import { paintPopupStyles } from "./paint-grid-parts.js";
import {
  columnLabel,
  venueClosures,
  dateChooser,
  paintCrossesStart,
  copyDayRefusal,
  departmentTick,
  phoneDates,
  phoneHours,
  specialPhoneStyles,
} from "./special-day-phone.js";
import type { AddDates, RemoveDates } from "./add-dates-calendar.js";
import type { OpeningHoursApi } from "./opening-hours-client.js";
import type { PaintChange, PaintColumn, PaintPeriod } from "./paint-grid.js";
import { paintRow, paintRowStyles } from "./paint-row.js";
import {
  painterZonePicker,
  painterZonePickerStyles,
  watchPainterZoneStrips,
} from "./painter-zone-picker.js";
import { painterViewSwitch, type PainterAlternate } from "./painter-parts.js";
import { PeriodEditing } from "./period-editing.js";
import "@waitron/ui/src/components/wt-help-tooltip.js";
import { guideHref } from "./help-guide.js";
import { periodColourStyles } from "./period-colour-styles.js";
import {
  departmentOf,
  droppedNotice,
  ownerName,
  refusalReason,
  removedPeriods,
} from "./painter-labels.js";
import { browserToday, format } from "./hours-view.js";
import { t } from "./strings.js";
import { clockChangeConflictText } from "./clock-change-conflict.js";
import { refusalOf } from "./refusal.js";
import { formatDateRuns } from "./date-runs.js";
import "./add-dates-calendar.js";
import { watchPainterPhone } from "./painter-frame.js";
import { calendarTickStyles } from "./calendar-selection.js";
import { seasonTints } from "./season-tint.js";
import {
  specialDayHeading,
  specialDayDetails,
  specialDayDetailsStyles,
} from "./special-day-details.js";
import "./paint-grid.js";

type Model = OpeningHoursModel;
type Department = Model["departments"][number];
type SeasonDay = SeasonDays["days"][number];
type DateFacts = { date: LocalDate; closedAllDay: boolean };
/** The paint of one department (`d:<id>`) or zone (`z:<id>`), per date; a zone's Open paints as
 *  {@link ZONE_OPEN} and its Closed as `null`. */
type OwnerPaint = Map<string, Map<LocalDate, Paint[]>>;
interface Draft {
  name: string;
  repeatsYearly: boolean;
  /** Sorted by date. */
  dates: DateFacts[];
  paint: OwnerPaint;
}
interface Refused {
  /** Beside Save. */
  message: string;
  field?: "name" | "dates" | "repeatsYearly";
  column?: LocalDate;
  startsAt?: string;
  /** The department (`d:<id>`) or zone (`z:<id>`) whose column is marked; any, when absent. */
  owner?: string;
  /** What the marked field or column heading says, when not the message. */
  mark?: string;
}
type PaintEntries = Pick<SpecialDayInput, "paint" | "zonePaint">;

/** A zone's Open, which no period id can equal: period ids are uuids. */
const ZONE_OPEN = "open";
const NOTHING_BY_KEY: ReadonlyMap<string, never> = new Map<string, never>();
const ZONE_PAINTABLE: readonly (string | null)[] = [null, ZONE_OPEN];
const departmentKey = (id: string) => `d:${id}`;
const zoneKey = (id: string) => `z:${id}`;
/** A month read that fails leaves the calendar unmarked; the server still refuses a taken date. */
const ignore = () => {};

const byDate = (a: DateFacts, b: DateFacts) => a.date.localeCompare(b.date);
const copyDays = (days: ReadonlyMap<LocalDate, Paint[]>) =>
  new Map([...days].map(([date, day]) => [date, day.map((entry) => ({ ...entry }))]));
const copyPaint = (paint: OwnerPaint): OwnerPaint =>
  new Map([...paint].map(([owner, days]) => [owner, copyDays(days)]));
const copyDraft = (draft: Draft): Draft => ({
  ...draft,
  dates: draft.dates.map((entry) => ({ ...entry })),
  paint: copyPaint(draft.paint),
});
function sameDays(
  a: ReadonlyMap<LocalDate, Paint[]> = new Map(),
  b: ReadonlyMap<LocalDate, Paint[]> = new Map(),
): boolean {
  const dates = new Set([...a.keys(), ...b.keys()]);
  return [...dates].every((date) => samePaint(a.get(date) ?? [], b.get(date) ?? []));
}
const samePaintMap = (a: OwnerPaint, b: OwnerPaint) =>
  [...new Set([...a.keys(), ...b.keys()])].every((owner) => sameDays(a.get(owner), b.get(owner)));
const sameDates = (a: readonly DateFacts[], b: readonly DateFacts[]) =>
  a.length === b.length &&
  a.every(
    (entry, index) =>
      entry.date === b[index]!.date && entry.closedAllDay === b[index]!.closedAllDay,
  );
const sameDraft = (a: Draft, b: Draft) =>
  a.name === b.name &&
  a.repeatsYearly === b.repeatsYearly &&
  sameDates(a.dates, b.dates) &&
  samePaintMap(a.paint, b.paint);

/** `stored`'s dates, with `current`'s own changes from `sent` laid over them: see `merge`. */
function rebaseDates(stored: Draft, sent: Draft, current: Draft): DateFacts[] {
  const was = new Map(sent.dates.map((entry) => [entry.date, entry]));
  const now = new Map(current.dates.map((entry) => [entry.date, entry]));
  const owners = [...new Set([...sent.paint.keys(), ...current.paint.keys()])];
  /** True too for a date `current` added. */
  const ticked = ({ date, closedAllDay }: DateFacts) =>
    was.get(date)?.closedAllDay !== closedAllDay;
  const repainted = (date: LocalDate) =>
    owners.some(
      (owner) =>
        !samePaint(
          current.paint.get(owner)?.get(date) ?? [],
          sent.paint.get(owner)?.get(date) ?? [],
        ),
    );
  const held = new Set(stored.dates.map(({ date }) => date));
  return [
    ...stored.dates
      .filter(({ date }) => now.has(date) || !was.has(date))
      .map((entry) => {
        const own = now.get(entry.date);
        return { ...(own && ticked(own) ? own : entry) };
      }),
    ...current.dates.filter(
      (entry) => !held.has(entry.date) && (ticked(entry) || repainted(entry.date)),
    ),
  ].sort(byDate);
}

function blank(dates: readonly LocalDate[], name = ""): Draft {
  return {
    name,
    repeatsYearly: false,
    dates: dates.map((date) => ({ date, closedAllDay: false })),
    paint: new Map(),
  };
}
/** The draft a stored special day opens on: its stored facts and stored paint, never the season's. */
function fromDetail(detail: SpecialDayDetail): Draft {
  const paint: OwnerPaint = new Map();
  const put = (owner: string, date: LocalDate, day: Paint[]) => {
    if (!paint.has(owner)) paint.set(owner, new Map());
    paint.get(owner)!.set(date, day);
  };
  for (const { departmentId, date, ranges } of detail.paint)
    put(
      `d:${departmentId}`,
      date,
      ranges.map(({ periodId, startsAt, endsAt }) => ({ periodId, startsAt, endsAt })),
    );
  for (const { zoneId, date, ranges } of detail.zonePaint)
    put(
      `z:${zoneId}`,
      date,
      ranges.map(({ kind, startsAt, endsAt }) => ({
        periodId: kind === "open" ? ZONE_OPEN : null,
        startsAt,
        endsAt,
      })),
    );
  return {
    name: detail.name,
    repeatsYearly: detail.repeatsYearly,
    dates: detail.dates.map(({ date, closedAllDay }) => ({ date, closedAllDay })).sort(byDate),
    paint,
  };
}
/** Prefer the displayed name before alternate holiday labels, keeping an exact saved match first. */
function offerMatch(
  days: readonly SpecialDaySummary[],
  names: readonly string[],
): SpecialDaySummary | undefined {
  const latest = (day: SpecialDaySummary) => day.latestDate ?? "";
  for (const name of names) {
    const match = days
      .filter((day) => day.name === name)
      .sort((a, b) =>
        latest(a) !== latest(b) ? (latest(a) < latest(b) ? 1 : -1) : a.id < b.id ? -1 : 1,
      )[0];
    if (match !== undefined) return match;
  }
  return undefined;
}
/** What a season days read depends on in the model: a change re-reads, a bare refresh does not.
 *  The read cuts each day's ranges against the start in force when it is made, which the
 *  model's `dayCutover` tracks. */
function seasonSignature(model: Model): string {
  return JSON.stringify([
    model.businessDayClock,
    model.dayCutover,
    model.seasons,
    model.departments.map(({ id, active, seasonWeeks, zones }) => [
      id,
      active,
      seasonWeeks,
      zones.map((zone) => [zone.id, zone.seasonWeeks]),
    ]),
  ]);
}
@customElement("special-day-painter")
export class SpecialDayPainter extends LitElement {
  static override styles = [
    baseStyles,
    emptyReadMessageStyles,
    firstReadNoticeStyles,
    periodColourStyles,
    paintRowStyles,
    painterZonePickerStyles,
    calendarTickStyles,
    specialDayDetailsStyles,
    addHoursStyles,
    phoneStyles,
    paintPopupStyles,
    specialPhoneStyles,
  ];

  constructor() {
    super();
    watchPainterZoneStrips(this);
  }

  @property({ attribute: false }) api!: OpeningHoursApi;
  /** The host's live model; while nothing is edited, a save sends its clock revision. */
  @property({ attribute: false }) model!: OpeningHoursModel;
  @property({ type: Boolean }) open = false;
  /** The stored special day to paint, or `null` for a new one; a change starts again from it. */
  @property({ attribute: false }) specialDayId: string | null = null;
  @property() occurrence = "";
  private shown: Record<string, string> = {};
  private shownDate = (date: string) => this.shown[date] ?? date;
  @property({ attribute: false }) date: LocalDate | null = null;
  /** A new special day's last date, when it opens on a run from {@link date}. */
  @property({ attribute: false }) lastDate: LocalDate | null = null;
  @property({ attribute: false }) initialDates: readonly LocalDate[] | null = null;
  /** A date added to the stored day's draft, as an unsaved change; a change starts again from it. */
  @property({ attribute: false }) addDate: LocalDate | null = null;
  /** The public holidays the host knows of on the dates in view, for the Every year note. */
  @property({ attribute: false }) holidays: readonly HolidayFact[] = [];
  @property({ type: Boolean }) readOnly = false;
  @property({ attribute: false }) otherView?: PainterAlternate;
  /** The department or zone shown; the first active department when none or an unknown one. */
  @property() departmentId = "";
  @property() zoneId = "";

  /** A period id, {@link ZONE_OPEN}, `null` for Closed, or `undefined` for the first period. */
  @state() private chosen: string | null | undefined = undefined;
  @state() private editing?: HoursEdit;
  private readonly changeHours = (
    date: string,
    _start: string,
    addition?: Paint,
    existing?: Paint,
  ) => {
    const hour = addition ?? existing;
    const department = this.department();
    if (!hour || !department || this.editing || this.saving || this.readOnly) return;
    const zone = this.zone(department);
    const owner = zone ? zoneKey(zone.id) : departmentKey(department.id);
    this.editing = new HoursEdit(
      this,
      this.scope?.id,
      this.seeded + "/" + owner,
      date,
      hour,
      this.columnCutover(date),
      () => this.closeHours(),
      !!addition,
      true,
    );
  };
  private closeHours() {
    this.editing?.dispose();
    this.editing = undefined;
  }
  private periods = new PeriodEditing(this, {
    api: () => this.api,
    model: () => this.model,
    readOnly: () => this.readOnly,
    draftParent: () => this.editing?.scopeId,
    chose: (id) => {
      if (this.editing) this.editing.choosePeriod(id);
      else this.chosen = id;
    },
  });
  /** Each date's season hours, without any special day; drawn faded under the paint. */
  @state() private seasonDays: ReadonlyMap<LocalDate, SeasonDay> = new Map();
  @state() private seasonFailed: ReturnType<typeof readFailure> | null = null;
  @state() private seasonPending = false;
  /** The dates and model signature the season days were last asked for. */
  private seasonAsked?: string;
  private seasonToken = {};
  private signatures = new WeakMap<Model, string>();
  @state() private selectedDate?: LocalDate;
  @state() private draft: Draft = blank([]);
  @state() private loading = false;
  @state() private firstRead: FirstReadView = "quiet";
  private stopFirstRead?: () => void;
  @state() private loadFailed?: {
    failure: ReturnType<typeof readFailure>;
    retry: () => Promise<void>;
  };
  private readonly feedback = new FormFeedback(this);
  @state() private refused?: Refused;
  @state() private notice = "";
  @state() private saving = false;
  @state() private adding = false;
  @state() private month = "";
  @state() private monthRead?: OpeningHoursMonth;
  @state() private detailsOpen?: boolean;
  private readonly phone = watchPainterPhone(this, true);
  @state() private deleting?: { busy: boolean; message: string };
  /** The same-named special day offered before a new day on a public holiday, until answered. */
  @state() private offered?: { id: string; name: string };
  /** Replaced by an edit and by Save: the offer is about the new day only as it opened. */
  private offerToken = {};
  /** A new day pre-filled from a public holiday can be saved as it opened. */
  private savableAtOpen = false;
  private baseline: Draft = blank([]);
  private beforeClosed: OwnerPaint = new Map();
  /** What the draft was seeded from, as {@link seedKey} names it. */
  private seeded?: string;
  /** The stored dates, each with the public holiday it was saved on, if any. */
  private stored = new Map<LocalDate, string | undefined>();
  /** The stretches where `dropDeletedPeriods` took out a deleted period's paint over a block of it
   *  that was saved, which the next {@link merge} fills from the stored day. A save waits for that
   *  fill: sent before it, the save would send a changed date without the replacement the server
   *  moved there. */
  private vacated?: { draft: OwnerPaint; baseline: OwnerPaint };
  /** A pressed Save is waiting for {@link merge} to fill {@link vacated}; re-reads still run. */
  private filling?: object;
  /** The newest re-read of the stored day, until it answers. */
  private rereading?: Promise<boolean | undefined>;
  /** The clock revision the draft was seeded with; followed only while nothing is edited. */
  private revision = 0;
  /** Replaced whenever a read's or a write's answer would land on a draft it no longer belongs to. */
  private generation = {};
  /** Replaced as {@link generation} is, except by a disconnect: a save's answer still lands then. */
  private seedToken = {};
  /** Replaced by each re-read of the stored day and by each save, so only the newest re-read that
   *  no save has overtaken lands. */
  private followToken = {};
  /** A fresh model arrived while the stored day was first being read. */
  private followAfterRead = false;
  /** Asks again for the read of the stored day still unanswered, which a disconnect drops. */
  private unanswered?: () => void;
  private stopMonth?: () => void;
  private scope?: DraftScope<Draft>;
  private coordinator?: LeaveCoordinator;

  override connectedCallback() {
    super.connectedCallback();
    const unanswered = this.unanswered;
    this.unanswered = undefined;
    unanswered?.();
    if (this.adding) this.showMonth(this.month);
    this.requestUpdate();
  }
  override disconnectedCallback() {
    this.clearFirstRead();
    this.chooser.close(false);
    this.closeHours();
    this.scope?.dispose();
    this.scope = undefined;
    this.coordinator = undefined;
    this.closeMonth();
    this.generation = {};
    if (this.deleting?.busy) this.deleting = undefined;
    this.forgetSeason();
    super.disconnectedCallback();
  }

  protected override willUpdate(changes: PropertyValues<this>) {
    if (!this.model) return;
    const key = this.seedKey();
    if (this.open && this.seeded !== key) this.reseed(key);
    else if (changes.has("model")) {
      this.dropDeletedPeriods((changes.get("model") as Model | undefined) ?? this.model);
      if (!this.saving)
        this.dropUnpaintable((changes.get("model") as Model | undefined) ?? this.model);
      if (sameDraft(this.draft, this.baseline)) this.revision = this.model.clockRevision;
      if (this.open) void this.follow();
    }
    if (this.isConnected && !this.scope) {
      const { scope, coordinator } = draftScopeFor(this, {
        id: {},
        current: () => this.draft,
        snapshot: copyDraft,
        equal: sameDraft,
        restore: (value) => {
          this.draft = copyDraft(value);
          this.beforeClosed.clear();
          this.feedback.reset();
          this.refused = undefined;
          this.notice = "";
        },
      });
      this.scope = scope;
      this.coordinator = coordinator;
      scope.commit(copyDraft(this.baseline));
    }
    if (this.open) this.readSeason();
    if (!this.draft.dates.some(({ date }) => date === this.selectedDate))
      this.selectedDate = undefined;
    const edit = this.editing;
    const department = this.department();
    const zone = department && this.zone(department);
    const copying = this.chooser.from;
    if (
      copying &&
      (!this.phone.matches ||
        !this.open ||
        this.readOnly ||
        copying !== (this.selectedDate ?? this.draft.dates[0]?.date))
    )
      this.chooser.close(false);
    if (
      edit &&
      (!this.open ||
        this.readOnly ||
        !department ||
        edit.target !==
          this.seeded + "/" + (zone ? zoneKey(zone.id) : departmentKey(department.id)) ||
        !this.draft.dates.some((d) => d.date === edit.key && !d.closedAllDay) ||
        edit.cutover !== this.columnCutover(edit.key))
    )
      this.closeHours();
    if (this.isConnected && this.open && this.loading) {
      this.stopFirstRead ??= watchFirstRead((stage) => (this.firstRead = stage));
    } else this.clearFirstRead();
  }

  private clearFirstRead() {
    this.stopFirstRead?.();
    this.stopFirstRead = undefined;
    this.firstRead = "quiet";
  }

  private seedKey(): string {
    return this.specialDayId === null
      ? this.initialDates === null
        ? `new:${this.date ?? ""}..${this.lastDate ?? ""}`
        : `new:${this.newDates().join(",")}`
      : `${this.specialDayId}+${this.occurrence}+${this.addDate ?? ""}`;
  }
  /** Reads the season of the draft's dates when they, or the model's seasons, change. */
  private readSeason() {
    const stored = this.draft.dates.map(({ date }) => date);
    const dates = stored.map(this.shownDate);
    let signature = this.signatures.get(this.model);
    if (signature === undefined) {
      signature = seasonSignature(this.model);
      this.signatures.set(this.model, signature);
    }
    const asked = `${stored.join(",")}:${dates.join(",")}|${signature}`;
    if (asked === this.seasonAsked) return;
    this.seasonAsked = asked;
    const token = (this.seasonToken = {});
    this.seasonPending = dates.length > 0;
    if (!this.seasonPending) {
      this.seasonFailed = null;
      return;
    }
    return this.api.readSeasonDays(dates).then(
      (read) => {
        if (token !== this.seasonToken) return;
        this.seasonPending = false;
        this.seasonFailed = null;
        const byDate = new Map(read.days.map((day) => [day.date, day]));
        this.seasonDays = new Map(stored.map((d, i) => [d, byDate.get(dates[i]!)!]));
      },
      (error) => {
        if (token !== this.seasonToken) return;
        this.seasonPending = false;
        this.seasonFailed = readFailure(error, t("special.season_error"), "");
        this.seasonDays = new Map();
      },
    );
  }
  private forgetSeason() {
    this.seasonAsked = undefined;
    this.seasonToken = {};
    this.seasonDays = new Map();
    this.seasonFailed = null;
    this.seasonPending = false;
  }

  private reseed(key: string) {
    this.shown = {};
    this.selectedDate = undefined;
    this.generation = {};
    this.seedToken = {};
    this.followAfterRead = false;
    this.unanswered = undefined;
    this.rereading = undefined;
    this.filling = undefined;
    this.seeded = key;
    this.saving = false;
    this.feedback.reset();
    this.refused = undefined;
    this.notice = "";
    this.deleting = undefined;
    this.adding = false;
    this.detailsOpen = undefined;
    this.offered = undefined;
    this.closeMonth();
    this.loadFailed = undefined;
    this.revision = this.model.clockRevision;
    const id = this.specialDayId;
    if (id === null) {
      this.loading = false;
      const date = this.newDates()[0];
      const name = date ? holidayDateName(this.holidays, date, "", currentLocale()) : "";
      this.adopt(undefined, this.newDates(), name);
      if (name && date)
        this.offerExisting([...new Set([name, ...holidayDateNames(this.holidays, date)])]);
      return;
    }
    void this.read(id, this.addDate && isLocalDate(this.addDate) ? [this.addDate] : []);
  }
  private newDates(): LocalDate[] {
    if (this.initialDates !== null) return [...new Set(this.initialDates)].sort();
    const date = this.date && isLocalDate(this.date) ? this.date : undefined;
    if (!date) return [];
    const last = this.lastDate && isLocalDate(this.lastDate) ? this.lastDate : undefined;
    return last ? rangeDates(date, last) : [date];
  }
  private read(id: string, addDates: readonly LocalDate[], announce = false) {
    this.loadFailed = undefined;
    this.loading = true;
    this.adopt(undefined, []);
    const generation = this.generation;
    this.unanswered = () => void this.read(id, addDates, announce);
    return this.api.specialDays.readSpecialDay(id, undefined, this.occurrence).then(
      (detail) => {
        if (generation !== this.generation) return;
        this.unanswered = undefined;
        this.loading = false;
        this.shown = detail.shownDates ?? {};
        this.selectedDate = detail.dates.find(
          (d) => this.shownDate(d.date) === this.occurrence,
        )?.date;
        this.adopt(detail, []);
        const held = new Set(this.draft.dates.map(({ date }) => date));
        const added = addDates.filter((date) => !held.has(date));
        if (added.length)
          this.change({
            ...this.draft,
            dates: [
              ...this.draft.dates,
              ...added.map((date) => ({ date, closedAllDay: false })),
            ].sort(byDate),
          });
        if (this.followAfterRead) void this.follow();
        if (!addDates.length) return;
        if (announce)
          this.dispatchEvent(
            new CustomEvent("special-day-navigate", {
              detail: { specialDayId: id },
              bubbles: true,
              composed: true,
            }),
          );
      },
      (error) => {
        if (generation !== this.generation) return;
        this.unanswered = undefined;
        this.loading = false;
        const code = codeOf(error);
        if (
          !announce &&
          (code === "special_day.not_found" || code === "authorization.not_permitted")
        ) {
          this.dispatchEvent(
            new CustomEvent("special-day-unavailable", {
              detail: t(
                code === "special_day.not_found" ? "special.not_found" : "special.view_denied",
              ),
            }),
          );
        }
        this.loadFailed = {
          failure: readFailure(error, t("special.load_error"), ""),
          retry: () => this.read(id, addDates, announce),
        };
      },
    );
  }
  /** Re-reads the stored day the painter shows, passively, for {@link merge}: true once merged,
   *  false when it reads nothing or fails, undefined when a newer re-read, a save or a new seed
   *  drops it. While a save's write is in flight it reads nothing, and the write drops a re-read
   *  already asked for: the save's answer becomes the saved state. */
  private follow(): Promise<boolean | undefined> {
    const id = this.specialDayId;
    this.followAfterRead = this.loading;
    if (id === null || this.loading || this.loadFailed || (this.saving && !this.filling))
      return Promise.resolve(false);
    const generation = this.generation;
    const token = (this.followToken = {});
    const current = () => generation === this.generation && token === this.followToken;
    this.unanswered = () => void this.follow();
    const reading: Promise<boolean | undefined> = this.api.specialDays
      .readSpecialDay(id, { passive: true })
      .then(
        (detail) => {
          if (this.rereading === reading) this.rereading = undefined;
          if (!current()) return undefined;
          this.unanswered = undefined;
          this.merge(detail);
          return true;
        },
        () => {
          if (this.rereading === reading) this.rereading = undefined;
          if (!current()) return undefined;
          this.unanswered = undefined;
          return false;
        },
      );
    this.rereading = reading;
    return reading;
  }
  /** Waits for re-reads of the stored day until {@link merge} has filled {@link vacated}: false
   *  when one fails, or is dropped with no newer one asked for. */
  private async fillVacated(): Promise<boolean> {
    const mine = (this.filling = {});
    try {
      while (this.vacated) {
        const outcome = await (this.rereading ?? this.follow());
        if (outcome === false || (outcome === undefined && !this.rereading)) return false;
      }
      return true;
    } finally {
      if (this.filling === mine) this.filling = undefined;
    }
  }
  /** Name and Every year each follow `detail`, in the draft and the saved state alike, where the
   *  draft has not changed them; a changed one keeps both. The saved dates follow `detail`, and so
   *  do the draft's, except that it keeps the dates it added and the Closed ticks it changed,
   *  leaves out the dates it removed, and keeps a date `detail` no longer holds when it changed
   *  that date's tick or paint. Each owner's saved paint follows `detail`, and its draft too on
   *  every date the draft has not changed. */
  private merge(detail: SpecialDayDetail) {
    const fresh = fromDetail(detail);
    const draft = copyDraft(this.draft);
    const baseline = copyDraft(this.baseline);
    if (this.vacated) {
      const fill = ({ paint, repeatsYearly }: Draft, holes: OwnerPaint) => {
        for (const [owner, days] of holes) {
          const ownerDays = paint.get(owner) ?? new Map<LocalDate, Paint[]>();
          const stored = fresh.paint.get(owner) ?? NOTHING_BY_KEY;
          for (const [date, blocks] of days) {
            const current = ownerDays.get(date);
            if (current === undefined) continue;
            const filled = refill(
              new Map([[date, current]]),
              new Map([[date, blocks]]),
              stored,
              this.columnCutover(date, repeatsYearly),
            );
            ownerDays.set(date, filled.get(date)!);
          }
          paint.set(owner, ownerDays);
        }
      };
      fill(draft, this.vacated.draft);
      fill(baseline, this.vacated.baseline);
      this.vacated = undefined;
    }
    if (draft.name === baseline.name) draft.name = baseline.name = fresh.name;
    if (draft.repeatsYearly === baseline.repeatsYearly)
      draft.repeatsYearly = baseline.repeatsYearly = fresh.repeatsYearly;
    draft.dates = rebaseDates(fresh, baseline, draft);
    baseline.dates = fresh.dates;
    const owners = [...draft.paint.keys(), ...baseline.paint.keys(), ...fresh.paint.keys()];
    const none = new Map<LocalDate, Paint[]>();
    for (const owner of new Set(owners)) {
      const days = fresh.paint.get(owner) ?? none;
      draft.paint.set(
        owner,
        rebaseDays(days, baseline.paint.get(owner) ?? none, draft.paint.get(owner) ?? none),
      );
      baseline.paint.set(owner, copyDays(days));
    }
    this.stored = new Map(detail.dates.map(({ date, holidayName }) => [date, holidayName]));
    this.draft = draft;
    this.baseline = baseline;
    this.scope?.commit(copyDraft(baseline));
  }
  /** A list that fails or lands late offers nothing: the pre-filled new day stands. */
  private offerExisting(names: readonly string[]) {
    const generation = this.generation;
    const token = (this.offerToken = {});
    this.api.specialDays.listSpecialDays().then((days) => {
      if (generation !== this.generation || token !== this.offerToken) return;
      const match = offerMatch(days, names);
      this.offered = match === undefined ? undefined : { id: match.id, name: match.name };
    }, ignore);
  }
  private addTo({ id }: { id: string }) {
    const dates = this.newDates();
    this.generation = {};
    this.seedToken = {};
    this.offered = undefined;
    this.specialDayId = id;
    this.seeded = this.seedKey();
    void this.read(id, dates, true);
  }
  /** `kept` is paint made since the save that answered `detail` was sent; it stays unsaved. */
  private adopt(
    detail: SpecialDayDetail | undefined,
    dates: readonly LocalDate[],
    name = "",
    kept: OwnerPaint = new Map(),
  ) {
    this.beforeClosed.clear();
    this.stored = new Map(detail?.dates.map(({ date, holidayName }) => [date, holidayName]));
    this.vacated = undefined;
    this.savableAtOpen = !detail && name !== "";
    const fresh = detail ? fromDetail(detail) : blank(dates, name);
    const draft = copyDraft(fresh);
    for (const [owner, days] of copyPaint(kept))
      draft.paint.set(owner, new Map([...(draft.paint.get(owner) ?? []), ...days]));
    this.draft = draft;
    this.baseline = fresh;
    this.scope?.commit(copyDraft(fresh));
  }
  /** The (owner, date) days painted since `sent` was taken. */
  private paintedSince(sent: OwnerPaint): OwnerPaint {
    const since: OwnerPaint = new Map();
    for (const [owner, days] of this.draft.paint)
      for (const [date, day] of days)
        if (!samePaint(day, sent.get(owner)?.get(date) ?? []))
          since.set(owner, new Map(since.get(owner)).set(date, day));
    return since;
  }
  /** A save naming a deleted period is refused, so its paint leaves the draft and the saved state.
   *  A deletion naming a replacement moves the saved blocks to it, so each stretch where a
   *  deleted-period block overlapped a saved block of that period is kept in {@link vacated}. */
  private dropDeletedPeriods(previous: Model) {
    const removed = removedPeriods(previous, this.model);
    if (!removed.size) return;
    const holes = ({ paint, repeatsYearly }: Draft, into: OwnerPaint = new Map()): OwnerPaint => {
      for (const [owner, days] of paint) {
        const saved = this.baseline.paint.get(owner) ?? NOTHING_BY_KEY;
        for (const [date, day] of days) {
          const blocks = savedBlocks(
            new Map([[date, day]]),
            removed,
            saved,
            this.columnCutover(date, repeatsYearly),
          ).get(date);
          if (blocks === undefined) continue;
          const held = new Map(into.get(owner));
          into.set(owner, held.set(date, [...(held.get(date) ?? []), ...blocks]));
        }
      }
      return into;
    };
    const draft = holes(this.draft, this.vacated?.draft);
    const baseline = holes(this.baseline, this.vacated?.baseline);
    this.vacated = draft.size || baseline.size ? { draft, baseline } : undefined;
    const strip = (paint: OwnerPaint): OwnerPaint =>
      new Map([...paint].map(([owner, days]) => [owner, withoutPeriods(days, removed)]));
    this.draft = { ...this.draft, paint: strip(this.draft.paint) };
    this.baseline = { ...this.baseline, paint: strip(this.baseline.paint) };
    this.scope?.commit(copyDraft(this.baseline));
  }
  /** An edited owner's paint goes back to its saved state when the owner is gone from `this.model`
   *  or no longer active, and the notice names it. True when it dropped any. */
  private dropUnpaintable(previous: Model): boolean {
    const paintable = new Set(
      this.model.departments
        .filter(({ active }) => active)
        .flatMap(({ id, zones }) => [departmentKey(id), ...zones.map((zone) => zoneKey(zone.id))]),
    );
    const gone: string[] = [];
    const inactive = new Set<string>();
    let paint: OwnerPaint | undefined;
    for (const [owner, days] of this.draft.paint) {
      const saved = this.baseline.paint.get(owner);
      if (paintable.has(owner) || sameDays(days, saved)) continue;
      const department = departmentOf(this.model, owner);
      if (department) inactive.add(department.name);
      else gone.push(ownerName(previous, owner));
      paint ??= copyPaint(this.draft.paint);
      if (saved) paint.set(owner, copyDays(saved));
      else paint.delete(owner);
    }
    if (!paint) return false;
    this.draft = { ...this.draft, paint };
    this.notice = droppedNotice(gone, inactive);
    this.scope?.changed();
    return true;
  }
  /** One entry per (owner, date) whose paint differs from the saved state, for owners the model
   *  still has; a removed date sends none, as the server drops its paint with it. */
  private changedPaint(): PaintEntries {
    const known = new Set(
      this.model.departments.flatMap(({ id, zones }) => [
        departmentKey(id),
        ...zones.map((zone) => zoneKey(zone.id)),
      ]),
    );
    const owners = [...new Set([...this.baseline.paint.keys(), ...this.draft.paint.keys()])]
      .filter((owner) => known.has(owner))
      .sort();
    const paint: NonNullable<SpecialDayInput["paint"]>[number][] = [];
    const zonePaint: NonNullable<SpecialDayInput["zonePaint"]>[number][] = [];
    for (const owner of owners)
      for (const { date } of this.draft.dates) {
        const day = this.draft.paint.get(owner)?.get(date) ?? [];
        if (samePaint(day, this.baseline.paint.get(owner)?.get(date) ?? [])) continue;
        const id = owner.slice(2);
        if (owner.startsWith("d:"))
          paint.push({
            departmentId: id,
            date,
            ranges: day.map(({ periodId, startsAt, endsAt }) => ({ periodId, startsAt, endsAt })),
          });
        else
          zonePaint.push({
            zoneId: id,
            date,
            ranges: day.map(({ periodId, startsAt, endsAt }) => ({
              kind: periodId === ZONE_OPEN ? "open" : "closed",
              startsAt,
              endsAt,
            })),
          });
      }
    return { ...(paint.length ? { paint } : {}), ...(zonePaint.length ? { zonePaint } : {}) };
  }
  private changeDetails(next: Draft) {
    this.detailsOpen = true;
    this.change(next);
  }

  private change(next: Draft) {
    this.offerToken = {};
    this.draft = next;
    this.refused = undefined;
    this.notice = "";
    this.scope?.changed();
  }

  private ownErrors(): { name?: string; dates?: string } {
    const errors: { name?: string; dates?: string } = {};
    if (!this.feedback.attempted) return errors;
    if (!this.draft.name.trim()) errors.name = EMPTY_REQUIRED;
    if (!this.draft.dates.length) errors.dates = EMPTY_REQUIRED;
    return errors;
  }
  private blocked(): boolean {
    return !this.draft.name.trim() || !this.draft.dates.length;
  }

  private async save() {
    if (
      this.saving ||
      this.loading ||
      this.offered ||
      saveActionState(this.scope, { savableAtOpen: this.savableAtOpen }).unchanged
    )
      return;
    this.feedback.press();
    if (this.blocked()) {
      await this.feedback.focus(this.shadowRoot!);
      return;
    }
    const seed = this.seedToken;
    const model = this.model;
    this.offerToken = {};
    this.saving = true;
    this.refused = undefined;
    this.notice = "";
    if (this.vacated && !(await this.fillVacated())) {
      if (seed !== this.seedToken) return;
      this.saving = false;
      this.refused = { message: t("menu.save_error") };
      this.dropUnpaintable(model);
      return;
    }
    if (seed !== this.seedToken) return;
    const input: SpecialDayInput = {
      name: this.draft.name.trim(),
      repeatsYearly: this.draft.repeatsYearly,
      dates: this.draft.dates.map(({ date, closedAllDay }) => ({ date, closedAllDay })),
      ...this.changedPaint(),
    };
    const sent = copyPaint(this.draft.paint);
    this.followToken = {};
    this.unanswered = undefined;
    let detail: SpecialDayDetail;
    try {
      detail = await this.api.specialDays.writeSpecialDay(this.specialDayId, input, this.revision);
    } catch (error) {
      if (seed === this.seedToken) {
        this.saving = false;
        this.refuse(error, input);
        this.dropUnpaintable(model);
        void this.follow();
      }
      return;
    } finally {
      if (seed === this.seedToken) this.saving = false;
    }
    if (seed !== this.seedToken) return;
    this.specialDayId = detail.id;
    this.seeded = this.seedKey();
    this.feedback.reset();
    this.adopt(detail, [], "", this.paintedSince(sent));
    const dropped = this.dropUnpaintable(model);
    this.dispatchEvent(
      new CustomEvent<{ detail: SpecialDayDetail; clean: boolean }>("special-day-saved", {
        detail: { detail, clean: !dropped && !this.scope?.isDirty() },
        bubbles: true,
        composed: true,
      }),
    );
    this.api.rereadWithSpecialDays();
  }
  private refuse(error: unknown, input: SpecialDayInput) {
    const code = codeOf(error);
    const params =
      (
        error as {
          params?: {
            field?: unknown;
            reason?: unknown;
            date?: unknown;
            name?: unknown;
            departmentId?: unknown;
            zoneId?: unknown;
          };
        }
      ).params ?? {};
    const column = (date: LocalDate | undefined) =>
      date !== undefined && this.draft.dates.some((entry) => entry.date === date)
        ? date
        : undefined;
    const conflict = clockChangeConflictText(refusalOf(error));
    if (code === "hours.clock_changed") {
      this.refused = { message: t(code) };
    } else if (conflict) {
      this.refused = { message: conflict };
    } else if (code === "special_day.date_taken" && isLocalDate(params.date)) {
      this.refused = {
        message: format("special.date_taken", {
          name: String(params.name ?? ""),
          date: formatAbsoluteDate(params.date, currentLocale()),
        }),
        field: "dates",
        column: column(params.date),
      };
    } else if (code === "department.not_found") {
      this.refused = { message: t("menu.department_gone") };
    } else if (code === "service_zone.not_found") {
      this.refused = { message: t("special.zone_gone") };
    } else if (code === "special_day.invalid" && this.refusePaint(params, input)) {
      return;
    } else if (code === "special_day.invalid" && params.field === "name") {
      this.refused = {
        message: "",
        field: "name",
        mark: t("special.field_refused"),
      };
    } else if (code === "special_day.invalid" && typeof params.field === "string") {
      const index = /^dates\.(\d+)(?=\.|$)/.exec(params.field)?.[1];
      const date = index === undefined ? undefined : input.dates[Number(index)]?.date;
      const marked = column(date);
      this.refused =
        date !== undefined && params.reason === "overlap"
          ? {
              message: format("special.date_meets", {
                date: formatAbsoluteDate(date, currentLocale()),
              }),
              field: "dates",
              column: marked,
            }
          : marked !== undefined
            ? {
                message: "",
                field: "dates",
                column: marked,
                mark: t("special.field_refused"),
              }
            : { message: t("menu.save_error") };
    } else {
      this.refused = { message: t("menu.save_error") };
    }
  }

  /** A refusal naming a paint entry, by its place in the request or, for a kept entry, by its
   *  owner and date: shows that owner, marking the date's column. False when it names none. */
  private refusePaint(
    params: {
      field?: unknown;
      reason?: unknown;
      date?: unknown;
      departmentId?: unknown;
      zoneId?: unknown;
    },
    input: SpecialDayInput,
  ): boolean {
    const match = /^(paint|zonePaint)(?:\.(\d+))?(?=\.|$)/.exec(
      typeof params.field === "string" ? params.field : "",
    );
    if (!match) return false;
    const zoned = match[1] === "zonePaint";
    const named = (value: unknown) => (typeof value === "string" ? value : undefined);
    let id: string | undefined;
    let date: LocalDate | undefined;
    let startsAt: string | undefined;
    if (match[2] === undefined) {
      id = named(zoned ? params.zoneId : params.departmentId);
      date = isLocalDate(params.date) ? params.date : undefined;
    } else {
      const index = Number(match[2]);
      const entry = zoned ? input.zonePaint?.[index] : input.paint?.[index];
      id = entry && ("zoneId" in entry ? entry.zoneId : entry.departmentId);
      date = entry?.date;
      const row = /^\.ranges\.(\d+)(?=\.|$)/.exec(match.input.slice(match[0].length));
      if (row) startsAt = entry?.ranges[Number(row[1])]?.startsAt;
    }
    if (id === undefined) return false;
    const owner = zoned ? zoneKey(id) : departmentKey(id);
    const reason =
      params.reason === "clock_skips"
        ? refusalReason("special_day.invalid", params.reason)
        : t("opening.check_day");
    const name = ownerName(this.model, owner);
    const column = date !== undefined && this.draft.dates.some((entry) => entry.date === date);
    this.refused = {
      message:
        date === undefined
          ? format("painter.refused_in", { name, message: reason })
          : format("painter.refused_on", {
              name,
              day: formatAbsoluteDate(date, currentLocale()),
              message: reason,
            }),
      owner,
      column: column ? date : undefined,
      startsAt,
      mark: reason,
    };
    if (column) this.selectedDate = date;
    this.pick(zoned ? `zone:${id}` : id);
    return true;
  }

  private async confirmDelete() {
    const id = this.specialDayId;
    if (id === null || !this.deleting || this.deleting.busy) return;
    const generation = this.generation;
    this.deleting = { busy: true, message: "" };
    try {
      await this.api.specialDays.deleteSpecialDay(id, this.revision);
    } catch (error) {
      if (generation !== this.generation) return;
      const code = codeOf(error);
      this.deleting = {
        busy: false,
        message:
          code === "hours.clock_changed"
            ? t(code)
            : (clockChangeConflictText(refusalOf(error)) ?? t("hours.save_error")),
      };
      return;
    }
    if (generation !== this.generation) return;
    this.deleting = undefined;
    this.scope?.commit(copyDraft(this.draft));
    this.dispatchEvent(
      new CustomEvent("special-day-deleted", { detail: { id }, bubbles: true, composed: true }),
    );
    this.api.rereadWithSpecialDays();
    this.open = false;
  }

  private showMonth(month: string) {
    this.closeMonth();
    this.month = month;
    this.monthRead = undefined;
    this.stopMonth = this.api.watchMonth(
      month,
      (read) => {
        this.monthRead = read;
      },
      ignore,
      ignore,
    );
  }
  private closeMonth() {
    this.stopMonth?.();
    this.stopMonth = undefined;
  }
  private async toggleAdding() {
    if (this.adding) {
      this.adding = false;
      this.closeMonth();
      return;
    }
    this.adding = true;
    const first = this.draft.dates[0]?.date ?? this.model.currentBusinessDay ?? browserToday();
    this.showMonth(first.slice(0, 7));
    if (this.phone.matches) {
      await this.updateComplete;
      await this.shadowRoot!.querySelector("wt-disclosure")?.whenSettled();
      this.shadowRoot!.querySelector("add-dates-calendar")?.scrollIntoView({ block: "nearest" });
    }
  }
  private addDates(event: CustomEvent<AddDates>) {
    event.stopPropagation();
    const held = new Set(this.draft.dates.map(({ date }) => date));
    const fresh = [...new Set(event.detail.dates)].filter((date) => !held.has(date));
    if (!fresh.length) return;
    this.changeDetails({
      ...this.draft,
      dates: [...this.draft.dates, ...fresh.map((date) => ({ date, closedAllDay: false }))].sort(
        byDate,
      ),
    });
  }
  private removeChosen(event: CustomEvent<RemoveDates>) {
    event.stopPropagation();
    for (const date of event.detail.dates) this.removeDates(date, date);
  }
  /** Removes the dates from `first` to `last`, with their paint. */
  private removeDates(first: LocalDate, last: LocalDate) {
    const gone = (date: LocalDate) => date >= first && date <= last;
    const paint = copyPaint(this.draft.paint);
    for (const days of paint.values())
      for (const date of days.keys()) if (gone(date)) days.delete(date);
    this.changeDetails({
      ...this.draft,
      dates: this.draft.dates.filter((entry) => !gone(entry.date)),
      paint,
    });
  }
  private setClosed(date: LocalDate, closedAllDay: boolean) {
    this.change({
      ...this.draft,
      dates: this.draft.dates.map((entry) =>
        entry.date === date ? { ...entry, closedAllDay } : entry,
      ),
    });
  }

  private dateCutover(date: LocalDate): string {
    return (
      this.seasonDays.get(date)?.dayCutover ??
      cutoverForBusinessDay(this.model.businessDayClock, date)
    );
  }
  private columnCutover(date: LocalDate, yearly = this.draft.repeatsYearly): string {
    return yearly ? this.model.dayCutover : this.dateCutover(date);
  }

  private setRepeatsYearly(value: boolean): void {
    const painted = [...this.draft.paint];
    for (const { date } of this.draft.dates) {
      const cutover = this.columnCutover(date, value);
      const incompatible = painted.find(([, days]) =>
        paintCrossesStart(days.get(date) ?? [], cutover),
      );
      if (!incompatible) continue;
      const name = ownerName(this.model, incompatible[0]);
      const message = format("special.repeat_crosses_start", { date: columnLabel(date) });
      this.refused = {
        field: "repeatsYearly",
        message: name ? format("painter.refused_in", { name, message }) : message,
      };
      return;
    }
    this.changeDetails({ ...this.draft, repeatsYearly: value });
  }

  private departmentClosed(owner: string, date: LocalDate): boolean {
    const day = this.draft.paint.get(owner)?.get(date) ?? [];
    const cutover = this.columnCutover(date);
    return (
      day.length === 1 &&
      day[0]!.periodId === null &&
      day[0]!.startsAt === cutover &&
      day[0]!.endsAt === cutover
    );
  }
  private setDepartmentClosed(owner: string, date: LocalDate, closed: boolean) {
    const paint = new Map(this.draft.paint);
    const days = new Map(paint.get(owner));
    const prior = new Map(this.beforeClosed.get(owner));
    if (closed) {
      prior.set(date, days.get(date) ?? []);
      const cutover = this.columnCutover(date);
      days.set(date, [{ periodId: null, startsAt: cutover, endsAt: cutover }]);
    } else {
      days.set(date, prior.get(date) ?? []);
      prior.delete(date);
    }
    this.beforeClosed.set(owner, prior);
    paint.set(owner, days);
    this.change({ ...this.draft, paint });
  }

  private department(): Department | undefined {
    const active = this.model.departments.filter(({ active }) => active);
    return active.find(({ id }) => id === this.departmentId) ?? active[0];
  }
  private zone(department: Department) {
    return department.zones.find(({ id }) => id === this.zoneId);
  }
  private effectiveChosen(department: Department, zoned: boolean): string | null {
    if (zoned) return this.chosen === ZONE_OPEN ? ZONE_OPEN : null;
    if (this.chosen === null) return null;
    if (this.chosen !== undefined && this.periods.paints(department, this.chosen))
      return this.chosen;
    return department.periods[0]?.id ?? null;
  }
  private pick(value: string) {
    const active = this.model.departments.filter(({ active }) => active);
    const zoneId = value.startsWith("zone:") ? value.slice(5) : "";
    const owner = zoneId
      ? active.find(({ zones }) => zones.some(({ id }) => id === zoneId))
      : active.find(({ id }) => id === value);
    if (!owner) return;
    if (owner.id !== this.department()?.id) this.chosen = undefined;
    this.departmentId = owner.id;
    this.zoneId = zoneId;
  }
  private paint(owner: string, event: CustomEvent<PaintChange>) {
    event.stopPropagation();
    this.setHours(owner, event.detail.key, event.detail.day);
  }
  private setHours(owner: string, date: string, day: Paint[]) {
    const paint = new Map(this.draft.paint);
    paint.set(owner, new Map(paint.get(owner)).set(date, day));
    this.change({ ...this.draft, paint });
  }

  private readonly copyRefusal = (paint: readonly Paint[], destination: PaintColumn) => {
    return copyDayRefusal(paint, destination, this.model.dayCutover);
  };

  private copyOwner = "";
  private readonly chooser = dateChooser(this, {
    columns: () => this.columns(),
    days: () => this.draft.paint.get(this.copyOwner) ?? NOTHING_BY_KEY,
    refusal: this.copyRefusal,
    apply: (date, day) => this.setHours(this.copyOwner, date, day),
  });

  private yearlyCutover(): string | undefined {
    return this.draft.repeatsYearly ? this.model.dayCutover : undefined;
  }

  /** For a department, its season hours; for a zone, its department's day with the draft's paint
   *  laid over the season, and the zone's season closures over that as Closed. */
  private underlay(department: Department, zoneId: string | undefined) {
    const yearlyCutover = this.yearlyCutover();
    const painted = this.draft.paint.get(departmentKey(department.id));
    const memo = this.underlayMemo;
    if (
      memo?.days === this.seasonDays &&
      memo.painted === painted &&
      memo.owner === `${department.id}/${zoneId ?? ""}` &&
      memo.yearlyCutover === yearlyCutover
    )
      return memo.underlay;
    const underlay = new Map<string, Paint[]>();
    for (const [date, day] of this.seasonDays) {
      const season = day.departments.find(({ departmentId }) => departmentId === department.id);
      if (!season) continue;
      if (zoneId === undefined) {
        underlay.set(
          date,
          season.ranges.map((range) => ({ ...range })),
        );
        continue;
      }
      const cutover = yearlyCutover ?? day.dayCutover;
      const closures: Paint[] = layerZonePaint(
        season.zones.find((zone) => zone.zoneId === zoneId)?.closed ?? [],
        [],
        cutover,
      ).map(({ startsAt, endsAt }) => ({ periodId: null, startsAt, endsAt }));
      const open = layerPaint(
        layerPaint(season.ranges, painted?.get(date) ?? [], cutover),
        closures,
        cutover,
      );
      underlay.set(date, [...open, ...closures].sort(byStart(cutover)));
    }
    this.underlayMemo = {
      days: this.seasonDays,
      painted,
      owner: `${department.id}/${zoneId ?? ""}`,
      yearlyCutover,
      underlay,
    };
    return underlay;
  }
  private joinedDaysMemo?: {
    source: ReadonlyMap<string, Paint[]>;
    columns: readonly PaintColumn[];
    days: ReadonlyMap<string, Paint[]>;
  };
  private joinedDays(owner: string) {
    const source = this.draft.paint.get(owner) ?? NOTHING_BY_KEY;
    const columns = this.columns();
    if (this.joinedDaysMemo?.source === source && this.joinedDaysMemo.columns === columns)
      return this.joinedDaysMemo.days;
    const days = new Map(
      Array.from(source, ([key, hours]) => [key, joinedHours(hours, this.columnCutover(key))]),
    );
    this.joinedDaysMemo = { source, columns, days };
    return days;
  }
  private underlayMemo?: {
    days: ReadonlyMap<LocalDate, SeasonDay>;
    painted: ReadonlyMap<LocalDate, Paint[]> | undefined;
    owner: string;
    yearlyCutover: string | undefined;
    underlay: ReadonlyMap<string, Paint[]>;
  };
  private closedWithin(department: Department) {
    const yearlyCutover = this.yearlyCutover();
    const painted = this.draft.paint.get(departmentKey(department.id));
    const shut = this.closedDates();
    const memo = this.withinMemo;
    if (
      memo?.days === this.seasonDays &&
      memo.painted === painted &&
      memo.shut === shut &&
      memo.departmentId === department.id &&
      memo.yearlyCutover === yearlyCutover
    )
      return memo.within;
    const within = new Map<LocalDate, ServiceRange[]>();
    for (const [date, day] of this.seasonDays) {
      if (shut.has(date)) continue;
      const season = day.departments.find(({ departmentId }) => departmentId === department.id);
      if (!season) continue;
      within.set(
        date,
        layerPaint(season.ranges, painted?.get(date) ?? [], yearlyCutover ?? day.dayCutover),
      );
    }
    this.withinMemo = {
      days: this.seasonDays,
      painted,
      shut,
      departmentId: department.id,
      yearlyCutover,
      within,
    };
    return within;
  }
  private behind?: {
    within: ReadonlyMap<string, readonly Paint[]>;
    label: string;
    map: ReadonlyMap<string, string>;
  };
  private closedBehind(
    department: Department,
    within: ReadonlyMap<string, readonly Paint[]>,
  ): ReadonlyMap<string, string> {
    const label = format("painter.department_closed", { department: department.name });
    if (this.behind?.within !== within || this.behind.label !== label)
      this.behind = {
        within,
        label,
        map: new Map([...within].filter(([, open]) => !open.length).map(([date]) => [date, label])),
      };
    return this.behind.map;
  }
  private withinMemo?: {
    days: ReadonlyMap<LocalDate, SeasonDay>;
    painted: ReadonlyMap<LocalDate, Paint[]> | undefined;
    shut: ReadonlySet<LocalDate>;
    departmentId: string;
    yearlyCutover: string | undefined;
    within: ReadonlyMap<LocalDate, ServiceRange[]>;
  };

  private pickerFor() {
    const department = this.department();
    if (!department) return nothing;
    const ready =
      !this.loading && !this.seasonPending && !this.seasonFailed && this.draft.dates.length > 0;
    const area = {
      departments: this.model.departments,
      department,
      zoneId: this.zone(department)?.id,
      disabled: this.saving,
      pick: (value: string) => this.pick(value),
    };
    const days = (owner: Department, id?: string) =>
      [...this.closedWithin(owner)].map(([date, ranges]) => this.areaDay(owner, id, date, ranges));
    if (this.phone.matches)
      return phoneArea({ ...area, days: (owner, id) => (ready ? days(owner, id) : []) });
    return painterZonePicker({
      ...area,
      zoneDays: (id) => (ready ? days(department, id) : undefined),
    });
  }
  private areaDay(
    department: Department,
    id: string | undefined,
    date: LocalDate,
    ranges: readonly ServiceRange[],
  ) {
    const paint = id ? this.draft.paint.get(zoneKey(id)) : undefined;
    const dayCutover = this.columnCutover(date);
    const season = this.seasonDays
      .get(date)
      ?.departments.find(({ departmentId }) => departmentId === department.id);
    const override = (paint?.get(date) ?? []).map(({ periodId, startsAt, endsAt }) => ({
      kind: periodId === ZONE_OPEN ? ("open" as const) : ("closed" as const),
      startsAt,
      endsAt,
    }));
    return {
      dayCutover,
      ranges,
      closures: !id
        ? []
        : layerZonePaint(
            season?.zones.find(({ zoneId }) => zoneId === id)?.closed ?? [],
            override,
            dayCutover,
          ),
    };
  }
  private phoneEditor(locked: boolean, panel: TemplateResult) {
    const chosen =
      this.draft.dates.find((d) => d.date === this.selectedDate) ?? this.draft.dates[0];
    const picker = this.otherView
      ? painterViewSwitch(this.otherView, "hours", this.saving)
      : nothing;
    if (!chosen) return html`<div class="day-choices">${picker}${panel}</div>`;
    const department = this.department();
    const zone = department && this.zone(department);
    const within = department && this.closedWithin(department);
    const shut = this.closedDates();
    return html`<div class="day-choices">
        ${picker}${panel}${phoneDates({
          dates: this.draft.dates,
          shownDate: this.shownDate,
          chosen,
          locked,
          invalid: this.refused?.column,
          shut,
          department,
          zone: !!zone,
          day: (date) =>
            department && !this.seasonPending && !this.seasonFailed && !shut.has(date)
              ? this.areaDay(department, zone?.id, date, within?.get(date) ?? [])
              : undefined,
          select: (date) => {
            this.selectedDate = date;
          },
          close: (checked) => this.setClosed(chosen.date, checked),
        })}${chosen.closedAllDay ? nothing : this.pickerFor()}
      </div>
      ${chosen.closedAllDay ? nothing : html`<div class="dates">${this.paintArea(locked, chosen.date)}</div>`}`;
  }
  private paintArea(locked: boolean, phoneDate?: LocalDate) {
    const department = this.department();
    const shut = this.closedDates();
    const notices = html`${
      this.seasonFailed
        ? html`<div data-test="season-error">
            ${firstReadNotice(
              this.seasonFailed.unreachable ? "unreachable" : { failed: this.seasonFailed.message },
              readStateCopy(currentLocale()),
              () => {
                this.seasonAsked = undefined;
                return this.readSeason();
              },
              true,
              this.seasonPending,
            )}
          </div>`
        : nothing
    }`;
    const zone = department && this.zone(department);
    const owner = department ? (zone ? zoneKey(zone.id) : departmentKey(department.id)) : undefined;
    const tick = (date: LocalDate, closed = false) =>
      department && !zone
        ? departmentTick(
            date,
            department.name,
            closed || this.departmentClosed(owner!, date),
            locked || closed,
            !!phoneDate,
            (checked) => this.setDepartmentClosed(owner!, date, checked),
          )
        : nothing;
    const help = html`<wt-help-tooltip
      mode="help-mode"
      aria-label=${t("painter.help")}
      guide-href=${guideHref("opening-hours")}
      guide-label=${t("painter.guide")}
      >${t(zone ? "special.zone_explain" : phoneDate ? "special.phone_explain" : "special.explain")}</wt-help-tooltip
    >`;
    if (phoneDate && department) {
      if (this.seasonPending || this.seasonFailed) return notices;
      const changes = this.joinedDays(owner!).get(phoneDate) ?? [];
      const periods = zone ? this.zonePeriods(department) : this.periods.pots(department);
      return phoneHours({
        date: this.shownDate(phoneDate),
        closed:
          shut.has(phoneDate) || (!!zone && !this.closedWithin(department).get(phoneDate)?.length),
        invalidStart:
          this.refused?.owner === owner && this.refused?.column === phoneDate
            ? this.refused.startsAt
            : undefined,
        department,
        zone: !!zone,
        periods,
        changes,
        help,
        tick: tick(phoneDate),
        day: this.areaDay(
          department,
          zone?.id,
          phoneDate,
          this.closedWithin(department).get(phoneDate) ?? [],
        ),
        season: this.underlay(department, zone?.id).get(phoneDate) ?? [],
        chosen: this.effectiveChosen(department, !!zone),
        edit: locked
          ? undefined
          : (hour, adding) =>
              this.changeHours(phoneDate, hour.startsAt, adding ? hour : undefined, hour),
        clear: () => this.setHours(owner!, phoneDate, []),
        copy:
          this.draft.dates.length > 1
            ? () => {
                this.copyOwner = owner!;
                void this.chooser.open(phoneDate);
              }
            : undefined,
        chooser: this.chooser,
      });
    }
    const ticks = phoneDate
      ? nothing
      : this.draft.dates.map(
          ({ date, closedAllDay }) =>
            html`<div slot=${`column-head-${date}`} class="closure-ticks">
              ${tick(date, closedAllDay)}
            </div>`,
        );
    const columnErrors = (shown: string | undefined) =>
      this.refused?.column && (this.refused.owner === undefined || this.refused.owner === shown)
        ? new Map([[this.refused.column, this.refused.mark ?? this.refused.message]])
        : NOTHING_BY_KEY;
    const columns = this.columns();
    const empty = !this.draft.dates.length;
    const noDates =
      this.loading || this.loadFailed
        ? nothing
        : html`<wt-card data-test="no-dates">${emptyReadMessage(t("special.no_dates"))}</wt-card>`;
    if (!department)
      return html`${notices}${
        empty
          ? noDates
          : html`<paint-grid
              .target=${this.seeded ?? ""}
              .columns=${columns}
              .closedErases=${false}
              .closedAllDay=${shut}
              .cutover=${this.model.dayCutover}
              .readOnly=${true}
              .columnErrors=${columnErrors(undefined)}
              >${ticks}</paint-grid
            >`
      }`;
    const chosen = this.effectiveChosen(department, zone !== undefined);
    const periods = zone ? this.zonePeriods(department) : department.periods;
    const stopped = this.loading || !!this.loadFailed || this.offered !== undefined;
    const within = zone ? this.closedWithin(department) : undefined;
    return html`${notices}${phoneDate ? tick(phoneDate) : nothing}${
      this.readOnly
        ? nothing
        : paintRow({
            help,
            pots: [
              ...(zone ? [periods.at(-1)!] : this.periods.pots(department)),
              { id: null, name: t("hours.closed") },
            ],
            chosen,
            choose: (id) => {
              this.chosen = id;
            },
            newPeriod: zone ? undefined : () => this.periods.open(department),
            disabled: stopped,
          })
    }${
      empty
        ? noDates
        : html`<paint-grid
            .target=${`${this.seeded ?? ""}/${owner}`}
            .columns=${columns}
            .days=${this.joinedDays(owner!)}
            .underlay=${this.underlay(department, zone?.id)}
            .closedBehind=${within ? this.closedBehind(department, within) : NOTHING_BY_KEY}
            .periods=${periods}
            .chosen=${chosen}
            .closedErases=${false}
            .closedAllDay=${shut}
            .paintable=${zone ? ZONE_PAINTABLE : undefined}
            .cutover=${this.model.dayCutover}
            .changeHours=${this.changeHours}
            followSeason
            .copyRefusal=${this.copyRefusal}
            .readOnly=${this.readOnly || stopped}
            .columnErrors=${columnErrors(owner)}
            @paint-change=${(event: CustomEvent<PaintChange>) => this.paint(owner!, event)}
            >${ticks}</paint-grid
          >`
    }`;
  }

  /** A zone's grid periods, kept while its department's periods and the label stay. */
  private zonePeriodsMemo?: {
    periods: Department["periods"];
    label: string;
    list: readonly PaintPeriod[];
  };
  private zonePeriods(department: Department): readonly PaintPeriod[] {
    const label = t("special.open");
    const memo = this.zonePeriodsMemo;
    if (memo?.periods === department.periods && memo.label === label) return memo.list;
    const list = [...department.periods, { id: ZONE_OPEN, name: label, colour: "green" as const }];
    this.zonePeriodsMemo = { periods: department.periods, label, list };
    return list;
  }

  /** The dates ticked Closed, kept while they stay so the grid sees the same set. */
  private shutDates?: { key: string; dates: ReadonlySet<LocalDate> };
  private closedDates(): ReadonlySet<LocalDate> {
    const department = this.department();
    const owner = department && !this.zone(department) ? departmentKey(department.id) : undefined;
    const dates = this.draft.dates
      .filter(
        ({ date, closedAllDay }) =>
          closedAllDay || (owner !== undefined && this.departmentClosed(owner, date)),
      )
      .map(({ date }) => date);
    const key = dates.join(",");
    if (this.shutDates?.key !== key) this.shutDates = { key, dates: new Set(dates) };
    return this.shutDates.dates;
  }

  private dateColumns?: { key: string; columns: readonly PaintColumn[] };
  private columns(): readonly PaintColumn[] {
    const dates = this.draft.dates.map(({ date }) => [date, this.columnCutover(date)] as const);
    const key = `${currentLocale()} ${dates.join(",")} ${this.occurrence}`;
    if (this.dateColumns?.key !== key)
      this.dateColumns = {
        key,
        columns: dates.map(([date, cutover]) => ({
          key: date,
          label: columnLabel(this.shownDate(date)),
          cutover,
        })),
      };
    return this.dateColumns.columns;
  }

  private hoursDialog() {
    const edit = this.editing;
    const department = this.department();
    if (!edit || !department) return nothing;
    const zone = this.zone(department);
    const owner = zone ? zoneKey(zone.id) : departmentKey(department.id);
    return edit.render(
      columnLabel(this.shownDate(edit.key)),
      this.joinedDays(owner).get(edit.key) ?? [],
      zone ? [this.zonePeriods(department).at(-1)!] : this.periods.pots(department),
      !!zone,
      () => this.periods.open(department),
      (next) => this.setHours(owner, edit.key, next),
      this.underlay(department, zone?.id).get(edit.key),
      zone ? this.zonePeriods(department) : undefined,
    );
  }

  private panel(locked: boolean) {
    const errors = this.ownErrors();
    const holidayDates = new Set(this.holidays.map(({ date }) => date));
    const onHoliday = this.draft.dates.some(({ date }) =>
      this.stored.has(date) ? this.stored.get(date) !== undefined : holidayDates.has(date),
    );
    const leap =
      this.draft.repeatsYearly && this.draft.dates.some(({ date }) => date.endsWith("-02-29"));
    const dates = this.draft.dates.map(({ date }) => date);
    const nameError =
      errors.name ?? (this.refused?.field === "name" ? (this.refused.mark ?? "") : "");
    const repeatRefusal =
      this.refused?.field === "repeatsYearly" ? this.refused.message : undefined;
    const needsAttention = Boolean(
      nameError || errors.dates || repeatRefusal || this.refused?.field === "dates",
    );
    const name = this.draft.name.trim();
    const missingName = !name && !nameError && dates.length > 0;
    const dateSummary = [
      formatDateRuns(dates.map(this.shownDate)),
      this.draft.repeatsYearly ? t("special.repeats_summary") : "",
    ]
      .filter(Boolean)
      .join(" · ");
    const title = name || (missingName ? t("special.add_name") : "");
    const summary = [title, dateSummary].filter(Boolean).join(" · ");
    const fields = specialDayDetails({
      name: this.draft.name,
      repeatsYearly: this.draft.repeatsYearly,
      dates,
      locked,
      nameError,
      datesInvalid: Boolean(errors.dates),
      repeatRefusal,
      onHoliday,
      leap,
      adding: this.adding,
      calendar: this.adding && !locked ? this.dateCalendar(dates) : nothing,
      setName: (name) => this.changeDetails({ ...this.draft, name }),
      removeDates: (first, last) => this.removeDates(first, last),
      toggleAdding: () => void this.toggleAdding(),
      setRepeatsYearly: (value) => this.setRepeatsYearly(value),
    });
    if (this.phone.matches && this.specialDayId === null)
      return html`<section class="panel" data-test="panel">${fields}</section>`;
    return html`<section class="panel" data-test="panel">
      ${
        this.loading
          ? html`<div
              data-test="loading"
              class=${this.firstRead === "quiet" ? "" : "first-content-read"}
            >
              ${this.firstRead === "quiet" ? nothing : listReadShapes()}
              ${firstReadNotice(this.firstRead, readStateCopy(currentLocale()))}
            </div>`
          : nothing
      }
      <wt-disclosure
        .heading=${summary || t("special.edit")}
        ?data-missing-name=${missingName}
        .open=${!this.phone.matches || needsAttention || (!this.loading && (this.detailsOpen ?? (this.specialDayId === null || !dates.length)))}
        ?has-error=${needsAttention}
        @wt-toggle=${(event: CustomEvent<{ open: boolean }>) => {
          this.detailsOpen = event.detail.open;
        }}
      >
        ${this.phone.matches ? html`<span slot="heading">${title}<small>${dateSummary}</small></span>` : nothing}
        ${fields}
      </wt-disclosure>
    </section>`;
  }
  private dateCalendar(dates: readonly LocalDate[]) {
    const read = this.monthRead;
    const seasons = seasonTints(read?.seasons ?? []);
    const holidays = new Map<LocalDate, string>();
    const tints = new Map<LocalDate, CalendarColour>();
    const taken = new Map<LocalDate, string>();
    for (const day of read?.days ?? []) {
      if (!day.inMonth) continue;
      const tint = day.seasonId && seasons.get(day.seasonId);
      if (tint) tints.set(day.date, tint);
      const holiday = holidayDateName(day.holidays, day.date, "", currentLocale());
      if (holiday) holidays.set(day.date, holiday);
      if (day.specialDay && day.specialDay.id !== this.specialDayId)
        taken.set(day.date, day.specialDay.name);
    }
    return html`<add-dates-calendar
      .month=${this.month}
      .selected=${dates}
      .taken=${taken}
      .today=${read?.today ?? this.model.currentBusinessDay ?? undefined}
      .holidays=${holidays}
      .tints=${tints}
      @add-dates=${this.addDates}
      @remove-dates=${this.removeChosen}
      @month-change=${(event: CustomEvent<{ month: string }>) => {
        event.stopPropagation();
        this.showMonth(event.detail.month);
      }}
    ></add-dates-calendar>`;
  }
  private offer(offered: { id: string; name: string }) {
    const name = offered.name;
    return html`<section class="panel" data-test="offer">
      <p>${format("special.offer", { name })}</p>
      <wt-button data-test="add-to" @click=${() => this.addTo(offered)}
        >${format("special.add_to", { name })}</wt-button
      >
      <wt-button
        data-test="new-instead"
        variant="secondary"
        @click=${() => {
          this.offered = undefined;
        }}
        >${t("special.new")}</wt-button
      >
    </section>`;
  }
  private deleteDialog() {
    const deleting = this.deleting;
    if (!deleting) return nothing;
    const name = this.baseline.name;
    return html`<wt-delete-dialog
      open
      data-test="delete-special-day"
      .impact=${{ target: { id: this.specialDayId ?? "", name }, ends: [], removes: [], refusals: [] }}
      .copy=${{
        heading: format("special.delete", { name }),
        summary: () => ({
          sentence: this.baseline.repeatsYearly ? t("special.delete_repeat") : "",
          ends: [],
          irreversible: t("venue.delete_irreversible"),
        }),
        ends: "",
        refusals: "",
        cancel: t("hours.cancel"),
        confirm: t("hours.delete"),
        retry: "",
        loading: "",
        refusal: () => "",
      }}
      .dismissible=${!deleting.busy}
      .submitting=${deleting.busy}
      .actionError=${deleting.message}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        this.deleting = undefined;
      }}
      @wt-delete-confirm=${(event: Event) => {
        event.stopPropagation();
        void this.confirmDelete();
      }}
    ></wt-delete-dialog>`;
  }

  override render() {
    if (!this.model) return nothing;
    const editable = !this.readOnly && !this.loading && !this.loadFailed;
    const locked = !editable || this.saving;
    const stored = this.specialDayId !== null && !this.loading && !this.loadFailed;
    const phoneDatePicker = this.phone.matches && this.adding;
    const refusal = this.refused?.field === "repeatsYearly" ? undefined : this.refused;
    const notice = bottomMessage(this.notice, this.vacated ? t("special.replacement_pending") : "");
    return html`<painter-frame
        phoneFooter
        .phoneList=${this.phone.matches}
        .open=${this.open}
        .band=${"special"}
        .heading=${specialDayHeading(this.phone.matches, this.specialDayId === null, this.draft)}
        .scope=${this.scope}
        .coordinator=${this.coordinator}
        .dirty=${
          !this.offered &&
          !saveActionState(this.scope, { savableAtOpen: this.savableAtOpen }).unchanged
        }
        .invalid=${this.feedback.attempted && this.blocked()}
        .busy=${this.saving}
        .refusal=${refusal?.message ?? ""}
        .notice=${refusal || this.loadFailed ? "" : notice}
        .readOnly=${this.readOnly}
        @painter-save=${() => void this.save()}
        @painter-close=${() => {
          this.open = false;
          this.seeded = undefined;
          this.generation = {};
          this.seedToken = {};
          this.unanswered = undefined;
          this.filling = undefined;
          this.saving = false;
          this.adding = false;
          this.deleting = undefined;
          this.offered = undefined;
          this.notice = "";
          this.closeMonth();
          this.forgetSeason();
        }}
      >
        ${
          stored && !this.readOnly
            ? html`<wt-button
                slot="actions"
                data-test="delete"
                variant="danger"
                ?disabled=${this.saving}
                @click=${() => {
                  this.deleting = { busy: false, message: "" };
                }}
                >${t("special.delete_day")}</wt-button
              >`
            : nothing
        }
        ${
          !refusal && this.loadFailed
            ? html`<div slot="hint">
                ${firstReadNotice(
                  this.loadFailed.failure.unreachable
                    ? "unreachable"
                    : { failed: this.loadFailed.failure.message },
                  readStateCopy(currentLocale()),
                  this.loadFailed.retry,
                  true,
                )}
              </div>`
            : nothing
        }
        ${!this.phone.matches && this.otherView ? painterViewSwitch(this.otherView, "hours", this.saving) : nothing}
        <div
          class=${this.phone.matches ? "body phone-week" : "body"}
          ?data-date-picker=${phoneDatePicker}
        >
          ${
            this.phone.matches
              ? this.phoneEditor(
                  locked || this.offered !== undefined,
                  this.offered ? this.offer(this.offered) : this.panel(locked),
                )
              : html`${venueClosures(this.draft.dates, locked || this.offered !== undefined, (date, value) => this.setClosed(date, value))}
                  ${this.pickerFor()}
                  <div class="edit-layout">
                    ${this.offered ? this.offer(this.offered) : this.panel(locked)}
                    <div class="dates">${this.paintArea(locked || this.offered !== undefined)}</div>
                  </div> `
          }
        </div>
      </painter-frame>
      ${this.deleteDialog()}${this.hoursDialog()}${this.periods.render()}`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "special-day-painter": SpecialDayPainter;
  }
}
