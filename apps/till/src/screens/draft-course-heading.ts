import { preventTouchContextMenu } from "@waitron/ui";
import { css, html, nothing, type LitElement, type TemplateResult } from "lit";
import { live } from "lit/directives/live.js";
import "@waitron/ui/src/components/wt-course-heading.js";
import { fill, t } from "../i18n/t.js";
import { courseMoveIndexes, gapAnchor, type LayoutGroup } from "../state/draft-layout.js";
import {
  fireGroupNames,
  joinedGroupNames,
  type FireGroupName,
  type HeldGroupLabel,
} from "../state/fire-group-name.js";
import type { OrderSelection } from "../state/order-selection.js";
import type { OrderLine, WorkingOrderStore } from "../state/working-order.js";
import type { TillCourse } from "../api/device-session-api.js";
import type { CurrentOrders } from "../api/kitchen-api.js";
import { courseHeadingDragStyles } from "../widgets/course-heading-drag-paint.js";
import { draftSelectBox } from "../widgets/draft-row.js";
import { WIDE_ORDER_INLINE } from "../widgets/row-text.js";

interface CourseSelection {
  selected: OrderSelection;
  disabled: boolean;
  toggle: (lines: readonly OrderLine[]) => void;
}

interface KnownCourses {
  courses: readonly TillCourse[];
  currentOrders: CurrentOrders | null;
}

const joined = (held: readonly HeldGroupLabel[], { courses, currentOrders }: KnownCourses) =>
  joinedGroupNames(held, [...(currentOrders?.retainedCourses ?? []), ...courses]);

/** Each draft group's heading, by its key; `held` is the party's held groups in firing order. */
export function draftNames(
  store: WorkingOrderStore,
  layout: readonly LayoutGroup[],
  held: readonly HeldGroupLabel[],
  known: KnownCourses,
): Map<string, FireGroupName> {
  const names = fireGroupNames(layout, store.lines, joined(held, known));
  return new Map(layout.map((group, index) => [group.key, names[index]!]));
}

type MoveName = Pick<FireGroupName, "name" | "markLabel">;

/** {@link draftNames} for Move to, with the held groups no new dish joins yet. */
export function draftMoveNames(
  ...[store, layout, held, known]: Parameters<typeof draftNames>
): Map<string, MoveName> {
  const names = new Map<string, MoveName>();
  for (const [id, { name }] of joined(held, known))
    names.set(`join:${id}`, { name, markLabel: "" });
  for (const [key, name] of draftNames(store, layout, held, known)) names.set(key, name);
  return names;
}

export function draftCourseHeading(
  screen: LitElement,
  store: WorkingOrderStore,
  group: LayoutGroup,
  layout: readonly LayoutGroup[],
  { name, mark, markLabel }: FireGroupName,
  canEdit: () => boolean,
  selection?: CourseSelection,
): TemplateResult {
  const indexes = courseMoveIndexes(group);
  const lines = indexes.map((index) => store.lines[index]!);
  const actionable = group.kind !== "join" && indexes.length !== 0;
  const canMove = layout.some(
    (other) => other !== group && !other.invalidTarget && courseMoveIndexes(other).length !== 0,
  );
  const switchTiming = async (event: Event) => {
    if (
      !actionable ||
      group.invalidTarget ||
      !canEdit() ||
      indexes.some((index, at) => store.lines[index] !== lines[at])
    )
      return;
    const place = lines[0]?.place;
    if (place?.kind === "new") {
      store.setLinePlaces(indexes, {
        ...place,
        releaseOverride: group.release === "fire" ? "hold" : "fire",
      });
      return;
    }
    const root = screen.renderRoot as ShadowRoot;
    const hadFocus = root.activeElement === event.currentTarget;
    const position = gapAnchor(store.lines, layout[1]);
    store.setLinePlaces(
      indexes,
      { ...position, kind: "new", slot: 1, releaseOverride: "hold" },
      { from: 1 },
    );
    if (!hadFocus) return;
    await screen.updateComplete;
    const heading = root.querySelector<HTMLElementTagNameMap["wt-course-heading"]>(
      '[data-draft-group="new:1"] wt-course-heading',
    );
    if (heading === null) return;
    await heading.updateComplete;
    if (root.activeElement === null) heading.focusMark();
  };

  return html`<div class="draft-course-header">
    ${
      canMove && actionable && !group.invalidTarget
        ? html`<button
            type="button"
            class="draft-grip"
            data-draft-course-grip=${group.key}
            aria-label=${fill(t("table.group_reorder"), { name })}
            aria-keyshortcuts="ArrowUp ArrowDown"
            ?disabled=${!canEdit()}
            @contextmenu=${preventTouchContextMenu}
          >
            <wt-icon name="column-grip" size="lg" aria-hidden="true"></wt-icon>
          </button>`
        : nothing
    }
    ${selection === undefined ? nothing : courseCheckbox(store, group, name, selection)}
    <wt-course-heading
      level="3"
      mark=${mark}
      mark-label=${!actionable && mark === "held" ? t("table.group_held_badge") : markLabel}
      mark-hint=${t("table.group_change_timing")}
      ?mark-action=${actionable}
      ?mark-disabled=${group.invalidTarget || !canEdit()}
      data-draft-group-name
      @wt-mark-action=${switchTiming}
      ><span>${name}</span></wt-course-heading
    >
  </div>`;
}

