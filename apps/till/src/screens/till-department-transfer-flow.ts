import { transferNotice } from "../widgets/department-transfer-notice.js";
import type { OrderSheetInsets } from "./table-action-panel-placement.js";
import { countText, fill, t } from "../i18n/t.js";
import { transferOrderName, type TransferSource } from "./counter-transfer-menu.js";
import { html, nothing } from "lit";
import { ref } from "lit/directives/ref.js";
import { keyed } from "lit/directives/keyed.js";
import type { DepartmentTransfer } from "../api/department-transfers-api.js";
import type { TillApi } from "../api/client.js";
import type { TillLiveConnection } from "../api/live-connection.js";
import type { ServiceZoneSummary } from "../api/menu-api.js";
import type { OrderLine, WorkingOrderStore } from "../state/working-order.js";
import { limited, TABLE_REQUEST_LIMIT_MS } from "../state/draft-sync.js";
import type { FloorRead } from "../state/floor-read.js";
import type { LateSendPrompt } from "../widgets/late-send-prompts.js";
import type { CounterListRefresh } from "./counter-list-refresh.js";
import {
  DepartmentTransferMonitor,
  type TransferSnapshot,
} from "../state/department-transfer-monitor.js";
import {
  guardPress,
  REMINDER_MS,
  type TransferEntry,
} from "../widgets/department-transfer-list.js";
import { transferLocalCopy } from "../widgets/department-transfers.js";

// Only basket recovery needs answers from before this business day.
function sourceRequests(snapshot?: TransferSnapshot) {
  return new Map(
    [...(snapshot?.sent ?? []), ...(snapshot?.selected ?? [])].map((row) => [row.id, row]),
  );
}

export interface TransferEventDetail {
  requestId: string;
  sentTo?: string;
  message?: string;
  refused?: boolean;
  confirmation?: string;
  result?: DepartmentTransfer;
}

interface Options {
  host: { api: TillApi; isConnected: boolean; requestUpdate(): void };
  store: WorkingOrderStore;
  floorRead: FloorRead;
  counterListRefresh: CounterListRefresh;
  presentLateSend(prompt: LateSendPrompt): void;
  live(): TillLiveConnection | undefined;
  issuerNif(): string | undefined;
  refused(message: string): void;
  operatorName(): string;
  mayWatch(): boolean;
  operatorSession(): number;
  counterOrderShown(): boolean;
  sourceTransferred(tabId: string, summary: DepartmentTransfer["summary"]): void;
  orderInsets(): OrderSheetInsets;
  floorZones(): readonly import("../api/floor-api.js").FloorZone[];
  serviceZones(): readonly ServiceZoneSummary[];
  logout(): void;
  inShell(): boolean;
}

