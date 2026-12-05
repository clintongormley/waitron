import { existsSync } from "node:fs";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { removeFileDurable } from "./fs-atomic.js";

describe("removeFileDurable", () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "fs-atomic-"));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("removes the file", async () => {
    const file = join(dir, "note.json");
    await writeFile(file, "{}");
    await removeFileDurable(file);
    expect(existsSync(file)).toBe(false);
  });

  it("treats a missing folder as already removed", async () => {
    await expect(removeFileDurable(join(dir, "gone", "note.json"))).resolves.toBeUndefined();
  });

  it.skipIf(process.getuid?.() === 0)(
    "passes a folder sync failure other than a missing folder to the caller",
    async () => {
      const folder = join(dir, "locked");
      await mkdir(folder);
      const file = join(folder, "note.json");
      await writeFile(file, "{}");
      await chmod(folder, 0o300);
      try {
        await expect(removeFileDurable(file)).rejects.toMatchObject({ code: "EACCES" });
      } finally {
        await chmod(folder, 0o700);
      }
      expect(existsSync(file)).toBe(false);
    },
  );
});
