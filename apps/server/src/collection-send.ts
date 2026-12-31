import type { KeyRing } from "@waitron/credentials";
import {
  newId,
  serviceCommands,
  withTransaction,
  type Database,
  type Transaction,
} from "@waitron/db";
import { AppError, hasCode, isUuid, isValidEmail } from "@waitron/shared";
import { collectionDepartments, readCollectionTimes } from "@waitron/venue-service";

import { createOrderKey } from "./collection-key.js";
import { checkCollectionAt } from "./collection-order.js";
import { guestBasket, only } from "./guest-order.js";
import { invalid, object } from "./menu-request-fields.js";
import { isIsoTime } from "./mirror-bundle-fetch.js";
import { runServiceCommand } from "./parties.js";
import type { TradingContext } from "./trading-context.js";
import "./errors.js";

export interface CollectionDeps {
  db: Database;
  cfg: TradingContext;
  now: () => Date;
}

export interface CollectionRefusal {
  status: 400 | 401 | 404 | 409 | 410 | 503;
  error: { code: string; params: object };
}

class Refusal extends Error {
  constructor(readonly reply: CollectionRefusal) {
    super("Guest order refused");
  }
}

export function refuse(status: CollectionRefusal["status"], code: string, params: object): never {
  throw new Refusal({ status, error: { code, params } });
}

export async function answer<T>(work: () => Promise<T>): Promise<T | CollectionRefusal> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof Refusal) return error.reply;
    if (!(error instanceof AppError)) throw error;
    const { code, params } = error;
    const badRequest = (field: unknown): CollectionRefusal => ({
      status: 400,
      error: { code: "request.invalid", params: { field } },
    });
    if (hasCode(error, "bill.reopened_away"))
      return {
        status: 409,
        error: {
          code: "bill.closed",
          params: { billId: error.params.workingOrderId, reason: error.code },
        },
      };
    if (code === "submission.id_reused") return { status: 409, error: { code, params } };
    if (code === "sale.total_exceeds_simplified_limit") return badRequest("dishes");
    if (["management.request_invalid", "options.invalid", "extras.invalid"].includes(code))
      return badRequest(params.field);
    throw error;
  }
}

export function submissionIdOf(value: unknown): string {
  if (typeof value !== "string" || !isUuid(value) || /[A-F]/.test(value)) invalid("submissionId");
  return value;
}

/** A guest's text trimmed; empty for what is no text. */
export const trimmed = (text: unknown) => (typeof text === "string" ? text.trim() : "");

/** A guest's name on one line. */
export const guestName = (name: unknown) =>
  trimmed(name)
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, " ")
    .trim();

function parse(value: unknown, sending: boolean) {
  const body = object(value, "body");
  const { submissionId, collection, ...rest } = body;
  const { at, name, email, language, departmentId, ...unknown } = object(collection, "collection");
  only(unknown, []);
  if (
    departmentId !== undefined &&
    (typeof departmentId !== "string" || !isUuid(departmentId) || /[A-F]/.test(departmentId))
  )
    invalid("departmentId");
  const basket = guestBasket(rest);
  const needed = (given: unknown) => sending || given !== undefined;
  if (needed(submissionId)) submissionIdOf(submissionId);
  const wantedAt = typeof at === "string" ? at.replace(/(:\d\d)Z$/, "$1.000Z") : at;
  if (wantedAt !== null && !isIsoTime(wantedAt)) invalid("at");
  const guest = { name: guestName(name), email: trimmed(email) };
  if (needed(name) && (!guest.name || [...guest.name].length > 80)) invalid("name");
  if (needed(email) && (guest.email.length > 320 || !isValidEmail(guest.email))) invalid("email");
  if (typeof language !== "string" || !/^[a-zA-Z0-9-]{2,35}$/.test(language)) invalid("language");
  return {
    body,
    submissionId: submissionId as string,
    input: { wantedAt, basket, departmentId },
    guest: { ...guest, language },
  };
}

/** The refusal of a malformed body, so that one never takes a work place. */
export const collectionShape = (value: unknown, sending: boolean) =>
  answer(async () => void parse(value, sending));

export function collectionClosed(day: Awaited<ReturnType<typeof readCollectionTimes>>) {
  if (day.pause) return day.pause;
  if (!day.times.length && !day.full.length)
    return { state: day.enabled ? "closed" : "off", opensAt: day.reopensAt };
  return null;
}

async function quote(
  tx: Transaction,
  { cfg, now }: CollectionDeps,
  input: ReturnType<typeof parse>["input"],
  send?: Parameters<typeof checkCollectionAt>[5],
) {
  const at = now();
  let { departmentId } = input;
  if (departmentId === undefined) {
    const choices = await collectionDepartments(tx);
    if (choices.length > 1) invalid("departmentId");
    departmentId = choices[0]?.departmentId;
  }
  const day = await readCollectionTimes(tx, at, { live: false, departmentId });
  const closed = collectionClosed(day);
  if (closed) refuse(409, "ordering.not_open", closed);
  const checked = await checkCollectionAt(tx, cfg, day, input, at, send);
  const { total, differences } = checked.quote;
  // Online payment refuses a bill of nothing, so its place would be held for no one.
  if (total === "0.00" && differences.every((d) => d.what === "price")) invalid("dishes");
  return checked;
}

export function checkCollection(deps: CollectionDeps, value: unknown) {
  return answer(async () => {
    const { input } = parse(value, false);
    return deps.db.withReadTransaction(async (tx) => (await quote(tx, deps, input)).quote);
  });
}

export function placeCollectionOrder(
  deps: CollectionDeps & { ring: KeyRing; serving: () => boolean },
  value: unknown,
) {
  return answer(async () => {
    const { body, submissionId, input, guest } = parse(value, true);
    return withTransaction(deps.db, async (tx) => {
      // The box can step down while this waits for the write lock.
      if (!deps.serving()) refuse(503, "venue.unavailable", {});
      const { workingOrderId } = await runServiceCommand(
        tx,
        { kind: "guest" },
        submissionId,
        "guest.collection",
        body,
        async () => {
          const orderId = newId();
          const checked = await quote(tx, deps, input, { orderId, guest });
          // Thrown, because whatever this returns is kept as the answer to a repeat.
          if (!checked.order) refuse(409, "order.changed", checked.quote);
          if (input.wantedAt !== null) {
            const { menuVersionId, lines } = input.basket;
            const value = {
              wantedAt: input.wantedAt,
              menuVersionId,
              lines: lines.map(({ quantity, setMenuId, picks }) => ({
                quantity,
                setMenuId,
                picks,
              })),
            };
            await tx.insert(serviceCommands).values({
              scopeKind: "bill",
              scopeId: orderId,
              submissionId: "collection:basket",
              kind: "collection.basket",
              fingerprint: "",
              result: { value },
            });
          }
          return { workingOrderId: orderId };
        },
      );
      return { workingOrderId, orderKey: await createOrderKey(tx, deps.ring, workingOrderId) };
    });
  });
}
