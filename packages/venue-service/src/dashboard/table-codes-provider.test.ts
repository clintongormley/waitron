import { LiveData, type DashboardRequest, type TableCodesView } from "@waitron/dashboard-kit";
import { afterEach, expect, it, vi } from "vitest";
import { tableCodes } from "./table-codes.js";

const ORDERING = "/management-api/venue-service/table-ordering";
const SETS = "/management-api/venue-service/floor-plan-sets";
const MONTH = "/management-api/venue-service/opening-hours/month?month=";
const CLOUD = "/management-api/table-codes/address";
const APPROVAL = "/management-api/table-codes/approval";
const PAYMENT = "/management-api/table-codes/payment";

afterEach(() => vi.useRealTimers());

const bar = { id: "bar-till", name: "Bar till", profile: "Counter tills" };
const hall = { id: "hall-phone", name: "Hall phone", profile: "Handhelds" };
const areas = [
  {
    id: "terrace",
    name: "Terrace",
    mode: "on",
    tablePayFirst: false,
    devices: [bar, hall],
    deviceId: "hall-phone",
  },
  {
    id: "deli-room",
    name: "Deli room",
    mode: "off",
    tablePayFirst: true,
    devices: [],
    deviceId: null,
  },
  {
    id: "room",
    name: "Dining room",
    mode: "off",
    tablePayFirst: false,
    devices: [bar],
    deviceId: null,
  },
];
const set = (id: string, isDefault: boolean) => ({ id, name: id, isDefault, usedBy: [] });
const sets = {
  departments: [
    {
      id: "restaurant",
      name: "Restaurant",
      zones: [
        { id: "room", name: "Dining room", tableCount: 12 },
        { id: "terrace", name: "Terrace", tableCount: 6 },
      ],
      sets: [set("summer", false), set("standard", true)],
    },
    {
      id: "deli",
      name: "Deli",
      zones: [{ id: "deli-room", name: "Deli room", tableCount: 0 }],
      sets: [],
    },
  ],
};
const day = (date: string, startsAt: string) => ({
  date,
  dayCutover: "06:00",
  endMinute: 1440,
  departments: [
    {
      departmentId: "restaurant",
      ranges: [
        { periodId: "lunch", startsAt, endsAt: "16:00" },
        { periodId: "afternoon", startsAt: "16:00", endsAt: "18:00" },
        { periodId: "dinner", startsAt: "20:00", endsAt: "01:00" },
      ],
      zones: [
        { zoneId: "room", closed: [] },
        { zoneId: "terrace", closed: [{ startsAt: "23:00", endsAt: "01:00" }] },
      ],
    },
    { departmentId: "deli", ranges: [], zones: [{ zoneId: "deli-room", closed: [] }] },
  ],
});
const december = {
  currentBusinessDay: "2026-12-24",
  days: [day("2026-12-23", "09:00"), day("2026-12-24", "13:00")],
};

const pinToday = () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 24, 12));
};

function provider(answers: Record<string, unknown> = {}, liveData?: LiveData) {
  const all: Record<string, unknown> = {
    [ORDERING]: areas,
    [SETS]: sets,
    [MONTH + "2026-12"]: december,
    [CLOUD]: { status: "ready" },
    ...answers,
  };
  const request = vi.fn(async (path: string) => {
    if (all[path] instanceof Error) throw all[path];
    return all[path];
  });
  return { request, codes: tableCodes.create({ request: request as DashboardRequest, liveData }) };
}

async function firstView(answers?: Record<string, unknown>) {
  const { codes, request } = provider(answers);
  const publish = vi.fn<(view: TableCodesView | null, error?: unknown) => void>();
  const stop = codes.watch(publish);
  await vi.waitFor(() => expect(publish).toHaveBeenCalled());
  stop();
  return { view: publish.mock.calls[0]![0], error: publish.mock.calls[0]![1], request };
}

