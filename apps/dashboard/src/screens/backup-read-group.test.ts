import { expect, it, vi } from "vitest";
import type { ReactiveController, ReactiveControllerHost } from "lit";
import { BackupReadGroup } from "./backup-read-group.js";

function hostFor(): ReactiveControllerHost & { update(): void } {
  const controllers: ReactiveController[] = [];
  return {
    addController: (controller) => controllers.push(controller),
    removeController: () => {},
    requestUpdate: vi.fn(),
    updateComplete: Promise.resolve(true),
    update: () => controllers.forEach((controller) => controller.hostUpdate?.()),
  };
}

it("lets Try again run again after a read's retry throws before it starts", async () => {
  const host = hostFor();
  const pack = vi.fn(() => Promise.resolve());
  const stream = vi.fn<() => Promise<unknown>>(() => {
    throw new TypeError("the panel has gone");
  });
  const reads = new BackupReadGroup(host, () => null, { status: vi.fn(), pack, stream });
  reads.report("pack", true);
  reads.report("stream", true);
  host.update();
  await reads.retry();
  host.update();
  stream.mockImplementation(() => Promise.resolve());
  await reads.retry();
  expect(pack).toHaveBeenCalledTimes(2);
  expect(stream).toHaveBeenCalledTimes(2);
});

it("redraws only when a read's report changes", () => {
  const host = hostFor();
  const reads = new BackupReadGroup(host, () => null, {
    status: vi.fn(),
    pack: vi.fn(),
    stream: vi.fn(),
  });
  reads.report("pack", false);
  reads.report("pack", true);
  reads.report("pack", true);
  reads.report("pack", false);
  expect(host.requestUpdate).toHaveBeenCalledTimes(2);
});
