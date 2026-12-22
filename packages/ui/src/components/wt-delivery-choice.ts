import { html, nothing } from "lit";
import { live } from "lit/directives/live.js";
import type {
  InvoicePrinterOption,
  InvoiceRecipientFieldsLabels,
} from "./wt-invoice-recipient-fields.js";
import "./wt-segmented-control.js";
import "./wt-input.js";
import "./wt-combobox.js";

type Change = (event: CustomEvent<{ value: string }>) => void;

interface DeliveryChoice {
  labels: Pick<InvoiceRecipientFieldsLabels, "sendHeading" | "sendPrint" | "sendEmail" | "email">;
  medium: string;
  showWays: boolean;
  email: string;
  emailOptional?: boolean;
  emailError: string;
  onWay: Change;
  onEmail: Change;
  onKeydown?: (event: KeyboardEvent) => void;
  printer?: {
    options: InvoicePrinterOption[];
    label: string;
    required: boolean;
    float: boolean;
    error: string;
    onChange: Change;
  };
}

export function deliveryChoice(choice: DeliveryChoice) {
  const { labels, printer, medium } = choice;
  const byEmail = medium === "email";
  return html`${
    choice.showWays
      ? html`<wt-segmented-control
          name="delivery"
          equal-width
          hide-label
          .label=${labels.sendHeading}
          .options=${[
            { value: "print", label: labels.sendPrint },
            { value: "email", label: labels.sendEmail },
          ]}
          .value=${byEmail ? "email" : "print"}
          @wt-change=${choice.onWay}
        ></wt-segmented-control>`
      : nothing
  }
  ${
    byEmail
      ? html`<wt-input
          name="email"
          type="email"
          ?required=${!choice.emailOptional}
          autocomplete="off"
          .label=${labels.email}
          .value=${live(choice.email)}
          .error=${choice.emailError}
          @wt-change=${choice.onEmail}
          @keydown=${choice.onKeydown}
        ></wt-input>`
      : printer
        ? html`<wt-combobox
            name="printer"
            search="never"
            ?open-below=${!printer.float}
            ?required=${printer.required}
            preserve-order
            .label=${printer.label}
            .options=${printer.options}
            .value=${medium}
            .error=${printer.error}
            @wt-change=${printer.onChange}
          ></wt-combobox>`
        : nothing
  }`;
}
