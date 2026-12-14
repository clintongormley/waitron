import { html, nothing, type ReactiveControllerHost, type TemplateResult } from "lit";
import { compareDecimal, decimal } from "@waitron/shared";
import type { PartyBill } from "../api/floor-api.js";
import { differentPeopleText, t } from "../i18n/t.js";
import { trackDialog } from "../widgets/track-dialog.js";

function renderDifferentPeopleConfirmation(
  confirmation: { limit: string } | null,
  cancel: () => void,
  confirm: () => Promise<void>,
  phone: boolean,
): TemplateResult | typeof nothing {
  if (confirmation === null) return nothing;
  return html`<wt-dialog
    ${trackDialog()}
    data-confirm-different-people
    .open=${true}
    .heading=${t("table.confirm_different_people_title")}
    @wt-close=${() => cancel()}
  >
    <p>${differentPeopleText(confirmation.limit)}</p>
    <wt-form-actions slot="footer" ?stacked=${phone}>
      <wt-button slot="cancel" variant="secondary" data-cancel @click=${() => cancel()}
        >${t("action.cancel")}</wt-button
      >
      <wt-button variant="primary" data-confirm @click=${() => void confirm()}
        >${t("table.confirm_different_people_action")}</wt-button
      >
    </wt-form-actions>
  </wt-dialog>`;
}

export interface DifferentPeopleHost {
  /** The simplified invoice limit; null when the venue sets none. */
  limit: () => string | null;
  shownBill: () => string | undefined;
  partyBills: () => readonly PartyBill[];
  billBalance: (billId: string) => Promise<{ total: string }>;
  /** Called when a bill's balance could not be read. */
  rereadFailed: () => void;
  partyId: () => string | undefined;
  visit: () => number;
}

interface Confirmation {
  limit: string;
  proceed: () => Promise<void>;
  cancel: () => void;
}

/**
 * Asks staff to confirm that the bills a split or payment leaves over the simplified invoice limit
 * go to different people, and runs the step only on Confirm.
 */
export class DifferentPeopleAsk {
  #confirmation: Confirmation | null = null;

  constructor(
    private readonly host: ReactiveControllerHost,
    private readonly reads: DifferentPeopleHost,
  ) {}

  #set(confirmation: Confirmation | null): void {
    this.#confirmation = confirmation;
    this.host.requestUpdate();
  }

  forget(): void {
    this.#set(null);
  }

  async ask(
    proceed: () => Promise<void>,
    billIds: readonly (string | undefined)[] = [this.reads.shownBill()],
    cancelled?: () => void,
  ): Promise<boolean> {
    if (this.#confirmation !== null) return true;
    const limit = this.reads.limit();
    if (limit === null) return false;
    const shown = this.reads.shownBill();
    let over = false;
    for (const billId of billIds) {
      if (billId === undefined) return true;
      const bill = this.reads.partyBills().find((row) => row.workingOrderId === billId);
      let total = bill?.total;
      if (total === undefined) {
        try {
          const balance = await this.reads.billBalance(billId);
          if (this.reads.shownBill() !== shown) return true;
          total = balance.total;
        } catch {
          this.reads.rereadFailed();
          return true;
        }
      }
      if (compareDecimal(decimal(total), decimal(limit)) > 0) {
        over = true;
        break;
      }
    }
    if (!over) return false;
    const partyId = this.reads.partyId();
    const visit = this.reads.visit();
    // A split asked with no bill on screen still stands once the party's first bill arrives.
    const still = () =>
      (shown === undefined || this.reads.shownBill() === shown) &&
      this.reads.partyId() === partyId &&
      this.reads.visit() === visit;
    this.#set({
      limit,
      proceed: async () => {
        if (still()) await proceed();
      },
      cancel: () => {
        if (still()) cancelled?.();
      },
    });
    return true;
  }

  #cancel(): void {
    const pending = this.#confirmation;
    this.#set(null);
    pending?.cancel();
  }

  async #confirm(): Promise<void> {
    const pending = this.#confirmation;
    if (pending === null) return;
    this.#set(null);
    await pending.proceed();
  }

  render(phone: boolean): TemplateResult | typeof nothing {
    return renderDifferentPeopleConfirmation(
      this.#confirmation,
      () => this.#cancel(),
      () => this.#confirm(),
      phone,
    );
  }
}
