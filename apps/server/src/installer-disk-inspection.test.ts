import { expect, it } from "vitest";
import { readDiskSnapshot } from "./installer-disk-inspection.js";

it("replays the filesystem log only on a memory snapshot and releases it after a failed read", async () => {
  const commands: string[] = [];
  const run = async (command: string, args: string[]) => {
    commands.push([command, ...args].join(" "));
    if (command === "stat") return "tmpfs\n";
    if (command === "blockdev") return "491520\n";
    if (command === "losetup") return "/dev/loop7\n";
    return "";
  };
  await expect(
    readDiskSnapshot(run, "old", "/run/trial", async (mount) => {
      commands.push("read " + mount);
      throw new Error("unreadable");
    }),
  ).rejects.toThrow("unreadable");
  expect(commands).toEqual([
    "stat -f -c %T /run/trial",
    "blockdev --getsz /dev/mapper/old",
    "truncate -s 64M /run/trial/cow",
    "losetup -f --show /run/trial/cow",
    "dmsetup create old-view --table 0 491520 snapshot /dev/mapper/old /dev/loop7 N 8",
    "mount -t btrfs -o nodev,nosuid,noexec,subvol=@volumes /dev/mapper/old-view /run/trial/volumes",
    "read /run/trial/volumes",
    "umount /run/trial/volumes",
    "dmsetup remove old-view",
    "losetup -d /dev/loop7",
  ]);
});

it("refuses a disk-backed scratch directory before creating a writable layer", async () => {
  await expect(
    readDiskSnapshot(
      async () => "ext4",
      "old",
      "/run/trial",
      async () => "sale",
    ),
  ).rejects.toThrow("tmpfs");
});
