import { DialogEntryHistory, navigationGuardFor, type UrlStateController } from "@waitron/ui";

export class PrintAgentAddress {
  readonly #entry: DialogEntryHistory;

  constructor(private readonly url: UrlStateController) {
    this.#entry = new DialogEntryHistory(url, "agent");
  }

  get inPrinters(): boolean {
    return this.url.read("dashboard") === "printers";
  }

  get agent(): string | null {
    if (!this.inPrinters) return null;
    const view = this.url.read("view");
    return view === "agents" || view === null ? this.url.read("agent") : null;
  }

  view(fallback: string): string {
    if (this.agent !== null) return "agents";
    const view = this.url.read("view");
    return view === "queue" || view === "printers" || view === "agents" ? view : fallback;
  }

  normalize(view: string): void {
    if (!view) return;
    const agent = this.agent;
    void this.url.write(
      {
        view,
        agent,
        ...(view !== "queue" || this.url.read("printer") || !this.url.read("printout")
          ? { printout: null, page: null }
          : {}),
        ...(agent !== null ? { printer: null, editor: null, step: null } : {}),
      },
      true,
    );
  }

  open(id: string): Promise<void> {
    return this.#entry.push(id, ["printer", "editor", "step", "printout", "page"], true);
  }

  close(id: string): void {
    if (this.agent === id && !navigationGuardFor(window)?.hasPendingNavigation)
      void this.#entry.close(id);
  }

  clear(): void {
    void this.url.write({ agent: null }, true);
  }
}
