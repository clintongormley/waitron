import { divertToPhone } from "@waitron/ui/src/phone-action.js";
import { html, nothing, type ReactiveControllerHost, type TemplateResult } from "lit";
import { TickingClock } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-toast.js";
import type { BackupDownloadDto } from "../api/backup-api.js";
import type { DashboardApi } from "../api/client.js";
import { DashboardQueries } from "../api/query-controller.js";
import type { MonthDownloadDto } from "../api/reporting-api.js";
import { diag } from "../diagnostics.js";
import { codeMessage, codeOf, paramsOf } from "../i18n/codes.js";
import { currentLocale, t } from "../i18n/t.js";
import { downloadLabel, type StartDownload } from "../tax-office-download.js";

type Shell = ReactiveControllerHost &
  HTMLElement & { api: DashboardApi; startDownload: StartDownload; renderRoot: ParentNode };
type FileView = BackupDownloadDto | MonthDownloadDto;
export type Ready<V> = Extract<V, { status: "ready" }>;
export type Refused<V> = Extract<V, { status: "refused" | "failed" }>;
type Notice<V> = DownloadNews<V> | { kind: "unsaved"; code: string; params?: Params };
type Params = Parameters<typeof codeMessage>[2];
/** What a notice tells, but for a Download it refused. */
export type DownloadNews<V> =
  | { kind: "ready"; file: Ready<V> }
  | { kind: "refused"; file: Refused<V> }
  | { kind: "restarted"; month: string };

/** A browser may refuse its storage: no press is then remembered, and the notice offers the file. */
function inTab<T>(use: (storage: Storage) => T): T | null {
  try {
    return use(sessionStorage);
  } catch {
    return null;
  }
}
/** This tab's memory, which a reload keeps, of the file its Download was pressed for. */
export const pressMemory = (key: string) => ({
  key,
  here: (id: string) => inTab((tab) => tab.getItem(key)) === id,
  remember: (id: string) => inTab((tab) => tab.setItem(key, id)),
  forget: () => inTab((tab) => tab.removeItem(key)),
});

const mine = (file: FileView) => !("askedByYou" in file) || file.askedByYou;
const isMaking = ({ status }: FileView) => status === "making" || status === "building";
const isRefused = <V extends FileView>(file: V): file is Refused<V> =>
  file.status === "refused" || file.status === "failed";
const untaken = <V extends FileView>(file: V | undefined): file is Ready<V> =>
  file?.status === "ready" && mine(file) && !file.fileRequestedByYou;

/** Downloads a file the box prepared by itself in the tab where Download was pressed, on any page,
 * and draws the shell's notice of a file nothing took or that was refused. */
export abstract class DownloadNotice<V extends FileView> {
  /** The last answer this sign-in. */
  protected file?: V;
  protected notice: Notice<V> | null = null;
  protected lineVisible = false;
  protected shownRefusal = "";
  /** The notice's Download being answered. */
  #saving: object | null = null;
  readonly #queries: DashboardQueries;
  readonly #late: TickingClock;
  protected abstract readonly topic: "backup_download" | "tax_office_download";
  protected abstract readonly query: "getBackupDownload" | "getTaxOfficeMonthDownload";
  protected abstract readonly press: ReturnType<typeof pressMemory>;
  protected abstract readonly toast: string;
  protected abstract readonly button: string;
  /** Whether the box takes `fileRequestedByYou` back when a download breaks off. */
  protected readonly requestEnds: boolean = false;
  protected abstract url(api: DashboardApi, id: string): string;
  protected abstract save(file: Ready<V>): Promise<unknown>;
  /** Whether the refusal has a step on Backups. */
  protected abstract hasStep(file: Refused<V>): boolean;
  protected abstract words(notice: DownloadNews<V>): string;

