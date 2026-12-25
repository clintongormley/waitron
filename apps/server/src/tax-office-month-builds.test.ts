import { randomBytes } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Readable } from "node:stream";
import { strFromU8, unzipSync } from "fflate";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { AppError } from "@waitron/shared";
import { SPACE_LOW_BYTES } from "./free-space-watch.js";
import type { TaxOfficeMonth } from "./tax-office-export.js";
import {
  createTaxOfficeMonthBuilds,
  TAX_OFFICE_KEEP_MS,
  type TaxOfficeMonthBuilds,
} from "./tax-office-month-builds.js";

/** While armed, a build file's open is held until a removal returns, or until 50 ms after its
 * own stream is destroyed; `events` records the order of opening, closing and removal. */
const slowOpen = vi.hoisted(() => ({
  armed: false,
  release: null as (() => Promise<void>) | null,
  timers: [] as ReturnType<typeof setTimeout>[],
  events: [] as string[],
}));
const measuring = vi.hoisted(() => ({
  /** Runs once, while the next `stat` is under way. */
  during: null as (() => void) | null,
}));
vi.mock("node:fs/promises", async (original) => {
  const real = await original<typeof import("node:fs/promises")>();
  return {
    ...real,
    rm: async (...args: Parameters<typeof real.rm>) => {
      slowOpen.events.push("remove started");
      await real.rm(...args);
      slowOpen.events.push("remove returned");
      await slowOpen.release?.();
    },
    stat: vi.fn(async (...args: Parameters<typeof real.stat>) => {
      const during = measuring.during;
      measuring.during = null;
      const result = await real.stat(...args);
      during?.();
      return result;
    }),
  };
});

vi.mock("node:fs", async (original) => {
  const real = await original<typeof import("node:fs")>();
  return {
    ...real,
    createWriteStream(...args: Parameters<typeof real.createWriteStream>) {
      if (!slowOpen.armed) return real.createWriteStream(...args);
      const [path, options] = args;
      let release: (() => Promise<void>) | null = null;
      let fallback: ReturnType<typeof setTimeout> | null = null;
      const stream = real.createWriteStream(path, {
        ...(typeof options === "string" ? { encoding: options } : options),
        fs: {
          ...real,
          open(file: string, flags: string, mode: number, done: (...a: unknown[]) => void) {
            slowOpen.events.push("open requested");
            let opened: Promise<void> | null = null;
            const own = () => {
              if (slowOpen.release === own) slowOpen.release = null;
              if (fallback !== null) clearTimeout(fallback);
              opened ??= new Promise<void>((resolve) => {
                real.open(file, flags, mode, (error, fd) => {
                  slowOpen.events.push(error ? `open failed ${error.code}` : "opened");
                  done(error, fd);
                  resolve();
                });
              });
              return opened;
            };
            release = own;
            slowOpen.release = own;
          },
        },
      });
      stream.once("close", () => slowOpen.events.push("closed"));
      const destroy = stream.destroy.bind(stream);
      stream.destroy = (error?: Error) => {
        slowOpen.events.push("destroyed");
        if (fallback === null) {
          fallback = setTimeout(() => void release?.(), 50);
          slowOpen.timers.push(fallback);
        }
        return destroy(error);
      };
      return stream;
    },
  };
});

const folders: string[] = [];
afterEach(() => {
  slowOpen.armed = false;
  slowOpen.release = null;
  for (const timer of slowOpen.timers.splice(0)) clearTimeout(timer);
  slowOpen.events = [];
  for (const folder of folders.splice(0)) {
    chmodSync(folder, 0o700);
    if (existsSync(join(folder, "tax-office"))) chmodSync(join(folder, "tax-office"), 0o700);
    rmSync(folder, { recursive: true, force: true });
  }
});

const ANA = "00000000-0000-4000-8000-0000000000a1";
const BEA = "00000000-0000-4000-8000-0000000000b2";

function input(month: string): TaxOfficeMonth {
  return {
    month,
    issued: { from: `${month}-01`, to: `${month}-28`, timeZone: "Europe/Madrid" },
    language: "en",
    venue: null,
    at: new Date("2026-02-01T10:00:00.000Z"),
  };
}

