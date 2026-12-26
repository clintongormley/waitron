import { expect, it, onTestFinished, vi } from "vitest";
import { createAdminShutdown, type ShutdownWork } from "./admin-shutdown.js";

const actor = { source: "person", person: "00000000-0000-4000-8000-000000000111" } as const;
const file = { name: "final.enc", path: "unused", bytes: 1 };

function box() {
  const removed = vi.fn(async () => {});
  const page = {
    check: vi.fn(async () => ({ archive: { ...file, remove: removed } })),
    save: vi.fn(async () => {}),
    clear: vi.fn(async () => {}),
    powerOff: vi.fn(async () => ({ available: true }) as const),
  };
  const jobs: string[] = [];
  const shutdown = createAdminShutdown({
    ...page,
    pauseDuties: () => {
      jobs.push("paused");
      return {
        settled: Promise.resolve(),
        drainRefunds: async () => void jobs.push("refunds drained"),
        resume: () => void jobs.push("resumed"),
      };
    },
  });
  onTestFinished(() => shutdown.close());
  return { shutdown, page, jobs, removed };
}

function ownWork(over: Partial<ShutdownWork> = {}) {
  return {
    check: vi.fn(over.check ?? (async () => {})),
    save: vi.fn(over.save ?? (async () => {})),
    clear: vi.fn(over.clear ?? (async () => {})),
  };
}

function gate() {
  let open!: () => void;
  const opened = new Promise<void>((resolve) => (open = resolve));
  return { opened, open };
}

const failure = new Error("The live restaurant is not whole");
const fails = () => Promise.reject(failure);

it("a stop with its own work runs that check, save and clear, and never powers off", async () => {
  const { shutdown, page, jobs } = box();
  const broken = ownWork({ save: fails });
  const first = shutdown.stopFor(broken);
  expect(await first.done).toEqual({ result: "failed", error: failure });
  expect(broken.check).toHaveBeenCalledOnce();
  expect(await first.cancel()).toBe(true);
  expect(broken.clear).toHaveBeenCalledOnce();

  jobs.length = 0;
  const work = ownWork({ check: async () => void jobs.push("checked") });
  expect(await shutdown.stopFor(work).done).toEqual({ result: "saved" });
  expect(jobs).toEqual(["paused", "refunds drained", "checked"]);
  expect(work.save).toHaveBeenCalledOnce();
  expect(work.clear).not.toHaveBeenCalled();
  expect(shutdown.status()).toEqual({ phase: "ready" });
  for (const ordinary of Object.values(page)) expect(ordinary).not.toHaveBeenCalled();
});

it("Go live's stop is refused while Shut down is under way: Shut down goes on and keeps its file", async () => {
  const { shutdown, removed } = box();
  shutdown.start(actor);
  await vi.waitFor(() => expect(shutdown.status().phase).toBe("download"));
  const work = ownWork();
  expect(() => shutdown.stopFor(work)).toThrow(
    expect.objectContaining({ code: "box.shutdown_in_progress" }),
  );
  expect(work.check).not.toHaveBeenCalled();
  expect(shutdown.status()).toMatchObject({ phase: "download", name: file.name });
  expect(removed).not.toHaveBeenCalled();
});

it("Cancel on the page, then a new Shut down, while a failed Go live is tidying up: the new Shut down goes on", async () => {
  const { shutdown, removed } = box();
  const clearing = gate();
  const work = ownWork({ check: fails, clear: () => clearing.opened });
  const stop = shutdown.stopFor(work);
  await stop.done;
  const cancelledOnPage = shutdown.cancel();
  let answered = false;
  const tidying = stop.cancel().finally(() => (answered = true));
  await vi.waitFor(() => expect(work.clear).toHaveBeenCalledOnce());
  expect(answered).toBe(false);
  clearing.open();
  await cancelledOnPage;
  shutdown.start(actor);
  expect(await tidying).toBe(true);
  await vi.waitFor(() => expect(shutdown.status().phase).toBe("download"));
  expect(await stop.cancel()).toBe(true);
  expect(shutdown.status().phase).toBe("download");
  expect(removed).not.toHaveBeenCalled();
  expect(work.clear).toHaveBeenCalledOnce();
});

it.each(["check", "save"] as const)(
  "Shut down anyway and Try again are refused after a failed %s",
  async (step) => {
    const { shutdown } = box();
    const work = ownWork({ [step]: fails });
    await shutdown.stopFor(work).done;
    for (const decision of ["shut-down-anyway", "retry"] as const)
      expect(() => shutdown.resolvePaused(decision)).toThrow(
        expect.objectContaining({ code: "box.shutdown_in_progress" }),
      );
    expect(shutdown.status().phase).toBe("paused");
    expect(work.check).toHaveBeenCalledOnce();
    expect(work.save).toHaveBeenCalledTimes(step === "save" ? 1 : 0);
  },
);

it("Cancel on the page during the check ends the stop as cancelled", async () => {
  const { shutdown, jobs } = box();
  const checking = gate();
  const release = gate();
  const work = ownWork({
    check: () => {
      checking.open();
      return release.opened;
    },
  });
  const stop = shutdown.stopFor(work);
  await checking.opened;
  const cancelled = shutdown.cancel();
  release.open();
  await cancelled;
  expect(await stop.done).toEqual({ result: "cancelled" });
  expect(work.save).not.toHaveBeenCalled();
  expect(shutdown.status()).toEqual({ phase: "idle" });
  expect(jobs.at(-1)).toBe("resumed");
});

it("a clear that fails keeps practice stopped, and Cancel on the page tries it again", async () => {
  const { shutdown, jobs } = box();
  const work = ownWork({ save: fails });
  const unclear = new Error("The record could not be removed");
  work.clear.mockRejectedValueOnce(unclear);
  const stop = shutdown.stopFor(work);
  await stop.done;
  await expect(stop.cancel()).rejects.toBe(unclear);
  expect(shutdown.status().phase).toBe("paused");
  expect(jobs).not.toContain("resumed");
  await shutdown.cancel();
  expect(work.clear).toHaveBeenCalledTimes(2);
  expect(shutdown.status()).toEqual({ phase: "idle" });
  expect(jobs.at(-1)).toBe("resumed");
});

it("while the server closes, a failed save is still told and cancel answers that the stop is not over", async () => {
  const { shutdown, jobs } = box();
  const saving = gate();
  const release = gate();
  const work = ownWork({
    save: async () => {
      saving.open();
      await release.opened;
      throw failure;
    },
  });
  const stop = shutdown.stopFor(work);
  await saving.opened;
  const closed = shutdown.close();
  release.open();
  await closed;
  expect(await stop.done).toEqual({ result: "failed", error: failure });
  expect(await stop.cancel()).toBe(false);
  expect(work.clear).not.toHaveBeenCalled();
  expect(jobs).not.toContain("resumed");
});
