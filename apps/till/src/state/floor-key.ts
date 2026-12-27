import type { FloorCueIcon, FloorMapFill, FloorMapOutline, FloorMapPulse } from "@waitron/ui";
import type { StringKey } from "../i18n/strings.js";
import type { MapKind } from "./floor-look.js";

/** A row of the floor's Key; `kinds` are the map kinds it stands for. */
export interface KeyRow<Fill extends FloorMapFill = FloorMapFill> {
  fill: Fill;
  label: StringKey;
  detail?: StringKey;
  /** A ring outside the swatch, pulsing. Reduced motion stops only its motion here. */
  pulse?: FloorMapPulse;
  kinds: readonly MapKind[];
}

export interface KeyBorder extends KeyRow {
  outline: FloorMapOutline;
}

export const KEY_COLOURS: readonly KeyRow<Exclude<FloorMapFill, "plain">>[] = [
  { fill: "free", label: "floor.free", kinds: ["free"] },
  { fill: "reserved", label: "floor.reserved", kinds: ["reserved"] },
  { fill: "calm", label: "floor.key_seated", kinds: ["nothing-needed", "held"] },
  {
    fill: "seated",
    label: "floor.job_not_sent",
    kinds: ["not-sent", "delivery"],
  },
  { fill: "bill", label: "floor.job_bill", kinds: ["bill"] },
  { fill: "ready", label: "floor.job_collect", kinds: ["ready"] },
  {
    fill: "warning",
    label: "floor.key_needs_you",
    detail: "floor.key_needs_you_detail",
    kinds: [
      "fire",
      "unavailable",
      "calling",
      "sat_down",
      "phone-order",
      "allergy",
      "table-warning",
      "to-correct",
    ],
  },
  { fill: "danger", label: "floor.forgotten", pulse: "forgotten", kinds: ["forgotten"] },
];

/** The small grey icons at the end of a floor list row, each in the words of the job it marks. */
export const KEY_ICONS: readonly { icon: FloorCueIcon; label: StringKey }[] = [
  { icon: "floor-held", label: "floor.job_held" },
  { icon: "floor-unsent", label: "floor.job_not_sent" },
];

export const KEY_BORDERS: readonly KeyBorder[] = [
  { outline: "waiting", fill: "calm", label: "floor.job_waiting", kinds: ["waiting"] },
  {
    outline: "overdue",
    fill: "calm",
    label: "signal.wait_overdue",
    pulse: "overdue",
    kinds: ["overdue"],
  },
  {
    outline: "clearing",
    fill: "plain",
    label: "floor.key_clear_or_move",
    kinds: ["clearing", "moving"],
  },
];