type Entries = Parameters<typeof createTaxOfficeMonthBuilds>[0]["entries"];

async function* stubEntries(): AsyncGenerator<{ name: string; content: string | Uint8Array }> {
  yield await Promise.resolve({ name: "README.txt", content: "hello" });
  yield { name: "invoices.csv", content: new Uint8Array([1, 2, 3]) };
}

function setup(
  entries: Entries = () => stubEntries(),
  controller = new AbortController(),
  freeBytes: () => Promise<number | null> = () => Promise.resolve(null),
) {
  const dir = join(mkdtempSync(join(tmpdir(), "tax-office-builds-")), "tax-office");
  folders.push(dirname(dir));
  let now = new Date("2026-02-01T10:00:00.000Z");
  const changed = vi.fn();
  const wake = vi.fn();
  const log = vi.fn();
  const builds = createTaxOfficeMonthBuilds({
    dir,
    now: () => now,
    entries,
    changed,
    wake,
    log,
    freeBytes,
  });
  const pass = () => builds.job().pass({ now, signal: controller.signal });
  return {
    dir,
    builds,
    changed,
    wake,
    log,
    controller,
    pass,
    advance: (ms: number) => {
      now = new Date(now.getTime() + ms);
    },
    files: () => (existsSync(dir) ? readdirSync(dir) : []),
  };
}

async function readyFor(t: ReturnType<typeof setup>, person: string, month: string) {
  const { view } = t.builds.claim(person, month);
  t.builds.begin(person, input(month));
  await t.pass();
  return view;
}

function idOf(builds: TaxOfficeMonthBuilds, person: string): string {
  const view = builds.view(person);
  if (view.status === "none") throw new Error("no record");
  return view.id;
}

/** The slow-opening file was closed before its removal began. */
function expectClosedBeforeRemoval() {
  const { events } = slowOpen;
  expect(events).toContain("remove started");
  expect(events.indexOf("closed"), JSON.stringify(events)).toBeGreaterThanOrEqual(0);
  expect(events.indexOf("closed"), JSON.stringify(events)).toBeLessThan(
    events.indexOf("remove started"),
  );
}

/** The person's ready file, asked for by the id their view shows. */
function fileOf(t: ReturnType<typeof setup>, person: string) {
  return t.builds.file(person, idOf(t.builds, person));
}

it("builds a claimed and begun month into a ready file holding the entries", async () => {
  const t = setup();
  expect(t.builds.view(ANA)).toEqual({ status: "none" });
  const { claimed, view } = t.builds.claim(ANA, "2026-01");
  expect(claimed).toBe(true);
  expect(view).toEqual({ status: "building", id: expect.any(String), month: "2026-01" });
  expect(t.changed).toHaveBeenCalledTimes(1);
  t.builds.begin(ANA, input("2026-01"));
  expect(t.wake).toHaveBeenCalledTimes(1);
  if (view.status !== "building") throw new Error("not building");
  const result = await t.pass();
  const file = t.builds.file(ANA, view.id);
  expect(file).not.toBeNull();
  expect(file!.path).toBe(join(t.dir, `${view.id}.zip`));
  const expiresAt = new Date(
    Date.parse("2026-02-01T10:00:00.000Z") + TAX_OFFICE_KEEP_MS,
  ).toISOString();
  expect(t.builds.view(ANA)).toEqual({
    status: "ready",
    id: view.id,
    month: "2026-01",
    bytes: statSync(file!.path).size,
    expiresAt,
  });
  expect(t.changed).toHaveBeenCalledTimes(2);
  expect(result.nextDueAt?.toISOString()).toBe(expiresAt);
  const files = unzipSync(new Uint8Array(readFileSync(file!.path)));
  expect(Object.keys(files)).toEqual(["README.txt", "invoices.csv"]);
  expect(strFromU8(files["README.txt"]!)).toBe("hello");
  expect([...files["invoices.csv"]!]).toEqual([1, 2, 3]);
});

