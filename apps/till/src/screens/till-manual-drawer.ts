import { html, nothing, type LitElement, type TemplateResult } from "lit";
import type { TillApi } from "../api/client.js";
import type { StaffMember } from "../api/device-session-api.js";
import type { CounterError } from "../state/counter-error.js";
import { limited, TABLE_REQUEST_LIMIT_MS } from "../state/draft-sync.js";
import { drawerError } from "../state/sale-refusals.js";
import type { LateChange } from "../state/sent-line-change.js";
import { approverRefusal, type ApproverRefusal } from "../widgets/supervisor-override-dialog.js";

interface ManualDrawerCallbacks {
  api(): TillApi;
  clearErrorKeepingLateChange(): void;
  reportError(error: CounterError): void;
  lateChangeShown(): LateChange | undefined;
  readEquipment(): Promise<boolean>;
}

export class ManualDrawer {
  constructor(
    private readonly host: Pick<LitElement, "requestUpdate">,
    private readonly callbacks: ManualDrawerCallbacks,
  ) {}

  /**
   * Authorizers for an open cash-drawer override; `undefined` means the dialog is closed, and a possibly
   * empty array opens it.
   */
  #overrideAuthorizers?: StaffMember[];
  /** The refusal shown inside the open override dialog; cleared before each attempt so a repeat
   * re-shows. */
  #overrideError: ApproverRefusal | null = null;

  #drawerOpening = false;

  /**
   * Tries the direct open first and holds no policy or role knowledge, so it stays correct if the drawer
   * policy changes mid-shift; `authorization.not_permitted` opens the supervisor override.
   */
  async open(): Promise<void> {
    if (this.#drawerOpening) return;
    this.#drawerOpening = true;
    this.host.requestUpdate();
    this.callbacks.clearErrorKeepingLateChange();
    try {
      await this.callbacks.api().openDrawer();
      await this.callbacks.readEquipment();
    } catch (error) {
      if ((error as { code?: string }).code === "authorization.not_permitted") {
        await this.#openOverrideDialog();
      } else {
        this.#showDrawerError((error as { code?: string }).code);
      }
    } finally {
      this.#drawerOpening = false;
      this.host.requestUpdate();
    }
  }

  #showDrawerError(code?: string): void {
    const late = this.callbacks.lateChangeShown();
    const key = drawerError(code);
    this.callbacks.reportError(late === undefined ? key : { lateChange: late, also: key });
  }

  /** The picker is the server's list of authorizers; the client holds no policy or role knowledge. */
  async #openOverrideDialog(): Promise<void> {
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    try {
      const authorizers = await this.callbacks
        .api()
        .listDrawerAuthorizers({ signal: limit.signal });
      this.#overrideError = null;
      this.#overrideAuthorizers = authorizers;
      this.host.requestUpdate();
    } catch {
      this.#showDrawerError();
    } finally {
      limit.done();
    }
  }

  /** A wrong or throttled PIN keeps the dialog open for a retry. The PIN is never stored on the app
   * or logged. */
  async confirmOverride(event: Event): Promise<void> {
    const { personId, pin } = (event as CustomEvent<{ personId: string; pin: string }>).detail;
    if (this.#overrideError !== null) {
      this.#overrideError = null;
      this.host.requestUpdate();
    }
    try {
      await this.callbacks.api().openDrawer({ personId, pin });
      this.closeOverride();
      await this.callbacks.readEquipment();
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === "pin.invalid" || code === "pin.throttled") {
        this.#overrideError = approverRefusal(error, personId);
        this.host.requestUpdate();
      } else {
        this.closeOverride();
        this.#showDrawerError(code);
      }
    }
  }

  closeOverride(): void {
    if (this.#overrideAuthorizers === undefined && this.#overrideError === null) return;
    this.#overrideAuthorizers = undefined;
    this.#overrideError = null;
    this.host.requestUpdate();
  }

  get opening(): boolean {
    return this.#drawerOpening;
  }

  renderOverride(): TemplateResult | typeof nothing {
    return this.#overrideAuthorizers !== undefined
      ? html`<till-supervisor-override-dialog
          .authorizers=${this.#overrideAuthorizers}
          .error=${this.#overrideError}
        ></till-supervisor-override-dialog>`
      : nothing;
  }
}
