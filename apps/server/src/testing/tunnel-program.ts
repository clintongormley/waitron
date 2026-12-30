import { randomBytes } from "node:crypto";
import { rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { vi } from "vitest";

/** Stands in for the tunnel container, which publishes a new key when asked for one. */
export async function publishFreshKey(directory: string) {
  const fresh = randomBytes(32).toString("base64");
  await vi.waitFor(() => stat(join(directory, "rotate-key")));
  await writeFile(join(directory, "public-key"), fresh + "\n");
  await rm(join(directory, "rotate-key"));
  return fresh;
}
