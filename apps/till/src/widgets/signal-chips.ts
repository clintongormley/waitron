import { type FloorChip, type FloorChipTone } from "@waitron/ui";
import type { TableSignal } from "@waitron/shared";
import { countText, elapsedAgo, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import { minutesToFire } from "../state/release-reminder.js";
import { warningLabel, warningWords } from "../state/table-signals.js";
import type { TableStateKind } from "../state/table-precedence.js";

type WaitBand = Extract<TableSignal, { kind: "long_wait" }>["band"];

export function seatingText(guestCount: number | null | undefined) {
  const label = t("signal.sat_down");
  return guestCount == null
    ? label
    : `${label} · ${countText(guestCount, "seat.booking_guests_many", "seat.booking_guests_one")}`;
}

const WAIT_WORDS: Record<WaitBand, { words: StringKey; tone: FloorChipTone }> = {
  warm: { words: "floor.job_waiting", tone: "muted" },
  overdue: { words: "signal.wait_overdue", tone: "warning" },
  forgotten: { words: "floor.forgotten", tone: "danger" },
};

/**
 * The chips for the signals no other mark already shows. An unsent draft, a group due to fire and a
 * table needing clearing each have a mark of their own on the floor, and the unplaced token adds its
 * own chips for held dishes and for bills to correct, so none of them gives a chip here; nor does a
 * forgotten wait where `forgottenShown` says the caller shows its own Forgotten mark.
 */
export function signalChips(
  signals: readonly TableSignal[],
  {
    forgottenShown = false,
    now,
    guestCount,
  }: { forgottenShown?: boolean; now?: number; guestCount?: number | null | undefined } = {},
): FloorChip[] {
  return signals.flatMap((signal): FloorChip[] => {
    switch (signal.kind) {
      case "calling": {
        const label = t("signal.calling");
        const text =
          now === undefined ? label : `${label} · ${elapsedAgo(Date.parse(signal.dueAt), now)}`;
        return [{ key: signal.kind, text, tone: "warning", icon: "floor-timer" }];
      }
      case "sat_down": {
        const text = seatingText(guestCount);
        return [{ key: signal.kind, text, tone: "warning" }];
      }
      case "allergy":
        return [{ key: signal.kind, text: t("allergy.alert"), tone: "warning" }];
      case "no_order_yet":
      case "quiet_table":
        return [
          {
            key: "table-warning",
            text: now === undefined ? warningLabel(signal) : warningWords(signal, now),
            tone: "warning",
            icon: "floor-timer",
          },
        ];
      case "ready":
        return signal.byStation.map(({ stationName, count }) => ({
          key: "ready",
          text: countText(count, "signal.ready_at", "signal.ready_at_one").replace(
            "{station}",
            () => stationName,
          ),
          tone: "success",
          icon: "floor-ready",
        }));
      case "long_wait": {
        if (signal.band === "forgotten" && forgottenShown) return [];
        const { words, tone } = WAIT_WORDS[signal.band];
        return [{ key: "long-wait", text: t(words), tone, icon: "floor-timer" }];
      }
      case "held_unavailable":
        return [
          {
            key: "held-unavailable",
            text: t("signal.unavailable").replace("{items}", () => signal.lineNames.join(", ")),
            tone: "danger",
            icon: "floor-out",
          },
        ];
      case "bill_requested":
        return [
          {
            key: "bill-requested",
            text: t("signal.bill_requested"),
            tone: "primary-filled",
            icon: "floor-bill",
          },
        ];
      case "unsent_draft":
      case "held":
      case "release_due":
      case "needs_clearing":
      case "to_correct":
        return [];
    }
  });
}

/**
 * The held dishes' chip, counting down to `dueAt` when it is finite. None once `dueAt` has passed,
 * when the Time to fire mark shows instead.
 */
export function heldChip(
  signals: readonly TableSignal[],
  dueAt: number,
  now: number,
): FloorChip | null {
  const held = signals.find((signal) => signal.kind === "held");
  if (held === undefined || dueAt <= now) return null;
  const text =
    dueAt === Number.POSITIVE_INFINITY
      ? countText(held.count, "floor.held", "floor.held_one")
      : countText(held.count, "floor.held_fire_in", "floor.held_fire_in_one").replace(
          "{m}",
          String(minutesToFire(dueAt, now)),
        );
  return { key: "held", text, tone: "muted", icon: "floor-held" };
}

/** The table state an unplaced token's chip shows; `undefined` for any other key. */
export function chipState(
  chip: FloorChip,
  signals: readonly TableSignal[],
): TableStateKind | undefined {
  switch (chip.key) {
    case "long-wait": {
      const band = signals.find((signal) => signal.kind === "long_wait")?.band;
      return band === "warm" ? "waiting" : band;
    }
    case "held-unavailable":
      return "unavailable";
    case "calling":
    case "sat_down":
    case "allergy":
    case "to-correct":
      return chip.key;
    case "bill-requested":
      return "bill";
    case "ready":
      return "ready";
    case "table-warning":
      return "table-warning";
    case "held":
      return "held";
    default:
      return undefined;
  }
}
