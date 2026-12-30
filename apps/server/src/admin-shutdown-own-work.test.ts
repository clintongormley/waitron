import { Hono } from "hono";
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
  const app = new Hono();
  app.use(shutdown.middleware);
  app.post("/management-api/session", (c) => c.body(null, 204));
  app.post("/api/box/free-space", (c) => c.body(null, 204));
  app.post("/management-api/passkey/:rest{.+}", (c) => c.body(null, 204));
  const post = async (path: string) => (await app.request(path, { method: "POST" })).status;
  const signIn = () => post("/management-api/session");
  const freeSpace = () => post("/api/box/free-space");
  /** What each of the four passkey requests is answered. */
  const passkeys = async () => {
    const answers: Record<string, number> = {};
    for (const step of ["auth/options", "auth/verify", "register/options", "register/verify"])
      answers[step] = await post(`/management-api/passkey/${step}`);
    return answers;
  };
  return { shutdown, page, jobs, removed, signIn, passkeys, freeSpace };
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
  await first.cancel();
  expect(broken.clear).toHaveBeenCalledOnce();

  jobs.length = 0;
  const work = ownWork({ check: async () => void jobs.push("checked") });
  expect(await shutdown.stopFor(work).done).toEqual({ result: "saved" });
  expect(jobs).toEqual(["paused", "refunds drained", "checked"]);
  expect(work.save).toHaveBeenCalledOnce();
  expect(work.clear).not.toHaveBeenCalled();
  expect(shutdown.status()).toEqual({ phase: "ready", goLive: true });
  for (const ordinary of Object.values(page)) expect(ordinary).not.toHaveBeenCalled();
});

it("the status says whose stop it is while a Go live is checked, paused and ready, and not for a Shut down", async () => {
  const { shutdown } = box();
  const both = () => [shutdown.status(), shutdown.view()];
  const checking = gate();
  onTestFinished(checking.open);
  const stop = shutdown.stopFor(ownWork({ check: () => checking.opened.then(fails) }));
  const mark = { goLive: true };
  expect(both()).toEqual(Array(2).fill({ phase: "checking", ...mark }));
  checking.open();
  await stop.done;
  expect(both()).toEqual(Array(2).fill({ phase: "paused", errorCode: "unknown", ...mark }));
  await stop.cancel();
  expect(both()).toEqual(Array(2).fill({ phase: "idle" }));

  shutdown.start(actor);
  expect(both()).toEqual(Array(2).fill({ phase: "checking" }));
  await vi.waitFor(() => expect(shutdown.status().phase).toBe("download"));
  for (const each of both()) expect(each).not.toHaveProperty("goLive");
  await shutdown.cancel();

  await shutdown.stopFor(ownWork()).done;
  expect(both()).toEqual(Array(2).fill({ phase: "ready", ...mark }));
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
  await tidying;
  await vi.waitFor(() => expect(shutdown.status().phase).toBe("download"));
  await stop.cancel();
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

it("while the server closes, a failed save is still told and cancel leaves the box stopped", async () => {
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
  await stop.cancel();
  expect(shutdown.status()).toMatchObject({ phase: "paused", goLive: true });
  expect(work.clear).not.toHaveBeenCalled();
  expect(jobs).not.toContain("resumed");
});

it("a Dashboard sign-in is refused while a Go live is checked and once it is saved", async () => {
  const { shutdown, signIn } = box();
  const checking = gate();
  const stop = shutdown.stopFor(ownWork({ check: () => checking.opened }));
  const during = await signIn();
  checking.open();
  await stop.done;
  expect(shutdown.status().phase).toBe("ready");
  expect([during, await signIn()]).toEqual([503, 503]);
});

it("a passkey signs in exactly where a password does while the box is stopped, and none is added", async () => {
  const { shutdown, passkeys } = box();
  const registering = { "register/options": 503, "register/verify": 503 };
  const refused = { "auth/options": 503, "auth/verify": 503, ...registering };
  const answered = { "auth/options": 204, "auth/verify": 204, ...registering };
  const checking = gate();
  const failing = shutdown.stopFor(ownWork({ check: () => checking.opened.then(fails) }));
  const during = await passkeys();
  checking.open();
  await failing.done;
  expect(during).toEqual(refused);
  expect(await passkeys()).toEqual(answered);
  await failing.cancel();

  shutdown.start(actor);
  expect(await passkeys()).toEqual(answered);
  await shutdown.cancel();

  await shutdown.stopFor(ownWork()).done;
  expect(shutdown.status().phase).toBe("ready");
  expect(await passkeys()).toEqual(refused);
});

it("a Dashboard sign-in is answered once a Go live has failed, and throughout an ordinary Shut down", async () => {
  const { shutdown, signIn } = box();
  const stop = shutdown.stopFor(ownWork({ check: fails }));
  await stop.done;
  expect(await signIn()).toBe(204);
  await stop.cancel();
  shutdown.start(actor);
  expect(shutdown.status().phase).toBe("checking");
  expect(await signIn()).toBe(204);
  await vi.waitFor(() => expect(shutdown.status().phase).toBe("download"));
  expect(await signIn()).toBe(204);
});

it("Free up space is answered only while a failed Go live holds the box closed", async () => {
  const { shutdown, page, freeSpace } = box();
  const checking = gate();
  onTestFinished(checking.open);
  const stop = shutdown.stopFor(ownWork({ check: () => checking.opened.then(fails) }));
  expect(await freeSpace()).toBe(503);
  checking.open();
  await stop.done;
  expect(await freeSpace()).toBe(204);
  await stop.cancel();

  const refusedWhile = async (phase: string) => {
    await vi.waitFor(() => expect(shutdown.status().phase).toBe(phase));
    expect(await freeSpace(), phase).toBe(503);
  };
  shutdown.start(actor);
  await refusedWhile("checking");
  await refusedWhile("download");
  await shutdown.cancel();
  page.check.mockRejectedValueOnce(failure);
  shutdown.start(actor);
  await refusedWhile("paused");
  await shutdown.cancel();

  await shutdown.stopFor(ownWork()).done;
  await refusedWhile("ready");
});
