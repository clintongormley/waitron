import { expect, it, vi } from "vitest";
import { createCustomerMenuApp } from "../customer-menu-public.js";
import { guestBuild } from "../testing/guest-build.js";
import type { BookingRead, BookingView } from "./routes.js";

const key = "a.private-link_123";
const department = { name: "Restaurant", address: "sol", today: "2027-01-09", nextForTwo: null };
const place = {
  venue: {
    name: "Garden </script>",
    phone: null,
    address: "1 Main Street",
    timeZone: "Europe/Madrid",
  },
  languages: ["en", "es"],
  departments: [department],
  otherOffers: false,
  state: "paused",
  message: "",
  zones: [{ id: "room", name: "Room" }],
  largestParty: 8,
  lateMinutes: 15,
  today: "2027-01-09",
  furthest: "2027-02-28",
  next: null,
} as const;
const days = { "2027-01-10": "open", "2027-01-11": "full" } as const;
const time = {
  businessDay: "2027-01-10",
  date: "2027-01-11",
  time: "00:15",
  zoneIds: ["room"],
  until: null,
  open_ended: true,
  asks: "notice",
  asksLimit: 2,
  sitting: true,
  part: "evening",
  period: "Dinner",
} as const;
async function fixture(enabled = true, serving = () => true, allowed = true) {
  const read = vi.fn<BookingView["read"]>(async (query: BookingRead) => {
    if (query.address && query.address !== "sol") return null;
    if (query.key && query.key !== key)
      return query.key === "ended-private-key"
        ? ("booking.link_ended" as const)
        : ("pass.invalid" as const);
    if (query.kind === "times") return [{ ...time, tableIds: ["private"] }];
    if (query.kind === "days") return { ...days, "2027-01-12": "closed" as const };
    return { ...place, staffNotes: "private" };
  });
  const unused = async () => Promise.reject(new Error("not a read"));
  const saving = { book: unused, open: unused, change: unused, cancel: unused };
  const app = createCustomerMenuApp(
    await guestBuild(),
    {
      read: async () => ({
        frontStyle: undefined,
        menus: new Map(),
        photos: new Map(),
        fonts: new Set<string>(),
        previews: new Map(),
        venueName: "",
        venueAddress: null,
      }),
      readPhoto: async () => null,
      readFont: async () => null,
      ordering: { zoneId: "garden", read: async () => ({ menuVersionId: "lunch" }) },
      booking: enabled ? { read, ready: serving, ...saving } : undefined,
    },
    async () => allowed,
    () => {},
    undefined,
    async () => "https://guest.example",
  );
  return { app, read };
}
const times = "/_book/api/times/sol?party=4&day=2027-01-10";
const dates = "/_book/api/days/sol?from=2027-01-10&to=2027-01-11&party=4&zone=room";
const info = "/_book/api/place/sol";
const pages = ["/book", "/es/reservar/sol", "/_book/sol", "/_book/b/" + key];

