import { describe, expect, it, vi } from "vitest";
import { createRequest, LiveData, QueryController } from "@waitron/dashboard-kit";
import type { StaffRole } from "../staffing-types.js";
import { StaffingApi } from "./client.js";

function jsonResponse(body: unknown, status = 200): Response {
  return { ok: true, status, text: async () => JSON.stringify(body) } as Response;
}
function emptyResponse(): Response {
  return { ok: true, status: 204, text: async () => "" } as Response;
}

const waiter: StaffRole = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Waiter",
  colour: "blue",
  worksIn: null,
  holderIds: [],
};
const BASE = "/management-api/staffing/staff-roles";

function api(fetchImpl: ReturnType<typeof vi.fn>, liveData?: LiveData) {
  return new StaffingApi(
    createRequest({ fetchImpl: fetchImpl as unknown as typeof fetch }),
    liveData,
  );
}

function sent(fetchImpl: ReturnType<typeof vi.fn>, call = 0) {
  const [path, init] = fetchImpl.mock.calls[call]! as [string, RequestInit];
  return {
    path,
    method: init.method,
    body: init.body === undefined ? undefined : (JSON.parse(init.body as string) as unknown),
    live: new Headers(init.headers).get("x-waitron-live"),
  };
}

const host = () =>
  ({ addController: vi.fn(), requestUpdate: vi.fn() }) as unknown as ConstructorParameters<
    typeof QueryController
  >[0];

