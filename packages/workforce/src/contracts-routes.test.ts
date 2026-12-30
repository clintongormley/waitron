import { Hono } from "hono";
import { expect, it } from "vitest";
import { CORE_MIGRATIONS, readSettings, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { hashPin, startManagementSession } from "@waitron/identity";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import type { ModuleRouteContext } from "@waitron/module";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { WORKFORCE_MIGRATIONS } from "./migrations.js";
import { WORKFORCE_SETTINGS } from "./pay-periods.js";
import * as workforce from "./index.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS, WORKFORCE_MIGRATIONS] });
const base = "/management-api/rule-profiles";

async function routed(role: "manager" | "staff") {
  const app = new Hono();
  workforce.WORKFORCE_ROUTES.mount(
    app,
    { db: suite.db, cfg: {}, core: {} as ModuleRouteContext["core"] },
    () => {},
  );
  const cookie = await withTransaction(suite.db, async (tx) => {
    const [person] = await seedPersons(tx, { displayName: role, pinHash: hashPin("1234"), role });
    const session = await startManagementSession(tx, { method: "password", personId: person!.id });
    return MANAGEMENT_COOKIE + "=" + session.token;
  });
  return { app, cookie };
}

it("requires a management session and schedule management to change the venue break", async () => {
  const { app, cookie } = await routed("staff");
  const url = base + "/venue-rules";
  expect((await app.request(url, { method: "PUT" })).status).toBe(401);
  expect((await app.request(url, { method: "PUT", headers: { cookie } })).status).toBe(403);
});

it("saves the break once and refuses an older edit without overwriting it", async () => {
  const { app, cookie } = await routed("manager");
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
  expect(await readSettings(suite.db, WORKFORCE_SETTINGS)).toMatchObject({
    revision: 1,
    doc: { break: rule },
  });
});