it("joins each zone with its tables, today's hours and default floor plan", async () => {
  pinToday();
  const { view, request } = await firstView();
  const back = "?back=%2Fways-to-order%2Fway%2Ftables";
  expect(view).toEqual({
    address: "ready",
    zones: [
      {
        id: "terrace",
        name: "Terrace",
        mode: "on",
        paidBeforeSending: false,
        tableCount: 6,
        hours: [
          { startsAt: "13:00", endsAt: "18:00" },
          { startsAt: "20:00", endsAt: "23:00" },
        ],
        devices: [bar, hall],
        deviceId: "hall-phone",
        settingsHref:
          "/venue-operations/department/restaurant/view/zones/zone/terrace" +
          back +
          "%2Fzone%2Fterrace",
        floorPlanHref: "/floor-plan/set/standard/zone/terrace" + back,
      },
      {
        id: "deli-room",
        name: "Deli room",
        mode: "off",
        paidBeforeSending: true,
        tableCount: 0,
        hours: [],
        devices: [],
        deviceId: null,
        settingsHref:
          "/venue-operations/department/deli/view/zones/zone/deli-room" +
          back +
          "%2Fzone%2Fdeli-room",
        floorPlanHref: "/floor-plans",
      },
      {
        id: "room",
        name: "Dining room",
        mode: "off",
        paidBeforeSending: false,
        tableCount: 12,
        hours: [
          { startsAt: "13:00", endsAt: "18:00" },
          { startsAt: "20:00", endsAt: "01:00" },
        ],
        devices: [bar],
        deviceId: null,
        settingsHref:
          "/venue-operations/department/restaurant/view/zones/zone/room" + back + "%2Fzone%2Froom",
        floorPlanHref: "/floor-plan/set/standard/zone/room" + back,
      },
    ],
  });
  for (const path of [ORDERING, SETS, MONTH + "2026-12", CLOUD])
    expect(request).toHaveBeenCalledWith(path, "GET", undefined, { passive: true });
});

it("reads last month's hours while its last business day still runs after midnight", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2027, 1, 1, 0, 30));
  const { view } = await firstView({
    [MONTH + "2027-02"]: { currentBusinessDay: "2027-01-31", days: [day("2027-02-01", "09:00")] },
    [MONTH + "2027-01"]: { currentBusinessDay: "2027-01-31", days: [day("2027-01-31", "12:00")] },
  });
  expect(view!.zones[2]!.hours[0]).toEqual({ startsAt: "12:00", endsAt: "18:00" });
});

it("still lists the zones when the address may not be read", async () => {
  pinToday();
  const { view } = await firstView({ [CLOUD]: new Error("forbidden") });
  expect(view!.address).toBe("unknown");
  expect(view!.zones.map(({ id }) => id)).toEqual(["terrace", "deli-room", "room"]);
});

it.each([
  ["disconnected", "disconnected"],
  ["not_ready", "not_ready"],
  ["remote_off", "not_ready"],
  ["unavailable", "not_ready"],
])("reads the online address answer %s as %s", async (status, address) => {
  pinToday();
  expect((await firstView({ [CLOUD]: { status } })).view!.address).toBe(address);
});

it("publishes nothing but the error when the zones cannot be read", async () => {
  pinToday();
  const failure = new Error("offline");
  expect(await firstView({ [ORDERING]: failure })).toMatchObject({ view: null, error: failure });
});

it("saves one zone's choice and reads the zones again", async () => {
  pinToday();
  const { codes, request } = provider();
  const publish = vi.fn();
  const stop = codes.watch(publish);
  await vi.waitFor(() => expect(publish).toHaveBeenCalledTimes(1));
  await codes.save("room", "on");
  expect(request).toHaveBeenCalledWith(ORDERING + "/room", "PUT", { mode: "on" });
  await vi.waitFor(() => expect(publish).toHaveBeenCalledTimes(2));
  stop();
});

it("sends the device only when one is given, and null for Any till", async () => {
  const { codes, request } = provider();
  await codes.save("room", "on", "bar-till");
  await codes.save("room", "on", null);
  await codes.save("room", "off");
  // As sent: a comparison of the objects would not see a device that is there but undefined.
  const sent = (request.mock.calls as unknown[][]).map(([, , body]) => JSON.stringify(body));
  expect(sent).toEqual([
    '{"mode":"on","deviceId":"bar-till"}',
    '{"mode":"on","deviceId":null}',
    '{"mode":"off"}',
  ]);
});

it("lists each zone's tables in number order, or null without an online address", async () => {
  const table = (label: string) => ({ id: `id of ${label}`, label });
  const sheet = (...labels: string[]) => ({
    origin: "https://garden.example",
    venueName: "Garden",
    tables: labels.map((label) => ({ ...table(label), code: label })),
  });
  const path = (id: string) => `/management-api/zones/${id}/table-codes`;
  const ready = provider({
    [path("room")]: sheet("Table 10", "Table 2"),
    [path("terrace")]: sheet("Door"),
  });
  expect(await ready.codes.readCodes(["room", "terrace"])).toEqual([
    { zoneId: "room", tables: [table("Table 2"), table("Table 10")] },
    { zoneId: "terrace", tables: [table("Door")] },
  ]);
  const without = provider({
    [path("room")]: sheet("Table 1"),
    [path("terrace")]: { origin: null, tables: [] },
  });
  expect(await without.codes.readCodes(["room", "terrace"])).toBeNull();
  expect(await without.codes.print([{ zoneId: "terrace" }])).toBe("no_address");
});

