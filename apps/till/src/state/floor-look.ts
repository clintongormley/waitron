import type {
  FloorCueIcon,
  FloorMapCue,
  FloorMapFill,
  FloorMapJob,
  FloorMapOutline,
  FloorMapPulse,
} from "@waitron/ui";
import { formatDayLength } from "@waitron/shared";
import type { TableState } from "../api/floor-api.js";
import { countText, elapsedAgo, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import { heldChip, seatingText } from "../widgets/signal-chips.js";
import { joinMembersById, needsMovingToday } from "./floor-today.js";
import {
  fireWarningAge,
  fireWarningWords,
  minutesToFire,
  reminderDueAt,
} from "./release-reminder.js";
import {
  elapsedMinutes,
  signalOf,
  tableWarning,
  warningElapsed,
  warningLabel,
  warningWords,
  type TableWarning,
} from "./table-signals.js";
import {
  PRECEDENCE,
  notSentAt,
  shownToCorrect,
  tableStates,
  type TableStateKind,
} from "./table-precedence.js";

/** `tableStates` never gives `delivery` or `moving`; `mapKinds` adds them. */
export type MapKind = TableStateKind | "delivery" | "moving";

export const MAP_PRECEDENCE: readonly MapKind[] = PRECEDENCE.flatMap((kind): MapKind[] => {
  if (kind === "table-warning") return [kind, "delivery"];
  if (kind === "clearing") return [kind, "moving"];
  return [kind];
});

const inMapOrder = (kinds: ReadonlySet<MapKind>): MapKind[] =>
  MAP_PRECEDENCE.filter((kind) => kinds.has(kind));

/**
 * Nothing needed means no other state, so it goes once a map-only kind or another member brings
 * one; and Needs clearing's words win over Needs moving's, because it must be cleared first.
 */
function settled(kinds: Set<MapKind>): MapKind[] {
  if (kinds.has("clearing")) kinds.delete("moving");
  const nothingNeeded = MAP_PRECEDENCE.indexOf("nothing-needed");
  if ([...kinds].some((kind) => MAP_PRECEDENCE.indexOf(kind) < nothingNeeded))
    kinds.delete("nothing-needed");
  return inMapOrder(kinds);
}

export function mapKinds(table: TableState, now: number): MapKind[] {
  const kinds = new Set<MapKind>(tableStates(table, now));
  if (needsMovingToday(table)) kinds.add("moving");
  if (table.state === "delivery-pending") kinds.add("delivery");
  return settled(kinds);
}

export interface MapLook {
  fill: FloorMapFill;
  outline: FloorMapOutline | null;
  pulse: FloorMapPulse | null;
  cue: FloorMapCue | null;
  job: FloorMapJob | null;
  top: MapKind | undefined;
  kinds: MapKind[];
  description: string;
}

/** The kinds above Reserved that bring a fill of their own; any other kind takes the next one's. */
export const FILL_OF: Partial<Record<MapKind, FloorMapFill>> = {
  forgotten: "danger",
  unavailable: "warning",
  fire: "warning",
  calling: "warning",
  sat_down: "warning",
  "phone-order": "warning",
  allergy: "warning",
  bill: "bill",
  ready: "ready",
  "table-warning": "warning",
  delivery: "seated",
  "not-sent": "seated",
  "to-correct": "warning",
  held: "calm",
  "nothing-needed": "calm",
};

const PULSES: readonly FloorMapPulse[] = ["forgotten", "overdue", "fire"];

const FIXED_CUE: Partial<Record<MapKind, { icon: FloorCueIcon; text: StringKey }>> = {
  forgotten: { icon: "floor-timer", text: "floor.forgotten" },
  overdue: { icon: "floor-timer", text: "signal.wait_overdue" },
  unavailable: { icon: "floor-out", text: "floor.cue_out" },
  fire: { icon: "floor-fire", text: "floor.cue_fire" },
  calling: { icon: "floor-timer", text: "signal.calling" },
  "phone-order": { icon: "floor-check", text: "table.order_waiting" },
  sat_down: { icon: "floor-check", text: "signal.sat_down" },
  allergy: { icon: "floor-out", text: "allergy.alert" },
  bill: { icon: "floor-bill", text: "floor.cue_bill" },
  "not-sent": { icon: "floor-unsent", text: "floor.unsent_mark" },
  waiting: { icon: "floor-timer", text: "floor.job_waiting" },
  clearing: { icon: "floor-clear", text: "floor.cue_clear" },
  moving: { icon: "floor-move", text: "floor.cue_move" },
};

const FIXED_WORDS: Partial<Record<MapKind, StringKey>> = {
  forgotten: "floor.forgotten",
  overdue: "signal.wait_overdue",
  "phone-order": "table.order_waiting",
  allergy: "allergy.alert",
  bill: "signal.bill_requested",
  "not-sent": "floor.unsent_mark",
  waiting: "floor.job_waiting",
  clearing: "floor.needs_clearing",
  moving: "floor.needs_moving",
  "nothing-needed": "floor.nothing_needed",
  free: "floor.free",
};

const TO_CORRECT_WORDS = {
  receipt: "floor.job_receipt_to_correct",
  invoice: "floor.job_invoice_to_correct",
} as const satisfies Record<string, StringKey>;

/** What closing the signal's reopened bill does; a new invoice is one even for a receipt. */
export function toCorrectKey({ files, document }: ReturnType<typeof shownToCorrect>[number]) {
  return files === "new" ? "floor.job_invoice_to_issue" : TO_CORRECT_WORDS[document];
}

/** The job of the bills to correct; `text` is the short words when their jobs differ. */
function toCorrectJob(members: readonly TableState[], now: number) {
  const [key, other] = new Set(
    members.flatMap((member) => shownToCorrect(member, now).map(toCorrectKey)),
  );
  const issues = other === undefined && key === "floor.job_invoice_to_issue";
  const compact = t(issues ? "floor.job_to_issue_short" : "floor.job_to_correct_short");
  return { text: other === undefined ? t(key!) : compact, compact };
}

/** "2 ready", or "1 ready" for one. */
export function readyText(n: number): string {
  return countText(n, "table.flash_ready", "table.flash_ready_one");
}

export function readyCount(table: TableState): number {
  const signal = table.signals.find((signal) => signal.kind === "ready");
  return signal === undefined
    ? table.readyToServe
    : signal.byStation.reduce((sum, { count }) => sum + count, 0);
}

// Joined tables carry the same party's ready count; adding their counts would repeat its dishes.
const largestReady = (members: readonly TableState[]): number =>
  Math.max(0, ...members.map(readyCount));

// Counter deliveries are counted per table (`group by delivery_table_id`, `listTablesWithState`,
// `apps/server/src/working-order-table-state.ts`), so a merge's add up.
const totalDeliveries = (members: readonly TableState[]): number =>
  members.reduce((sum, member) => sum + member.pendingDeliveries, 0);

/** The member whose held dishes fire soonest; one with no time counts as never. */
function soonestHeld(members: readonly TableState[], now: number) {
  let soonest: { member: TableState; dueAt: number } | undefined;
  for (const member of members) {
    if (heldChip(member.signals, reminderDueAt(member.party?.reminder), now) === null) continue;
    const dueAt = reminderDueAt(member.party?.reminder);
    if (soonest === undefined || dueAt < soonest.dueAt) soonest = { member, dueAt };
  }
  return soonest!;
}

function earliestWarning(members: readonly TableState[]): TableWarning | undefined {
  let earliest: TableWarning | undefined;
  for (const member of members) {
    const warning = tableWarning(member.signals);
    if (
      warning !== undefined &&
      (earliest === undefined || stamp(warning.dueAt) < stamp(earliest.dueAt))
    )
      earliest = warning;
  }
  return earliest;
}

function warningStart(members: readonly TableState[]): number {
  return stamp(earliestWarning(members)?.dueAt);
}

export function compareReservations(a: TableState, b: TableState) {
  const first = a.nextReservation!;
  const second = b.nextReservation!;
  return (
    Number(!!first.nextDay) - Number(!!second.nextDay) || first.time.localeCompare(second.time)
  );
}
export function soonestBooking(members: readonly TableState[]): TableState["nextReservation"] {
  return (
    members.filter((m) => m.nextReservation).sort(compareReservations)[0]?.nextReservation ?? null
  );
}

/** Each table with the soonest booking of its join today, since seating one of them seats them all;
 * a table in no join as it is. `tables` must hold every table of each join. */
export function withJoinedBookings(tables: readonly TableState[]): TableState[] {
  const joins = joinMembersById(tables);
  return tables.map((table) => {
    const members = joins.get(table.today?.joinId ?? "");
    return members === undefined ? table : { ...table, nextReservation: soonestBooking(members) };
  });
}

function unavailableDishes(members: readonly TableState[]): string {
  const member = members.find((each) =>
    each.signals.some((signal) => signal.kind === "held_unavailable"),
  )!;
  return member.signals
    .flatMap((signal) => (signal.kind === "held_unavailable" ? signal.lineNames : []))
    .join(", ");
}

/**
 * A kind's words; a merge's ready count reads from one member. `kind` must
 * be one of the members' own kinds (from `mapLook` or `mapKinds`) at the same `now`: Held,
 * Unavailable and Reserved read dishes or a booking that only such a member has, and Held only
 * until it is due.
 */
export function kindWords(kind: MapKind, members: readonly TableState[], now: number): string {
  const fixed = FIXED_WORDS[kind];
  if (fixed !== undefined) return t(fixed);
  switch (kind) {
    case "calling":
      return `${t("signal.calling")} · ${callAge(callStart(members), now)}`;
    case "sat_down":
      return seatingText(members.find((m) => signalOf(m.signals, kind))?.party?.guestCount);
    case "unavailable":
      return t("signal.unavailable").replace("{items}", () => unavailableDishes(members));
    case "fire":
      return fireWarningWords(oldestDueReminder(members, now));
    case "ready":
      return readyText(largestReady(members));
    case "table-warning":
      return warningWords(earliestWarning(members)!, now);
    case "to-correct":
      return toCorrectJob(members, now).text;
    case "delivery":
      return `${totalDeliveries(members)} ${t("floor.pending_delivery")}`;
    case "held": {
      const { member, dueAt } = soonestHeld(members, now);
      return heldChip(member.signals, dueAt, now)!.text;
    }
    default:
      return `${t("floor.reserved")} ${soonestBooking(members)!.time}`;
  }
}

/** A kind's cue on the map. */
export function kindCue(
  kind: MapKind,
  members: readonly TableState[],
  now: number,
): FloorMapCue | null {
  const fixed = FIXED_CUE[kind];
  if (fixed !== undefined) return { icon: fixed.icon, text: t(fixed.text) };
  switch (kind) {
    case "ready":
      return { icon: "floor-ready", text: String(largestReady(members)) };
    case "table-warning":
      return {
        icon: "floor-timer",
        text: warningElapsed(earliestWarning(members)!, now),
      };
    case "delivery": {
      const count = String(totalDeliveries(members));
      return {
        icon: "floor-step",
        text: `${count} ${t("floor.pending_delivery")}`,
        compact: count,
      };
    }
    case "held": {
      const { dueAt } = soonestHeld(members, now);
      const text =
        dueAt === Number.POSITIVE_INFINITY
          ? kindWords(kind, members, now)
          : t("floor.cue_minutes").replace("{m}", String(minutesToFire(dueAt, now)));
      return { icon: "floor-held", text };
    }
    case "to-correct":
      return { icon: "floor-bill", text: toCorrectJob(members, now).compact };
    case "nothing-needed":
      return { icon: "floor-check", text: "" };
    case "reserved":
      return { icon: null, text: soonestBooking(members)!.time };
    default:
      return null;
  }
}

function oldestStation(members: readonly TableState[]) {
  return members
    .flatMap((member) => signalOf(member.signals, "ready")?.byStation ?? [])
    .sort((a, b) => stamp(a.oldestReadyAt) - stamp(b.oldestReadyAt))[0];
}

export function readyJobWarns(tables: readonly TableState[], now: number): boolean {
  const station = oldestStation(tables);
  return (
    station !== undefined &&
    now >= stamp(station.oldestReadyAt) + station.readyWarningAfterMinutes * 60_000
  );
}

function stamp(value: string | null | undefined): number {
  const time = Date.parse(value ?? "");
  return Number.isNaN(time) ? Number.POSITIVE_INFINITY : time;
}

const compactMinutes = (m: number) => t("floor.cue_minutes").replace("{m}", String(m));

const lengthOfTime = (since: number, now: number) => formatDayLength(elapsedMinutes(since, now));

function timedJob(
  text: string,
  compact: string,
  since: number,
  now: number,
  say: (since: number, now: number) => string = elapsedAgo,
): FloorMapJob {
  if (!Number.isFinite(since)) return { text, compact };
  return {
    text,
    time: say(since, now),
    compact,
    compactTime: compactMinutes(elapsedMinutes(since, now)),
  };
}

function oldestDueReminder(members: readonly TableState[], now: number) {
  let earliest: NonNullable<TableState["party"]>["reminder"] = null;
  for (const { party } of members) {
    const dueAt = reminderDueAt(party?.reminder);
    if (dueAt <= now && dueAt < reminderDueAt(earliest)) earliest = party!.reminder;
  }
  return earliest;
}

export function fireBadgeWords(table: TableState, now: number): string {
  return fireWordsWithAge(oldestDueReminder([table], now), now);
}

function fireWordsWithAge(reminder: ReturnType<typeof oldestDueReminder>, now: number): string {
  const words = fireWarningWords(reminder);
  return reminder?.courseName === undefined
    ? words
    : `${words} · ${fireWarningAge(reminderDueAt(reminder), now)}`;
}

function callAge(since: number, now: number) {
  return elapsedMinutes(since, now) === 0 ? t("station.just_now") : elapsedAgo(since, now);
}

function callStart(members: readonly TableState[]) {
  return Math.min(...members.map((m) => stamp(signalOf(m.signals, "calling")?.dueAt)));
}

function oldestSignal(members: readonly TableState[], kind: "bill_requested" | "needs_clearing") {
  return Math.min(
    ...members.map(({ signals }) => {
      const signal = signalOf(signals, kind);
      return stamp(signal?.kind === "bill_requested" ? signal.requestedAt : signal?.since);
    }),
  );
}

function oldestLateDish(tables: readonly TableState[], kind: "forgotten" | "overdue" | "waiting") {
  const band = kind === "waiting" ? "warm" : kind;
  return tables
    .filter((table) => table.timingBand === band && table.waitingSince !== undefined)
    .sort((a, b) => stamp(a.waitingSince) - stamp(b.waitingSince))[0];
}

/** A late or forgotten job: its state's one word and how long it has lasted. */
export function latenessJob(kind: "overdue" | "forgotten", since: number, now: number) {
  const word = t(FIXED_WORDS[kind]!);
  return timedJob(word, word, since, now, lengthOfTime);
}

export function floorJob(
  kind: MapKind | undefined,
  members: readonly TableState[],
  now: number,
): FloorMapJob | null {
  switch (kind) {
    case "ready": {
      const station = oldestStation(members);
      const text =
        station === undefined
          ? t("floor.job_collect")
          : t("floor.job_collect_from").replace("{station}", () => station.stationName);
      return timedJob(
        text,
        station?.stationName ?? t("floor.job_collect_short"),
        stamp(station?.oldestReadyAt),
        now,
      );
    }
    case "forgotten":
    case "overdue":
      return latenessJob(kind, stamp(oldestLateDish(members, kind)?.waitingSince), now);
    case "waiting":
      return timedJob(
        t("floor.job_waiting"),
        t("floor.job_waiting_short"),
        stamp(oldestLateDish(members, kind)?.waitingSince),
        now,
      );
    case "calling":
      return timedJob(t("signal.calling"), t("signal.calling"), callStart(members), now, callAge);
    case "phone-order":
    case "sat_down":
    case "allergy": {
      const text = kindWords(kind, members, now);
      return { text, compact: text };
    }
    case "bill":
      return timedJob(
        t("floor.job_bill"),
        t("floor.job_bill_short"),
        oldestSignal(members, "bill_requested"),
        now,
      );
    case "clearing":
      return timedJob(
        t("floor.job_clear"),
        t("floor.cue_clear"),
        oldestSignal(members, "needs_clearing"),
        now,
      );
    case "table-warning": {
      const warning = earliestWarning(members)!;
      const label = warningLabel(warning);
      return timedJob(label, label, stamp(warning.dueAt), now, () => warningElapsed(warning, now));
    }
    case "fire": {
      const reminder = oldestDueReminder(members, now);
      const text = fireWarningWords(reminder, "floor.job_fire");
      return timedJob(
        text,
        reminder?.courseName === undefined ? t("floor.job_fire_short") : text,
        reminderDueAt(reminder),
        now,
      );
    }
    case "held": {
      const { dueAt } = soonestHeld(members, now);
      const text = t("floor.job_held");
      return dueAt === Number.POSITIVE_INFINITY
        ? { text, compact: text }
        : {
            text,
            time: t("floor.job_fire_in").replace("{m}", String(minutesToFire(dueAt, now))),
            compact: text,
            compactTime: compactMinutes(minutesToFire(dueAt, now)),
          };
    }
    case "reserved": {
      const time = soonestBooking(members)!.time;
      return { text: t("floor.reserved"), time, compact: time };
    }
    case "moving":
      return { text: t("floor.job_move"), compact: t("floor.cue_move") };
    case "unavailable":
      return { text: t("floor.job_unavailable"), compact: t("floor.job_unavailable_short") };
    case "not-sent":
      return { text: t("floor.job_not_sent"), compact: t("floor.job_not_sent") };
    case "to-correct":
      return toCorrectJob(members, now);
    default:
      return null;
  }
}

export function jobMinuteStart(
  table: TableState,
  now: number,
  kind = mapKinds(table, now)[0],
): number {
  switch (kind) {
    case "ready":
      return stamp(oldestStation([table])?.oldestReadyAt);
    case "forgotten":
    case "overdue":
    case "waiting":
      return stamp(oldestLateDish([table], kind)?.waitingSince);
    case "bill":
      return oldestSignal([table], "bill_requested");
    case "calling":
      return callStart([table]);
    case "clearing":
      return oldestSignal([table], "needs_clearing");
    case "table-warning":
      return warningStart([table]);
    case "fire":
      return reminderDueAt(oldestDueReminder([table], now));
    default:
      return Number.POSITIVE_INFINITY;
  }
}

export function nextMapJobMinute(table: TableState, now: number, kind?: MapKind): number {
  const start = jobMinuteStart(table, now, kind);
  return start + (elapsedMinutes(start, now) + 1) * 60_000;
}

function fillOf(kinds: readonly MapKind[], members: readonly TableState[]): FloorMapFill {
  if (kinds[0] === "ready") {
    // Collection leads the words, while the higher alerts still paint the table.
    const alert = kinds.find(
      (kind) =>
        kind === "forgotten" ||
        kind === "unavailable" ||
        kind === "fire" ||
        kind === "calling" ||
        kind === "sat_down" ||
        kind === "phone-order" ||
        kind === "allergy" ||
        kind === "bill",
    );
    return FILL_OF[alert ?? "ready"]!;
  }
  for (const kind of kinds) {
    const fill = FILL_OF[kind];
    if (fill !== undefined) return fill;
  }
  if (members.some((member) => member.party !== null)) return "calm";
  if (kinds.includes("reserved")) return "reserved";
  if (kinds.includes("free")) return "free";
  return "plain";
}

function outlineOf(kinds: readonly MapKind[]): FloorMapOutline | null {
  const has = (kind: MapKind) => kinds.includes(kind);
  if (has("overdue")) return "overdue";
  if (has("waiting") && !has("forgotten") && !has("fire")) return "waiting";
  if (has("clearing") || has("moving")) return "clearing";
  return null;
}

/** "Seated" when a member has a party, then every kind's words; Free's only when it is alone. */
function describe(kinds: readonly MapKind[], members: readonly TableState[], now: number): string {
  const said = kinds.length === 1 ? kinds : kinds.filter((kind) => kind !== "free");
  const words = said.map((kind) =>
    kind === "fire"
      ? fireWordsWithAge(oldestDueReminder(members, now), now)
      : kindWords(kind, members, now),
  );
  if (members.some((member) => member.party !== null)) words.unshift(t("floor.status_seated"));
  return words.join(", ");
}

/** The map look of a table, or of a merge or linked party when its members are passed together. */
export function mapLook(
  members: readonly TableState[],
  now: number,
  unsentMark: "inline" | "corner" = "inline",
): MapLook {
  const states = settled(new Set(members.flatMap((member) => mapKinds(member, now))));
  const kinds = unsentMark === "corner" ? states.filter((kind) => kind !== "not-sent") : states;
  const top = kinds[0];
  return {
    fill: fillOf(states, members),
    outline: outlineOf(kinds),
    pulse: PULSES.find((pulse) => kinds.includes(pulse)) ?? null,
    cue: top === undefined ? null : kindCue(top, members, now),
    job: floorJob(top, members, now),
    top,
    kinds: states,
    description: describe(kinds, members, now),
  };
}

export interface PinLook {
  top: MapKind | undefined;
  fill: FloorMapFill;
  icon: FloorCueIcon | null;
  text: string;
}

/**
 * The table band uses the map's fill and the top job's cue and words.
 */
export function pinLook(rows: readonly TableState[], now: number): PinLook {
  const { fill, cue, job, top } = mapLook(rows, now);
  if (top === undefined) return { top, fill, icon: null, text: "" };
  const text =
    top === "held"
      ? heldChip(soonestHeld(rows, now).member.signals, Number.POSITIVE_INFINITY, now)!.text
      : top === "ready" && oldestStation(rows) !== undefined
        ? job!.text
        : kindWords(top, rows, now);
  return { top, fill, icon: cue?.icon ?? null, text };
}

/** The kinds a zone's dot can show: every kind above Held. */
export const TAB_KINDS: ReadonlySet<MapKind> = new Set(
  MAP_PRECEDENCE.slice(0, MAP_PRECEDENCE.indexOf("held")),
);

/** The most urgent tab kind among `kinds`, or `null` when none is one. */
export function topTabKind(kinds: ReadonlySet<MapKind>): MapKind | null {
  return MAP_PRECEDENCE.find((kind) => TAB_KINDS.has(kind) && kinds.has(kind)) ?? null;
}

/**
 * Each table's minutes to fire or its warning age, so a look can
 * change with time.
 */
export function reminderClock(tables: readonly TableState[], now: number): string {
  return tables
    .flatMap((table) => {
      const parts: string[] = [];
      const unsent = notSentAt(table);
      if (Number.isFinite(unsent) && unsent <= now) parts.push(`${table.id}:unsent`);
      const correcting = shownToCorrect(table, now).length;
      if (correcting > 0) parts.push(`${table.id}:correct:${correcting}`);
      const dueAt = reminderDueAt(table.party?.reminder);
      if (dueAt !== Number.POSITIVE_INFINITY)
        parts.push(
          `${table.id}:${dueAt <= now ? fireWarningAge(dueAt, now) : minutesToFire(dueAt, now)}`,
        );
      const warning = warningStart([table]);
      if (Number.isFinite(warning))
        parts.push(`${table.id}:warning:${elapsedMinutes(warning, now)}`);
      const start = jobMinuteStart(table, now);
      if (Number.isFinite(start)) parts.push(`${table.id}:${elapsedMinutes(start, now)}`);
      return parts;
    })
    .join(",");
}
