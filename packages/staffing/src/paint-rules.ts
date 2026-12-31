import { AppError, isUuid } from "@waitron/shared";
import { MAX_HEADCOUNT, STEP_TIME } from "./block-model.js";
import { blockFitsDay, minuteOfServiceDay, type AreaRef, type StaffingBlock } from "./slots.js";
import "./errors.js";

const invalid = (field: string) => new AppError("staffing.invalid", { field });
const BLOCK_KEYS = new Set([
  "staffRoleId",
  "headcount",
  "startsAt",
  "endsAt",
  "setupMinutes",
  "cleanupMinutes",
  "setupNote",
  "cleanupNote",
]);
const AREA_KEYS = new Set(["kind", "id"]);

export function record(
  value: unknown,
  field: string,
  keys: ReadonlySet<string>,
): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw invalid(field);
  const unknown = Object.keys(value).find((key) => !keys.has(key));
  if (unknown !== undefined) throw invalid(`${field}.${unknown}`);
  return value as Record<string, unknown>;
}

export function uuid(value: unknown, field: string): string {
  if (typeof value !== "string" || !isUuid(value)) throw invalid(field);
  return value.toLowerCase();
}

function stepTime(value: unknown, field: string): string {
  if (typeof value !== "string" || !STEP_TIME.test(value)) throw invalid(field);
  return value;
}

export function assertBlockFitsDay(block: StaffingBlock, field: string, cutover: string): void {
  if (!blockFitsDay(block, cutover)) throw invalid(`${field}.endsAt`);
}

function parseBlock(value: unknown, field: string, cutover?: string): StaffingBlock {
  const raw = record(value, field, BLOCK_KEYS);
  const staffRoleId = uuid(raw.staffRoleId, `${field}.staffRoleId`);
  const { headcount } = raw;
  if (
    typeof headcount !== "number" ||
    !Number.isInteger(headcount) ||
    headcount < 1 ||
    headcount > MAX_HEADCOUNT
  )
    throw invalid(`${field}.headcount`);
  const startsAt = stepTime(raw.startsAt, `${field}.startsAt`);
  const endsAt = stepTime(raw.endsAt, `${field}.endsAt`);
  const block: StaffingBlock = { staffRoleId, headcount, startsAt, endsAt };
  let remaining = minuteOfServiceDay(endsAt, startsAt);
  for (const key of ["setupMinutes", "cleanupMinutes"] as const) {
    const minutes = raw[key];
    if (minutes === undefined) continue;
    if (typeof minutes !== "number" || minutes % 15 !== 0 || minutes < 0 || minutes > remaining)
      throw invalid(`${field}.${key}`);
    block[key] = minutes;
    remaining -= minutes;
  }
  for (const key of ["setupNote", "cleanupNote"] as const) {
    const note = raw[key];
    if (note === undefined) continue;
    if (typeof note !== "string") throw invalid(`${field}.${key}`);
    if (note.trim()) block[key] = note.trim();
  }
  if (cutover !== undefined) assertBlockFitsDay(block, field, cutover);
  return block;
}

/** A day's painted blocks from a request body. A dated save checks the bounds once it has the date. */
export function parseBlocks(value: unknown, field: string, cutover?: string): StaffingBlock[] {
  if (!Array.isArray(value)) throw invalid(field);
  return value.map((item, index) => parseBlock(item, `${field}.${index}`, cutover));
}

export function parseArea(value: unknown, field: string): AreaRef {
  const raw = record(value, field, AREA_KEYS);
  if (raw.kind !== "department" && raw.kind !== "station") throw invalid(`${field}.kind`);
  return { kind: raw.kind, id: uuid(raw.id, `${field}.id`) };
}
