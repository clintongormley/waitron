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

export function courseSections(sections: readonly SentSection[], now: number) {
  const active: SentSection[] = [];
  const done: { section: SentSection; servedAt: number }[] = [];
  let next = Infinity;
  for (const section of sections) {
    const at = servedAt(section);
    if (at + UNDO_MS <= now) done.push({ section, servedAt: at });
    else {
      active.push(section);
      if (Number.isFinite(at)) next = Math.min(next, at + UNDO_MS);
    }
  }
  return { active, done, next };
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
  return countText(count, "table.move_dishes_count", "table.move_dishes_count_one");
}

export function doneCourses(
  done: ReturnType<typeof courseSections>["done"],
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
