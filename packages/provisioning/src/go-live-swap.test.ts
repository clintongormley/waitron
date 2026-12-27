import * as fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import {
  incomingPieces,
  openGoLiveSwap,
  readGoLiveSwap,
  writeSwapFile as writeGoLiveSwap,
  type GoLiveSwap,
} from "./go-live-swap.js";

let stateDir: string;
beforeEach(async () => {
  stateDir = await fs.mkdtemp(join(tmpdir(), "go-live-swap-"));
});
afterEach(() => fs.rm(stateDir, { recursive: true, force: true }));

const put = async (...paths: string[]) => {
  for (const path of paths) {
    await fs.mkdir(dirname(join(stateDir, path)), { recursive: true });
    await fs.writeFile(join(stateDir, path), path);
  }
};
const venue = (path: string) => ({ root: "venue" as const, path });
const state = (path: string) => ({ root: "state" as const, path });
const needed = [venue("venue.db"), venue("node.db"), state("trading.env")];
const swap: GoLiveSwap = {
  version: 1,
  to: "live",
  practiceNodeId: "practice-box",
  liveNodeId: "live-box",
  incoming: [...needed, state("disk-root/0123456789abcdef")],
};
const refused = (reason: string) => ({ code: "go_live.swap_unfinished", params: {}, reason });

it("reads back the swap file it wrote, which only the server may read", async () => {
  await fs.mkdir(join(stateDir, "go-live"));
  for (const to of ["live", "practice"] as const) {
    await writeGoLiveSwap(stateDir, { ...swap, to });
    expect(await readGoLiveSwap(stateDir)).toEqual({ ...swap, to });
  }
  expect((await fs.stat(join(stateDir, "go-live/swap.json"))).mode & 0o777).toBe(0o600);
});

it("answers null where there is no folder, no swap file, or only empty folders", async () => {
  expect(await readGoLiveSwap(stateDir)).toBeNull();
  await put("go-live/live/venue/venue.db", "go-live/pack-not-received.json");
  expect(await readGoLiveSwap(stateDir)).toBeNull();
  await fs.mkdir(join(stateDir, "go-live/practice/venue"), { recursive: true });
  expect(await readGoLiveSwap(stateDir)).toBeNull();
});

it.each(["venue/venue.db-wal", "trading.env"])(
  "refuses practice's %s set aside with no swap file",
  async (path) => {
    await put(`go-live/practice/${path}`);
    await expect(readGoLiveSwap(stateDir)).rejects.toMatchObject(refused("swap_file_lost"));
  },
);

it("refuses a file in the place of practice's folder", async () => {
  await put("go-live/practice");
  await expect(readGoLiveSwap(stateDir)).rejects.toMatchObject(refused("ENOTDIR"));
});

const withPiece = (piece: unknown) => ({ ...swap, incoming: [...needed, piece] });
it.each<[string, unknown]>([
  ["an unknown version", { ...swap, version: 2 }],
  ["an unknown direction", { ...swap, to: "demo" }],
  ["no practice box", { ...swap, practiceNodeId: undefined }],
  ["an empty live box", { ...swap, liveNodeId: "" }],
  ["practice as opened", { ...swap, to: "practice", opened: true }],
  ["another word for opened", { ...swap, opened: "yes" }],
  ["no list", { ...swap, incoming: undefined }],
  ["an empty list", { ...swap, incoming: [] }],
  ...needed.map((piece): [string, unknown] => [
    `a list without ${piece.path}`,
    { ...swap, incoming: swap.incoming.filter((listed) => listed !== piece) },
  ]),
  ["an empty piece", withPiece(null)],
  ["an unknown root", withPiece({ root: "home", path: "flows" })],
  ["a piece without a path", withPiece({ root: "state" })],
  ...["/etc/passwd", "../flows", "flows/../../x", "./tls", "", "secrets.env", "tls/ca.key"].map(
    (path): [string, unknown] => [`the path "${path}"`, withPiece(state(path))],
  ),
  ...["go-live/live", "disk-root", "disk-root/0123456789abcdef.tmp"].map(
    (path): [string, unknown] => [`the path "${path}"`, withPiece(state(path))],
  ),
])("refuses a swap file with %s", async (_, value) => {
  await fs.mkdir(join(stateDir, "go-live"));
  await fs.writeFile(join(stateDir, "go-live/swap.json"), JSON.stringify(value));
  await expect(readGoLiveSwap(stateDir)).rejects.toMatchObject(refused("swap_file_invalid"));
});