it("keeps all reads hidden until enabled and admitted", async () => {
  for (const { app, read } of [await fixture(false), await fixture(true, () => true, false)]) {
    for (const path of [...pages, info, dates, times])
      expect((await app.request(path)).status).toBe(404);
    expect(read).not.toHaveBeenCalled();
  }
});
it("serves paused departments in the menu shell without reflecting a private key", async () => {
  const { app } = await fixture();
  for (const path of pages) {
    const response = await app.request(path);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    const html = await response.text();
    expect(html).toContain('"bookingDepartments":[');
    expect(html).not.toContain("Garden </script>");
    if (path.includes("/sol")) expect(html).toContain('"booking":"sol"');
    if (path.startsWith("/es/")) expect(html).toContain('lang="es"');
  }
  const link = await app.request("/_book/b/" + key);
  expect(link.headers.get("x-robots-tag")).toBe("noindex");
  expect(await link.text()).toEqual(
    await (await app.request("/_book/b/another-key-123456")).text(),
  );
});
it("returns only public fields and forwards language and the change key", async () => {
  const { app, read } = await fixture();
  const headers = { "accept-language": "es", authorization: "Bearer " + key };
  expect(await (await app.request(info)).json()).toEqual(place);
  for (const [path, answer] of [
    [dates, days],
    [times, [time]],
  ] as const) {
    const response = await app.request(path, { headers });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual(answer);
  }
  expect(read).toHaveBeenCalledWith({
    kind: "days",
    address: "sol",
    language: "es",
    party: 4,
    zone: "room",
    from: "2027-01-10",
    to: "2027-01-11",
    key,
  });
  expect(read).toHaveBeenCalledWith({
    kind: "times",
    address: "sol",
    language: "es",
    party: 4,
    day: "2027-01-10",
    key,
  });
});
it.each([
  ["Bearer ended-private-key", 410, "booking.link_ended"],
  ["Bearer wrong-private-key", 401, "pass.invalid"],
  ["Basic xyz", 401, "pass.invalid"],
] as const)(
  "never falls back to public availability for %s",
  async (authorization, status, code) => {
    const { app } = await fixture();
    const response = await app.request(times, { headers: { authorization } });
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ error: { code, params: {} } });
  },
);
it.each([
  times.replace("2027", "0001"),
  dates.replaceAll("2027", "0001"),
  times + "&party=4",
  times + "&extra=x",
  times + "&zone=",
  times.replace("=4", "=4.5"),
  times.replace("=4", "=0"),
  times.replace("01-10", "02-30"),
  dates.replace("01-11", "02-10"),
  dates.replace("01-11", "01-09"),
  info + "?key=x",
])("rejects malformed or oversized reads before asking for availability: %s", async (path) => {
  const { app, read } = await fixture();
  const response = await app.request(path);
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ error: { code: "request.invalid" } });
  expect(read).not.toHaveBeenCalled();
});
it("accepts 31 inclusive dates, refuses unknown departments and serves only GET", async () => {
  const { app } = await fixture();
  expect((await app.request(dates.replace("01-11", "02-09"))).status).toBe(200);
  for (const path of [
    "/book/other",
    "/_book/b/short",
    "/_book/api/bookings",
    "/_book/sol-",
    "/_book/api/place/other",
  ]) {
    const response = await app.request(path);
    expect(response.status).toBe(404);
  }
  for (const method of ["HEAD", "POST"])
    expect((await app.request(times, { method })).status).toBe(404);
});
it("refuses a clock hold both before and during a read", async () => {
  let ready = false;
  const { app, read } = await fixture(true, () => ready);
  expect((await app.request(info)).status).toBe(503);
  expect(read).not.toHaveBeenCalled();
  ready = true;
  read.mockImplementationOnce(async () => {
    ready = false;
    return days;
  });
  expect((await app.request(dates)).status).toBe(503);
});
it("limits simultaneous booking reads separately and releases a place after completion", async () => {
  const { app, read } = await fixture();
  let release!: () => void;
  const wait = new Promise<typeof days>((resolve) => {
    release = () => resolve(days);
  });
  read.mockImplementation(() => wait);
  const first = app.request(dates);
  const second = app.request(dates);
  try {
    const busy = await app.request(times);
    expect(busy.status).toBe(429);
    expect(busy.headers.get("retry-after")).toBe("1");
    expect((await app.request("/_customer-menu/favicon.svg")).status).toBe(200);
  } finally {
    release();
    await Promise.all([first, second]);
  }
  expect((await app.request(dates)).status).toBe(200);
});

it("hides an unconfigured venue and keeps existing links when switched off", async () => {
  const { app, read } = await fixture();
  read.mockResolvedValueOnce({ ...place, departments: [] });
  expect((await app.request(info)).status).toBe(404);
  read.mockResolvedValueOnce({ ...place, state: "off" });
  expect((await app.request("/_book/b/" + key)).status).toBe(200);
});
it("serves the venue's privacy link and timed stays without exposing the table or profile", async () => {
  const { app, read } = await fixture();
  const privacyNoticeUrl = "https://example.com/privacy";
  const next = { at: "2027-02-01T09:00:00Z", from: "2027-03-01", to: "2027-03-31" };
  const departmentWithTime = { ...department, nextForTwo: { date: "2027-01-10", time: "20:30" } };
  const active = { ...place, departments: [departmentWithTime], privacyNoticeUrl, next };
  read.mockResolvedValueOnce(active);
  expect(await (await app.request(info)).json()).toEqual(active);
  const timed = {
    ...time,
    until: "01:45",
    open_ended: false,
    sitting: false,
    asks: null,
    asksLimit: null,
  };
  const staffTime = { ...timed, profile: "private", table: "private" };
  read.mockResolvedValueOnce([staffTime]);
  expect(await (await app.request(times)).json()).toEqual([timed]);
});
it("keeps oversized replies and errors out of the guest response", async () => {
  const { app, read } = await fixture();
  read.mockResolvedValueOnce({ ...place, message: "x".repeat(2 * 1024 * 1024) });
  expect((await app.request(info)).status).toBe(503);
  read.mockRejectedValueOnce(new Error(key));
  const failed = await app.request(times, { headers: { authorization: "Bearer " + key } });
  expect(failed.status).toBe(503);
  expect(await failed.json()).toEqual({ error: { code: "venue.unavailable", params: {} } });
});

it("keeps the menu and order quotas separate from bookings", async () => {
  const { app } = await fixture();
  const now = vi.spyOn(performance, "now").mockReturnValue(100);
  try {
    for (let i = 0; i < 120; i++) expect((await app.request(dates)).status).toBe(200);
    expect((await app.request(dates)).status).toBe(429);
    expect((await app.request("/_customer-menu/favicon.svg")).status).toBe(200);
    expect(
      (
        await app.request("/_order/api/live/garden", {
          headers: { origin: "https://guest.example" },
        })
      ).status,
    ).toBe(200);
  } finally {
    now.mockRestore();
  }
});
