import { narrowestNameSpace, renderCaption, type CaptionMetrics } from "../floor-map-caption.js";
import type { FloorMapCue, FloorMapJob } from "../floor-map-fills.js";
import { type PlanRect, showsCue, showsName } from "../floor-plan-geometry.js";
import type { FloorMapTable } from "./wt-floor-map.js";

export interface CaptionedGroup {
  members: FloorMapTable[];
  box: PlanRect;
  label: string;
  shortLabel?: string | undefined;
  /** False where a linked party's job and cue are drawn on another of its groups. */
  drawsStatus: boolean;
}

export interface GroupCaption {
  cue: FloorMapCue | null;
  job: FloorMapJob | null;
  caption: ReturnType<typeof renderCaption> | null;
}

/** Where a group draws its name: the stool's tap target or its box, and its drawn shape. */
function placeOf(group: CaptionedGroup, scale: number, target: PlanRect | undefined) {
  const box = target ?? group.box;
  const [first] = group.members as [FloorMapTable, ...FloorMapTable[]];
  const merged = group.members.length > 1;
  const drawn = merged ? box : first.placement;
  const shape = { ...first.placement, ...target };
  return {
    box,
    first,
    merged,
    named: showsName(target ?? drawn, scale),
    cueShown: group.drawsStatus && showsCue(drawn, scale),
    turned:
      merged || shape.shape !== "rect" || shape.rotation % 90 === 0
        ? undefined
        : { width: shape.width * scale, height: shape.height * scale, rotation: shape.rotation },
  };
}

export function captionOf(
  group: CaptionedGroup,
  scale: number,
  target: PlanRect | undefined,
  metrics: CaptionMetrics | undefined,
  fitRoundCaptions: boolean,
  useShortLabel: boolean,
): GroupCaption {
  const { box, first, merged, named, cueShown, turned } = placeOf(group, scale, target);
  const cue = named && cueShown ? first.cue : null;
  const job = group.drawsStatus ? (first.job ?? null) : null;
  const caption = named
    ? renderCaption({
        label: group.label,
        shortLabel: group.shortLabel,
        useShortLabel,
        cue,
        job,
        metrics,
        width: box.width * scale,
        height: box.height * scale,
        round: fitRoundCaptions && !merged && first.placement.shape === "round",
        circle: !merged && first.placement.shape === "round",
        turned,
        allergy: group.members.some((member) => member.allergy),
        outlined: group.members.some((member) => member.outline !== null),
        fill: merged ? first.fill : undefined,
      })
    : null;
  return { cue, job, caption };
}

/** Whether the group's full name could fail to fit at its busiest, so its room's names never
 * change when a ring, cue or job line appears during service. */
export function needsShortName(
  group: CaptionedGroup,
  scale: number,
  target: PlanRect | undefined,
  metrics: CaptionMetrics | undefined,
  fitRoundCaptions: boolean,
): boolean {
  const { shortLabel, label } = group;
  if (shortLabel === undefined || metrics === undefined) return false;
  const { box, first, merged, named, cueShown, turned } = placeOf(group, scale, target);
  if (!named) return false;
  const fullWidth = metrics.widthOf(label);
  return (
    metrics.widthOf(shortLabel) < fullWidth &&
    fullWidth >
      narrowestNameSpace({
        width: box.width * scale,
        height: box.height * scale,
        round: fitRoundCaptions && !merged && first.placement.shape === "round",
        turned,
        fill: merged ? first.fill : undefined,
        metrics,
        cueShown,
      })
  );
}

/** One form per room (owner, 2026-12-09): once any table needs its short name, every table with
 * a narrower short name shows it. */
export class RoomNameForm {
  #short = false;

  /** The inputs the form was last decided for, so a render that only pans keeps it. */
  #inputs: readonly unknown[] = [];

  /** `mayDecide` false keeps the last form: held until the refit after a drag's release, whose
   * fits would otherwise change the room's form under the finger. */
  shortNames<G extends CaptionedGroup>(
    groups: readonly G[],
    inputs: readonly unknown[],
    mayDecide: boolean,
    needsShort: (group: G) => boolean,
  ): boolean {
    const all = [groups, ...inputs];
    if (mayDecide && all.some((input, i) => input !== this.#inputs[i])) {
      this.#inputs = all;
      this.#short = groups.some(needsShort);
    }
    return this.#short;
  }
}
