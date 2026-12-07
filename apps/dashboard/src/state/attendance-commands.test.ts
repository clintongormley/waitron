import { afterEach, describe, expect, it, vi } from "vitest";
import { LitElement } from "lit";
import { customElement } from "lit/decorators.js";
import type { AttendanceCommand, AttendanceCommandResult } from "@waitron/dashboard-modules";
import type { AttendanceApi } from "../api/attendance.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { AttendanceCommands } from "./attendance-commands.js";

@customElement("attendance-commands-probe")
class AttendanceCommandsProbe extends LitElement {}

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

async function setUp() {
  const { el } = await mountWidget<AttendanceCommandsProbe>("attendance-commands-probe", {});
  let generation = 0;
  const send = vi.fn<(command: AttendanceCommand) => Promise<AttendanceCommandResult>>();
  const receipt = vi.fn<(commandId: string) => Promise<AttendanceCommandResult | null>>();
  const refresh = vi.fn(async () => undefined);
  const closeEditor = vi.fn();
  const api = { send, background: { command: receipt } } as unknown as AttendanceApi;
  const commands = new AttendanceCommands(el, {
    api: () => api,
    generation: () => generation,
    editorOpen: () => false,
    closeEditor,
    refresh,
  });
  const restart = () => {
    generation++;
    commands.reset();
  };
  return { commands, send, receipt, refresh, closeEditor, restart };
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
    send.mockReturnValue(new Promise(() => undefined));
    receipt.mockReturnValue(new Promise(() => undefined));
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
});