  /** `closeToast` runs `close` and puts back focus the toast held; `spaceStep` is the button to
   * Backups, if not already there, which runs what it is given as it leaves. */
  constructor(
    protected readonly shell: Shell,
    private readonly closeToast: (
      toast: Element | null,
      close: () => void,
      options?: FocusOptions,
    ) => void,
    private readonly spaceStep: (close: () => void) => TemplateResult | typeof nothing,
  ) {
    this.#queries = new DashboardQueries(
      shell,
      () => shell.api,
      (error) => {
        const code = codeOf(error);
        diag.record("warn", `${this.topic}.load_failed`, { code });
        // Every read from this page's connection is refused alike.
        if (code === "node.operation_page_required") this.#queries.release(this.query);
      },
    );
    this.#late = new TickingClock(shell, 10_000, undefined, {
      startOnConnect: false,
      onTick: () => {
        if (!shell.api.liveData.connected) this.reread();
      },
    });
  }

  protected reread(): void {
    this.shell.api.liveData.invalidate([{ type: this.topic }]);
  }

  watch(allowed: boolean): void {
    if (!allowed) return this.clear();
    void this.#queries
      .watch(this.query, [], (file) => this.apply(file as V), { passive: true })
      .catch(() => undefined);
  }

  clear(): void {
    this.#saving = null;
    this.#queries.release(this.query);
    this.file = undefined;
    this.#late.stop();
    this.press.forget();
    this.replace(null);
  }

  protected apply(file: V): void {
    const last = this.file;
    this.file = file;
    const waiting = untaken(file);
    const pressed = "id" in file && this.press.here(file.id);
    const making = isMaking(file);
    if (!waiting) this.#late.stop();
    const sending = this.requestEnds && file.status === "ready" && file.fileRequestedByYou;
    if (making || sending) this.#late.start();
    const { notice } = this;
    const replaced = notice?.kind === "ready" && waiting && notice.file.id !== file.id;
    const over = {
      ready: !waiting || replaced,
      refused: !isRefused(file),
      unsaved: making,
      restarted: making,
    };
    if (notice !== null && over[notice.kind]) this.replace(null);
    if (waiting && pressed) void this.#take(file.id).catch(() => undefined);
    if (JSON.stringify(last) === JSON.stringify(file)) return;
    if (pressed && isRefused(file)) this.press.forget();
    if (waiting && (last !== undefined || pressed)) this.#late.schedule(() => void this.#offer());
    else if (waiting) this.offer(file);
    // On the sign-in's first read, only a refusal of this tab's press is news.
    else if (isRefused(file) && mine(file) && (last !== undefined || pressed))
      if (file.id !== this.shownRefusal) this.replace({ kind: "refused", file });
  }

  /** The lock is kept for the life of the page: a copy of this tab has the same memory of the
   * press, and sees the file ready at the same moment. */
  async #take(id: string): Promise<void> {
    const api = this.shell.api.background ?? this.shell.api;
    await navigator.locks.request(
      `${this.press.key}-${id}`,
      { ifAvailable: true },
      async (lock) => {
        if (lock === null) return;
        const file = await api[this.query]();
        if (!untaken(file) || file.id !== id || !this.press.here(id)) return;
        this.press.forget();
        this.shell.startDownload(this.url(api, id));
        await new Promise(() => undefined);
      },
    );
  }

  /** Offers the file, unless the box says a request for it came or is being answered. */
  async #offer(): Promise<void> {
    this.press.forget();
    this.reread();
    await this.#queries.settled(this.query);
    if (untaken(this.file)) this.offer(this.file);
  }

  protected offer(file: Ready<V>): void {
    this.replace({ kind: "ready", file });
  }

  protected replace(next: Notice<V> | null, options?: FocusOptions): void {
    this.closeToast(
      this.shell.renderRoot.querySelector(`[data-test=${this.toast}]`),
      () => {
        this.notice = next;
        this.shell.requestUpdate();
      },
      options,
    );
  }

  async #save(file: Ready<V>): Promise<void> {
    if (divertToPhone(this.topic === "backup_download" ? "/backup" : "/invoices")) return;
    if (this.#saving !== null) return;
    const saving = (this.#saving = {});
    let next: Notice<V> | null = null;
    try {
      await this.save(file);
    } catch (error) {
      next = { kind: "unsaved", code: codeOf(error), params: paramsOf(error) };
    }
    if (saving !== this.#saving) return;
    this.#saving = null;
    this.replace(next);
  }

  #message(): string {
    const notice = this.notice;
    if (notice === null) return "";
    if (notice.kind !== "unsaved") return this.words(notice);
    return codeMessage(notice.code, currentLocale(), notice.params);
  }

  #action(): TemplateResult | typeof nothing {
    const notice = this.notice;
    if (notice?.kind === "ready")
      return noticeButton(
        this.button,
        downloadLabel(notice.file.bytes),
        () => void this.#save(notice.file),
      );
    return notice?.kind === "refused" && this.hasStep(notice.file)
      ? this.spaceStep(() => this.replace(null))
      : nothing;
  }

  view(): TemplateResult {
    const notice = this.notice;
    if (notice && notice.kind !== "ready") {
      if (notice.kind === "refused" && this.lineVisible) return html``;
      const action = this.#action();
      const message = this.#message();
      return html`<wt-banner
        data-test=${this.toast}
        variant="floating-dismissible"
        tone="error"
        holds=${action === nothing ? "sentence" : "parts"}
        .message=${message}
        .closeLabel=${t("action.close")}
        @wt-close=${() => this.replace(null)}
        >${
          action === nothing
            ? nothing
            : html`<div slot="message">
                <div>${message}</div>
                ${action}
              </div>`
        }</wt-banner
      >`;
    }
    return html`<wt-toast
      data-test=${this.toast}
      .open=${notice !== null}
      .message=${this.#message()}
      .duration=${0}
      tone="info"
      close-label=${t("action.close")}
      @wt-close=${(event: Event) => {
        if (event.target === event.currentTarget) this.replace(null);
      }}
      >${this.#action()}</wt-toast
    >`;
  }
}

/** A download notice's one button; its press stays inside the notice. */
export function noticeButton(name: string, label: string, press: () => void): TemplateResult {
  return html`<wt-button
    slot="action"
    variant="secondary"
    data-test=${name}
    @click=${(event: Event) => {
      event.stopPropagation();
      press();
    }}
    >${label}</wt-button
  >`;
}
