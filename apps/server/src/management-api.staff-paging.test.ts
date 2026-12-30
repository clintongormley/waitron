import { expect, it } from "vitest";
import { createStarterStaffRole } from "@waitron/staffing";
import { Hono } from "hono";
import { CORE_MIGRATIONS, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { ensureBuiltInRoles } from "@waitron/identity";
import { openManagementSession } from "@waitron/identity/test/fixtures.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { mountManagementApi } from "./management-api.js";
import { TOTP_KEY_RING } from "./testing/authenticator.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });
async function fixture(staffingEnabled = false) {
  const { token } = await openManagementSession(suite.db, "admin");
  await withTransaction(suite.db, (tx) =>
    seedPersons(tx, [
      { displayName: "Needle", role: "staff" },
      { displayName: "Unselected", role: "manager" },
    ]),
  );
  const app = new Hono();
  mountManagementApi(
    app,
    {
      db: suite.db,
      staffingEnabled,
      cfg: { nodeId: "00000000-0000-0000-0000-000000000000" },
      secureCookies: false,
      rpId: "localhost",
      origin: "http://localhost",
      credentialKeyRing: TOTP_KEY_RING,
    },
    () => {},
  );
  return (query = "") =>
    app.request(`/management-api/staff/page${query ? `?${query}` : ""}`, {
      headers: { cookie: `waitron_management_session=${token}` },
    });
}
it("returns page metadata and preserves a trailing space in the whole-word search", async () => {
  const send = await fixture();
  const roles = await withTransaction(suite.db, ensureBuiltInRoles);
  const response = await send(
    `sortKey=&page=0&locale=en-GB&roleId=${roles.staff}&roleId=${roles.admin}`,
  );
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ page: 0, pageSize: 50, total: 2, anyPeople: true });
  const exact = await send("search=Need&status=all");
  const { rows } = await exact.json();
  expect(rows).toHaveLength(1);
  expect(rows[0]).not.toHaveProperty("staffRoleNames");
  const whole = await send("search=Need%20&status=all");
  expect((await whole.json()).rows).toEqual([]);
});
it("refuses malformed paging/filter input and attempts to override the page size", async () => {
  const send = await fixture();
  for (const [query, field] of [
    ["page=-1", "page"],
    ["page=1.5", "page"],
    ["page=9007199254740991", "page"],
    ["page=", "page"],
    ["page=0&page=1", "page"],
    ["pageSize=100", "pageSize"],
    ["limit=100", "limit"],
    ["sortKey=unknown", "sortKey"],
    ["sortDirection=sideways", "sortDirection"],
    ["locale=unknown", "locale"],
    ["status=unknown", "status"],
    ["roleId=unknown", "roleId"],
  ]) {
    const response = await send(query);
    expect(response.status, query).toBe(400);
    expect(await response.json(), query).toMatchObject({
      error: { code: "management.request_invalid", params: { field } },
    });
  }
});

it("sorts the entire Users list by staff roles in name order before choosing the page", async () => {
  const send = await fixture(true);
  await withTransaction(suite.db, async (tx) => {
    const team = await createStarterStaffRole(tx, "Team");
    const bar = await createStarterStaffRole(tx, "Bar");
    await seedPersons(tx, [
      ...Array.from({ length: 50 }, (_, i) => ({ displayName: "User " + i, jobRoles: [team] })),
      { displayName: "User Z", jobRoles: [team, bar] },
      { displayName: "Other", lastNames: "Lake", jobRoles: [] },
      { displayName: "User A", jobRoles: [] },
    ]);
  });
  const read = async (direction: string) => {
    const response = await send("search=User&sortKey=staffRoles&sortDirection=" + direction);
    expect(response.status).toBe(200);
    return (await response.json()).rows;
  };
  expect((await read("ascending")).slice(0, 2)).toMatchObject([
    { displayName: "User A", staffRoleNames: [] },
    { displayName: "User Z", staffRoleNames: ["Bar", "Team"] },
  ]);
  expect(await (await send("search=Lake")).json()).toMatchObject({
    rows: [{ displayName: "Other" }],
  });
  expect((await read("descending"))[0]).toMatchObject({ staffRoleNames: ["Team"] });
});
