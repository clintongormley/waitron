import { nothing, type ReactiveControllerHost } from "lit";
import type { TillApi } from "./api/client.js";
import type { FullInvoiceMade } from "./api/full-invoice-reissue-api.js";
import type { InvoiceDeliveryChoice, InvoiceDeliveryOptions } from "./api/invoice-delivery-api.js";
import { invoiceRefusalOf, renderInvoiceDetails } from "./screens/invoice-details-view.js";
import { definitelyRefused } from "./state/write-answer.js";
import { fill, t } from "./i18n/t.js";
import type { InvoiceRecipientDetail } from "./widgets/invoice-details-screen.js";

export interface FullInvoiceFlowDeps {
  host: ReactiveControllerHost;
  api(): Pick<TillApi, "makeFullInvoice">;
  /** Null when the options could not be read in time. */
  readOptions(orderId: string): Promise<InvoiceDeliveryOptions | null>;
  lookupAddress: TillApi["addressLookup"];
  handheld(): boolean;
  /** Opens a sale's ticket as Find a bill opens a row. */
  openInvoice(saleId: string): Promise<void>;
}

interface Open {
  saleId: string;
  billName: string;
  options: InvoiceDeliveryOptions | null;
  refusal: { message: string; field: string };
}

/** The full invoice an earlier press made, named by the refusal of this one. */
function madeEarlier(error: unknown): string | undefined {
  const { code, reason, invoiceSaleId } = (error ?? {}) as Record<string, unknown>;
  return code === "sale.reissue_not_admitted" &&
    reason === "already_reissued" &&
    typeof invoiceSaleId === "string"
    ? invoiceSaleId
    : undefined;
}

/** How the answer says the full invoice went; the answer names neither the A4 printer nor the
 * address, so they come from what was offered and what was sent. */
function madeLine(
  made: FullInvoiceMade,
  name: string,
  sent: InvoiceDeliveryChoice,
  options: InvoiceDeliveryOptions | null,
): string {
  const values = { number: made.invoiceNumber, name };
  const delivery = made.delivery;
  if (delivery === null || delivery.status === "failed" || delivery.status === "unknown")
    return fill(t("full_invoice.made"), values);
  if (sent.medium === "email")
    return fill(t("full_invoice.made_emailing"), { ...values, address: sent.recipient });
  const printer =
    sent.medium === "a4"
      ? options?.printers.find((choice) => choice.id === sent.pagePrinterId)?.name
      : undefined;
  return printer === undefined
    ? fill(t("full_invoice.made_printing"), values)
    : fill(t("full_invoice.made_held"), { ...values, printer });
}

/** Make it a full invoice's details over a past receipt, its write, and the line on the full
 * invoice it opens. */
export class FullInvoiceReissueFlow {
  readonly #deps: FullInvoiceFlowDeps;
  #open: Open | null = null;
  #writing = false;
  #made: { saleId: string; line: string } | null = null;

  constructor(deps: FullInvoiceFlowDeps) {
    this.#deps = deps;
  }

  async start(saleId: string, billName: string, workingOrderId: string | null): Promise<void> {
    const options = workingOrderId === null ? null : await this.#deps.readOptions(workingOrderId);
    this.#open = { saleId, billName, options, refusal: { message: "", field: "" } };
    this.#deps.host.requestUpdate();
  }

  /** The line for the ticket showing `saleId`, "" for any other. */
  lineFor(saleId: string | undefined): string {
    return this.#made !== null && this.#made.saleId === saleId ? this.#made.line : "";
  }

  async #confirm(open: Open, detail: InvoiceRecipientDetail, complete: () => boolean) {
    if (this.#writing) return;
    this.#writing = true;
    const delivery: InvoiceDeliveryChoice = detail.delivery ?? { medium: "receipt" };
    let opened: string;
    try {
      const made = await this.#deps
        .api()
        .makeFullInvoice(open.saleId, { recipient: detail.recipient, delivery });
      if (this.#open !== open) return;
      opened = made.invoiceSaleId;
      this.#made = {
        saleId: opened,
        line: madeLine(made, detail.recipient.legalName, delivery, open.options),
      };
    } catch (error) {
      if (this.#open !== open) return;
      const earlier = madeEarlier(error);
      if (earlier === undefined) {
        open.refusal = definitelyRefused(error)
          ? invoiceRefusalOf(error)
          : { message: t("full_invoice.no_answer"), field: "" };
        this.#deps.host.requestUpdate();
        return;
      }
      opened = earlier;
      this.#made = null;
    } finally {
      this.#writing = false;
    }
    complete();
    this.#open = null;
    this.#deps.host.requestUpdate();
    await this.#deps.openInvoice(opened);
  }

  render() {
    const open = this.#open;
    if (open === null) return nothing;
    return renderInvoiceDetails({
      backLabel: t("document.receipt"),
      billName: open.billName,
      panelInset: 0,
      deliveryOptions: open.options,
      savedDelivery: undefined,
      staged: false,
      savedRecipient: undefined,
      rememberedAddress: undefined,
      lookupAddress: this.#deps.lookupAddress,
      refusal: open.refusal.message,
      refusalField: open.refusal.field,
      offerSimplified: false,
      handheld: this.#deps.handheld(),
      saveLabel: t("full_invoice.make"),
      simplified: () => undefined,
      edited: (field) => {
        if (field !== open.refusal.field) return;
        open.refusal = { message: "", field: "" };
        this.#deps.host.requestUpdate();
      },
      confirmed: (detail, screen) => void this.#confirm(open, detail, screen.writeCompletion()),
      left: () => {
        this.#open = null;
        this.#deps.host.requestUpdate();
      },
    });
  }
}