describe("StaffingApi", () => {
  it.each(["staff_roles", "person_staff_roles", "persons", "departments", "kitchen_stations"])(
    "watches staff roles passively and re-reads after %s changes",
    async (type) => {
      const areas = [{ area: { kind: "department", id: "dining" }, name: "Dining room" }];
      const list = { staffRoles: [{ ...waiter, holderNames: [], places: [] }], areas };
      const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(list));
      const liveData = new LiveData();
      const queries = new QueryController(host(), () => liveData, vi.fn());
      const apply = vi.fn();
      await api(fetchImpl, liveData).watchStaffRoles(queries, apply);
      expect(apply).toHaveBeenCalledWith(list);
      expect(sent(fetchImpl)).toMatchObject({ path: BASE, method: "GET", live: "1" });
      expect(liveData.interests).toEqual([
        { type: "staff_roles" },
        { type: "person_staff_roles" },
        { type: "persons" },
        { type: "departments" },
        { type: "kitchen_stations" },
      ]);
      fetchImpl.mockResolvedValue(jsonResponse({ staffRoles: [], areas }));
      liveData.invalidate([{ type }]);
      await vi.waitFor(() => expect(apply).toHaveBeenLastCalledWith({ staffRoles: [], areas }));
      queries.hostDisconnected();
    },
  );

  it("watches the painters' staff roles without re-reading when only a person changes", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ staffRoles: [waiter] }));
    const liveData = new LiveData();
    const queries = new QueryController(host(), () => liveData, vi.fn());
    const apply = vi.fn();
    await api(fetchImpl, liveData).watchStaffRoles(queries, apply, "painter-staff-roles");
    expect(sent(fetchImpl)).toMatchObject({
      path: `${BASE}?holderNames=false`,
      method: "GET",
      live: "1",
    });
    expect(liveData.interests).toEqual([{ type: "staff_roles" }, { type: "person_staff_roles" }]);
    liveData.invalidate([{ type: "persons" }]);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    liveData.invalidate([{ type: "person_staff_roles" }]);
    await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(2));
    queries.hostDisconnected();
  });

  it("reads the staff roles once when there is no live data", async () => {
    const list = { staffRoles: [{ ...waiter, holderNames: [], places: [] }], areas: [] };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(list));
    const client = api(fetchImpl);
    expect(client.liveData).toBeUndefined();
    const apply = vi.fn();
    await client.watchStaffRoles(
      new QueryController(host(), () => client.liveData, vi.fn()),
      apply,
    );
    expect(apply).toHaveBeenCalledWith(list);
    expect(sent(fetchImpl).live).toBe("1");
  });

  it("creates and updates a staff role with its name and colour", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(waiter, 201));
    const client = api(fetchImpl);
    expect(await client.createStaffRole({ name: "Waiter", colour: "blue", worksIn: null })).toEqual(
      waiter,
    );
    expect(sent(fetchImpl)).toMatchObject({
      path: BASE,
      method: "POST",
      body: { name: "Waiter", colour: "blue", worksIn: null },
    });
    await client.updateStaffRole(waiter.id, { name: "Runner", colour: "red", worksIn: null });
    expect(sent(fetchImpl, 1)).toMatchObject({
      path: `${BASE}/${waiter.id}`,
      method: "PUT",
      body: { name: "Runner", colour: "red", worksIn: null },
    });
  });

  it("sets who holds a staff role and deletes, answering what the delete did", async () => {
    const impact = { outcome: "deleted", removedFrom: 1 };
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ ...waiter, holderIds: ["p1"] }))
      .mockResolvedValueOnce(jsonResponse(impact));
    const client = api(fetchImpl);
    expect(await client.setHolders(waiter.id, ["p1"])).toMatchObject({ holderIds: ["p1"] });
    expect(sent(fetchImpl)).toMatchObject({
      path: `${BASE}/${waiter.id}/holders`,
      method: "PUT",
      body: { personIds: ["p1"] },
    });
    expect(await client.deleteStaffRole(waiter.id)).toEqual(impact);
    expect(sent(fetchImpl, 1)).toMatchObject({ path: `${BASE}/${waiter.id}`, method: "DELETE" });
  });

  it("reads a season's and a special day's staffing with passive reads, and saves each with a PUT of its edits", async () => {
    const season = { cutover: "06:00", seasons: [], areas: [], guides: {} };
    const special = { cutover: "06:00", name: "Fiesta", areas: [], guides: {} };
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(season))
      .mockResolvedValueOnce(emptyResponse())
      .mockResolvedValueOnce(jsonResponse(special))
      .mockResolvedValueOnce(emptyResponse());
    const client = api(fetchImpl);
    const area = { kind: "department", id: "d1" } as const;
    const blocks = [{ staffRoleId: waiter.id, headcount: 2, startsAt: "12:00", endsAt: "16:00" }];
    const STAFFING = "/management-api/staffing";
    expect(await client.readSeason("s/1", "2026-12")).toEqual(season);
    expect(sent(fetchImpl)).toEqual({
      path: `${STAFFING}/seasons/s%2F1?month=2026-12`,
      method: "GET",
      body: undefined,
      live: "1",
    });
    expect(
      await client.saveSeason("s/1", [{ area, weekday: 5, blocks }], "2026-12"),
    ).toBeUndefined();
    expect(sent(fetchImpl, 1)).toEqual({
      path: `${STAFFING}/seasons/s%2F1?month=2026-12`,
      method: "PUT",
      body: { edits: [{ area, weekday: 5, blocks }] },
      live: null,
    });
    expect(await client.readSpecialDay("x/2")).toEqual(special);
    expect(sent(fetchImpl, 2)).toEqual({
      path: `${STAFFING}/special-days/x%2F2`,
      method: "GET",
      body: undefined,
      live: "1",
    });
    const edits = [
      { area, dateId: "a", blocks },
      { area, dateId: "b", blocks: null },
    ];
    expect(await client.saveSpecialDay("x/2", edits)).toBeUndefined();
    expect(sent(fetchImpl, 3)).toEqual({
      path: `${STAFFING}/special-days/x%2F2`,
      method: "PUT",
      body: { edits },
      live: null,
    });
  });

  it("rejects a refused save with the refusal's code and params", async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: false,
      status: 400,
      json: async () => ({
        error: { code: "staffing.invalid", params: { field: "edits.0.blocks.0.headcount" } },
      }),
    } as unknown as Response);
    const client = api(fetchImpl);
    await expect(client.saveSeason("s", [], "2026-12")).rejects.toEqual({
      code: "staffing.invalid",
      params: { field: "edits.0.blocks.0.headcount" },
      status: 400,
    });
    await expect(client.saveSpecialDay("x", [])).rejects.toEqual({
      code: "staffing.invalid",
      params: { field: "edits.0.blocks.0.headcount" },
      status: 400,
    });
  });

  it("encodes an id it puts in a path", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(emptyResponse());
    await api(fetchImpl).deleteStaffRole("a/b");
    expect(sent(fetchImpl).path).toBe(`${BASE}/a%2Fb`);
  });

  it("lists the venue's people from the staff route, keeping what the dialog shows", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      jsonResponse([
        {
          personId: "p1",
          displayName: "Ana",
          firstNames: "Ana",
          lastNames: "Ruiz",
          telephone: null,
          email: "ana@example.com",
          role: "staff",
          status: "active",
          hasPassword: false,
          hasTotp: false,
        },
      ]),
    );
    expect(await api(fetchImpl).listPeople()).toEqual([
      { personId: "p1", displayName: "Ana", status: "active" },
    ]);
    expect(sent(fetchImpl)).toMatchObject({
      path: "/management-api/staff",
      method: "GET",
      live: null,
    });
  });
});

