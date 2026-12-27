import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Buffer } from "node:buffer";
import { execFileSync } from "node:child_process";
import { performance } from "node:perf_hooks";
import { vi, it, expect, onTestFinished } from "vitest";
import { readInstallerInventory } from "./installer-inventory.mjs";

vi.mock("node:child_process", () => ({ execFileSync: vi.fn() }));

function setup() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "inventory-")));
  onTestFinished(() => rmSync(dir, { recursive: true }));
  const byId = join(dir, "by-id"),
    sysBlock = join(dir, "block");
  mkdirSync(byId);
  mkdirSync(sysBlock);
  const rows = [],
    compared = [];
  function disk(kname, tran, ancestor = "pci") {
    const path = join(dir, kname);
    writeFileSync(path, Buffer.alloc(4096));
    symlinkSync(path, join(byId, "id-" + kname));
    const device = join(dir, ancestor, kname, "device");
    mkdirSync(device, { recursive: true });
    symlinkSync(join(dir, ancestor, kname), join(sysBlock, kname));
    const row = { kname, path, type: "disk", tran, rm: false, hotplug: false };
    rows.push(row);
    return row;
  }
  function part(parent, suffix) {
    const path = parent.path + suffix;
    writeFileSync(path, "");
    rows.push({ type: "part", pkname: parent.kname, path });
    return path;
  }
  const stick = disk("sda", "usb");
  const sourceRoot = part(stick, "1");
  function run(cmd, args) {
    if (cmd === "lsblk") {
      if (args.includes("-Jbd"))
        return JSON.stringify({
          blockdevices: [
            {
              type: "disk",
              path: args.at(-1),
              vendor: "Maker",
              model: "Box",
              size: 4096,
              "log-sec": 512,
            },
          ],
        });
      return JSON.stringify({ blockdevices: rows });
    }
    if (cmd === "blkid") throw Object.assign(new Error(), { status: 2 });
    if (cmd === "cmp") return compared.push(args.at(-2));
    throw new Error(cmd);
  }
  const read = (options = {}) =>
    readInstallerInventory({ byId, sysBlock, sourceRoot, run, compare: run, ...options });
  return { disk, part, read, rows, byId, sysBlock, run, compared, sourceRoot };
}
it("lists the boot stick, fixed USB, SATA, NVMe and eMMC with actual partition numbers", () => {
  const { disk, part, read, byId, sysBlock, rows, compared } = setup();
  disk("sdb", "usb");
  const sata = disk("sdc", "sata");
  const nvme = disk("nvme0n1", "nvme");
  const mmc = disk("mmcblk0", "mmc");
  writeFileSync(join(sysBlock, "mmcblk0/device/type"), "MMC\n");
  part(nvme, "p3");
  part(nvme, "p1");
  part(mmc, "p1");
  symlinkSync(nvme.path, join(byId, "a-first"));
  for (const kname of ["zram0", "nbd0"]) rows.push({ type: "disk", kname });
  disk("mmcblk0boot0", null);
  disk("mmcblk0rpmb", null);
  disk("mmcblk0gp0", "mmc");
  disk("mtdblock0", null);
  const list = read();
  expect(list.map((d) => [d.observation.attachment, d.contents])).toEqual([
    ["installer", "unknown"],
    ["external", "unknown"],
    ["internal", "blank"],
    ["internal", "blank"],
    ["internal", "blank"],
  ]);
  expect(list[3]).toMatchObject({
    path: nvme.path,
    partitionPaths: { 1: nvme.path + "p1", 3: nvme.path + "p3" },
    maker: "Maker",
    model: "Box",
    sizeBytes: 4096,
    observation: { diskId: "a-first" },
  });
  expect(list[4].partitionPaths).toEqual({ 1: mmc.path + "p1" });
  expect(compared).toEqual([sata.path, nvme.path, mmc.path]);
  mmc.tran = null;
  expect(read()[4].observation.attachment).toBe("internal");
});
it("keeps unclear and hot-pluggable media out of unattended comparisons", () => {
  const { disk, read, sysBlock, compared } = setup();
  disk("vdb", "virtio");
  disk("sdb", "sata", "usb2");
  disk("nvme0n1", "nvme").hotplug = true;
  disk("nvme1n1", "nvme", "bridge");
  writeFileSync(join(realpathSync(join(sysBlock, "nvme1n1")), "../removable"), "removable");
  disk("mmcblk1", "mmc");
  writeFileSync(join(sysBlock, "mmcblk1/device/type"), "SD");
  disk("mmcblk2", "mmc");
  disk("sdc", "sata").rm = true;
  expect(
    read()
      .slice(1)
      .map((d) => d.observation.attachment),
  ).toEqual(["unknown", "external", "unknown", "unknown", "external", "unknown", "unknown"]);
  expect(compared).toEqual([]);
});
it("refuses missing or ambiguous boot ancestry and wrong partition nodes", () => {
  const { read, rows, part, disk, sourceRoot } = setup();
  expect(() => read({ sourceRoot: rows[0].path })).toThrow();
  rows.push({ ...rows[1], pkname: "sdb", path: sourceRoot });
  expect(() => read()).toThrow();
  rows.pop();
  expect(read()).toHaveLength(1);
  const second = disk("sdb", "usb");
  part(second, "2");
  rows.push({ ...rows.at(-1) });
  expect(() => read()).toThrow();
  rows.pop();
  expect(read()[1].partitionPaths).toEqual({ 2: second.path + "2" });
  const stick = rows.shift();
  expect(() => read()).toThrow();
  rows.unshift(stick);
  expect(read()[0].observation.attachment).toBe("installer");
  part(disk("nvme0n1", "nvme"), "3");
  expect(() => read()).toThrow();
});
it("refuses a second stick with no distinct id", () => {
  const { read, disk, byId } = setup();
  disk("sdb", "usb");
  unlinkSync(join(byId, "id-sdb"));
  expect(() => read()).toThrow();
});
it("rechecks the first drive's identity after probing the last", () => {
  const { read, disk, byId, run } = setup();
  const other = disk("sdb", "sata");
  expect(() =>
    read({
      compare(cmd, args) {
        if (cmd === "cmp") {
          const link = join(byId, "id-sda");
          unlinkSync(link);
          symlinkSync(other.path, link);
        }
        return run(cmd, args);
      },
    }),
  ).toThrow();
});

it("leaves a virtual NVMe subsystem with no physical ancestry unclear", () => {
  const { disk, read, compared } = setup();
  disk("nvme0n1", "nvme", "virtual/nvme-subsystem");
  expect(read()[1].observation.attachment).toBe("unknown");
  expect(compared).toEqual([]);
});

it("gives the next drive fresh probe time after a long comparison", () => {
  const { disk, read, run } = setup();
  disk("sdb", "sata");
  disk("sdc", "sata");
  let now = 0;
  const clock = vi.spyOn(performance, "now").mockImplementation(() => now);
  onTestFinished(() => {
    clock.mockRestore();
    execFileSync.mockReset();
  });
  execFileSync.mockImplementation((cmd, args) => {
    if (cmd === "cmp") now += 14000;
    return run(cmd, args);
  });
  expect(read({ run: undefined, compare: undefined }).map((d) => d.contents)).toEqual([
    "unknown",
    "blank",
    "blank",
  ]);
});
