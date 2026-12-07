import type { ReactiveController, ReactiveControllerHost } from "lit";
import type {
  AttendanceCommand,
  AttendanceCommandResult,
  AttendanceDayView,
} from "@waitron/dashboard-modules";
import type { ManagerDay } from "@waitron/dashboard-modules/hours-ui";
import type { AttendanceApi } from "../api/attendance.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { t } from "../i18n/t.js";

export interface AttendanceCommandHost {
  api(): AttendanceApi;
  /** Changes whenever the screen restarts or disconnects; a result from an older one is dropped. */
  generation(): number;
  editorOpen(): boolean;
  closeEditor(): void;
  refresh(): Promise<void>;
}

export function staleEditor(
  open: boolean,
  editorDay: ManagerDay | null,
  view: AttendanceDayView | null,
): boolean {
  return open && editorDay?.view.revision !== view?.revision;
}

/**
 * Sends a manager's attendance command against the day's revision. After an unknown outcome it
 * reads the command's receipt before any retry, and offers the retry only when no response was
 * recorded.
 */
export class AttendanceCommands implements ReactiveController {
  #busy = false;
  #actionError = "";
  #reasonRefusal = "";
  #uncertain = false;
  #retry = false;
  #pending: AttendanceCommand | null = null;
  #actionWait?: AbortController;

  constructor(
    private readonly host: ReactiveControllerHost & HTMLElement,
    private readonly screen: AttendanceCommandHost,
  ) {
    host.addController(this);
  }

  get busy(): boolean {
    return this.#busy;
  }
  set busy(value: boolean) {
    this.#busy = value;
    this.host.requestUpdate();
  }
  get actionError(): string {
    return this.#actionError;
  }
  set actionError(value: string) {
    this.#actionError = value;
    this.host.requestUpdate();
  }
  get reasonRefusal(): string {
    return this.#reasonRefusal;
  }
  set reasonRefusal(value: string) {
    this.#reasonRefusal = value;
    this.host.requestUpdate();
  }
  get uncertain(): boolean {
    return this.#uncertain;
  }
  get retry(): boolean {
    return this.#retry;
  }
  get pending(): boolean {
    return this.#pending !== null;
  }
  get blocked(): boolean {
    return this.#busy || this.#pending !== null;
  }
  get recovery(): "uncertain" | "retry" | null {
    return this.#uncertain ? "uncertain" : this.#retry ? "retry" : null;
  }

  hostDisconnected(): void {
    this.#actionWait?.abort();
    this.#pending = null;
    this.busy = false;
  }

  reset(): void {
    this.#actionWait?.abort();
    this.#pending = null;
    this.#uncertain = this.#retry = this.#busy = false;
    this.#actionError = this.#reasonRefusal = "";
    this.host.requestUpdate();
  }

  #set(uncertain: boolean, retry: boolean): void {
    this.#uncertain = uncertain;
    this.#retry = retry;
    this.host.requestUpdate();
  }

  async #saved(result: AttendanceCommandResult, command: AttendanceCommand): Promise<void> {
    if (result.commandId !== command.commandId)
      throw new TypeError("Attendance result belongs to another command");
    this.#pending = null;
    this.#set(false, false);
    this.screen.closeEditor();
    this.actionError = this.reasonRefusal = "";
    await this.host.updateComplete;
    await this.screen.refresh();
  }

  async #awaitCommand(
    operation: Promise<AttendanceCommandResult>,
  ): Promise<AttendanceCommandResult> {
    const controller = new AbortController();
    this.#actionWait = controller;
    const timeout = setTimeout(() => controller.abort(), 25_000);
    let onAbort!: () => void;
    const stopped = new Promise<never>((_resolve, reject) => {
      onAbort = () => reject({ code: "connection.timed_out" });
      controller.signal.addEventListener("abort", onAbort, { once: true });
    });
    try {
      return await Promise.race([operation, stopped]);
    } finally {
      clearTimeout(timeout);
      controller.signal.removeEventListener("abort", onAbort);
      if (this.#actionWait === controller) this.#actionWait = undefined;
    }
  }

  async send(command: AttendanceCommand, retry = false): Promise<void> {
    if (!this.host.isConnected || this.#busy || (this.#pending !== null && !retry)) return;
    const generation = this.screen.generation();
    this.busy = true;
    this.actionError = this.reasonRefusal = "";
    this.#set(this.#uncertain, false);
    try {
      const result = await this.#awaitCommand(this.screen.api().send(command));
      if (generation !== this.screen.generation()) return;
      await this.#saved(result, command);
    } catch (error) {
      if (generation !== this.screen.generation()) return;
      const code = codeOf(error);
      const status = (error as { status?: unknown } | null)?.status;
      if (!(typeof status === "number" && status >= 400 && status < 500)) {
        this.#pending = command;
        this.#set(true, this.#retry);
        await this.#recover(command);
      } else {
        this.#pending = null;
        this.#set(false, this.#retry);
        const params = (error as { params?: { field?: string } }).params;
        if (params?.field === "reason" && this.screen.editorOpen())
          this.reasonRefusal = t("attendance.check_reason");
        else this.actionError = codeMessage(code);
      }
    } finally {
      if (generation === this.screen.generation()) this.busy = false;
    }
  }

  /** Reads the receipt of the command whose outcome is unknown, if there is one. */
  async recover(): Promise<void> {
    if (this.#pending) await this.#recover(this.#pending);
  }

  async #recover(command: AttendanceCommand): Promise<void> {
    const generation = this.screen.generation();
    try {
      const result = await this.screen.api().background.command(command.commandId);
      if (generation !== this.screen.generation()) return;
      if (result) await this.#saved(result, command);
      else {
        this.#set(false, true);
        await this.screen.refresh();
      }
    } catch {
      if (generation === this.screen.generation()) this.#set(true, false);
    }
  }

  retryCommand(): void {
    if (this.#retry && this.#pending) void this.send(this.#pending, true);
  }
}