describe("the rota client", () => {
  it("reads weekly cost passively, switches area and refreshes the selected area on pay changes", async () => {
    const cost = (totalCents: number) => ({
      week: { totalCents, lines: [], leftOut: [] },
      days: {},
      people: {},
    });
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(cost(6000)))
      .mockResolvedValueOnce(jsonResponse(cost(4000)))
      .mockResolvedValueOnce(jsonResponse(cost(4200)));
    const live = new LiveData();
    const client = api(fetchImpl, live);
    const queries = new QueryController(host(), () => live, vi.fn());
    const apply = vi.fn();
    try {
      await client.watchRotaCost(queries, "2026-11-30", null, apply);
      const path = "/management-api/roster/cost?period=2026-11-30";
      expect(sent(fetchImpl)).toMatchObject({ path, method: "GET", live: "1" });
      expect(apply).toHaveBeenLastCalledWith(cost(6000));
      await client.watchRotaCost(queries, "2026-11-30", "station:kitchen", apply);
      const selected = { path: path + "&area=station%3Akitchen", method: "GET", live: "1" };
      expect(sent(fetchImpl, 1)).toMatchObject(selected);
      expect(apply).toHaveBeenLastCalledWith(cost(4000));
      live.invalidate([{ type: "employment_terms" }]);
      await vi.waitFor(() => expect(apply).toHaveBeenLastCalledWith(cost(4200)));
      expect(sent(fetchImpl, 2)).toMatchObject(selected);
    } finally {
      queries.hostDisconnected();
    }
  });
  it("watches its real response passively and re-reads after a shift assignment changes", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ week: "2026-11-30", shifts: [] }));
    const live = new LiveData();
    const client = api(fetchImpl, live);
    const queries = new QueryController(host(), () => live, vi.fn());
    const apply = vi.fn();
    await client.watchRota(queries, "2026-11-30", apply);
    expect(sent(fetchImpl)).toEqual({
      path: "/management-api/staffing/rota?week=2026-11-30",
      method: "GET",
      body: undefined,
      live: "1",
    });
    fetchImpl.mockResolvedValue(jsonResponse({ week: "2026-11-30", shifts: [{ shiftId: "new" }] }));
    live.invalidate([{ type: "shifts" }]);
    await vi.waitFor(() =>
      expect(apply).toHaveBeenLastCalledWith({ week: "2026-11-30", shifts: [{ shiftId: "new" }] }),
    );
    queries.hostDisconnected();
  });
  it("adds, updates and deletes through active requests, encoding a shift id", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(emptyResponse());
    const client = api(fetchImpl);
    const input = {
      week: "2026-11-30",
      businessDay: "2026-12-01",
      personId: "ana",
      area: { kind: "station" as const, id: "kitchen" },
      staffRoleId: "cook",
      startsAt: "09:00",
      endsAt: "17:00",
    };
    fetchImpl.mockResolvedValueOnce(jsonResponse({ shiftId: "new" }));
    expect(await client.addRotaShift(input)).toEqual({ shiftId: "new" });
    expect(sent(fetchImpl)).toEqual({
      path: "/management-api/staffing/rota/shifts",
      method: "POST",
      body: input,
      live: null,
    });
    await client.updateRotaShift("a/b", "r&1", { personId: "marc" });
    expect(sent(fetchImpl, 1)).toEqual({
      path: "/management-api/staffing/rota/shifts/a%2Fb",
      method: "PATCH",
      body: { personId: "marc", revision: "r&1" },
      live: null,
    });
    await client.removeRotaShift("a/b", "r&1");
    expect(sent(fetchImpl, 2)).toEqual({
      path: "/management-api/staffing/rota/shifts/a%2Fb?revision=r%261",
      method: "DELETE",
      body: undefined,
      live: null,
    });
  });
});
