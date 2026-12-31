import type { ReactiveController, ReactiveControllerHost } from "lit";
import { READ_TIME_LIMIT_MS, type LiveData, type RequestOptions } from "@waitron/dashboard-kit";
import type { AttendanceCommand, AttendanceCommandResult } from "@waitron/dashboard-modules";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { t } from "../i18n/t.js";

export interface AttendanceCommandApi<C> {
  send(command: C, options: RequestOptions): Promise<AttendanceCommandResult>;
  background: {
    command(commandId: string, options: RequestOptions): Promise<AttendanceCommandResult | null>;
  };
  /** When present, the API has already asked it to read the screen's watches again after a write. */
  readonly liveData?: LiveData;
}

export interface AttendanceCommandHost<C> {
  api(): AttendanceCommandApi<C>;
  /** Changes whenever the screen restarts or disconnects; a result from an older one is dropped. */
  generation(): number;
  editorOpen(): boolean;
  closeEditor(): void;
  /** Reads the screen again; called after a write only when there is no live data to do it. */
  refresh(): Promise<void>;
  /** With live data, resolves once the reads the screen acts from have delivered after a write. */
  liveReads?(): Promise<void>;
  /** Nothing is sent while this is false. */
  active?(): boolean;
  /** Called when a command is known to be saved, before the screen renders it. */
  saved?(command: C): void;
}

const COMMAND_TIME_LIMIT_MS = 25_000;

/**
 * Sends an attendance command against the day's revision. After an unknown outcome it reads the
 * command's receipt before any retry, and offers the retry only when no response was recorded.
 */
export class AttendanceCommands<
  C extends { commandId: string } = AttendanceCommand,
> implements ReactiveController {
  #busy = false;
  #actionError = "";
  #reasonRefusal = "";
  #receiptReadError: { error: unknown } | null = null;
  #uncertain = false;
  #retry = false;
  #pending: C | null = null;
  #lifetime = new AbortController();

  constructor(
    private readonly host: ReactiveControllerHost & HTMLElement,
    private readonly screen: AttendanceCommandHost<C>,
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
  get receiptReadError(): { error: unknown } | null {
    return this.#receiptReadError;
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
  /** For a manager's write: stopped at the time limit, or when the screen restarts or disconnects. */
  get writeOptions(): RequestOptions {
    return { timeLimitMs: COMMAND_TIME_LIMIT_MS, signal: this.#lifetime.signal };
  }

  #endLifetime(): void {
    this.#lifetime.abort();
    this.#lifetime = new AbortController();
  }

  hostDisconnected(): void {
    this.#endLifetime();
    this.#pending = null;
    this.#receiptReadError = null;
    this.busy = false;
  }

  reset(): void {
    this.#endLifetime();
    this.#pending = null;
    this.#receiptReadError = null;
    this.#uncertain = this.#retry = this.#busy = false;
    this.#actionError = this.#reasonRefusal = "";
    this.host.requestUpdate();
  }

  #set(uncertain: boolean, retry: boolean): void {
    this.#uncertain = uncertain;
    this.#retry = retry;
    this.host.requestUpdate();
  }

  async #saved(result: AttendanceCommandResult, command: C, generation: number): Promise<void> {
    if (result.commandId !== command.commandId)
      throw new TypeError("Attendance result belongs to another command");
    this.#pending = null;
    this.#set(false, false);
    this.screen.closeEditor();
    this.actionError = this.reasonRefusal = "";
    this.screen.saved?.(command);
    await this.host.updateComplete;
    if (generation === this.screen.generation()) await this.reread();
  }

  /**
   * After a write: without live data, reads the screen again. With it, the API has already asked
   * live data to read again, so this only waits for those reads to arrive, since until then the
   * screen still shows what the write changed.
   */
  async reread(): Promise<void> {
    if (!this.screen.api().liveData) {
      await this.screen.refresh();
      return;
    }
    const signal = this.#lifetime.signal;
    await new Promise<void>((resolve) => {
      const done = (): void => {
        clearTimeout(timer);
        signal.removeEventListener("abort", done);
        resolve();
      };
      const timer = setTimeout(done, READ_TIME_LIMIT_MS);
      signal.addEventListener("abort", done);
      void (this.screen.liveReads?.() ?? Promise.resolve()).then(done, done);
    });
  }

  async send(command: C, retry = false): Promise<void | string> {
    if (
      !this.host.isConnected ||
      this.screen.active?.() === false ||
      this.#busy ||
      (this.#pending !== null && !retry)
    )
      return;
    const generation = this.screen.generation();
    this.busy = true;
    this.#receiptReadError = null;
    this.actionError = this.reasonRefusal = "";
    this.#set(this.#uncertain, false);
    try {
      const result = await this.screen.api().send(command, this.writeOptions);
      if (generation !== this.screen.generation()) return;
      await this.#saved(result, command, generation);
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
        return code;
      }
    } finally {
      if (generation === this.screen.generation()) this.busy = false;
    }
  }

  /** Reads the receipt of the command whose outcome is unknown, if there is one. */
  async recover(): Promise<void> {
    if (this.#pending) await this.#recover(this.#pending);
  }

  async #recover(command: C): Promise<void> {
    const generation = this.screen.generation();
    let reading = true;
    try {
      const result = await this.screen
        .api()
        .background.command(command.commandId, { signal: this.#lifetime.signal });
      reading = false;
      if (generation !== this.screen.generation()) return;
      this.#receiptReadError = null;
      if (result) await this.#saved(result, command, generation);
      else {
        this.#set(false, true);
        await this.reread();
      }
    } catch (error) {
      if (generation === this.screen.generation()) {
        if (reading) this.#receiptReadError = { error };
        this.#set(true, false);
      }
    }
  }

  /** Holds the controller busy while `work` runs, so no command starts meanwhile. */
  async hold(work: () => Promise<void>): Promise<void> {
    const generation = this.screen.generation();
    this.busy = true;
    try {
      await work();
    } finally {
      if (generation === this.screen.generation()) this.busy = false;
    }
  }

  retryCommand(): void {
    if (this.#retry && this.#pending) void this.send(this.#pending, true);
  }
}
