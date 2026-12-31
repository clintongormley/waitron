import { Hono } from "hono";
import { expect, it, vi } from "vitest";
import { registerModulePermissions } from "@waitron/identity";
import { absences } from "@waitron/workforce";
import { at, counted, nodeId, suite } from "@waitron/workforce/test/hours-fixtures.js";
import { outsideManagement } from "./cloud-remote-management.js";
import { ALL_MODULES } from "./modules.js";
import { sessionHolding } from "./testing/session-holding.js";
import { mountWorkforceApi } from "./workforce-api.js";

it("only rota managers can open approved holidays and preview the days released", async ({
  onTestFinished,
}) => {
  vi.setSystemTime(at("2026-08-04"));
  onTestFinished(() => {
    vi.useRealTimers();
  });
  registerModulePermissions(ALL_MODULES.flatMap((m) => m.permissions ?? []));
  const app = new Hono();
  mountWorkforceApi(app, { db: suite.db, attendanceEnabled: false, cfg: { nodeId } }, () => {});
  const { personId } = await counted({ from: "2026-01-01" });
  const booking = {
    personId,
    startsOn: "2026-08-05",
    endsOn: "2026-08-10",
    kind: "holiday",
  } as const;
  const [approved, pending] = await suite.db
    .insert(absences)
    .values([
      { ...booking, status: "approved" },
      { ...booking, startsOn: "2026-08-12", endsOn: "2026-08-13" },
    ])
    .returning({ id: absences.id });
  const manager = await sessionHolding(suite.db, ["schedule.manage"]);
  const reader = await sessionHolding(suite.db, ["workforce.correct"]);
  const url = (id: string) => "/management-api/absences/" + id + "/change";
  const get = (query = "", cookie = manager.cookie, id = approved!.id) =>
    app.request(url(id) + query, { headers: { cookie } });
  expect((await get("", reader.cookie)).status).toBe(403);
  expect((await get("", manager.cookie, pending!.id)).status).toBe(404);
  expect(await (await get()).json()).toMatchObject({ ...booking, displayName: expect.any(String) });
  expect(await (await get("?lastDay=2026-08-08")).json()).toMatchObject({
    preview: [{ year: 2026, before: 24, after: 26 }],
  });
  expect(await (await get("?cancel=true")).json()).toMatchObject({
    preview: [{ year: 2026, before: 24, after: 30 }],
  });
  const pastEnd = await get("?lastDay=2026-08-11");
  expect(pastEnd.status).toBe(400);
  expect(await pastEnd.json()).toMatchObject({ error: { code: "management.request_invalid" } });
  expect((await get("?cancel=false")).status).toBe(400);
  expect(outsideManagement("GET", url(approved!.id))).toBe(true);
});
