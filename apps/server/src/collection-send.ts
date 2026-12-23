import type { KeyRing } from "@waitron/credentials";
import { newId, withTransaction, type Database, type Transaction } from "@waitron/db";
import { AppError, isUuid, isValidEmail } from "@waitron/shared";
import { readCollectionTimes } from "@waitron/venue-service";

import { createOrderKey } from "./collection-key.js";
import { checkCollectionAt } from "./collection-order.js";
import { GUEST_ORDER_SCOPE, guestBasket, only } from "./guest-order.js";
import { invalid, object } from "./menu-request-fields.js";
import { runServiceCommand } from "./parties.js";
import type { TradingContext } from "./trading-context.js";
import "./errors.js";

export interface CollectionDeps {
  db: Database;
  cfg: TradingContext;
  now: () => Date;
}

export interface CollectionRefusal {
  status: 400 | 409 | 503;
  error: { code: string; params: object };
}

class Refusal extends Error {
  constructor(readonly reply: CollectionRefusal) {
    super("Collection order refused");
  }
}

function refuse(status: CollectionRefusal["status"], code: string, params: object): never {
  throw new Refusal({ status, error: { code, params } });
}

async function answer<T>(work: () => Promise<T>): Promise<T | CollectionRefusal> {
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
    if (code === "submission.id_reused") return { status: 409, error: { code, params } };
    if (code === "sale.total_exceeds_simplified_limit") return badRequest("dishes");
    if (["management.request_invalid", "options.invalid", "extras.invalid"].includes(code))
      return badRequest(params.field);
    throw error;
  }
}

function parse(value: unknown, sending: boolean) {
  const body = object(value, "body");
  const { submissionId, collection, ...basket } = body;
  const { at, name, email, language, ...unknown } = object(collection, "collection");
  only(unknown, []);
  guestBasket(basket);
  const needed = (given: unknown) => sending || given !== undefined;
  if (
    needed(submissionId) &&
    (typeof submissionId !== "string" || !isUuid(submissionId) || /[A-F]/.test(submissionId))
  )
    invalid("submissionId");
  if (at !== null && (typeof at !== "string" || !at.endsWith("Z") || Number.isNaN(Date.parse(at))))
    invalid("at");
  const trimmed = typeof name === "string" ? name.trim() : "";
  if (needed(name) && (!trimmed || trimmed.length > 80)) invalid("name");
  if (needed(email) && (typeof email !== "string" || !isValidEmail(email))) invalid("email");
  if (typeof language !== "string" || !language || language.length > 35) invalid("language");
  return {
    body,
    submissionId: submissionId as string,
    input: { wantedAt: at === null ? null : new Date(at).toISOString(), basket },
    guest: { name: trimmed, email: email as string, language },
  };
}

async function quote(
  tx: Transaction,
  { cfg, now }: CollectionDeps,
  input: ReturnType<typeof parse>["input"],
  send?: Parameters<typeof checkCollectionAt>[5],
) {
  const at = now();
  const day = await readCollectionTimes(tx, at, { productIds: [] });
  if (!day || !(day.times.length || day.full.length))
    refuse(409, "ordering.not_open", {
      state: day ? "closed" : "off",
      opensAt: day?.reopensAt ?? null,
    });
  return checkCollectionAt(tx, cfg, day, input, at, send);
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
        GUEST_ORDER_SCOPE,
        submissionId,
        "guest.collection",
        body,
        async () => {
          const orderId = newId();
          const checked = await quote(tx, deps, input, { orderId, guest });
          // Thrown, because whatever this returns is kept as the answer to a repeat.
          if (!checked.order) refuse(409, "order.changed", checked.quote);
          return { workingOrderId: orderId };
        },
      );
      return { workingOrderId, orderKey: await createOrderKey(tx, deps.ring, workingOrderId) };
    });
  });
}
