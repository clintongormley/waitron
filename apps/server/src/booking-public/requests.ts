import type { Context } from "hono";
import type { CollectionRefusal } from "../collection-send.js";
import { readKey, type BookingView } from "./routes.js";
import { bookingShape, cancelShape, changeShape } from "./send.js";

type Ask = "book" | "open" | "change" | "cancel";
type Places = { active: number; count: number; windowUntil: number };

const asks = new Map<string, Ask>([
  ["POST /_book/api/bookings", "book"],
  ["GET /_book/api/booking", "open"],
  ["POST /_book/api/booking/change", "change"],
  ["POST /_book/api/booking/cancel", "cancel"],
]);

const shapes = { book: bookingShape, change: changeShape, cancel: cancelShape };

export const bookingAsk = (method: string, pathname: string) => asks.get(`${method} ${pathname}`);

export async function bookingRequest(
  c: Context,
  ask: Ask,
  view: BookingView,
  places: Places,
  gate: {
    publicOrigin: ((origin?: string) => Promise<string | undefined>) | undefined;
    readOrderBody: (maxBytes: number) => Promise<Response | { body: unknown }>;
    waitForPass: (key: string, kind: "post" | "read") => number;
    takeCollectionPlace: (places: Places) => number;
    busy: (seconds: number) => Response;
    unavailable: () => Response;
  },
) {
  const { busy, unavailable } = gate;
  const answer = async (work: Promise<object | CollectionRefusal>) => {
    const result = await work;
    if (!view.ready()) return unavailable();
    if (!("error" in result)) return c.json(result, ask === "book" ? 201 : 200);
    return result.status === 503 ? unavailable() : c.json({ error: result.error }, result.status);
  };
  if (!view.ready()) return unavailable();
  const origin = c.req.header("origin");
  // A browser names no site when it reads from its own.
  const ownRead = ask === "open" && origin === undefined;
  if (!ownRead && (!origin || origin !== (await gate.publicOrigin?.(origin))))
    return c.json({ error: { code: "request.foreign", params: {} } }, 403);
  const key = ask === "book" ? "" : readKey(c);
  if (key === undefined) return c.json({ error: { code: "pass.invalid", params: {} } }, 401);
  if (ask === "open") {
    const wait = gate.waitForPass(key, "read");
    return wait ? busy(wait) : answer(view.open(key));
  }
  const parsed = await gate.readOrderBody(65536);
  if (parsed instanceof Response) return parsed;
  const { body } = parsed;
  if (ask !== "book") {
    const wait = gate.waitForPass(key, "post");
    if (wait) return busy(wait);
  }
  const malformed = await shapes[ask](body);
  if (malformed) return c.json({ error: malformed.error }, malformed.status);
  const wait = gate.takeCollectionPlace(places);
  if (wait) return busy(wait);
  try {
    return await answer(ask === "book" ? view.book(body) : view[ask](key, body));
  } finally {
    places.active--;
  }
}
