import { html, type LitElement, type TemplateResult } from "lit";
import "@waitron/ui/src/components/wt-course-heading.js";
import { t } from "../i18n/t.js";
import type { LayoutGroup } from "../state/draft-layout.js";
import {
  fireGroupNames,
  type FireGroupName,
  type HeldGroupLabel,
} from "../state/fire-group-name.js";
import type { WorkingOrderStore } from "../state/working-order.js";

export function draftNames(
  store: WorkingOrderStore,
  layout: readonly LayoutGroup[],
  held: readonly HeldGroupLabel[],
): Map<string, FireGroupName> {
  const names = fireGroupNames(layout, store.lines, held);
  return new Map(layout.map((group, index) => [group.key, names[index]!]));
}

export function draftCourseHeading(
  screen: LitElement,
  store: WorkingOrderStore,
  group: LayoutGroup,
  next: LayoutGroup | undefined,
  { name, mark, markLabel }: FireGroupName,
  canEdit: () => boolean,
): TemplateResult {
  // The slot-zero basket can mix food with dishes that always go straight to their station.
  const indexes = group.sections.flatMap(({ course, indexes }) =>
    group.kind === "fire" && course?.fireAnyTime ? [] : indexes,
  );
  const lines = indexes.map((index) => store.lines[index]!);
  const actionable = group.kind !== "join" && indexes.length !== 0;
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
    const following =
      next === undefined || next.invalidTarget
        ? undefined
        : store.lines[next.sections[0]!.indexes[0]!]?.place;
    const position = following?.kind === "join" ? { beforeGroupId: following.groupId } : following;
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

  return html`<wt-course-heading
    level="3"
    mark=${mark}
    mark-label=${markLabel}
    mark-hint=${t("table.group_change_timing")}
    ?mark-action=${actionable}
    ?mark-disabled=${group.invalidTarget || !canEdit()}
    data-draft-group-name
    @wt-mark-action=${switchTiming}
    >${name}</wt-course-heading
  >`;
}
