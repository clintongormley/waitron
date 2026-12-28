import { mkdtemp, rename, rmdir, stat } from "node:fs/promises";
import { once } from "node:events";
import { createConnection, createServer } from "node:net";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { expect, it, vi } from "vitest";
import { listenForUpgradeBackup } from "./upgrade-backup.js";

it("distinguishes no remote copy, broken settings, live catch-up and a fresh archive over the installer socket", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ub-"));
  const path = join(dir, "b");
  const read = async () => {
    const client = createConnection(path);
    let response = "";
    for await (const chunk of client) response += String(chunk);
    return response;
  };
  let broken = false;
  let live = false;
  let scheduled = false;
  const level = vi.fn(async () => true).mockResolvedValueOnce(false);
  const upload = vi.fn(async () => false);
  const previous = createServer().listen(join(dir, "old"));
  await once(previous, "listening");
  await rename(join(dir, "old"), path);
  previous.close();
  await once(previous, "close");
  expect((await stat(path)).isSocket()).toBe(true);
  const close = await listenForUpgradeBackup(path, async () => {
    if (broken) throw new Error("settings unreadable");
    return {
      live: live ? level : undefined,
      scheduled: scheduled ? upload : undefined,
    };
  });
  try {
    expect((await stat(path)).mode & 0o777).toBe(0o600);
    expect(await read()).toBe("unconfigured");
    broken = true;
    expect(await read()).toBe("failed");
    broken = false;
    live = true;
    expect(await read()).toBe("current");
    expect(level).toHaveBeenCalledTimes(2);
    scheduled = true;
    expect(await read()).toBe("current");
    expect(upload).not.toHaveBeenCalled();
    level.mockResolvedValue(false);
    expect(await read()).toBe("failed");
    upload.mockResolvedValueOnce(true);
    expect(await read()).toBe("current");
  } finally {
    await close();
    await rmdir(dir);
  }
});