function courseCheckbox(
  store: WorkingOrderStore,
  group: LayoutGroup,
  name: string,
  { selected, disabled, toggle }: CourseSelection,
): TemplateResult {
  const lines = group.sections.flatMap(({ indexes }) =>
    indexes.map((index) => store.lines[index]!),
  );
  const count = selected.ticked(lines).length;
  const checked = count === lines.length;
  const mixed = count > 0 && !checked;
  return html`<label class="draft-course-select">
    <input
      type="checkbox"
      name="select-course"
      aria-label=${fill(t("table.select_course"), { name })}
      .checked=${live(checked)}
      .indeterminate=${live(mixed)}
      ?disabled=${disabled}
      @change=${() => toggle(lines)}
    />
    ${draftSelectBox(mixed ? "mixed" : checked)}
  </label>`;
}

export const draftCourseHeadingStyles = css`
  ${courseHeadingDragStyles}

  .draft-section {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-2);
  }

  .draft-group {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-2);
  }

  .draft-group-rows {
    display: flex;
    flex-direction: column;
  }

  .draft-course-header {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    align-items: center;
    background: var(--wt-color-bg);
    /* Out to the order area's sides with the draft rows below it. */
    border-image: linear-gradient(var(--wt-color-bg) 0 0) 0 1 / 0 var(--draft-row-bleed, 0px) / 0
      var(--draft-row-bleed, 0px);
  }
  @media (forced-colors: active) {
    .draft-course-header {
      border-image: none;
    }
  }

  .draft-course-header > * {
    grid-area: 1 / 1;
  }

  .draft-course-header[data-course-drag-source] {
    visibility: visible;
    background: transparent;
    border-image: none;
  }

  .draft-course-header[data-course-drag-source] > * {
    opacity: 0;
  }

  /* Drawn in the heading's own side padding, so its words start where every other heading's do: the
     tap area reaches out beside the order, as far as the wide order's pane shows, and over the
     first letters. */
  button[data-draft-course-grip] {
    --grip-reach: min(var(--draft-row-bleed, 0px), ${WIDE_ORDER_INLINE});
    position: relative;
    z-index: 1;
    justify-items: start;
    box-sizing: border-box;
    inline-size: var(--wt-tap-min);
    margin-inline-start: calc(-1 * var(--grip-reach));
    border: 0;
    padding: 0;
    padding-inline-start: calc(var(--grip-reach) - var(--wt-space-1));
    background: transparent;
  }
  button[data-draft-course-grip]:focus-visible {
    outline: none;
  }
  button[data-draft-course-grip]:focus-visible > wt-icon {
    outline: var(--wt-focus-ring);
    outline-offset: calc(-1 * var(--wt-field-line-width));
  }

  .draft-group[data-drop-position]::after {
    z-index: 2;
  }
`;
