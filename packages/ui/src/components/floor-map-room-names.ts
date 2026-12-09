import { renderCaption, type CaptionMetrics } from "../floor-map-caption.js";
import type { FloorMapCue, FloorMapJob } from "../floor-map-fills.js";
import { type PlanRect, showsCue, showsName } from "../floor-plan-geometry.js";
import type { FloorMapTable } from "./wt-floor-map.js";

export interface CaptionedGroup {
  members: FloorMapTable[];
  box: PlanRect;
  label: string;
  shortLabel?: string;
  drawsName: boolean;
}

export interface GroupCaption {
  cue: FloorMapCue | null;
  job: FloorMapJob | null;
  caption: ReturnType<typeof renderCaption> | null;
}

/** `bare` leaves out the group's cue and ring. */
export function captionOf(
  group: CaptionedGroup,
  scale: number,
  target: PlanRect | undefined,
  metrics: CaptionMetrics | undefined,
  fitRoundCaptions: boolean,
  preferShortLabel: boolean,
  bare = false,
): GroupCaption {
  const { members } = group;
  const box = target ?? group.box;
  const [first] = members as [FloorMapTable, ...FloorMapTable[]];
  const merged = members.length > 1;
  const drawn = merged ? box : first.placement;
  const named = group.drawsName && showsName(target ?? drawn, scale);
  const cue = !bare && named && showsCue(drawn, scale) ? first.cue : null;
  const job = first.job ?? null;
  const caption = named
    ? renderCaption({
        label: group.label,
        shortLabel: group.shortLabel,
        preferShortLabel,
        cue,
        job,
        metrics,
        width: box.width * scale,
        height: box.height * scale,
        round: fitRoundCaptions && !merged && first.placement.shape === "round",
        allergy: members.some((member) => member.allergy),
        outlined: !bare && members.some((member) => member.outline !== null),
        fill: merged ? first.fill : undefined,
      })
    : null;
  return { cue, job, caption };
}

/** One form per room (owner, 2026-12-09), decided without job lines, cues or rings: once any
 * table needs its short name, every table with a narrower short name shows it. */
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
    bareCaptionOf: (group: G) => GroupCaption,
  ): boolean {
    const all = [groups, ...inputs];
    if (mayDecide && all.some((input, i) => input !== this.#inputs[i])) {
      this.#inputs = all;
      this.#short = groups.some((g) => {
        const { caption } = bareCaptionOf(g);
        return caption !== null && caption.name !== g.label;
      });
    }
    return this.#short;
  }
}
