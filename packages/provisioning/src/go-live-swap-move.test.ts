import * as fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, expect, it, vi } from "vitest";
import { STATE_LAYOUT } from "@waitron/store";
import {
  incomingPieces,
  moveGoLivePieces,
  readGoLiveSwap,
  writeGoLiveSwap,
  type GoLiveSwap,
} from "./go-live-swap.js";

// Flushing a folder takes milliseconds: the loops over every stop point leave it out.
const flush = vi.hoisted(() => ({ on: true }));
vi.mock("./folder-sync.js", async (original) => {
  const real = await original<typeof import("./folder-sync.js")>();
  return { ...real, syncFolder: async (path: string) => flush.on && real.syncFolder(path) };
});

const dirs: string[] = [];
afterEach(async () => {
  flush.on = true;
  await Promise.all(dirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

type Tree = Record<string, string>;
/** Files whose content names the box they belong to, laid out under `at`. */
const files = (owner: string, paths: readonly string[], at = ""): Tree =>
  Object.fromEntries(paths.map((path) => [at + path, `${owner}'s ${path}`]));

const HEARTBEAT = "venue/venue.holder.json";
const KEY = "disk-root/00000000000000aa";
const BOTH = files("either", [
  ...["secrets.env", "tls/ca.crt", "logs/box.log", "records/old/one", "disk-root/00000000000000bb"],
]);
const PRACTICE = [
  ...["venue/venue.db", "venue/venue.db-wal", "venue/node.db", "venue/.venue.db-litestream/one"],
  ...["trading.env", "backup.env", "module-records/x.json", "flows/setup/record.json"],
  ...["cloud/link.json", "fiscal-readiness-db-1/venue.db"],
];
const LIVE = [
  ...["venue/venue.db", "venue/venue.db-wal", "venue/node.db", "venue/node.db-shm"],
  ...["trading.env", "backup.env", "module-records/y.json"],
];
const LEFT = files(
  "live",
  ["flows/setup/record.json", "fiscal-readiness-db-2/venue.db"],
  "go-live/live/",
);
const GONE = "scratch/gone-live/";
const practiceBox: Tree = {
  ...BOTH,
  ...files("practice", PRACTICE),
  ...files("live", [...LIVE, KEY], "go-live/live/"),
  ...LEFT,
};
const liveBox: Tree = {
  ...BOTH,
  ...files("live", [...LIVE, KEY]),
  ...files("practice", PRACTICE, "go-live/practice/"),
  ...LEFT,
};
const TRIPS = {
  live: { before: practiceBox, after: liveBox },
  practice: {
    before: liveBox,
    after: {
      ...BOTH,
      ...files("live", [KEY]),
      ...files("practice", PRACTICE),
      ...files("live", LIVE, GONE),
      ...LEFT,
    },
  },
};

async function box(to: GoLiveSwap["to"], extra: Tree = {}) {
  const stateDir = await fs.realpath(await fs.mkdtemp(join(tmpdir(), "go-live-move-")));
  dirs.push(stateDir);
  const put = async (tree: Tree) => {
    for (const [path, content] of Object.entries(tree)) {
      await fs.mkdir(dirname(join(stateDir, path)), { recursive: true });
      await fs.writeFile(join(stateDir, path), content);
    }
  };
  await put({ ...TRIPS[to].before, ...extra });
  const swap: GoLiveSwap = {
    version: 1,
    to,
    practiceNodeId: "practice-box",
    liveNodeId: "live-box",
    incoming: await incomingPieces(stateDir, to),
  };
  await writeGoLiveSwap(stateDir, swap);
  const tree = async (): Promise<Tree> => {
    const found: Tree = {};
    for (const entry of await fs.readdir(stateDir, { recursive: true, withFileTypes: true })) {
      const path = join(entry.parentPath, entry.name);
      if (entry.isFile()) found[relative(stateDir, path)] = await fs.readFile(path, "utf8");
    }
    for (const own of ["go-live/swap.json", "venue/venue.lock", HEARTBEAT]) delete found[own];
    return found;
  };
  let renames = 0;
  /** Moves; `stop` counts the points before and after each rename, and cuts the move at that one. */
  const move = async (stop = -1) => {
    renames = 0;
    await moveGoLivePieces({ stateDir, venueDir: join(stateDir, "venue") }, swap, {
      ...fs,
      rename: async (from, to) => {
        if (stop === 2 * renames) throw new Error("cut");
        await fs.rename(from, to);
        if (stop === 2 * renames++ + 1) throw new Error("cut");
      },
    });
    return renames;
  };
  const remove = (path: string) => fs.rm(join(stateDir, path), { recursive: true, force: true });
  return { stateDir, swap, put, tree, move, remove };
}
const refused = { code: "go_live.swap_unfinished", params: {} };

it.each(["live", "practice"] as const)(
  "moves every file to its own box's place on the way to %s, with its side files",
  async (to) => {
    const { stateDir, tree, move } = await box(to, { "backup-room-note.json": "a note" });

    await move();

    expect(await tree()).toEqual(TRIPS[to].after);
    const aside = join(stateDir, to === "live" ? "go-live/practice" : GONE);
    expect((await fs.stat(aside)).mode & 0o777).toBe(0o700);
  },
);

it.each(["live", "practice"] as const)(
  "ends with every file in its own box's place after a stop at any point on the way to %s",
  { timeout: 120_000 },
  async (to) => {
    flush.on = false;
    const total = 2 * (await (await box(to)).move());
    expect(total).toBeGreaterThan(24);
    const afterwards = ["resumes", "is cut again"];
    if (to === "live") afterwards.push("has lost its disk key");
    for (let stop = 0; stop < total; stop++)
      for (const then of afterwards) {
        const { tree, move, remove } = await box(to);
        await expect(move(stop), `stop ${stop}`).rejects.toMatchObject(refused);
        // Every start empties scratch, where the way back puts live's own files.
        await remove("scratch");
        const lost = then === "has lost its disk key";
        if (lost) await Promise.all([KEY, `go-live/live/${KEY}`].map(remove));
        if (then === "is cut again") await move(1).catch(() => remove("scratch"));

        await move();

        await remove("scratch");
        const expected = { ...TRIPS[to].after };
        for (const path of Object.keys(expected))
          if (path.startsWith(GONE) || (lost && path === KEY)) delete expected[path];
        expect(await tree(), `stop ${stop}, ${then}`).toEqual(expected);
      }
  },
);

it.each(["live", "practice"] as const)(
  "writes the swap file again before the first move to %s, and moves nothing when it cannot",
  async (to) => {
    const { stateDir, swap, tree, move, put, remove } = await box(to);
    await put({ "backup-room-note.json": "the old box's" });
    const file = join(stateDir, "go-live/swap.json");
    await fs.writeFile(file, "an older one");
    // A folder in the place of the writer's working copy: the write fails.
    await fs.mkdir(`${file}.tmp`);
    const before = await tree();
    await expect(move()).rejects.toMatchObject({ ...refused, reason: "ERR_FS_EISDIR" });
    expect(await tree()).toEqual(before);

    await remove("go-live/swap.json.tmp");
    await expect(move(0)).rejects.toMatchObject(refused);
    expect(await readGoLiveSwap(stateDir)).toEqual(swap);
    await move();

    await fs.writeFile(file, "left alone");
    await put({ "backup-room-note.json": "the new box's", [HEARTBEAT]: "a crashed server's" });
    expect(await move()).toBe(0);
    expect(await fs.readFile(join(stateDir, HEARTBEAT), "utf8")).toBe("a crashed server's");
    expect(await fs.readFile(file, "utf8")).toBe("left alone");
    expect((await tree())["backup-room-note.json"]).toBe("the new box's");
  },
);

it("moves every entry of the state folder but those that stay", async () => {
  const { stateDir, move, put, tree } = await box("live");
  const there = Object.keys(await tree());
  for (const { name, kind } of STATE_LAYOUT)
    if (!there.some((path) => path === name || path.startsWith(`${name}/`)))
      await put({ [kind === "folder" ? `${name}/x` : kind === "file" ? name : `${name}2`]: "x" });

  await move();

  const stay = [
    ...["secrets.env", "tls", "disk-root", "spare-space", "spare-space.released", "recovery.json"],
    ...["recovery.lock", "stop-mark.json", "logs", "records", "scratch", "venue", "go-live"],
    ...["environment-recovery-move.json", "replaced-reset.json"],
  ];
  const cameIn = ["trading.env", "backup.env", "module-records"];
  expect((await fs.readdir(stateDir)).sort()).toEqual([...stay, ...cameIn].sort());
  // A new entry goes out: list it here only once live is known to do without it.
  const wentOut = [
    ...["admin-shutdown.json", "backup-download.json", "backup-room-start-deleted.json", "cloud"],
    ...["checked-addresses.json", "fiscal-readiness-db-1", "fiscal-readiness-db-2", "flows"],
    ...["handover", "identity-change.json", "pair-copy", "pair-store", "pending-adoption.json"],
    ...["problem-reports", "replaced.json", "reset-request.json", "setup-box-name", "stream"],
    ...["setup-clock-step.json", "trading.env.replaced"],
  ];
  const out = await fs.readdir(join(stateDir, "go-live/practice"));
  expect(out.sort()).toEqual([...cameIn, ...wentOut, "venue"].sort());
});

it("refuses to go on without a piece that has not come in, and moves nothing", async () => {
  flush.on = false;
  const total = 2 * (await (await box("live")).move());
  const paths = ["venue/venue.db", "venue/venue.db-wal", "backup.env", "trading.env"];
  for (let stop = -1; stop < total; stop++)
    for (const path of paths) {
      const { swap, tree, move, remove } = await box("live");
      swap.incoming.sort((a, b) => (a.path < b.path ? -1 : 1));
      if (stop >= 0) await expect(move(stop)).rejects.toMatchObject(refused);
      const waiting = Object.keys(await tree()).some((name) =>
        `${name}/`.startsWith(`go-live/live/${path}/`),
      );
      if (!waiting) continue;
      await remove(`go-live/live/${path}`);
      const before = await tree();
      await expect(move(), `stop ${stop}, ${path}`).rejects.toMatchObject(refused);
      expect(await tree(), `stop ${stop}, ${path}`).toEqual(before);
    }
});

it("never overwrites a file put in a waiting piece's place", async () => {
  flush.on = false;
  const total = 2 * (await (await box("live")).move());
  let tried = 0;
  for (let stop = 0; stop < total; stop++)
    for (const path of ["venue/venue.db", "trading.env"]) {
      const { tree, move, put, remove } = await box("live");
      await expect(move(stop)).rejects.toMatchObject(refused);
      await remove(`go-live/live/${KEY}`);
      if (path in (await tree())) continue;
      tried++;
      await put({ [path]: "a stranger" });
      await expect(move()).rejects.toMatchObject(refused);
      expect(await tree()).toMatchObject({
        [path]: "a stranger",
        ...files("live", [path], "go-live/live/"),
        ...files("practice", [path], "go-live/practice/"),
      });
    }
  expect(tried).toBeGreaterThan(10);
});

it("still asks for the databases and trading.env once all is in, but not for side files", async () => {
  const { stateDir, put, tree, move, remove } = await box("live");
  await move();
  await remove("venue/venue.db-wal");
  const after = await tree();
  await move();
  expect(await tree()).toEqual(after);
  await remove("trading.env");
  await put({ [HEARTBEAT]: "a crashed server's" });
  await expect(move()).rejects.toMatchObject({ reason: "missing state/trading.env" });
  expect(await fs.readFile(join(stateDir, HEARTBEAT), "utf8")).toBe("a crashed server's");
});

it("does nothing once live has opened, and leaves the sign of a crash", async () => {
  const { stateDir, swap, put, tree, move } = await box("live");
  swap.opened = true;
  await put({ [HEARTBEAT]: "a crashed server's" });
  const before = await tree();
  expect(await move()).toBe(0);
  expect(await tree()).toEqual(before);
  expect(await fs.readFile(join(stateDir, HEARTBEAT), "utf8")).toBe("a crashed server's");
});

it("refuses while another program holds the venue folder", async () => {
  const { stateDir, tree, move } = await box("live");
  const before = await tree();
  const other = new DatabaseSync(join(stateDir, "venue/venue.lock"));
  other.exec("begin immediate");
  const reason = "provisioning.database_in_use";
  await expect(move()).rejects.toMatchObject({ ...refused, reason });
  other.close();
  expect(await tree()).toEqual(before);
});
