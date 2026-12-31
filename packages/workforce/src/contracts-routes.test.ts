import { setTimeout as sleep } from "node:timers/promises";
import { describe, expect, it, vi } from "vitest";
import * as packs from "@waitron/country-packs";
import { CORE_MIGRATIONS, dashboardSessions, readSettings, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { persons, withPassiveManagementRead } from "@waitron/identity";
import { routed } from "../test/contracts.js";
import { WORKFORCE_MIGRATIONS } from "./migrations.js";
import { WORKFORCE_SETTINGS } from "./pay-periods.js";
import { ruleProfiles } from "./schema/work-rules.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS, WORKFORCE_MIGRATIONS] });
const api = "/management-api";
const base = api + "/rule-profiles";

describe.each(["staff", "supervisor"] as const)("%s without schedule.manage", (role) => {
  it.each([
    ["GET", "/rule-profiles"],
    ["POST", "/rule-profiles"],
    ["PUT", "/rule-profiles/venue-rules"],
    ["PUT", "/rule-profiles/floor"],
    ["DELETE", "/rule-profiles/floor"],
    ["GET", "/contracts"],
    ["GET", "/contracts/ana"],
    ["PUT", "/contracts/ana"],
    ["POST", "/contracts/ana/limits"],
  ])("requires a management session and schedule management for %s %s", async (method, suffix) => {
    const { app, cookie } = await routed(suite.db, role);
    const url = api + suffix;
    const body = method === "PUT" || method === "POST" ? "{}" : undefined;
    const anonymous = await app.request(url, { method, body });
    const staff = await app.request(url, {
      method,
      body,
      headers: { cookie, "content-type": "application/json" },
    });
    expect([anonymous.status, staff.status]).toEqual([401, 403]);
  });
});

it("saves the break once and refuses an older edit without overwriting it", async () => {
  const { app, cookie } = await routed(suite.db, "manager");
  const rule = { minutes: 25, overMinutes: 330, counts: true };
  const save = (revision: number, minutes: number) =>
    app.request(base + "/venue-rules", {
      method: "PUT",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ revision, break: { ...rule, minutes } }),
    });
  expect((await save(0, 25)).status).toBe(200);
  expect((await save(0, 20)).status).toBe(409);
  expect((await save(1, -1)).status).toBe(400);
  const read = await app.request(base, { headers: { cookie } });
  expect(await read.json()).toMatchObject({ venue: { revision: 1, break: rule } });
  const empty = await app.request(base + "/venue-rules", {
    method: "PUT",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify({ revision: 1, break: null }),
  });
  expect(empty.status).toBe(400);
  expect(await readSettings(suite.db, WORKFORCE_SETTINGS)).toMatchObject({
    revision: 1,
    doc: { break: rule },
  });
});

it("answers automatic reads with the saved values while another request is still writing", async () => {
  const { app, cookie } = await routed(suite.db, "manager");
  const [manager] = await suite.db.select({ id: persons.id }).from(persons);
  await suite.db.insert(ruleProfiles).values({ name: "Floor", nameFolded: "floor" });
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  let writing = () => {};
  const changed = new Promise<void>((resolve) => (writing = resolve));
  const writer = withTransaction(suite.db, async (tx) => {
    await tx.update(persons).set({ displayName: "Unsaved" });
    await tx.update(ruleProfiles).set({ name: "Unsaved" });
    writing();
    await held;
  });
  try {
    await Promise.race([changed, writer]);
    const read = async (suffix: string) => {
      const response = await withPassiveManagementRead(() =>
        app.request(api + suffix, { headers: { cookie } }),
      );
      return [response.status, await response.json()];
    };
    const answers = Promise.all(
      ["/contracts", "/contracts/" + manager!.id, "/rule-profiles"].map(read),
    );
    expect(await Promise.race([answers, sleep(2000, "still waiting")])).toMatchObject([
      [200, { people: [{ name: "manager" }], profiles: [{ name: "Floor" }] }],
      [200, { person: { name: "manager" }, profiles: [{ name: "Floor" }] }],
      [200, { profiles: [{ name: "Floor" }] }],
    ]);
  } finally {
    release();
    await writer;
  }
});

