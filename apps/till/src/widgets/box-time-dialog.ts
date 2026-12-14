import { LitElement, html, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  type BoxTimeAction,
  type BoxTimeChoice,
  type BoxTimeView,
} from "@waitron/ui/src/components/wt-box-time-dialog.js";
import "@waitron/ui/src/components/wt-box-time-dialog.js";
import type { BoxClockConfirmed, StaffMember } from "../api/device-session-api.js";
import type { ReadOptions } from "../api/till-request.js";
import { codeMessage } from "../i18n/codes.js";
import { limited, TABLE_REQUEST_LIMIT_MS } from "../state/draft-sync.js";
import { clockDateTime, currentLocale, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import { trackDialog } from "./track-dialog.js";
import "./supervisor-override-dialog.js";
import {
  approverRefusal,
  pinRefusalKey,
  type ApproverRefusal,
  type OverrideConfirmDetail,
} from "./supervisor-override-dialog.js";

type Override = { personId: string; pin: string };

export interface BoxTimeApi {
  boxClockChallenge(
    override?: Override,
  ): Promise<{ challengeId: string; boxAt: string; keepOffered?: true }>;
  boxClockConfirm(body: {
    challengeId: string;
    deviceAt: number;
    keep?: true;
    override?: Override;
  }): Promise<BoxClockConfirmed>;
  listApprovers(
    permission: "adjustment.approve" | "sale.refund" | "node.manage",
    options?: ReadOptions,
  ): Promise<StaffMember[]>;
}

/** How far this till's clock may be from the box's and still agree with it. */
const AGREES_MS = 60_000;

/** How far the box's time at a keep may be from the time shown, carried forward on this till's
 * steady clock: the dialog shows the box's time to the minute. */
const KEEP_WITHIN_MS = 60_000;

type View =
  | { kind: "loading" }
  | {
      kind: "ask";
      boxAt: number;
      tillAt: number;
      /** When `boxAt` arrived, on this till's steady clock. */
      readAt: number;
      keepOffered: boolean;
      sending: BoxTimeChoice | null;
      /** Asked to correct this device's own time instead of choosing. */
      correcting: boolean;
    }
  | { kind: "done"; text: string }
  | { kind: "refused"; text: string; checkAgain: boolean; admin: boolean };

/** The box's set and confirm refusals a person can act on, by reason. */
const REASONS: Record<string, { key: StringKey; checkAgain: boolean }> = {
  not_stopped: { key: "box_time.refused.not_stopped", checkAgain: false },
  not_start_up: { key: "box_time.refused.not_start_up", checkAgain: false },
  target_invalid: { key: "box_time.refused.target_invalid", checkAgain: true },
  synchronised: { key: "box_time.refused.synchronised", checkAgain: false },
  host_unavailable: { key: "box_time.refused.host_unavailable", checkAgain: false },
  stale: { key: "box_time.refused.stale", checkAgain: true },
  same_machine: { key: "box_time.refused.same_machine", checkAgain: false },
  pending_step: { key: "box_time.refused.pending_step", checkAgain: true },
  stopped: { key: "box_time.refused.stopped", checkAgain: true },
};

const OTHER = { key: "box_time.refused.other", checkAgain: true } as const;

function refusalOf(error: unknown): { key: StringKey; checkAgain: boolean } {
  const { code, reason } = (typeof error === "object" && error !== null ? error : {}) as {
    code?: unknown;
    reason?: unknown;
  };
  if (code === "clock.check_expired")
    return { key: "box_time.refused.check_expired", checkAgain: true };
  if (code === "device_profile.not_admitted")
    return { key: "box_time.refused.not_admitted", checkAgain: false };
  if (code === "clock.set_failed" && (reason === "refused" || reason === "unverified"))
    return { key: `box_time.refused.set_failed_${reason}`, checkAgain: true };
  if (code === "clock.set_refused" && typeof reason === "string" && Object.hasOwn(REASONS, reason))
    return REASONS[reason]!;
  return OTHER;
}

/** "Check the time" on a till: the box's time beside this till's, and the signed-in person's
 * choice of which is correct. The till never asks anyone to type a time: it sends
 * its own. Emits `box-time-close` when it closes and `box-time-done` once the box took it. */
@customElement("till-box-time-dialog")
export class TillBoxTimeDialog extends LitElement {
  @property({ attribute: false }) api!: BoxTimeApi;

  @state() private view: View = { kind: "loading" };
  @state() private admins: StaffMember[] | null = null;
  @state() private active = true;
  /** An administrator who signed in here: every later check carries their PIN. */
  #override?: Override;
  #authorizers: StaffMember[] = [];
  #beforeSignIn: View = { kind: "loading" };
  #error: ApproverRefusal | null = null;

  override connectedCallback(): void {
    super.connectedCallback();
    void this.#check();
  }

  async #check(): Promise<void> {
    this.view = { kind: "loading" };
    try {
      const { boxAt, keepOffered } = await this.api.boxClockChallenge(this.#override);
      this.view = {
        kind: "ask",
        boxAt: Date.parse(boxAt),
        tillAt: Date.now(),
        readAt: performance.now(),
        keepOffered: keepOffered === true,
        sending: null,
        correcting: false,
      };
    } catch (error) {
      this.#refused(error);
    }
  }

  /** A fresh challenge, since one lives only a few seconds, then the confirm with this till's time;
   * for `"server"`, the confirm asks the box to keep its own time whatever this till's says. */
  async #send(choice: BoxTimeChoice): Promise<void> {
    if (this.view.kind !== "ask" || this.view.sending !== null) return;
    const keep = choice === "server";
    const override = this.#override;
    const shown = this.view;
    this.view = { ...shown, sending: choice };
    try {
      const { challengeId, boxAt } = await this.api.boxClockChallenge(override);
      // A keep confirms the time this dialog showed, not whatever the box reads now.
      const expected = shown.boxAt + (performance.now() - shown.readAt);
      if (keep && !(Math.abs(Date.parse(boxAt) - expected) <= KEEP_WITHIN_MS)) {
        this.view = {
          kind: "refused",
          text: t("box_time.refused.moved"),
          checkAgain: true,
          admin: false,
        };
        return;
      }
      const deviceAt = Date.now();
      const answer = await this.api.boxClockConfirm({
        challengeId,
        deviceAt,
        ...(keep ? { keep: true as const } : {}),
        ...(override === undefined ? {} : { override }),
      });
      this.view = {
        kind: "done",
        text:
          answer.stepMs === 0
            ? t("box_time.confirmed")
            : t("box_time.set_to").replace("{after}", () =>
                clockDateTime(Date.parse(answer.confirmedAt)),
              ),
      };
      this.dispatchEvent(new CustomEvent("box-time-done", { bubbles: true, composed: true }));
    } catch (error) {
      const code = (error as { code?: unknown } | null)?.code;
      if (override && typeof code === "string" && pinRefusalKey(code)) {
        this.#override = undefined;
        this.#error = { ...approverRefusal(error, override.personId), sent: override.pin.length };
        this.admins = this.#authorizers;
        this.view = this.#beforeSignIn;
        return;
      }
      if (override && code === "authorization.not_permitted") {
        this.view = {
          kind: "refused",
          text: t("box_time.admin_refused.not_permitted"),
          checkAgain: false,
          admin: true,
        };
        return;
      }
      this.#refused(error);
    }
  }

  #refused(error: unknown): void {
    if ((error as { code?: unknown } | null)?.code === "device.unauthorized") {
      this.view = {
        kind: "refused",
        text: codeMessage("device.unauthorized"),
        checkAgain: false,
        admin: false,
      };
      return;
    }
    const { key, checkAgain } = refusalOf(error);
    this.view = {
      kind: "refused",
      text: t(key).replace("{till}", () => clockDateTime(Date.now())),
      checkAgain,
      admin: key === "box_time.refused.not_start_up",
    };
  }

  async #askAdmin(): Promise<void> {
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    try {
      this.admins = await this.api.listApprovers("node.manage", { signal: limit.signal });
    } catch (error) {
      this.#refused(error);
    } finally {
      limit.done();
    }
  }

  /** The PIN is checked only at the confirm, so the question with both times is shown first. */
  #signedIn(event: CustomEvent<OverrideConfirmDetail>): void {
    event.stopPropagation();
    if (this.admins === null) return;
    this.#beforeSignIn = this.view;
    this.#authorizers = this.admins;
    this.#error = null;
    this.admins = null;
    this.#override = { personId: event.detail.personId, pin: event.detail.pin };
    void this.#check();
  }

  /** "The server" asks the box to keep its own time only when the box offers it (`keepOffered`);
   * otherwise it asks the same as "Both times are wrong". */
  #correctDevice(): void {
    if (this.view.kind !== "ask" || this.view.sending !== null) return;
    this.view = { ...this.view, correcting: true };
  }

  #close(): void {
    if (!this.active) return;
    this.active = false;
    this.dispatchEvent(new CustomEvent("box-time-close", { bubbles: true, composed: true }));
  }

  #action(event: CustomEvent<{ action: BoxTimeAction }>): void {
    event.stopPropagation();
    const { action } = event.detail;
    switch (action) {
      case "close":
        return this.#close();
      case "correct":
        return this.#correctDevice();
      case "check-again":
        return void this.#check();
      case "admin":
        return void this.#askAdmin();
      default:
        return void this.#send(action);
    }
  }

  override render(): TemplateResult {
    const view: BoxTimeView =
      this.view.kind === "ask"
        ? {
            ...this.view,
            deviceAt: this.view.tillAt,
            differs: Math.abs(this.view.tillAt - this.view.boxAt) > AGREES_MS,
            sending: this.view.sending ?? undefined,
          }
        : this.view;
    return html`<wt-box-time-dialog
        ${trackDialog()}
        .open=${this.active}
        .view=${view}
        .locale=${currentLocale()}
        @wt-box-time-action=${this.#action}
      ></wt-box-time-dialog
      >${
        this.admins === null
          ? nothing
          : html`<till-supervisor-override-dialog
              .error=${this.#error}
              .authorizers=${this.admins}
              @override-cancel=${(event: Event) => {
                event.stopPropagation();
                this.#error = null;
                this.admins = null;
              }}
              @override-confirm=${(event: CustomEvent<OverrideConfirmDetail>) =>
                this.#signedIn(event)}
            ></till-supervisor-override-dialog>`
      }`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-box-time-dialog": TillBoxTimeDialog;
  }
}
