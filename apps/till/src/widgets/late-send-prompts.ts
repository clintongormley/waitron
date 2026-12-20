import { html, nothing } from "lit";
import { formatNameWithQuantity } from "@waitron/shared";
import type { StaffMember } from "../api/device-session-api.js";
import type { LateSend } from "../api/drafts-api.js";
import {
  closedZoneQuestionOf,
  refusedLines,
  type ClosedZoneQuestion,
  type EndedPeriod,
  type LateSendAsked,
  type RefusedStation,
  type StationStop,
} from "../state/late-send.js";
import { orderLineMergeKey } from "../state/draft-lines.js";
import { portionGroups } from "../state/portion-groups.js";
import { newOrderItems } from "../state/new-order-count.js";
import { currentLocale } from "../i18n/t.js";
import type { OrderLine } from "../state/working-order.js";
import { leavingSheet } from "./leaving-sheet.js";
import { lineProductName, soldByTheUnit, unitName } from "./product-name.js";
import type {
  SendCheck,
  LateSendDish,
  LateSendPurpose,
  LateSendStation,
} from "./late-send-dialog.js";
import type { ApproverRefusal, OverrideConfirmDetail } from "./supervisor-override-dialog.js";

export type LateSendChoice = "agree" | "remove" | "rest" | "cancel";

export interface LateSendPrompt {
  check?: SendCheck;
  count?: number;
  dishes: readonly LateSendDish[];
  periodNames: readonly string[];
  /** Present when at least one of the dishes asks a named station. */
  stations?: readonly LateSendStation[];
  purpose: LateSendPurpose;
  closedZone?: ClosedZoneQuestion;
  agree: () => void | Promise<void>;
  remove: () => void;
  /** Send the rest, offered when present. */
  rest?: () => void | Promise<void>;
  cancel?: () => void;
}

/** Lines under the station they ask; `stationId` null: lines no station makes, named by period. */
interface StationLines {
  stationId: string | null;
  name: string;
  stopped: StationStop | null;
  lines: OrderLine[];
}

export interface LateSendApprovalPrompt {
  authorizers: StaffMember[];
  error: ApproverRefusal | null;
  lateSend: LateSend;
  busy: boolean;
  /** The refusal goes to the app's error line if the waiter already dismissed this prompt. */
  dismissed: boolean;
  retry: (lateSend: LateSend) => Promise<void>;
}

function lateSendDish(line: OrderLine, purpose: LateSendPurpose): LateSendDish {
  return {
    quantity: line.quantity,
    name: lineProductName(line.product),
    unitName: { [currentLocale()]: unitName(line.product) },
    soldInEach: soldByTheUnit(line.product),
    ...(purpose === "extras" && line.extras !== undefined
      ? {
          extras: line.extras.map((extra) =>
            formatNameWithQuantity(String(extra.quantity), extra.name),
          ),
        }
      : {}),
  };
}

export function lateSendPrompt(
  listed: readonly OrderLine[],
  periods: readonly EndedPeriod[],
  purpose: LateSendPurpose,
  retry: (lateSend: LateSend) => void | Promise<void>,
  remove: (listed: readonly OrderLine[]) => void,
  byStation: readonly StationLines[] = [],
): LateSendPrompt {
  const menuIds = [...new Set(periods.map((period) => period.menuId))];
  const stationIds = [...new Set(byStation.flatMap(({ stationId }) => stationId ?? []))];
  return {
    dishes: listed.map((line) => lateSendDish(line, purpose)),
    periodNames: [...new Set(periods.map((period) => period.periodName))],
    ...(stationIds.length === 0
      ? {}
      : {
          stations: byStation.map(({ lines, ...station }) => ({
            ...station,
            dishes: lines.map((line) => lateSendDish(line, purpose)),
          })),
        }),
    purpose,
    agree: () => retry(stationIds.length === 0 ? { menuIds } : { menuIds, stationIds }),
    remove: () => remove(listed),
  };
}

/** A stored line a station names goes under that station alone, as two lines of one dish can ask
 * different stations; any other line goes under each station asking its offer. */
function refusedByStation(
  listed: readonly OrderLine[],
  stations: readonly RefusedStation[],
  timeZone: string,
): StationLines[] {
  const named = new Set(stations.flatMap((station) => station.workingOrderLineIds ?? []));
  return stations.map(({ stationId, name, stoppedAt, menuItemIds, ...station }) => ({
    stationId,
    name,
    stopped: stoppedAt === null ? null : { at: Date.parse(stoppedAt), timeZone },
    lines: listed.filter((line) =>
      line.workingOrderLineId !== undefined && named.has(line.workingOrderLineId)
        ? station.workingOrderLineIds?.includes(line.workingOrderLineId) === true
        : menuItemIds.includes(line.product.menuItemId ?? ""),
    ),
  }));
}

/** The window for a refusal's dishes, under the stations it names when it names any. */
export function askedPrompt(
  asked: LateSendAsked,
  purpose: LateSendPurpose,
  retry: (lateSend: LateSend) => void | Promise<void>,
  remove: (listed: readonly OrderLine[]) => void,
): LateSendPrompt {
  const { listed, periods, stations, timeZone } = asked;
  const byStation = stations === undefined ? [] : refusedByStation(listed, stations, timeZone);
  return lateSendPrompt(listed, periods, purpose, retry, remove, byStation);
}

/** `prompt` offering Send the rest when there are `others` to send. */
export function withRest(
  prompt: LateSendPrompt,
  others: readonly OrderLine[],
  rest: () => void | Promise<void>,
): LateSendPrompt {
  return others.length === 0 ? prompt : { ...prompt, rest };
}