it("replaces the codes of exactly the tables it is given, with one request", async () => {
  const { codes, request } = provider();
  const tables = ["t2", "t10"];
  await codes.replace(tables);
  expect(request.mock.calls).toEqual([["/management-api/table-codes/replace", "POST", { tables }]]);
});

const limits = { dishes: 40, cents: 40000, revision: 3 };
const payment = { phonePayment: true, card: true, email: false, revision: 7 };

it("reads both settings together, and reports a failed read", async () => {
  const { codes, request } = provider({ [APPROVAL]: limits, [PAYMENT]: payment });
  const publish = vi.fn();
  const stop = codes.watchSettings(publish);
  await vi.waitFor(() => expect(publish).toHaveBeenCalled());
  stop();
  expect(publish.mock.calls).toEqual([[{ limits, payment }]]);
  expect(await codes.readSettings()).toEqual({ limits, payment });
  const read = (path: string) => [path, "GET", undefined, { passive: true }];
  expect(request.mock.calls).toEqual([APPROVAL, PAYMENT, APPROVAL, PAYMENT].map(read));

  const failure = new Error("offline");
  const broken = provider({ [APPROVAL]: limits, [PAYMENT]: failure }).codes;
  const failed = vi.fn();
  const stopFailed = broken.watchSettings(failed);
  await vi.waitFor(() => expect(failed).toHaveBeenCalled());
  stopFailed();
  expect(failed.mock.calls).toEqual([[null, failure]]);
  await expect(broken.readSettings()).rejects.toBe(failure);
});

it("saves each half with its own revision", async () => {
  const live = new LiveData();
  const invalidate = vi.spyOn(live, "invalidate");
  const { codes, request } = provider({ [APPROVAL]: limits, [PAYMENT]: payment }, live);
  const publish = vi.fn();
  const stop = codes.watchSettings(publish);
  await vi.waitFor(() => expect(publish).toHaveBeenCalledTimes(1));

  const newLimits = { dishes: 30, cents: 40050, revision: 3 };
  expect(await codes.saveLimits(newLimits)).toEqual(limits);
  expect(request).toHaveBeenCalledWith(APPROVAL, "PUT", newLimits);
  expect(invalidate.mock.calls).toEqual([[[{ type: "settings.table_approval" }]]]);
  await vi.waitFor(() => expect(publish).toHaveBeenCalledTimes(2));

  const newPayment = { phonePayment: false, revision: 7 };
  expect(await codes.savePayment(newPayment)).toEqual(payment);
  expect(request).toHaveBeenCalledWith(PAYMENT, "PUT", newPayment);
  expect(invalidate.mock.calls.slice(1)).toEqual([[[{ type: "settings.payments" }]]]);
  await vi.waitFor(() => expect(publish).toHaveBeenCalledTimes(3));
  stop();
});

it("drops the address offer when the box no longer returns it on tab return", async () => {
  pinToday();
  const publicAddressUrl = "https://cloud.example/account/remote-access/venue#public-address";
  const answer: { status: string; publicAddressUrl?: string } = {
    status: "ready",
    publicAddressUrl,
  };
  const live = new LiveData();
  const invalidate = vi.spyOn(live, "invalidate");
  const { codes } = provider({ [CLOUD]: answer }, live);
  const views: (TableCodesView | null)[] = [];
  const stop = codes.watch((view) => views.push(view));
  try {
    await vi.waitFor(() => expect(views).toHaveLength(1));
    expect(views[0]).toMatchObject({ address: "ready", publicAddressUrl });
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    try {
      document.dispatchEvent(new Event("visibilitychange"));
      expect(invalidate).not.toHaveBeenCalled();
    } finally {
      visibility.mockRestore();
    }
    delete answer.publicAddressUrl;
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.waitFor(() => expect(views).toHaveLength(2));
    expect(views[1]?.address).toBe("ready");
    expect(views[1]?.publicAddressUrl).toBeUndefined();
  } finally {
    stop();
  }
  invalidate.mockClear();
  document.dispatchEvent(new Event("visibilitychange"));
  expect(invalidate).not.toHaveBeenCalled();
});
