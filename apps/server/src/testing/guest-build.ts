import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { onTestFinished } from "vitest";

export async function guestBuild(index = guestIndex) {
  const root = await mkdtemp(join(tmpdir(), "wt-customer-build-"));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, "assets/fonts"), { recursive: true });
  await writeFile(join(root, "assets/menu-123.js"), "export {};");
  await writeFile(join(root, "favicon.svg"), "<svg></svg>");
  await writeFile(join(root, "notes.txt"), "Not an icon");
  await writeFile(join(root, "index.html"), index);
  return root;
}
const guestIndex =
  '<html lang="en"><title>Menu</title><script type="application/json" id="customer-menu-data"></script></html>';