describe.each(["/contracts", "/contracts/:manager", "/rule-profiles"])("GET %s", (address) => {
  it("extends the session when a person asks, and not when the page asks by itself", async () => {
    const { app, cookie } = await routed(suite.db, "manager");
    const [manager] = await suite.db.select({ id: persons.id }).from(persons);
    const url = api + address.replace(":manager", manager!.id);
    const lastSeenAt = new Date(Date.now() - 10 * 60_000).toISOString();
    await suite.db.update(dashboardSessions).set({ lastSeenAt });
    const get = () => app.request(url, { headers: { cookie } });
    const seen = async () => (await suite.db.select().from(dashboardSessions))[0]!.lastSeenAt;
    expect((await withPassiveManagementRead(get)).status).toBe(200);
    expect(await seen()).toBe(lastSeenAt);
    expect((await get()).status).toBe(200);
    expect(Date.parse(await seen())).toBeGreaterThan(Date.parse(lastSeenAt) + 9 * 60_000);
  });

  it("refuses an automatic read without a session or without schedule management", async () => {
    const { app, cookie } = await routed(suite.db, "supervisor");
    const url = api + address.replace(":manager", "ana");
    const statuses = await withPassiveManagementRead(async () => [
      (await app.request(url)).status,
      (await app.request(url, { headers: { cookie: cookie + "x" } })).status,
      (await app.request(url, { headers: { cookie } })).status,
    ]);
    expect(statuses).toEqual([401, 401, 403]);
  });
});

it("only lets a pay holder see or change the venue contribution, including zero", async () => {
  const { app, cookie } = await routed(suite.db, "admin");
  const manager = await routed(suite.db, "manager");
  const rule = { minutes: 25, overMinutes: 330, counts: true };
  const save = (token: string, revision: number, patch: object) =>
    app.request(base + "/venue-rules", {
      method: "PUT",
      headers: { cookie: token, "content-type": "application/json" },
      body: JSON.stringify({ revision, ...patch }),
    });
  const read = async (token: string) =>
    (await app.request(base, { headers: { cookie: token } })).json();
  expect(await read(cookie)).toMatchObject({ venue: { socialSecurityBasisPoints: 3223 } });
  expect((await save(cookie, 0, { break: rule, socialSecurityBasisPoints: 3150 })).status).toBe(
    200,
  );
  const limited = await read(manager.cookie);
  expect(limited).toMatchObject({ venue: { revision: 1, break: rule } });
  expect(JSON.stringify(limited)).not.toContain("socialSecurityBasisPoints");
  for (const value of [0, null]) {
    expect(
      (
        await save(manager.cookie, 1, {
          break: { ...rule, minutes: 5 },
          socialSecurityBasisPoints: value,
        })
      ).status,
    ).toBe(403);
  }
  expect(await read(cookie)).toMatchObject({
    venue: { revision: 1, break: rule, socialSecurityBasisPoints: 3150 },
  });
  expect((await save(cookie, 1, { socialSecurityBasisPoints: 10001 })).status).toBe(400);
  expect((await save(cookie, 1, { socialSecurityBasisPoints: 0 })).status).toBe(200);
  expect(await read(cookie)).toMatchObject({
    venue: { revision: 2, break: rule, socialSecurityBasisPoints: 0 },
  });
  const shorter = { ...rule, minutes: 5 };
  expect((await save(manager.cookie, 2, { break: shorter })).status).toBe(200);
  expect(await read(cookie)).toMatchObject({
    venue: { revision: 3, break: shorter, socialSecurityBasisPoints: 0 },
  });
});

it("returns the venue country's work figures only to the pay holder", async () => {
  const { app, cookie } = await routed(suite.db, "admin");
  const manager = await routed(suite.db, "manager");
  const list = await app.request(api + "/contracts", { headers: { cookie } });
  const { people } = (await list.json()) as { people: { personId: string }[] };
  const read = async (token: string) => {
    const response = await app.request(api + "/contracts/" + people[0]!.personId, {
      headers: { cookie: token },
    });
    expect(response.status).toBe(200);
    return response.json();
  };
  const pack = packs.getCountryPack("ES")!;
  expect(await read(cookie)).toHaveProperty("country", pack.work);
  const work = { ...pack.work!, fullTimeWeekMinutes: 2137, socialSecurityBasisPoints: 1234 };
  const lookup = vi.spyOn(packs, "getCountryPack").mockReturnValue({ ...pack, work });
  try {
    expect(await read(cookie)).toHaveProperty("country", work);
    expect(JSON.stringify(await read(manager.cookie))).not.toMatch(
      /"country"|"pay"|socialSecurityBasisPoints/,
    );
  } finally {
    lookup.mockRestore();
  }
});
