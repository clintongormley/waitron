import { expect, it, vi } from "vitest";
import { clockFloorMs, setClock } from "./installer-clock.mjs";

it("requires the build timestamp", () => {
  expect(clockFloorMs(() => ({ mtimeMs: 123.9 }))).toBe(123);
  expect(() =>
    clockFloorMs(() => {
      throw new Error("missing");
    }),
  ).toThrow("missing");
});
it.each([true, false])(
  "requires this boot's marker and a synchronised clock, marker %s",
  async (marker) => {
    let elapsed = 0;
    const calls = [];
    const event = await setClock(9, {
      now: () => elapsed,
      utc: () => 123456,
      sleep: async (ms) => {
        elapsed += ms;
      },
      exists: () => marker,
      run: async (cmd, args) => {
        calls.push([cmd, ...args]);
        return elapsed >= 2000 ? "yes\n" : "no\n";
      },
    });
    expect(calls[0]).toEqual(["systemctl", "start", "systemd-timesyncd"]);
    expect(event).toEqual({
      kind: "clock-set",
      requestId: 9,
      atMs: marker ? 2000 : 60000,
      ok: marker,
      utcMs: marker ? 123456 : null,
    });
  },
);

import { mkdtempSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { setImmediate as tick } from "node:timers/promises";

it("keeps serving events while the time service starts", async () => {
  const bin = mkdtempSync(join(tmpdir(), "clock-"));
  try {
    writeFileSync(
      join(bin, "systemctl"),
      '#!/bin/sh\necho "$*" > "$PATH/called"\n/bin/sleep 0.1\nexit 1\n',
      { mode: 0o700 },
    );
    vi.stubEnv("PATH", bin);
    const result = setClock(1);
    const first = await Promise.race([result, tick("responsive")]);
    expect((await result).ok).toBe(false);
    expect(readFileSync(join(bin, "called"), "utf8").trim()).toBe("start systemd-timesyncd");
    expect(first).toBe("responsive");
  } finally {
    vi.unstubAllEnvs();
    rmSync(bin, { recursive: true });
  }
});