it("refuses another person's claim while one builds and gives the same person the running build", async () => {
  const t = setup();
  const first = t.builds.claim(ANA, "2026-01");
  expect(() => t.builds.claim(BEA, "2026-01")).toThrow(
    expect.objectContaining({ code: "tax_office.export_running" }),
  );
  expect(() => t.builds.claim(ANA, "2025-12")).toThrow(
    expect.objectContaining({ code: "tax_office.export_running" }),
  );
  expect(t.builds.claim(ANA, "2026-01")).toEqual({ claimed: false, view: first.view });
  expect(t.changed).toHaveBeenCalledTimes(1);
});

it("deletes a person's ready file when they claim again", async () => {
  const t = setup();
  await readyFor(t, ANA, "2026-01");
  const oldId = idOf(t.builds, ANA);
  const old = t.builds.file(ANA, oldId)!;
  expect(existsSync(old.path)).toBe(true);
  const again = t.builds.claim(ANA, "2025-12");
  expect(again.claimed).toBe(true);
  await vi.waitFor(() => expect(existsSync(old.path)).toBe(false));
  expect(t.builds.file(ANA, oldId)).toBeNull();
  expect(t.builds.view(ANA)).toMatchObject({ status: "building", month: "2025-12" });
});

it("keeps a file being sent when its person claims another month, until its last request ends", async () => {
  const t = setup();
  await readyFor(t, ANA, "2026-01");
  const old = fileOf(t, ANA)!;
  const id = idOf(t.builds, ANA);
  const [first, second] = [t.builds.sending(ANA, id), t.builds.sending(ANA, id)];
  await readyFor(t, ANA, "2025-12");
  const next = `${idOf(t.builds, ANA)}.zip`;
  first();
  // Nothing marks a deletion that does not come, so any would have to show in this time.
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(existsSync(old.path)).toBe(true);
  second();
  await vi.waitFor(() => expect(t.files()).toEqual([next]));
  expect(t.builds.view(ANA)).toMatchObject({ status: "ready", month: "2025-12" });
});

it("keeps a file sent in full until another request for it ends", async () => {
  const t = setup();
  await readyFor(t, ANA, "2026-01");
  const { path } = fileOf(t, ANA)!;
  const id = idOf(t.builds, ANA);
  const [first, second] = [t.builds.sending(ANA, id), t.builds.sending(ANA, id)];
  first();
  t.builds.sent(ANA, id);
  expect(t.builds.view(ANA)).toEqual({ status: "none" });
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(existsSync(path)).toBe(true);
  second();
  await vi.waitFor(() => expect(existsSync(path)).toBe(false));
});

it("forgets a sent file and its record, but not a newer record than the one sent", async () => {
  const t = setup();
  await readyFor(t, ANA, "2026-01");
  const firstId = idOf(t.builds, ANA);
  const first = t.builds.file(ANA, firstId)!;
  t.builds.sent(ANA, firstId);
  await vi.waitFor(() => expect(existsSync(first.path)).toBe(false));
  expect(t.builds.view(ANA)).toEqual({ status: "none" });
  expect(t.changed).toHaveBeenCalledTimes(3);

  await readyFor(t, ANA, "2026-01");
  const secondId = idOf(t.builds, ANA);
  const second = t.builds.file(ANA, secondId)!;
  expect(secondId).not.toBe(firstId);
  t.builds.sent(ANA, firstId);
  expect(existsSync(second.path)).toBe(true);
  expect(t.builds.view(ANA)).toMatchObject({ status: "ready", id: secondId });
});

