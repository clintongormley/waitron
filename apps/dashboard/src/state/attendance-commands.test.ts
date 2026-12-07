import { afterEach, describe, expect, it, vi } from "vitest";
import { LitElement } from "lit";
import { customElement } from "lit/decorators.js";
import { LiveData, type RequestOptions } from "@waitron/dashboard-kit";
import type { AttendanceCommand, AttendanceCommandResult } from "@waitron/dashboard-modules";
import type { AttendanceApi } from "../api/attendance.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { AttendanceCommands } from "./attendance-commands.js";

@customElement("attendance-commands-probe")
class AttendanceCommandsProbe extends LitElement {
  held: Promise<unknown> = Promise.resolve();
  protected override async getUpdateComplete(): Promise<boolean> {
    const complete = await super.getUpdateComplete();
    await this.held;
    return complete;
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

const command = (commandId: string): AttendanceCommand => ({
  commandId,
  expectedRevision: "r1",
  action: "approve",
  itemId: "item-1",
});

/** Like the dashboard's request, an unanswered request ends when its signal aborts. */
function unanswered<T>(options?: RequestOptions): Promise<T> {
  return new Promise((_resolve, reject) =>
    options?.signal?.addEventListener("abort", () => reject({ code: "connection.cancelled" })),
  );
}

async function setUp({
  liveData,
  liveReads,
}: { liveData?: LiveData; liveReads?: () => Promise<void> } = {}) {
  const { el } = await mountWidget<AttendanceCommandsProbe>("attendance-commands-probe", {});
  let generation = 0;
  const send =
    vi.fn<
      (command: AttendanceCommand, options?: RequestOptions) => Promise<AttendanceCommandResult>
    >();
  const receipt =
    vi.fn<
      (commandId: string, options?: RequestOptions) => Promise<AttendanceCommandResult | null>
    >();
  const refresh = vi.fn(async () => undefined);
  const closeEditor = vi.fn();
  const api = { send, liveData, background: { command: receipt } } as unknown as AttendanceApi;
  const commands = new AttendanceCommands(el, {
    api: () => api,
    generation: () => generation,
    editorOpen: () => false,
    closeEditor,
    refresh,
    ...(liveReads && { liveReads }),
  });
  const restart = () => {
    generation++;
    commands.reset();
  };
  return { el, commands, send, receipt, refresh, closeEditor, restart };
}

afterEach(() => {
  cleanupWidgets();
});

describe("AttendanceCommands", () => {
  it("sends one command at a time", async () => {
    const { commands, send } = await setUp();
    send.mockReturnValue(new Promise(() => undefined));
    void commands.send(command("c1"));
    void commands.send(command("c2"));
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("drops a saved result that arrives after the screen restarted", async () => {
    const { commands, send, refresh, closeEditor, restart } = await setUp();
    const sent = deferred<AttendanceCommandResult>();
    send.mockReturnValue(sent.promise);
    const sending = commands.send(command("c1"));
    sent.resolve({ commandId: "c1" } as AttendanceCommandResult);
    restart();
    await sending;
    expect(closeEditor).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("does not refresh a screen that restarted while a saved command waited for its render", async () => {
    const { el, commands, send, refresh, closeEditor, restart } = await setUp();
    const render = deferred<void>();
    el.held = render.promise;
    send.mockResolvedValue({ commandId: "c1" } as AttendanceCommandResult);
    const sending = commands.send(command("c1"));
    await vi.waitFor(() => expect(closeEditor).toHaveBeenCalled());
    restart();
    render.resolve();
    await sending;
    expect(refresh).not.toHaveBeenCalled();
  });

  it("sends a command with a 25-second limit that a restart also stops", async () => {
    const { commands, send, restart } = await setUp();
    send.mockReturnValue(new Promise(() => undefined));
    void commands.send(command("c1"));
    const options = send.mock.calls[0]![1]!;
    expect(options.timeLimitMs).toBe(25_000);
    expect(options.signal!.aborted).toBe(false);
    restart();
    expect(options.signal!.aborted).toBe(true);
  });

  it("reads the screen again after a saved command when there is no live data", async () => {
    const { commands, send, refresh } = await setUp();
    send.mockResolvedValue({ commandId: "c1" } as AttendanceCommandResult);
    await commands.send(command("c1"));
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("leaves the reads after a saved command or a known receipt to live data when there is any", async () => {
    const { commands, send, receipt, refresh } = await setUp({ liveData: new LiveData() });
    send.mockResolvedValue({ commandId: "c1" } as AttendanceCommandResult);
    await commands.send(command("c1"));
    send.mockRejectedValue({ status: 503, code: "server.unavailable" });
    receipt.mockResolvedValue(null);
    await commands.send(command("c2"));
    expect(commands.retry).toBe(true);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("reads no receipt when no command's outcome is unknown", async () => {
    const { commands, receipt } = await setUp();
    await commands.recover();
    expect(receipt).not.toHaveBeenCalled();
    expect(commands.uncertain).toBe(false);
  });

  it("ignores a receipt that arrives after the screen restarted", async () => {
    const { commands, send, receipt, refresh, restart } = await setUp();
    send.mockRejectedValue({ status: 503, code: "server.unavailable" });
    const read = deferred<AttendanceCommandResult | null>();
    receipt.mockReturnValue(read.promise);
    const sending = commands.send(command("c1"));
    await vi.waitFor(() => expect(receipt).toHaveBeenCalled());
    restart();
    read.resolve(null);
    await sending;
    expect(commands.retry).toBe(false);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("ignores a failed receipt read that ends after the screen restarted", async () => {
    const { commands, send, receipt, restart } = await setUp();
    send.mockRejectedValue({ status: 503, code: "server.unavailable" });
    const read = deferred<AttendanceCommandResult | null>();
    receipt.mockReturnValue(read.promise);
    const sending = commands.send(command("c1"));
    await vi.waitFor(() => expect(receipt).toHaveBeenCalled());
    restart();
    read.reject(new Error("offline"));
    await sending;
    expect(commands.uncertain).toBe(false);
  });

  it("a restart stops the wait for a command sent just after an earlier restart", async () => {
    const { commands, send, receipt, restart } = await setUp();
    send.mockImplementation((_command, options) => unanswered(options));
    receipt.mockImplementation((_commandId, options) => unanswered(options));
    void commands.send(command("c1"));
    restart();
    const second = commands.send(command("c2"));
    await new Promise((resolve) => setTimeout(resolve, 0));
    restart();
    const stopped = await Promise.race([
      second.then(() => true),
      new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 1_000)),
    ]);
    expect(stopped).toBe(true);
  });

  it("with live data, stays busy after a saved command until the screen's live reads deliver", async () => {
    const reads = deferred<void>();
    const liveReads = vi.fn(() => reads.promise);
    const { commands, send, refresh } = await setUp({ liveData: new LiveData(), liveReads });
    send.mockResolvedValue({ commandId: "c1" } as AttendanceCommandResult);
    const sending = commands.send(command("c1"));
    await vi.waitFor(() => expect(liveReads).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(commands.busy).toBe(true);
    reads.resolve();
    await sending;
    expect(commands.busy).toBe(false);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("with live data, stays busy after approved days until the live reads deliver", async () => {
    const reads = deferred<void>();
    const { commands } = await setUp({ liveData: new LiveData(), liveReads: () => reads.promise });
    const holding = commands.hold(() => commands.reread());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(commands.busy).toBe(true);
    reads.resolve();
    await holding;
    expect(commands.busy).toBe(false);
  });

  it("stops waiting for live reads that never deliver after the 30-second read limit", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const { commands, send } = await setUp({
        liveData: new LiveData(),
        liveReads: () => new Promise(() => undefined),
      });
      send.mockResolvedValue({ commandId: "c1" } as AttendanceCommandResult);
      let done = false;
      void commands.send(command("c1")).then(() => {
        done = true;
      });
      await vi.advanceTimersByTimeAsync(29_999);
      expect(commands.busy).toBe(true);
      await vi.advanceTimersByTimeAsync(1);
      await vi.waitFor(() => expect(done).toBe(true));
      expect(commands.busy).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a restart ends the wait for live reads", async () => {
    const { commands, send, restart } = await setUp({
      liveData: new LiveData(),
      liveReads: () => new Promise(() => undefined),
    });
    send.mockResolvedValue({ commandId: "c1" } as AttendanceCommandResult);
    const sending = commands.send(command("c1"));
    await vi.waitFor(() => expect(commands.busy).toBe(true));
    await new Promise((resolve) => setTimeout(resolve, 20));
    restart();
    const stopped = await Promise.race([
      sending.then(() => true),
      new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 1_000)),
    ]);
    expect(stopped).toBe(true);
    expect(commands.busy).toBe(false);
  });
});
