import type {
  BookingRead as GuestRead,
  BookingPlace as Place,
  BookingTime as Time,
  BookingDays as Days,
} from "@waitron/module";
import { isCalendarDate, isCustomerMenuAddress, isValidGuestCount } from "@waitron/shared";
import { isLocalDate } from "@waitron/venue-service";
import type { Context } from "hono";
import type { menuShell } from "../customer-menu-public-shell.js";
import type { cancelBooking, changeBooking, placeBooking, readBooking } from "./send.js";
import { publicPlace, publicTime } from "./view.js";

/** `key` is as the guest sent it, unchecked. */
export type BookingRead = Omit<GuestRead, "changing"> & { key?: string };

export interface BookingView {
  ready: () => boolean;
  read: (
    query: BookingRead,
  ) => Promise<Place | Days | readonly Time[] | null | "pass.invalid" | "booking.link_ended">;
  book: (body: unknown) => ReturnType<typeof placeBooking>;
  open: (key: string) => ReturnType<typeof readBooking>;
  change: (key: string, body: unknown) => ReturnType<typeof changeBooking>;
  cancel: (key: string, body: unknown) => ReturnType<typeof cancelBooking>;
}

const link = /^[a-zA-Z0-9._-]{16,512}$/;
function parse(url: URL, page?: { language?: string; address?: string }): BookingRead | undefined {
  if (page) return { kind: "page", language: page.language, address: page.address };
  const [, prefix, part, address, extra] = url.pathname.split("/");
  if (prefix !== "_book" || !part) return;
  if (address === undefined && isCustomerMenuAddress(part)) return { kind: "page", address: part };
  if (part === "b" && extra === undefined && address && link.test(address)) return { kind: "page" };
  const api = /^\/_book\/api\/(place|days|times)\/([^/]+)$/.exec(url.pathname);
  if (api && isCustomerMenuAddress(api[2]!))
    return { kind: api[1] as BookingRead["kind"], address: api[2] };
  return;
}
/** The key a request carries, if it has the form of one. */
export function readKey(c: Context) {
  const key = /^Bearer (.+)$/i.exec(c.req.header("authorization") ?? "")?.[1];
  return key !== undefined && link.test(key) ? key : undefined;
}
export async function bookingReply(
  c: Context,
  view: BookingView,
  page: { language?: string; address?: string } | undefined,
  render: ReturnType<typeof menuShell>["renderMenu"],
  style: () => Promise<object | undefined>,
  reply: (data: string, type: string, cache: string) => Response,
  unavailable: () => Response,
) {
  const missing = () => c.json({ error: { code: "booking.not_offered", params: {} } }, 404);
  const invalid = (field: string) =>
    c.json({ error: { code: "request.invalid", params: { field } } }, 400);
  const denied = () => c.json({ error: { code: "pass.invalid", params: {} } }, 401);
  const url = new URL(c.req.url);
  const query = parse(url, page);
  if (!query) return missing();
  if (!view.ready()) return unavailable();
  if (query.kind !== "page") {
    query.language = c.req.header("accept-language");
    const params = url.searchParams;
    const fields = query.kind === "days" ? ["from", "to"] : ["day"];
    for (const field of params.keys()) {
      if (
        query.kind === "place" ||
        !["party", "zone", ...fields].includes(field) ||
        params.getAll(field).length !== 1
      )
        return invalid("query");
    }
    if (query.kind !== "place") {
      const party = params.get("party") ?? "";
      if (!/^[1-9]\d*$/.test(party) || !isValidGuestCount(Number(party))) return invalid("party");
      query.party = Number(party);
      const zone = params.get("zone");
      if (zone !== null) {
        if (!/^[\w-]{1,63}$/.test(zone)) return invalid("zone");
        query.zone = zone;
      }
      for (const field of fields) if (!isLocalDate(params.get(field))) return invalid(field);
      if (query.kind === "times") query.day = params.get("day")!;
      else {
        query.from = params.get("from")!;
        query.to = params.get("to")!;
        if (query.to < query.from || Date.parse(query.to) - Date.parse(query.from) > 30 * 86400000)
          return invalid("to");
      }
      if (c.req.header("authorization") !== undefined) {
        const key = readKey(c);
        if (!key) return denied();
        query.key = key;
      }
    }
  }
  const result = await view.read(query);
  if (!view.ready()) return unavailable();
  if (!result) return missing();
  if (result === "pass.invalid") return denied();
  if (result === "booking.link_ended") return c.json({ error: { code: result, params: {} } }, 410);
  const json = (data: object) => reply(JSON.stringify(data), "application/json", "no-store");
  if (Array.isArray(result)) return json(result.map(publicTime));
  if (query.kind === "days") {
    const { from, to } = query;
    return json(
      Object.fromEntries(
        Object.entries(result).filter(
          ([date]) => isCalendarDate(date) && date >= from! && date <= to!,
        ),
      ),
    );
  }
  if (!("venue" in result)) return unavailable();
  const place = publicPlace(result as Place);
  if (!place.departments.length) return missing();
  if (query.kind === "place") return json(place);
  const { languages, departments, venue } = place;
  const language = query.language ?? languages[0];
  if (!language || !languages.includes(language)) return missing();
  const front = {
    name: venue.name,
    address: venue.address,
    language,
    languages,
    defaultLanguage: languages[0],
    bookingDepartments: departments,
    menus: [],
    ...(await style()),
  };
  if (!view.ready()) return unavailable();
  return reply(
    render(language, venue.name, "", { booking: query.address, front }),
    "text/html; charset=UTF-8",
    "no-store",
  );
}