it.each([
  { open: "quick", slow: false },
  { open: "slow", slow: true },
])(
  "records a build whose entries throw as failed, logs once, and accepts the next claim (file open: $open)",
  async ({ slow }) => {
    slowOpen.armed = slow;
    const t = setup(async function* () {
      yield { name: "README.txt", content: "hello" };
      throw new AppError("storage.disk_full", {});
    });
    t.builds.claim(ANA, "2026-01");
    const id = idOf(t.builds, ANA);
    t.builds.begin(ANA, input("2026-01"));
    await expect(t.pass()).resolves.toEqual({
      nextDueAt: new Date(Date.parse("2026-02-01T10:00:00.000Z") + TAX_OFFICE_KEEP_MS),
    });
    expect(t.changed).toHaveBeenCalledTimes(2);
    expect(t.builds.view(ANA)).toEqual({ status: "failed", id, month: "2026-01", refusal: null });
    expect(t.builds.file(ANA, id)).toBeNull();
    expect(t.files(), JSON.stringify(slowOpen.events)).toEqual([]);
    if (slow) expectClosedBeforeRemoval();
    expect(t.log.mock.calls).toEqual([
      [
        "error",
        "tax_office.build_failed",
        { errorCode: "storage.disk_full", errorClass: "AppError", errno: null },
      ],
    ]);
    expect(t.builds.claim(BEA, "2026-01").claimed).toBe(true);
  },
);

it("records a build as failed and leaves no file when its archive cannot be made into a stream", async () => {
  const fromWeb = vi.spyOn(Readable, "fromWeb").mockImplementationOnce(() => {
    throw new TypeError("unreadable");
  });
  onTestFinished(() => fromWeb.mockRestore());
  const t = setup();
  t.builds.claim(ANA, "2026-01");
  const id = idOf(t.builds, ANA);
  t.builds.begin(ANA, input("2026-01"));
  await t.pass();
  expect(fromWeb).toHaveBeenCalledTimes(1);
  expect(t.builds.view(ANA)).toEqual({ status: "failed", id, month: "2026-01", refusal: null });
  expect(t.files()).toEqual([]);
  expect(t.log.mock.calls).toEqual([
    [
      "error",
      "tax_office.build_failed",
      { errorCode: "unknown", errorClass: "TypeError", errno: null },
    ],
  ]);
}, 2_000);

it.each([
  { open: "quick", slow: false },
  { open: "slow", slow: true },
])(
  "leaves no record and no file when the job is stopped mid-build (file open: $open)",
  async ({ slow }) => {
    slowOpen.armed = slow;
    const controller = new AbortController();
    const t = setup(async function* (_month, stopIfAsked) {
      yield { name: "README.txt", content: "hello" };
      controller.abort();
      stopIfAsked();
      yield { name: "invoices.csv", content: "never" };
    }, controller);
    t.builds.claim(ANA, "2026-01");
    t.builds.begin(ANA, input("2026-01"));
    await t.pass();
    expect(t.builds.view(ANA)).toEqual({ status: "none" });
    expect(t.files(), JSON.stringify(slowOpen.events)).toEqual([]);
    if (slow) expectClosedBeforeRemoval();
    expect(t.changed).toHaveBeenCalledTimes(2);
    expect(t.log).not.toHaveBeenCalledWith("error", "tax_office.build_failed", expect.anything());
  },
);

it("deletes an unsaved file and its record once it has been kept long enough", async () => {
  const t = setup();
  await readyFor(t, ANA, "2026-01");
  const path = fileOf(t, ANA)!.path;
  t.advance(TAX_OFFICE_KEEP_MS - 1);
  expect((await t.pass()).nextDueAt).not.toBeNull();
  expect(existsSync(path)).toBe(true);
  expect(t.changed).toHaveBeenCalledTimes(2);
  t.advance(1);
  expect(await t.pass()).toEqual({ nextDueAt: null });
  expect(t.changed).toHaveBeenCalledTimes(3);
  expect(existsSync(path)).toBe(false);
  expect(t.builds.view(ANA)).toEqual({ status: "none" });
});

it("frees the claim on release", async () => {
  const t = setup();
  t.builds.claim(ANA, "2026-01");
  t.builds.release(ANA);
  expect(t.builds.view(ANA)).toEqual({ status: "none" });
  expect(t.builds.claim(BEA, "2026-01").claimed).toBe(true);
  expect(t.changed).toHaveBeenCalledTimes(3);
});

