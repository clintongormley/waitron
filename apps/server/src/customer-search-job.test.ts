import { bookingSlot } from "@waitron/bookings/testing/booking-slot.js";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { bookings } from "@waitron/bookings";
import { withTransaction } from "@waitron/db";
import { seedPerson } from "@waitron/db/testing/seed.js";
import { customerSearchJob, venueCustomerSearch } from "./customer-search-job.js";
import { createJobRunner } from "./job-runner.js";
import { ALL_MODULES, enabledSearchSources } from "./modules.js";
import {
  changeGuest,
  CUSTOMER_SEARCH_VENUE,
  moment,
  running,
  saveManyGuests,
  searchListFor,
} from "./testing/customer-search.js";

const suite = useVenueDb(CUSTOMER_SEARCH_VENUE);
let ids: string[];
beforeEach(async () => {
  ids = await saveManyGuests(suite.db, 300);
});

/** The runner, with each of its waits held until the test ends it. */
function startJob(options: { pause?: () => Promise<unknown>; isPrimary?: () => boolean } = {}) {
  const held = searchListFor(suite.db, options);
  const waits: { ms: number; end: () => void }[] = [];
  const log = vi.fn();
  const runner = createJobRunner({
    now: () => new Date(),
    log,
    delay: (ms, signal) =>
      new Promise((resolve) => {
        if (signal.aborted) return resolve();
        waits.push({ ms, end: resolve });
        signal.addEventListener("abort", () => resolve(), { once: true });
      }),
  });
  onTestFinished(() => runner.stopJobs());
  const job = customerSearchJob({ list: held.list, isPrimary: options.isPrimary ?? (() => true) });
  runner.add(job);
  return { ...held, runner, waits, log, job };
}

const pausedAt = (step: number) => {
  const reached = moment();
  const goOn = moment();
  let steps = 0;
  const pause = async () => {
    if (++steps !== step) return;
    reached.come();
    await goOn.reached;
  };
  return { pause, reached: reached.reached, goOn: goOn.come, steps: () => steps };
};

it("a stop during the build ends it", async () => {
  const gate = pausedAt(2);
  const { list, runner, opened, lines } = startJob({ pause: gate.pause });
  await gate.reached;
  expect(lines()).toHaveLength(256);
  const stopped = runner.stopJobs();
  gate.goOn();
  await stopped;
  expect(gate.steps()).toBe(2);
  expect(opened).toHaveLength(1);
  expect(opened[0]!.isOpen).toBe(false);
  expect(list.state()).toBe("preparing");
  expect(await list.find("regular")).toBeUndefined();
  await changeGuest(suite.db, ids[0]!, { name: "Marcy" });
});

it("a stop closes a finished list", async () => {
  const { list, runner, waits, opened } = startJob();
  await vi.waitFor(() => expect(waits).toHaveLength(1));
  expect(waits[0]!.ms).toBe(600_000);
  expect(await list.find("regular")).toHaveLength(300);
  await runner.stopJobs();
  expect(opened[0]!.isOpen).toBe(false);
  expect(await list.find("regular")).toBeUndefined();
});

it("a failed build throws the list away, the next sale saves, and the next pass builds it", async () => {
  const gate = pausedAt(2);
  const { list, waits, opened, log } = startJob({ pause: gate.pause });
  await gate.reached;
  opened[0]!.close();
  gate.goOn();
  await vi.waitFor(() => expect(waits).toHaveLength(1));
  expect(log).toHaveBeenCalledWith(
    "error",
    "job.failed",
    expect.objectContaining({ job: "customer.search" }),
  );
  expect(list.state()).toBe("failed");
  expect(await list.find("regular")).toBeUndefined();
  await changeGuest(suite.db, ids[0]!, { name: "Marcy" });
  expect(waits[0]!.ms).toBe(5_000);
  waits[0]!.end();
  await vi.waitFor(() => expect(list.state()).toBe("ready"));
  expect(await list.find("marcy")).toEqual([ids[0]]);
  expect(await list.find("regular")).toHaveLength(299);
});

it("a change to a table it copies wakes it", async () => {
  const { waits, lines } = startJob();
  await vi.waitFor(() => expect(waits).toHaveLength(1));
  await changeGuest(suite.db, ids[0]!, { name: "Marcy" });
  // The runner's shortest wait between two passes.
  await vi.waitFor(() => expect(waits).toHaveLength(2));
  waits[1]!.end();
  await vi.waitFor(() =>
    expect(lines()[0]).toMatchObject({ line: expect.stringContaining("marcy") }),
  );
});

it("builds nothing on a mirror", async () => {
  const { list, waits, opened, runner } = startJob({ isPrimary: () => false });
  await vi.waitFor(() => expect(waits).toHaveLength(1));
  expect(runner.views()["customer.search"]).toMatchObject({ state: "not_applicable" });
  expect(opened).toEqual([]);
  expect(list.state()).toBe("preparing");
});

describe("the venue's list", () => {
  async function venueList() {
    const log = vi.fn();
    const wake = vi.fn();
    const list = await venueCustomerSearch({
      db: suite.db,
      moduleSources: enabledSearchSources(ALL_MODULES),
      runner: { wake },
      log,
    });
    onTestFinished(() => list.close());
    return { list, log, wake };
  }

  it("takes a phone with or without the venue country's prefix", async () => {
    const { list } = await venueList();
    const createdBy = await seedPerson(suite.db);
    await withTransaction(suite.db, async (tx) => {
      await tx.insert(bookings).values({
        ...(await bookingSlot(tx, "2026-12-24", "21:00")),
        partySize: 2,
        contactName: "Anna",
        contactPhone: "612 345 678",
        tabId: ids[0]!,
        createdBy,
      });
    });
    await list.refresh(running());
    for (const text of ["612345678", "+34 612345678", "0034612345678"])
      expect((await list.find(text))?.withoutAmount, text).toEqual([ids[0]]);
  });

  it("a failed search logs none of what was typed and wakes the job", async () => {
    const { list, log, wake } = await venueList();
    await list.refresh(running());
    vi.spyOn(suite.db, "all").mockImplementationOnce(() => {
      throw new Error('fts5: syntax error near "regular"');
    });
    expect(await list.find("regular")).toBeUndefined();
    vi.restoreAllMocks();
    expect(log.mock.calls).toEqual([["error", "customer_search.failed", { errorCode: "unknown" }]]);
    expect(wake.mock.calls).toEqual([["customer.search"]]);
    expect(list.state()).toBe("failed");
  });
});
