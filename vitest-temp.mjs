import process from "node:process";
import { lstatSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const marker = ".waitron-vitest";

function remove(dir) {
  try {
    if (!lstatSync(dir).isDirectory() || !lstatSync(join(dir, marker)).isFile()) return;
    // Leave the marker until last so a partial cleanup can be retried.
    for (const name of readdirSync(dir)) {
      if (name !== marker) rmSync(join(dir, name), { recursive: true, force: true });
    }
    rmSync(dir, { recursive: true, force: true });
  } catch (error) {
    process.stderr.write(`Could not remove Vitest temporary files in ${dir} (${error.code})\n`);
  }
}

function reap(parent) {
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
        if (error.code === "ESRCH") remove(dir);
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
  process.once("exit", () => remove(dir));
}
