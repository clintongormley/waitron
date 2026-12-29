import { lstatSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const marker = ".waitron-vitest";

function reap(parent: string) {
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  for (const name of readdirSync(parent)) {
    const match = /^wv([1-9]\d{0,6})-[a-zA-Z0-9]{6}$/.exec(name);
    if (!match) continue;
    const dir = join(parent, name);
    try {
      const info = lstatSync(dir);
      if (!info.isDirectory() || info.uid !== process.getuid?.() || info.mtimeMs >= cutoff)
        continue;
      const stamp = lstatSync(join(dir, marker));
      if (!stamp.isFile() || stamp.mtimeMs >= cutoff) continue;
      try {
        process.kill(Number(match[1]), 0);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ESRCH") {
          rmSync(dir, { recursive: true, force: true });
        }
      }
    } catch {
      // Another run may have claimed or removed this folder.
    }
  }
}

// Vitest starts Chromium before global setup. Workers can import configs in root guards.
if (process.env.VITEST && !process.env.VITEST_WORKER_ID) {
  const parent = tmpdir();
  reap(parent);
  const dir = mkdtempSync(join(parent, `wv${process.pid}-`));
  writeFileSync(join(dir, marker), "");
  process.env.TMPDIR = dir;
  process.once("exit", () => rmSync(dir, { recursive: true, force: true }));
}
