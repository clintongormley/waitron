import type { LitElement } from "lit";
import type { TillApi } from "../api/client.js";
import type { CounterError } from "../state/counter-error.js";
import { drawerError } from "../state/sale-refusals.js";
import type { LateChange } from "../state/sent-line-change.js";

interface ManualDrawerCallbacks {
  api(): TillApi;
  operatorSession(): number;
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

  #drawerOpeningSession?: number;

  async open(): Promise<void> {
    if (this.opening) return;
    const session = this.callbacks.operatorSession();
    this.#drawerOpeningSession = session;
    this.host.requestUpdate();
    this.callbacks.clearErrorKeepingLateChange();
    try {
      await this.callbacks.api().openDrawer();
      if (session !== this.callbacks.operatorSession()) return;
      await this.callbacks.readEquipment();
    } catch (error) {
      if (session !== this.callbacks.operatorSession()) return;
      this.#showDrawerError((error as { code?: string }).code);
    } finally {
      if (this.#drawerOpeningSession === session) {
        this.#drawerOpeningSession = undefined;
        this.host.requestUpdate();
      }
    }
  }

  #showDrawerError(code?: string): void {
    const late = this.callbacks.lateChangeShown();
    const key = drawerError(code);
    this.callbacks.reportError(late === undefined ? key : { lateChange: late, also: key });
  }

  get opening(): boolean {
    return this.#drawerOpeningSession === this.callbacks.operatorSession();
  }
}