export class TillDepartmentTransferFlow {
  readonly #options: Options;
  constructor(options: Options) {
    this.#options = options;
  }
  #monitor?: DepartmentTransferMonitor;
  #api?: TillApi;
  #read = 0;
  snapshot?: TransferSnapshot;
  #confirmation = "";
  #jobsVisible = false;
  #queue: boolean | TransferEntry | TransferSource = false;
  readonly #copies: { label: string; department?: string; lines: OrderLine[] }[] = [];
  get hasCopies() {
    return this.#copies.length > 0;
  }
  keepCopy(store: WorkingOrderStore, label: string, summary: DepartmentTransfer["summary"]) {
    this.#copies.push({
      label: transferOrderName(summary && { ...summary, tableLabel: undefined }) ?? label,
      department: summary?.destinationDepartmentName,
      lines: store.lines.map((line) => structuredClone(line)),
    });
    this.#options.host.requestUpdate();
  }
  stop(): void {
    this.#read++;
    this.#monitor?.stop();
    this.#monitor = undefined;
    this.#api = undefined;
    if (this.snapshot !== undefined || this.#queue !== false) this.#options.host.requestUpdate();
    clearTimeout(this.#reminder);
    this.jobs = undefined;
    this.#confirmation = "";
    this.snapshot = undefined;
    this.#queue = false;
  }
  get #signedIn() {
    return this.#options.host.isConnected && this.#options.operatorName() !== "";
  }
  sync(): void {
    if (!this.#signedIn || !this.#options.mayWatch()) return this.stop();
    if (this.#monitor !== undefined && this.#api === this.#options.host.api) return;
    this.stop();
    const monitor = new DepartmentTransferMonitor({
      api: this.#options.host.api,
      live: this.#options.live(),
      issuerNif: this.#options.issuerNif,
      currentSource: () => this.currentTabId,
      changed: () => {
        const previous = this.snapshot;
        const next = monitor.snapshot;
        if (
          this.#confirmation &&
          next.notifications.some(
            (row) =>
              !(this.#jobsVisible && row.status === "pending") &&
              !previous?.notifications.some(
                (old) => old.id === row.id && old.status === row.status,
              ),
          )
        )
          this.#confirmation = "";
        this.snapshot = next;
        this.#updateJobs();
        if (!this.#signedIn || !monitor.running) return;
        const entry = this.#queue;
        if (typeof entry === "object") {
          const waitingId =
            "tabId" in entry
              ? previous?.sent.find((row) => row.tabId === entry.tabId && row.status === "pending")
                  ?.id
              : entry.reminder && entry.requestId;
          if (
            waitingId &&
            !next.sent.some((row) => row.id === waitingId && row.status === "pending")
          )
            this.#queue = false;
        }
        const prior = sourceRequests(previous);
        const accepted = [...sourceRequests(next).values()].filter(
          (row) =>
            row.status === "accepted" &&
            row.currentDepartmentId !== row.sourceDepartmentId &&
            prior.get(row.id)?.status !== "accepted",
        );
        for (const row of accepted) {
          this.#options.sourceTransferred(row.tabId, row.summary);
          if (
            typeof this.#queue === "object" &&
            "tabId" in this.#queue &&
            this.#queue.tabId === row.tabId
          )
            this.#queue = false;
        }
        const received = previous?.incoming.some(
          (old) => !next.incoming.some((row) => row.id === old.id),
        );
        if (accepted.length > 0 || received) void this.#refreshTransferViews();
      },
      onAccessLost: (code) => {
        if (
          code === "department_transfer.not_allowed" ||
          code === "device.forbidden_action" ||
          code === "authorization.not_permitted"
        )
          this.stop();
        else this.#options.logout();
      },
    });
    this.#api = this.#options.host.api;
    this.#monitor = monitor;
    monitor.watchDepartment();
    monitor.start();
  }

  get currentTabId(): string | undefined {
    return this.#options.counterOrderShown() &&
      this.#options.store.persisted &&
      !this.#options.store.kitchenNoteScopeKey.startsWith("party:")
      ? this.#options.store.id
      : undefined;
  }

  async #refreshTransferViews(): Promise<void> {
    const read = ++this.#read;
    const session = this.#options.operatorSession();
    const api = this.#options.host.api;
    const replaced = () =>
      read !== this.#read ||
      session !== this.#options.operatorSession() ||
      api !== this.#options.host.api;
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    const tablesRead = this.#options.floorRead.startTablesRead();
    try {
      const tables = await api.getTablesState({ signal: limit.signal });
      if (replaced()) return;
      this.#options.floorRead.applyTables(tablesRead, tables);
    } catch {
      if (replaced()) return;
    } finally {
      limit.done();
    }
    if (replaced()) return;
    await this.#options.counterListRefresh.refreshAfterTransfer(replaced);
  }

  #reminder?: ReturnType<typeof setTimeout>;
  jobs?: (DepartmentTransfer & { reminder?: boolean })[];

  #updateJobs() {
    clearTimeout(this.#reminder);
    const now = Date.now();
    const jobs: NonNullable<typeof this.jobs> = this.snapshot?.receivingAllowed
      ? [...this.snapshot.incoming]
      : [];
    let next = Infinity;
    for (const row of this.snapshot?.sent ?? []) {
      if (row.status !== "pending") continue;
      const due = Date.parse(row.createdAt) + REMINDER_MS;
      if (due <= now) jobs.push({ ...row, reminder: true });
      else if (due < next) next = due;
    }
    this.jobs = jobs.length || this.snapshot?.receivingAllowed ? jobs : undefined;
    // A clock far behind the box can overflow the browser timer and redraw in a loop.
    if (Number.isFinite(next))
      this.#reminder = setTimeout(() => this.#updateJobs(), Math.min(REMINDER_MS, next - now));
    this.#options.host.requestUpdate();
  }

  readonly open = (event: CustomEvent<TransferEntry | TransferSource | null>) => {
    this.#earlier = false;
    const source = event.detail;
    const pending =
      source && "tabId" in source
        ? this.snapshot?.sent.find((row) => row.tabId === source.tabId && row.status === "pending")
        : undefined;
    this.#queue = pending
      ? { requestId: pending.id, reminder: true, orderInsets: this.#options.orderInsets }
      : (source ?? true);
    this.#options.host.requestUpdate();
  };
  renderCopy() {
    const copy = this.#copies[0];
    return copy && this.#options.inShell()
      ? transferLocalCopy(copy, () => {
          this.#copies.shift();
          this.#options.host.requestUpdate();
        })
      : nothing;
  }
  #notice?: HTMLElementTagNameMap["wt-toast"];
  #bounds?: DOMRect;
  #restartGuard?: () => void;
  #board?: HTMLElement;
  readonly #resize = new ResizeObserver(() => this.noticePlaced());
  readonly #watchNotice = (element?: Element) => {
    this.#resize.disconnect();
    this.#board?.style.removeProperty("--transfer-room");
    this.#board = undefined;
    if (element) this.#resize.observe(element);
    this.#notice = element as HTMLElementTagNameMap["wt-toast"] | undefined;
    this.#bounds = undefined;
    this.#restartGuard = guardPress(element);
  };
  noticePlaced() {
    if (!this.#notice?.open) return;
    const notice = this.#notice;
    const board =
      notice.parentElement?.querySelector<HTMLElement>(
        "till-station-screen:not([inert]), till-pass-screen:not([inert])",
      ) ?? undefined;
    if (this.#board !== board) {
      if (this.#board) {
        this.#resize.unobserve(this.#board);
        this.#board.style.removeProperty("--transfer-room");
      }
      this.#board = board;
      if (board) this.#resize.observe(board);
    }
    const root = board?.shadowRoot;
    const below =
      root?.querySelector("[data-undo-bar]") ??
      root
        ?.querySelector("till-station-today")
        ?.shadowRoot?.querySelector("[data-local-refusals]") ??
      root?.querySelector("[data-local-refusals]");
    if (below) notice.style.bottom = `${innerHeight - below.getBoundingClientRect().top + 8}px`;
    else notice.style.removeProperty("bottom");
    board?.style.setProperty("--transfer-room", `${notice.offsetHeight + 8}px`);
    const rect = notice.getBoundingClientRect();
    const previous = this.#bounds;
    if (
      previous &&
      (previous.bottom !== rect.bottom ||
        previous.left !== rect.left ||
        previous.width !== rect.width)
    )
      this.#restartGuard?.();
    this.#bounds = rect;
  }

  #earlier = false;
  #renderNotice(snapshot: TransferSnapshot, jobsVisible: boolean) {
    const rows = this.#confirmation
      ? []
      : snapshot.notifications
          .filter((row) =>
            row.status === "pending"
              ? !jobsVisible
              : row.status !== "withdrawn" || row.summary || row.localOrderLabel,
          )
          .sort(
            (a, b) =>
              Date.parse(b.resolvedAt ?? b.createdAt) - Date.parse(a.resolvedAt ?? a.createdAt),
          );
    const newest = rows[0];
    const remaining = rows.length - 1;
    const message = newest ? transferNotice(newest) : this.#confirmation;
    const answer = (row: DepartmentTransfer) =>
      row.status === "accepted" || row.status === "declined";
    const more = rows.every(answer) ? "more_answers" : "more_transfers";
    return keyed(
      newest ? [newest.id, message, remaining, more].join(":") : message,
      html`<wt-toast
        ${ref(this.#watchNotice)}
        slot="transfer-notice"
        data-transfer-confirmation
        tone="info"
        .message=${message}
        .duration=${newest && newest.status !== "withdrawn" ? 0 : 8000}
        .open=${!!message}
        close-label=${t("department_transfer.close")}
        @wt-close=${() => {
          if (newest) this.#monitor?.dismiss(newest.id);
          else this.#confirmation = "";
          this.#options.host.requestUpdate();
        }}
        >${
          remaining > 0
            ? html`<wt-button
                slot="action"
                variant="secondary"
                @click=${() => {
                  this.#queue = true;
                  this.#earlier = rows.some(answer);
                  for (const row of rows) this.#monitor?.dismiss(row.id);
                }}
                >${countText(remaining, `department_transfer.${more}`, `department_transfer.${more}_one`)}</wt-button
              >`
            : newest?.status === "pending"
              ? html`<wt-button
                  slot="action"
                  variant="secondary"
                  @click=${() => {
                    this.#queue = { requestId: newest.id };
                    this.#monitor?.dismiss(newest.id);
                  }}
                  >${t("department_transfer.open_request")}</wt-button
                >`
              : nothing
        }</wt-toast
      >`,
    );
  }
  renderQueue(jobsVisible: boolean) {
    this.#jobsVisible = jobsVisible;
    const source = typeof this.#queue === "object" ? this.#queue : undefined;
    const order = source && "tabId" in source ? source : undefined;
    const pending =
      order &&
      this.snapshot?.sent.find((row) => row.tabId === order.tabId && row.status === "pending");
    const entry = pending
      ? { requestId: pending.id, reminder: true, orderInsets: this.#options.orderInsets }
      : source && "requestId" in source
        ? source
        : undefined;
    return this.snapshot === undefined
      ? nothing
      : html`${this.#renderNotice(this.snapshot, jobsVisible)}
          <till-department-transfers
            .currentTabId=${order?.tabId}
            .orderInsets=${this.#options.orderInsets}
            .currentTabLabel=${order?.label ?? ""}
            .floorZones=${this.#options.floorZones()}
            .serviceZones=${this.#options.serviceZones()}
            @transfer-changed=${(event: CustomEvent<TransferEventDetail>) => {
              const { sentTo, result, confirmation } = event.detail;
              if (confirmation) {
                this.#confirmation = confirmation;
                this.#options.host.requestUpdate();
              }
              if (sentTo !== undefined && order) {
                this.#confirmation = fill(t("department_transfer.sent_to"), {
                  department: sentTo,
                  order: order.label,
                });
                this.#queue = false;
                this.#options.host.requestUpdate();
              }
              this.#monitor?.refresh(
                result && sentTo && order
                  ? { ...result, localDestination: sentTo, localOrderLabel: order.label }
                  : result,
              );
            }}
            @refresh-transfers=${() => this.#monitor?.refresh()}
            .api=${this.#options.host.api}
            .earlier=${this.#queue === true && this.#earlier}
            .snapshot=${this.snapshot}
            .showLateSendPrompt=${this.#options.presentLateSend}
            .open=${this.#queue !== false}
            .entry=${entry?.orderInsets ? { ...entry, overdue: this.jobs?.some((job) => job.id === entry.requestId) } : entry}
            @close-transfers=${({ detail }: CustomEvent<TransferEventDetail | null>) => {
              if (detail?.refused && detail.message) this.#options.refused(detail.message);
              else if (detail?.message) this.#confirmation = detail.message;
              this.#queue = false;
              this.#options.host.requestUpdate();
            }}
          ></till-department-transfers>`;
  }
}
