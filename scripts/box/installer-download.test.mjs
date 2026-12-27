import { it, expect, vi } from "vitest";
import { download } from "./installer-download.mjs";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

it.each(["current.pem", "spare.pem"])(
  "refuses a stick with only %s before contacting GitHub",
  async (file) => {
    const directory = mkdtempSync(join(tmpdir(), "stick-"));
    try {
      writeFileSync(join(directory, file), "key");
      const calls = [];
      const { event } = await download(7, { directory, curl: (args) => calls.push(args) });
      expect(event.outcome).toBe("signature");
      expect(calls).toEqual([]);
    } finally {
      rmSync(directory, { recursive: true });
    }
  },
);
it("reports an interrupted latest request as unavailable", async () => {
  const bin = mkdtempSync(join(tmpdir(), "latest-"));
  try {
    vi.stubEnv("PATH", bin);
    writeFileSync(join(bin, "curl"), "#!/bin/sh\nexit 22\n", { mode: 0o700 });
    const { event } = await download(7, { keys: () => [] });
    expect(event.outcome).toBe("unavailable");
  } finally {
    vi.unstubAllEnvs();
    rmSync(bin, { recursive: true });
  }
});
