import { seedPersons, setBuiltInRoleForTest } from "@waitron/identity/test/person-rows.js";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { expect, it } from "vitest";
import { withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { startManagementSession, persons, webauthnCredentials } from "@waitron/identity";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { mountCloudApi } from "./cloud-api.js";
const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
async function actor() {
  return withTransaction(suite.db, async (tx) => {
    const [p] = await seedPersons(tx, { displayName: "Alex", role: "admin" });
    const session = await startManagementSession(tx, { method: "password", personId: p!.id });
    return { id: p!.id, cookie: `${MANAGEMENT_COOKIE}=${session.token}` };
  });
}
it("names eligible active people and authenticator presence without disclosing credentials", async () => {
  const who = await actor();
  await seedPersons(suite.db, [
    {
      displayName: "Beatrice",
      role: "admin",
      totpSecret: "sealed-authenticator",
      passwordHash: "private-hash",
    },
    { displayName: "Staff", role: "staff", totpSecret: "not-eligible" },
    { displayName: "Suspended", role: "admin", status: "suspended", totpSecret: "not-active" },
  ]);
  const app = new Hono();
  mountCloudApi(
    app,
    { db: suite.db, managementOrigin: "https://venue.test", isPrimary: () => true },
    () => {},
  );
  const request = () =>
    app.request("/management-api/cloud/emergency/people", { headers: { cookie: who.cookie } });
  const response = await request();
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual([
    { personId: who.id, displayName: "Alex", hasAuthenticator: false },
    { personId: expect.any(String), displayName: "Beatrice", hasAuthenticator: true },
  ]);
  await setBuiltInRoleForTest(suite.db, who.id, "manager");
  expect((await request()).status).toBe(403);
});
it("no route answers /management-api/cloud/emergency/code", async () => {
  const who = await actor();
  const app = new Hono();
  mountCloudApi(
    app,
    { db: suite.db, managementOrigin: "https://venue.test", isPrimary: () => true },
    () => {},
  );
  for (const method of ["GET", "POST"])
    expect(
      (
        await app.request("/management-api/cloud/emergency/code", {
          method,
          headers: {
            cookie: who.cookie,
            origin: "https://venue.test",
            "content-type": "application/json",
          },
          ...(method === "POST" ? { body: "{}" } : {}),
        })
      ).status,
    ).toBe(404);
});

it("shows only administrators which other Dashboard users lack an authenticator", async () => {
  const who = await actor();
  const login = { passwordHash: "hash" };
  const [key] = await seedPersons(suite.db, [
    { displayName: "Key" },
    { displayName: "Staff", email: "staff@example.test", ...login },
    { displayName: "PIN only" },
    { displayName: "Ready", email: "ready@example.test", ...login, totpSecret: "sealed" },
    { displayName: "Away", email: "away@example.test", ...login, status: "suspended" },
  ]);
  await suite.db
    .insert(webauthnCredentials)
    .values({ personId: key!.id, credentialId: "key", publicKey: "AQID" });
  const app = new Hono();
  let primary = true;
  mountCloudApi(
    app,
    { db: suite.db, managementOrigin: "https://venue.test", isPrimary: () => primary },
    () => {},
  );
  const read = () =>
    app.request("/management-api/cloud/outside-dashboard/people", {
      headers: { cookie: who.cookie },
    });
  const response = await read();
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual({
    hasAuthenticator: false,
    withoutAuthenticator: ["Key", "Staff"],
  });
  await suite.db.update(persons).set({ totpSecret: "sealed" }).where(eq(persons.id, who.id));
  expect(await (await read()).json()).toMatchObject({ hasAuthenticator: true });
  primary = false;
  expect((await read()).status).toBe(409);
  primary = true;
  await setBuiltInRoleForTest(suite.db, who.id, "manager");
  expect((await read()).status).toBe(403);
});