it("refuses bad JSON, and a folder or a link in the file's place", async () => {
  const file = join(stateDir, "go-live/swap.json");
  await put("go-live/swap.json");
  await expect(readGoLiveSwap(stateDir)).rejects.toMatchObject(refused("swap_file_unreadable"));
  await fs.writeFile(join(stateDir, "elsewhere"), JSON.stringify(swap));
  await fs.rm(file);
  await fs.symlink(join(stateDir, "elsewhere"), file);
  await expect(readGoLiveSwap(stateDir)).rejects.toMatchObject(refused("swap_file_unreadable"));
  await fs.rm(file);
  await fs.mkdir(file);
  await expect(readGoLiveSwap(stateDir)).rejects.toMatchObject(refused("swap_file_unreadable"));
});

it("counts live as opened only once the folder of the swap file has reached the disk", async () => {
  await fs.mkdir(join(stateDir, "go-live"));
  await writeGoLiveSwap(stateDir, swap);
  // It can be written in, and not be opened to flush it.
  await fs.chmod(join(stateDir, "go-live"), 0o300);
  for (let n = 0; n < 2; n++) {
    await expect(openGoLiveSwap(stateDir, "live-box")).rejects.toMatchObject({ code: "EACCES" });
    expect(await readGoLiveSwap(stateDir)).toEqual({ ...swap, opened: true });
  }
  // Nothing more is written once opened: a live restaurant starts on a full disk.
  await fs.chmod(join(stateDir, "go-live"), 0o500);
  await openGoLiveSwap(stateDir, "live-box");
  await fs.chmod(join(stateDir, "go-live"), 0o700);
});

it.each<[string, GoLiveSwap, string]>([
  ["a way back that has not begun", { ...swap, to: "practice" }, "live-box"],
  ["a way back that has not ended", { ...swap, to: "practice" }, "practice-box"],
  ["a swap saved after practice started", swap, "practice-box"],
])("refuses to open over %s, and leaves the file as it is", async (_, saved, nodeId) => {
  await fs.mkdir(join(stateDir, "go-live"));
  await writeGoLiveSwap(stateDir, saved);
  await expect(openGoLiveSwap(stateDir, nodeId)).rejects.toMatchObject(refused("not_live"));
  expect(await readGoLiveSwap(stateDir)).toEqual(saved);
});

it.each([
  {
    to: "live" as const,
    listed: [
      ...["venue.db-wal", "venue.db", "node.db", ".venue.db-litestream"].map(venue),
      ...["trading.env", "backup.env", "module-records", "disk-root/0123456789abcdef"].map(state),
    ],
    left: ["venue/venue.lock", "venue/migrations.lock", "disk-root/0123456789abcdef.tmp"].concat(
      ["flows/setup/record.json", "scratch/one", "secrets.env"],
      ["fiscal-readiness-db-1/venue.db"],
    ),
  },
  {
    to: "practice" as const,
    listed: [
      ...["venue.db-wal", "venue.db"].map(venue),
      ...["trading.env", "flows", "fiscal-readiness-db-1"].map(state),
    ],
    left: [],
  },
])("lists what comes in when the box goes to $to", async ({ to, listed, left }) => {
  const inside = listed.map(({ root, path }) => (root === "venue" ? `venue/${path}` : path));
  await put(...[...inside, ...left].map((path) => `go-live/${to}/${path}`));
  const pieces = await incomingPieces(stateDir, to);
  expect(pieces).toHaveLength(listed.length);
  expect(pieces).toEqual(expect.arrayContaining(listed));
});
