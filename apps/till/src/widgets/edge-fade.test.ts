import { describe, expect, it, vi } from "vitest";
import { oncePerFrame } from "./edge-fade.js";

const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

describe("oncePerFrame", () => {
  it("runs once in the next frame however often it is scheduled", async () => {
    const run = vi.fn();
    const throttled = oncePerFrame(run);
    throttled.schedule();
    throttled.schedule();
    expect(run).not.toHaveBeenCalled();
    await frame();
    expect(run).toHaveBeenCalledTimes(1);
    throttled.schedule();
    await frame();
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("runs nothing once cancelled, and schedules again afterwards", async () => {
    const run = vi.fn();
    const throttled = oncePerFrame(run);
    throttled.schedule();
    throttled.cancel();
    await frame();
    expect(run).not.toHaveBeenCalled();
    throttled.cancel();
    throttled.schedule();
    await frame();
    expect(run).toHaveBeenCalledTimes(1);
  });
});
