import type { LateSend } from "../api/drafts-api.js";
import type { TableBillNavigationHost } from "../state/till-table-bill-navigation.js";
import type { OrderLine, WorkingOrderStore } from "../state/working-order.js";
import { limited, TABLE_REQUEST_LIMIT_MS } from "../state/draft-sync.js";
import { refusalOf } from "../state/bill-payment.js";
import { withoutOverride, type LateSendAsked } from "../state/late-send.js";
import {
  type ApproverRefusal,
  type OverrideConfirmDetail,
  pinRefusalKey,
} from "../widgets/supervisor-override-dialog.js";
import type { LateSendPurpose } from "../widgets/late-send-dialog.js";
import {
  askedPrompt,
  showMarkedLateSend,
  renderLateSendPrompts,
  type LateSendPrompt,
  type LateSendChoice,
  type LateSendApprovalPrompt,
} from "../widgets/late-send-prompts.js";

export class TillLateSend {
  constructor(
    private readonly host: Pick<TableBillNavigationHost, "api" | "operatorSession" | "setErrorKey">,
    private readonly store: WorkingOrderStore,
    private readonly options: {
      window(): LateSendPrompt | null;
      setWindow(value: LateSendPrompt | null): void;
      approval(): LateSendApprovalPrompt | null;
      setApproval(value: LateSendApprovalPrompt | null): void;
      removeDraftLines(store: WorkingOrderStore, listed: readonly OrderLine[]): void;
    },
  ) {}

  /** The late-send window over the counter basket's marked lines; answers whether it opened. */
  askLateSendAtCounter(
    lateSend: LateSend | undefined,
    retry: (lateSend: LateSend) => Promise<void>,
    purpose: "send" | "save" = "send",
  ): boolean {
    return showMarkedLateSend(
      this.presentLateSend,
      this.store.lines,
      lateSend,
      purpose,
      retry,
      (listed) => this.options.removeDraftLines(this.store, listed),
    );
  }

  openCounterLateSend(
    asked: LateSendAsked,
    retry: (lateSend: LateSend) => Promise<void>,
    purpose: "send" | "save" = "send",
  ): void {
    this.openLateSend(asked, purpose, retry, (listed) =>
      this.options.removeDraftLines(this.store, listed),
    );
  }

  closeLateSend(open = this.options.window(), action: LateSendChoice = "cancel"): void {
    if (open === null || open !== this.options.window()) return;
    this.options.setWindow(null);
    void open[action]?.();
  }

  readonly presentLateSend = (prompt: LateSendPrompt): void => {
    this.closeLateSend();
    this.options.setWindow(prompt);
  };

  /** A Pay path awaits this before its `finally`, so `submitting` stays set while the managers are
   * read: a second Pay tap meanwhile cannot open the late-send window under the PIN dialog. */
  async askLateSendApproval(
    lateSend: LateSend,
    pinError: ApproverRefusal | undefined,
    retry: (lateSend: LateSend) => Promise<void>,
    current: () => boolean = () => true,
  ): Promise<void> {
    if (!current()) return;
    const open = this.options.approval();
    if (pinError !== undefined) {
      if (open !== null && !open.dismissed)
        this.options.setApproval({ ...open, busy: false, error: pinError });
      else {
        this.options.setApproval(null);
        this.host.setErrorKey(
          pinError.code === "authorization.not_permitted"
            ? "override.not_permitted"
            : (pinRefusalKey(pinError.code) ?? { code: pinError.code }),
        );
      }
      return;
    }
    const session = this.host.operatorSession();
    const api = this.host.api();
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    try {
      const authorizers = await api.serviceDayAuthorizers({ signal: limit.signal });
      if (session !== this.host.operatorSession() || api !== this.host.api() || !current()) return;
      this.options.setApproval({
        authorizers,
        error: null,
        lateSend: withoutOverride(lateSend),
        busy: false,
        dismissed: false,
        retry,
      });
    } catch (error) {
      if (session !== this.host.operatorSession() || api !== this.host.api() || !current()) return;
      this.options.setApproval(null);
      this.host.setErrorKey({ code: refusalOf(error, false).code });
    } finally {
      limit.done();
    }
  }

  async #onLateSendApproved(
    open: LateSendApprovalPrompt,
    override: OverrideConfirmDetail,
  ): Promise<void> {
    if (this.options.approval() !== open || open.busy) return;
    const sending = { ...open, busy: true, error: null };
    this.options.setApproval(sending);
    await open.retry({ ...open.lateSend, override });
    if (this.options.approval() === sending) this.options.setApproval(null);
  }

  openLateSend(
    asked: LateSendAsked,
    purpose: LateSendPurpose,
    retry: (lateSend: LateSend) => Promise<void>,
    remove: (listed: readonly OrderLine[]) => void,
  ): void {
    this.presentLateSend(askedPrompt(asked, purpose, retry, remove));
  }

  render(lateSendWindow: LateSendPrompt | null, lateSendApproval: LateSendApprovalPrompt | null) {
    return renderLateSendPrompts(lateSendWindow, lateSendApproval, {
      close: (open, action) => this.closeLateSend(open, action),
      approve: (open, detail) => void this.#onLateSendApproved(open, detail),
      cancelApproval: (open) => {
        if (this.options.approval() !== open) return;
        if (open.busy) open.dismissed = true;
        else this.options.setApproval(null);
      },
    });
  }
}
