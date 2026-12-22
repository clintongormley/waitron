import { ticketState, workingOrderStatus } from "@waitron/db";
import { requireBodyUuid } from "@waitron/server-kit";
import type { CancellationContext } from "./line-cancel-context.js";
import type { CancelItemAsk } from "./line-cancel.js";
import { invalid } from "./bill-allocation.js";
import { parseDrawerOverride } from "./till-request-fields.js";

function oneOf<T extends string>(value: unknown, choices: readonly T[], field: string): T {
  if (typeof value !== "string" || !choices.includes(value as T)) throw invalid(field);
  return value as T;
}

export function parseCancellationContext(raw: unknown): CancellationContext {
  const field = "expectedContext";
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) throw invalid(field);
  const value = raw as Record<string, unknown>;
  if (!Array.isArray(value.components) || value.components.length === 0) throw invalid(field);
  const quantity = (value: unknown, nullable = false) => {
    if (nullable && value === null) return null;
    if (typeof value !== "string" || !/^\d{1,12}\.\d{3}$/.test(value)) throw invalid(field);
    return value;
  };
  const components = value.components.map((raw: unknown) => {
    if (raw === null || typeof raw !== "object" || Array.isArray(raw)) throw invalid(field);
    const item = raw as Record<string, unknown>;
    const time = (value: unknown) => {
      if (value !== null && (typeof value !== "string" || !Number.isFinite(Date.parse(value))))
        throw invalid(field);
      return value as string | null;
    };
    return {
      id: item.id === null ? null : requireBodyUuid(item.id, field).toLowerCase(),
      lineId: requireBodyUuid(item.lineId, field).toLowerCase(),
      state: item.state === null ? null : oneOf(item.state, ticketState.enumValues, field),
      firedAt: time(item.firedAt),
      ...(item.holdPaperQueued === true ? { holdPaperQueued: true } : {}),
      requestedAt: time(item.requestedAt),
      stationId:
        item.stationId === null ? null : requireBodyUuid(item.stationId, field).toLowerCase(),
      quantity: quantity(item.quantity)!,
      kitchenQuantity: quantity(item.kitchenQuantity, true),
      servedQuantity: quantity(item.servedQuantity)!,
      cancelledQuantity: quantity(item.cancelledQuantity)!,
    };
  });
  return {
    billStatus: oneOf(value.billStatus, workingOrderStatus.enumValues, field),
    stage: oneOf(value.stage, ["not_started", "started"], field),
    components,
  };
}

/** The free items a Cancel and refund names as coming back with it, by line id; absent when unsent. */
export function parseWithFree(raw: unknown): string[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) throw invalid("withFree");
  return raw.map((id: unknown) => requireBodyUuid(id, "withFree").toLowerCase());
}

type Body = Record<string, unknown>;

export function parseOutcome(body: Body): CancelItemAsk["outcome"] {
  return oneOf(body.outcome, ["remove_charge", "keep_charge"], "outcome");
}

export function parseFlag(
  body: Body,
  field: "preparationStarted" | "refundHandoff" | "closeConfirmed",
): boolean | undefined {
  const value = body[field];
  if (value !== undefined && typeof value !== "boolean") throw invalid(field);
  return value;
}

export function parseNote(body: Body): string | undefined {
  if (body.note !== undefined && (typeof body.note !== "string" || body.note.length > 500))
    throw invalid("note");
  return body.note;
}

export function parseApprover(body: Body): CancelItemAsk["approver"] {
  if (
    body.approver !== undefined &&
    (body.approver === null || typeof body.approver !== "object" || Array.isArray(body.approver))
  )
    throw invalid("approver");
  const approver = parseDrawerOverride(
    body.approver as { personId?: unknown; pin?: unknown } | undefined,
  );
  return approver === undefined
    ? undefined
    : { ...approver, personId: approver.personId.toLowerCase() };
}

export function parseReasonId(body: Body): string | undefined {
  return body.reasonId === undefined
    ? undefined
    : requireBodyUuid(body.reasonId, "reasonId").toLowerCase();
}

export function parseLineIds(body: Body): string[] | undefined {
  if (
    body.lineIds !== undefined &&
    (!Array.isArray(body.lineIds) || body.lineIds.some((id) => typeof id !== "string"))
  )
    throw invalid("lineIds");
  return (body.lineIds as string[] | undefined)?.map((id) =>
    requireBodyUuid(id, "lineIds").toLowerCase(),
  );
}

const MAX_DISHES = 100;

/**
 * Between 1 and {@link MAX_DISHES} dishes, each named by its line or by every portion line of its
 * till row, no line named twice; `parse` reads what else each dish carries.
 */
export function parseDishList<T extends object>(
  raw: unknown,
  parse: (dish: Body) => T,
): (T & { lineId: string; lineIds?: string[] })[] {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_DISHES) throw invalid("dishes");
  const dishes = raw.map((item: unknown) => {
    if (item === null || typeof item !== "object" || Array.isArray(item)) throw invalid("body");
    const dish = item as Body;
    const lineIds = parseLineIds(dish);
    const lineId = requireBodyUuid(dish.lineId, "lineId").toLowerCase();
    if (lineIds !== undefined && !lineIds.includes(lineId)) throw invalid("lineIds");
    return {
      lineId,
      ...(lineIds === undefined ? {} : { lineIds }),
      ...parse(dish),
    };
  });
  const named = dishes.flatMap(({ lineId, lineIds }) => lineIds ?? [lineId]);
  if (new Set(named).size !== named.length) throw invalid("dishes");
  return dishes;
}
