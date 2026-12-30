import { describe, expect, it } from "vitest";
import { CORE_MIGRATIONS, readSettings } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { routed } from "../test/contracts.js";
import { WORKFORCE_MIGRATIONS } from "./migrations.js";
import { WORKFORCE_SETTINGS } from "./pay-periods.js";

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
