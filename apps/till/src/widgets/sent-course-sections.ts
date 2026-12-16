import { courseSelectBox } from "./row-selection.js";
import { groupName } from "./group-name.js";
import type { SentSlice } from "../state/sent-panel.js";
import type { TillSentOrders } from "./sent-orders.js";
import { html, nothing, type TemplateResult } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { clockTime, countText, fill, t } from "../i18n/t.js";
import { itemCount } from "../state/draft-groups.js";
import type { SentSection } from "../state/sent-sections.js";
import "@waitron/ui/src/components/wt-disclosure.js";

const UNDO_MS = 10_000;

function servedAt(section: SentSection): number {
  if (section.title.state === "held" || section.rows.some((row) => row.left.length > 0))
    return Number.NaN;
  const served = section.rows.flatMap((row) => row.slices).filter(({ kind }) => kind === "served");
  if (served.length === 0) return Number.NaN;
  return Math.max(...served.map(({ row }) => Date.parse(row.servedAt ?? "")));
}

export const courseKey = (section: SentSection): string => section.group?.id ?? "";

export class CourseCompletion {
  #opening?: string;
  #readyAt?: Map<string, number>;
  active: SentSection[] = [];
  done: { section: SentSection; servedAt: number }[] = [];
  next = Infinity;

  update(
    opening: string,
    sections: readonly SentSection[] | null,
    picks?: ReadonlySet<string>,
  ): void {
    const previous = opening === this.#opening ? this.active : [];
    this.active = [];
    this.done = [];
    this.next = Infinity;
    if (opening !== this.#opening) this.#readyAt = undefined;
    this.#opening = opening;
    if (!sections) return;

    const now = performance.now();
    const deadlines = new Map<string, number>();
    for (const section of sections) {
      const at = servedAt(section);
      if (!Number.isFinite(at)) {
        this.active.push(section);
        continue;
      }
      const key = courseKey(section);
      // The first read shows past service under Done. Later reads start the wait once.
      const readyAt =
        this.#readyAt?.get(key) ?? (this.#readyAt === undefined ? now : now + UNDO_MS);
      deadlines.set(key, readyAt);
      if (readyAt <= now) {
        if (coursePicked(section, picks) && previous.some((old) => courseKey(old) === key))
          this.active.push(section);
        else this.done.push({ section, servedAt: at });
      } else {
        this.active.push(section);
        this.next = Math.min(this.next, readyAt);
      }
    }
    this.#readyAt = deadlines;
  }
}

export function courseDishCount(sections: readonly SentSection[], completed = false): string {
  const rows = sections.flatMap((section) => section.rows);
  const countServed = completed || rows.every((row) => row.left.length === 0);
  const count = rows.reduce((total, row) => {
    if (row.state === "cancelled_charged" || countServed !== (row.state === "served")) return total;
    return (
      total +
      itemCount({
        quantity: row.quantity,
        wholeUnits: row.lead.row.unitPrecision === 0 && row.lead.row.countsWholePortions !== false,
      })
    );
  }, 0);
  if (!countServed && sections.every((section) => section.title.state !== "held"))
    return `${count} ${t("floor.to_serve")}`;
  return countText(count, "table.move_dishes_count", "table.move_dishes_count_one");
}

export function doneCourses(
  done: CourseCompletion["done"],
  open: boolean,
  toggle: (event: CustomEvent<{ open: boolean }>) => void,
  sectionView: (section: SentSection, state: string) => TemplateResult,
) {
  if (done.length === 0) return nothing;
  const count = courseDishCount(
    done.map(({ section }) => section),
    true,
  );
  return html`<wt-disclosure data-done leading-marker .open=${open} @wt-toggle=${toggle}>
    <span slot="heading" class="done-heading"
      >${t("table.done_courses")} <span class="course-count">${count}</span></span
    >
    ${repeat(
      done,
      ({ section }) => courseKey(section),
      ({ section, servedAt }) =>
        sectionView(section, fill(t("table.course_served_at"), { time: clockTime(servedAt) })),
    )}
  </wt-disclosure>`;
}
export function serveAll(
  busy: boolean,
  serve: (lines: { lineId: string; quantity: string }[], groupId: string | null) => void,
  section: SentSection,
  released: readonly SentSlice[],
): TemplateResult {
  const off = busy || released.length === 0;
  const groupId = section.group?.id ?? null;
  return html`<wt-button
    slot="end"
    data-serve-all
    variant="ghost"
    ?disabled=${off}
    aria-label=${section.group === null ? nothing : `${t("table.serve_group")} · ${groupName(section.group)}`}
    @click=${() =>
      serve(
        released.map((slice) => ({ lineId: slice.row.lineId, quantity: slice.quantity })),
        groupId,
      )}
    >${t("table.serve_group")}</wt-button
  >`;
}

export function sentCourseBox(
  { sentPicks, toggleSent, busy }: TillSentOrders,
  section: SentSection,
  name: string,
) {
  if (!sentPicks?.size || !toggleSent) return nothing;
  const ids = courseIds(section);
  if (!ids.length) return nothing;
  return courseSelectBox(
    name || (section.group ? groupName(section.group) : t("table.sent_title")),
    ids.filter((id) => sentPicks.has(id)).length,
    ids.length,
    busy,
    () => toggleSent(ids),
  );
}

export function coursePicked(section: SentSection, picks?: ReadonlySet<string>) {
  return Boolean(picks?.size && courseIds(section).some((id) => picks.has(id)));
}

function courseIds(section: SentSection) {
  return [
    ...new Set(
      section.rows.flatMap((row) =>
        row.state === "cancelled_charged" ? [] : row.slices.map((slice) => slice.row.lineId),
      ),
    ),
  ];
}
