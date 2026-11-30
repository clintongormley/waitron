import type { StaffNotice } from "../api/device-session-api.js";
import type { PrintProblem, PrintProblemRead } from "../api/kitchen-api.js";
import { TILL_LIVE_TYPES, type TillLiveConnection } from "../api/live-connection.js";
import { queuedLiveRefresh } from "./live-gate.js";

export const emptyPrintStatus: PrintProblemRead = { printProblems: [], nextPrintCheckInMs: null };

export class TablePrintStatus {
  #shown = 0;
  #outstanding = false;
  #deadlineReached = false;
  #deadline?: ReturnType<typeof setTimeout>;
  #live?: { stop(): void };

  constructor(
    private readonly showProblems: (problems: PrintProblem[]) => void,
    private readonly refresh: () => Promise<void>,
  ) {}

  show(read: number, { printProblems, nextPrintCheckInMs }: PrintProblemRead): void {
    if (read <= this.#shown) return;
    this.#shown = read;
    this.#outstanding = printProblems.length > 0 || nextPrintCheckInMs != null;
    this.showProblems(printProblems);
    clearTimeout(this.#deadline);
    this.#deadlineReached = false;
    if (nextPrintCheckInMs != null) this.#deadline = setTimeout(this.#check, nextPrintCheckInMs);
  }

  readonly #check = () => {
    this.#deadlineReached = true;
    void this.refresh();
  };

  missed(read: number): void {
    if (!this.#deadlineReached || read <= this.#shown) return;
    this.#deadlineReached = false;
    this.#deadline = setTimeout(this.#check, 15_000);
  }

  watch(live: TillLiveConnection): void {
    this.#live?.stop();
    this.#live = queuedLiveRefresh(live, {
      types: TILL_LIVE_TYPES.tablePrint!,
      run: async () => {
        if (this.#outstanding) await this.refresh();
      },
    });
  }

  stop(): void {
    clearTimeout(this.#deadline);
    this.#deadlineReached = false;
    this.#live?.stop();
  }
}

export function noticesWithTablePrint(
  notices: readonly StaffNotice[],
  problems: PrintProblem[],
): readonly StaffNotice[] {
  if (problems.length === 0) return notices;
  const printers = new Set(problems.flatMap((problem) => problem.printerIds));
  return notices.filter(({ code, params }) => {
    if (code !== "printer.jobs_waiting" && code !== "printer.ticket_failed") return true;
    return typeof params.printerId !== "string" || !printers.has(params.printerId);
  });
}