it("offers no file and shows no record once the hour has ended, before any pass", async () => {
  const t = setup();
  await readyFor(t, ANA, "2026-01");
  const id = idOf(t.builds, ANA);
  t.advance(TAX_OFFICE_KEEP_MS - 1);
  expect(t.builds.file(ANA, id)).not.toBeNull();
  expect(t.builds.view(ANA)).toMatchObject({ status: "ready" });
  t.advance(1);
  expect(t.builds.file(ANA, id)).toBeNull();
  expect(t.builds.view(ANA)).toEqual({ status: "none" });
});

it("logs the system's error code of a failed build beside its error code and class", async () => {
  const t = setup(async function* () {
    yield { name: "README.txt", content: "hello" };
    throw Object.assign(new Error("no space left on device"), { code: "ENOSPC" });
  });
  t.builds.claim(ANA, "2026-01");
  t.builds.begin(ANA, input("2026-01"));
  await t.pass();
  expect(t.log.mock.calls).toEqual([
    [
      "error",
      "tax_office.build_failed",
      { errorCode: "unknown", errorClass: "Error", errno: "ENOSPC" },
    ],
  ]);
});

it.skipIf(process.getuid?.() === 0)(
  "frees the claim when a failed build's file cannot be deleted",
  async () => {
    let dir = "";
    const t = setup(async function* () {
      yield { name: "README.txt", content: "hello" };
      while (!existsSync(dir) || readdirSync(dir).length === 0)
        await new Promise((resolve) => setImmediate(resolve));
      chmodSync(dir, 0o500);
      throw new AppError("storage.disk_full", {});
    });
    dir = t.dir;
    try {
      t.builds.claim(ANA, "2026-01");
      t.builds.begin(ANA, input("2026-01"));
      await expect(t.pass()).resolves.toMatchObject({ nextDueAt: expect.any(Date) });
      expect(t.files()).toHaveLength(1);
      expect(t.builds.view(ANA)).toMatchObject({ status: "failed" });
      expect(t.builds.claim(BEA, "2026-01").claimed).toBe(true);
      expect(t.log.mock.calls).toEqual([
        [
          "error",
          "tax_office.build_failed",
          { errorCode: "storage.disk_full", errorClass: "AppError", errno: null },
        ],
        ["warn", "tax_office.file_remove_failed", { errno: "EACCES" }],
      ]);
    } finally {
      chmodSync(dir, 0o700);
    }
  },
);

it("says a file is requested while any request for it is being answered, and no longer once all were dropped", async () => {
  const t = setup();
  await readyFor(t, ANA, "2026-01");
  const id = idOf(t.builds, ANA);
  const requested = () => "fileRequestedByYou" in t.builds.view(ANA);
  expect(requested()).toBe(false);
  t.changed.mockClear();
  const [first, second] = [t.builds.sending(ANA, id), t.builds.sending(ANA, id)];
  expect(t.builds.view(ANA)).toMatchObject({ status: "ready", id, fileRequestedByYou: true });
  t.builds.sending(ANA, "another")();
  t.builds.sending(BEA, id)();
  first();
  expect(requested()).toBe(true);
  second();
  expect(requested()).toBe(false);
  expect(t.changed).toHaveBeenCalledTimes(4);
});

it.skipIf(process.getuid?.() === 0)(
  "forgets a sent file whose deletion fails, and logs only the system's error code",
  async () => {
    const t = setup();
    await readyFor(t, ANA, "2026-01");
    const id = idOf(t.builds, ANA);
    const { path } = t.builds.file(ANA, id)!;
    chmodSync(t.dir, 0o500);
    try {
      t.builds.sent(ANA, id);
      expect(t.builds.view(ANA)).toEqual({ status: "none" });
      await vi.waitFor(() =>
        expect(t.log.mock.calls).toEqual([
          ["warn", "tax_office.file_remove_failed", { errno: "EACCES" }],
        ]),
      );
      expect(existsSync(path)).toBe(true);
    } finally {
      chmodSync(t.dir, 0o700);
    }
  },
);

