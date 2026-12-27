type Run = (command: string, args: string[]) => Promise<string>;

export async function readDiskSnapshot<T>(
  run: Run,
  name: string,
  scratch: string,
  read: (mount: string) => Promise<T>,
): Promise<T> {
  if ((await run("stat", ["-f", "-c", "%T", scratch])).trim() !== "tmpfs")
    throw new Error("Disk inspection needs tmpfs");
  const origin = `/dev/mapper/${name}`;
  const sectors = (await run("blockdev", ["--getsz", origin])).trim();
  const view = `${name}-view`;
  const mount = `${scratch}/volumes`;
  const changes = `${scratch}/cow`;
  await run("truncate", ["-s", "64M", changes]);
  const loop = (await run("losetup", ["-f", "--show", changes])).trim();
  try {
    // Btrfs may need to replay a committed sale even on a read-only mount.
    await run("dmsetup", [
      "create",
      view,
      "--table",
      `0 ${sectors} snapshot ${origin} ${loop} N 8`,
    ]);
    try {
      await run("mount", [
        "-t",
        "btrfs",
        "-o",
        "nodev,nosuid,noexec,subvol=@volumes",
        `/dev/mapper/${view}`,
        mount,
      ]);
      try {
        return await read(mount);
      } finally {
        await run("umount", [mount]);
      }
    } finally {
      await run("dmsetup", ["remove", view]);
    }
  } finally {
    await run("losetup", ["-d", loop]);
  }
}
