// No case here pins that the application may read `deployment` and not write it: CLAUDE.md §3
// states the rule, and nothing in this package holds it.
import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import type { Database } from "./client.js";
import {
  readDeploymentEnvironment,
  readPracticeMode,
  requireStamp,
  stampDeployment,
} from "./deployment.js";
import { CORE_MIGRATIONS } from "./migrations.js";
import { CHECK_VIOLATION } from "./sql-state.js";
import { isRefusal } from "./unique-violation.js";
import { captureError, engineErrorMessage } from "./testing/errors.js";
import { useVenueDb } from "./testing/venue-db.js";

// A database with NO migration set applied, so `deployment` does not exist — the state of a
// first-ever boot, before the set that creates the table has run, and the state the boot-time
// readers must answer without throwing.
describe("before any migration set has run", () => {
  const bare = useVenueDb({ migrations: [] });

  it("reads as unstamped when the table has not been created yet", async () => {
    expect(await readDeploymentEnvironment(bare.db)).toBeNull();
  });

  it("names no practice mode when the table has not been created yet", async () => {
    expect(await readPracticeMode(bare.db)).toBeNull();
  });
});

describe("the deployment stamp", () => {
  const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });
  let db: Database;

  beforeEach(() => {
    db = suite.db;
  });

  it("reads as unstamped on a freshly migrated database", async () => {
    expect(await readDeploymentEnvironment(db)).toBeNull();
  });

  it("lets a role write through only once the database is stamped", async () => {
    const error = await captureError(() => requireStamp(db));
    expect(error).toMatchObject({ code: "deployment.not_stamped" });
    await stampDeployment(db, "preproduction");
    await expect(requireStamp(db)).resolves.toBeUndefined();
  });

  it("reads back what was stamped", async () => {
    await stampDeployment(db, "preproduction");
    expect(await readDeploymentEnvironment(db)).toBe("preproduction");
  });

  it("is idempotent for the same value", async () => {
    await stampDeployment(db, "production");
    await stampDeployment(db, "production");
    expect(await readDeploymentEnvironment(db)).toBe("production");
  });

  it("refuses to restamp a database as a different environment", async () => {
    await stampDeployment(db, "preproduction");
    const error = await captureError(() => stampDeployment(db, "production"));
    expect(error).toMatchObject({
      code: "deployment.already_stamped",
      params: { stamped: "preproduction", requested: "production" },
    });
    expect(await readDeploymentEnvironment(db)).toBe("preproduction");
  });

  it.each(["demo", "prepare"] as const)("saves and reads back %s", async (practice) => {
    await stampDeployment(db, "preproduction", practice);
    expect(await readDeploymentEnvironment(db)).toBe("preproduction");
    expect(await readPracticeMode(db)).toBe(practice);
  });

  it("names no practice mode before the stamp, nor after one that gave none", async () => {
    expect(await readPracticeMode(db)).toBeNull();
    await stampDeployment(db, "preproduction");
    expect(await readPracticeMode(db)).toBeNull();
  });

  it("replaces the mode when a later stamp chooses another, or none", async () => {
    await stampDeployment(db, "preproduction", "demo");
    await stampDeployment(db, "preproduction", "prepare");
    expect(await readPracticeMode(db)).toBe("prepare");
    await stampDeployment(db, "preproduction", null);
    expect(await readPracticeMode(db)).toBeNull();
  });

  it("leaves the mode alone when a later stamp names none", async () => {
    await stampDeployment(db, "preproduction", "demo");
    await stampDeployment(db, "preproduction");
    expect(await readPracticeMode(db)).toBe("demo");
  });

  it.each([
    ["a first stamp", false],
    ["a stamp over one already there", true],
  ])("refuses a practice mode in a production database, by %s", async (_name, stamped) => {
    if (stamped) await stampDeployment(db, "production");
    const error = await captureError(() => stampDeployment(db, "production", "prepare"));
    expect(isRefusal(error, CHECK_VIOLATION)).toBe(true);
    expect(engineErrorMessage(error)).toMatch(/deployment_practice_ck/);
    expect(await readPracticeMode(db)).toBeNull();
  });

  it("refuses a practice mode it does not know", async () => {
    const error = await captureError(() => stampDeployment(db, "preproduction", "live" as "demo"));
    expect(isRefusal(error, CHECK_VIOLATION)).toBe(true);
    expect(engineErrorMessage(error)).toMatch(/deployment_practice_ck/);
  });

  it("permits at most one row, so there is never an ambiguous answer", async () => {
    await stampDeployment(db, "production");
    // `stamped_at` is stated because it is a `$defaultFn` column Drizzle fills CLIENT-side: a raw
    // insert reaches it not at all, and the row would be refused NOT NULL rather than by the
    // singleton CHECK under test.
    const error = await captureError(() =>
      Promise.resolve(
        db.run(
          sql`insert into deployment (id, environment, stamped_at)
              values (2, 'preproduction', ${new Date().toISOString()})`,
        ),
      ),
    );
    expect(isRefusal(error, CHECK_VIOLATION)).toBe(true);
    expect(engineErrorMessage(error)).toMatch(/deployment_singleton_ck/);
  });
});
