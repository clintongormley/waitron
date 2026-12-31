import { Hono } from "hono";
import { type Database, withTransaction } from "@waitron/db";
import { seedFixtureVenue } from "./fixtures.js";
import { hashPin, startManagementSession } from "@waitron/identity";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import type { ModuleRouteContext } from "@waitron/module";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { WORKFORCE_ROUTES } from "../src/contracts-routes.js";

export async function routed(db: Database, role: "admin" | "manager" | "staff" | "supervisor") {
  await seedFixtureVenue(db);
  const app = new Hono();
  WORKFORCE_ROUTES.mount(app, { db, cfg: {}, core: {} as ModuleRouteContext["core"] }, () => {});
  const cookie = await withTransaction(db, async (tx) => {
    const [person] = await seedPersons(tx, { displayName: role, pinHash: hashPin("1234"), role });
    const session = await startManagementSession(tx, { method: "password", personId: person!.id });
    return MANAGEMENT_COOKIE + "=" + session.token;
  });
  return { app, cookie };
}