it("serves a person's file only under the id of the build that made it", async () => {
  const t = setup();
  await readyFor(t, ANA, "2026-01");
  const january = idOf(t.builds, ANA);
  expect(t.builds.file(BEA, january)).toBeNull();
  await readyFor(t, ANA, "2026-02");
  const february = idOf(t.builds, ANA);
  expect(t.builds.file(ANA, january)).toBeNull();
  expect(t.builds.file(ANA, february)).toEqual({
    path: join(t.dir, `${february}.zip`),
    month: "2026-02",
  });
});

/** A month of `count` PDFs of `size` bytes each, which the ZIP stores rather than compresses. */
function bigEntries(count: number, size: number): Entries {
  return async function* () {
    yield { name: "README.txt", content: "hello" };
    for (let index = 0; index < count; index += 1)
      yield { name: `invoices/F-${index}.pdf`, content: randomBytes(size) };
  };
}

it("stops a build whose writing would take the disk under the low-space line, naming how far the file had got and keeping no file", async () => {
  const MIB = 1024 ** 2;
  // The second reading leaves no room for even a byte more; a third would show more free.
  const readings = [SPACE_LOW_BYTES + 3 * MIB, SPACE_LOW_BYTES];
  const freeBytes = vi.fn(() => Promise.resolve(readings.shift() ?? SPACE_LOW_BYTES + 5 * MIB));
  const t = setup(bigEntries(8, MIB), undefined, freeBytes);
  t.builds.claim(ANA, "2026-01");
  const id = idOf(t.builds, ANA);
  t.builds.begin(ANA, input("2026-01"));
  await t.pass();
  const view = t.builds.view(ANA);
  expect(view).toEqual({
    status: "failed",
    id,
    month: "2026-01",
    refusal: { code: "tax_office.space_ran_out", params: { writtenBytes: expect.any(Number) } },
  });
  // The first reading allowed 3 MiB, and each entry is a little over 1 MiB, so the file had
  // taken in the README and two entries when the next would have gone past what was allowed.
  const { writtenBytes } = (view as { refusal: { params: { writtenBytes: number } } }).refusal
    .params;
  expect(writtenBytes).toBeGreaterThan(2 * MIB);
  expect(writtenBytes).toBeLessThanOrEqual(3 * MIB);
  expect(t.files()).toEqual([]);
  expect(freeBytes).toHaveBeenCalledTimes(2);
  expect(t.log.mock.calls).toEqual([
    ["warn", "tax_office.build_space_low", { freeBytes: SPACE_LOW_BYTES }],
  ]);
});

it("keeps building while free space cannot be read, reading it again as it writes", async () => {
  const MIB = 1024 ** 2;
  const freeBytes = vi.fn(() => Promise.resolve(null));
  const t = setup(bigEntries(20, MIB), undefined, freeBytes);
  await readyFor(t, ANA, "2026-01");
  expect(t.builds.view(ANA)).toMatchObject({ status: "ready" });
  expect(freeBytes.mock.calls.length).toBeGreaterThanOrEqual(2);
});

it("finishes a file bigger than the room while the disk keeps its reserve, measuring as it writes", async () => {
  const MIB = 1024 ** 2;
  const freeBytes = vi.fn(() => Promise.resolve(SPACE_LOW_BYTES + 2 * MIB));
  const t = setup(bigEntries(6, MIB), undefined, freeBytes);
  await readyFor(t, ANA, "2026-01");
  expect(t.builds.view(ANA)).toMatchObject({ status: "ready" });
  expect(statSync(fileOf(t, ANA)!.path).size).toBeGreaterThan(6 * MIB);
  expect(freeBytes.mock.calls.length).toBeGreaterThanOrEqual(3);
});

it("leaves no record and no file when the job is stopped while the finished file is measured", async () => {
  const controller = new AbortController();
  const t = setup(undefined, controller);
  t.builds.claim(ANA, "2026-01");
  t.builds.begin(ANA, input("2026-01"));
  measuring.during = () => controller.abort();
  await t.pass();
  expect(measuring.during).toBeNull();
  expect(t.builds.view(ANA)).toEqual({ status: "none" });
  expect(t.files()).toEqual([]);
});