function markedByStation(marked: readonly OrderLine[]): StationLines[] {
  const groups = new Map<string, StationLines>();
  for (const line of marked) {
    const { periodName, station, stationId, stopped } = line.endedPeriod!;
    const named = station !== undefined && stationId !== undefined;
    const key = named ? `station:${stationId}` : `period:${periodName}`;
    const group = groups.get(key) ?? {
      stationId: named ? stationId : null,
      name: named ? station : periodName,
      stopped: null,
      lines: [],
    };
    group.lines.push(line);
    if (named && stopped !== undefined && (group.stopped?.at ?? -Infinity) < stopped.at)
      group.stopped = stopped;
    groups.set(key, group);
  }
  return [...groups.values()];
}

export function showMarkedLateSend(
  show: (prompt: LateSendPrompt) => void,
  lines: readonly OrderLine[],
  carried: LateSend | undefined,
  purpose: "send" | "save",
  retry: (lateSend: LateSend) => Promise<void>,
  remove: (listed: readonly OrderLine[]) => void,
  check = false,
): boolean {
  const marked = lines.filter((line) => line.endedPeriod !== undefined);
  const periods = marked.map((line) => line.endedPeriod!);
  const confirmed = new Set(carried?.menuIds);
  const agreed = carried?.stationIds === undefined ? undefined : new Set(carried.stationIds);
  if (
    periods.every(
      ({ menuId, stationId }) =>
        confirmed.has(menuId) &&
        (agreed === undefined || stationId === undefined || agreed.has(stationId)),
    )
  )
    return false;
  const prompt = lateSendPrompt(marked, periods, purpose, retry, remove, markedByStation(marked));
  if (check) {
    prompt.count = newOrderItems(marked);
    prompt.dishes = portionGroups(marked, orderLineMergeKey, () => 0).map((group) => {
      const first = group[0]!;
      const dish = lateSendDish(first, "extras");
      return group.length === 1 ? dish : { ...dish, quantity: String(newOrderItems(group)) };
    });
  }
  show(prompt);
  return true;
}

export function closedZonePrompt(
  zone: ClosedZoneQuestion,
  lines: readonly OrderLine[],
  purpose: LateSendPurpose,
  retry: (lateSend?: LateSend) => void | Promise<void>,
  cancel?: () => void,
): LateSendPrompt {
  const late = zone.lateSend;
  const listed = late === undefined ? [] : refusedLines(lines, late);
  return {
    ...lateSendPrompt(
      listed,
      late?.menus ?? [],
      purpose,
      (confirmed) => retry(late === undefined ? undefined : confirmed),
      () => undefined,
      late?.stations === undefined ? [] : refusedByStation(listed, late.stations, late.timeZone),
    ),
    closedZone: zone,
    cancel,
  };
}

export function askCounterClosedZone(
  error: unknown,
  show: (prompt: LateSendPrompt) => void,
  lines: readonly OrderLine[],
  retry: (lateSend: LateSend | undefined, zoneId: string) => Promise<void>,
  current: () => boolean,
  purpose: LateSendPurpose = "send",
): boolean {
  const zone = closedZoneQuestionOf(error);
  if (zone === undefined) return false;
  if (current())
    show(
      closedZonePrompt(zone, lines, purpose, (lateSend) => {
        if (current()) return retry(lateSend, zone.zoneId);
      }),
    );
  return true;
}

export async function writeWithClosedZone<T>(
  write: (zoneId?: string) => Promise<T>,
  show: (prompt: LateSendPrompt) => void,
  current: () => boolean,
  confirmation: { zoneId?: string } = {},
): Promise<T | undefined> {
  try {
    return await write(confirmation.zoneId);
  } catch (error) {
    const zone = closedZoneQuestionOf(error);
    if (zone === undefined) throw error;
    if (!current()) return;
    const agreed = await new Promise<boolean>((answer) =>
      show(
        closedZonePrompt(
          zone,
          [],
          "send",
          () => answer(true),
          () => answer(false),
        ),
      ),
    );
    if (agreed && current()) {
      confirmation.zoneId = zone.zoneId;
      return write(zone.zoneId);
    }
  }
}

export function renderLateSendPrompts(
  prompt: LateSendPrompt | null,
  approval: LateSendApprovalPrompt | null,
  actions: {
    close: (prompt: LateSendPrompt, action: LateSendChoice) => void;
    approve: (prompt: LateSendApprovalPrompt, detail: OverrideConfirmDetail) => void;
    cancelApproval: (prompt: LateSendApprovalPrompt) => void;
  },
) {
  return html`
    ${leavingSheet(
      prompt === null
        ? nothing
        : html`<till-late-send-dialog
            .check=${prompt.check}
            .dishes=${prompt.dishes}
            .periodNames=${prompt.periodNames}
            .stations=${prompt.stations ?? []}
            .rest=${prompt.rest !== undefined}
            .purpose=${prompt.purpose}
            .closedZone=${prompt.closedZone}
            @wt-late-send-agreed=${() => actions.close(prompt, "agree")}
            @wt-late-send-removed=${() => actions.close(prompt, "remove")}
            @wt-late-send-rest=${() => actions.close(prompt, "rest")}
            @wt-late-send-cancelled=${() => actions.close(prompt, "cancel")}
          ></till-late-send-dialog>`,
    )}
    ${
      approval === null
        ? nothing
        : html`<till-supervisor-override-dialog
            data-late-send-approval
            .authorizers=${approval.authorizers}
            .error=${approval.error}
            @override-confirm=${(event: CustomEvent<OverrideConfirmDetail>) => {
              event.stopPropagation();
              actions.approve(approval, event.detail);
            }}
            @override-cancel=${(event: Event) => {
              event.stopPropagation();
              actions.cancelApproval(approval);
            }}
          ></till-supervisor-override-dialog>`
    }
  `;
}
