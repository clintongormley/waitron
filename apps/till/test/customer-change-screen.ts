import { vi, type Mock } from "vitest";
import { page, userEvent } from "vitest/browser";
import { CustomerChange } from "../src/state/customer-change.js";
import type { CustomerChangeApi, CustomerChangeView } from "../src/api/customer-change-api.js";
import type { TillApi } from "../src/api/client.js";
import type { TillCustomerChangeScreen } from "../src/widgets/customer-change-screen.js";

export const ACME = {
  taxId: "B12345674",
  legalName: "Acme SL",
  address: "Calle Mayor 1, 28013 Madrid, Madrid",
  countryCode: "ES",
};

/** A valid tax number other than {@link ACME}'s. */
export const OTHER_TAX_ID = "B87654323";

const NO_WAY = {
  default: null,
  printers: [],
  emailAvailable: false,
  emailNeedsReceiptContact: false,
};

/** The read's answer; a move's way is the corrective's unless `over` names its own. */
export const changeView = (over: Partial<CustomerChangeView> = {}): CustomerChangeView => ({
  customer: ACME,
  latestNumber: "F/7",
  offered: true,
  alwaysMoves: false,
  delivery: NO_WAY,
  moveDelivery: over.delivery ?? NO_WAY,
  ...over,
});

export const screenProps = (
  view = changeView(),
): {
  change: CustomerChange;
  api: {
    changeCustomer: Mock<CustomerChangeApi["changeCustomer"]>;
    listApprovers: Mock<TillApi["listApprovers"]>;
  };
  backLabel: string;
} => ({
  change: new CustomerChange("sale-1", view),
  api: { changeCustomer: vi.fn(), listApprovers: vi.fn() },
  backLabel: "F/7",
});

export const confirmButton = (screen: TillCustomerChangeScreen) =>
  screen.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
    "[data-customer-change-confirm]",
  )!;

export const changeLine = (screen: TillCustomerChangeScreen) =>
  screen.shadowRoot!.querySelector("[data-customer-change-line]")?.textContent?.trim() ?? "";

export function field(screen: TillCustomerChangeScreen, name: string) {
  return screen.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
    `:is(wt-input,wt-address-lookup)[name=${name}]`,
  )!;
}

export async function fill(screen: TillCustomerChangeScreen, name: string, value: string) {
  const control = field(screen, name);
  await control.updateComplete;
  const input = control.shadowRoot!.querySelector<HTMLInputElement>("input")!;
  await userEvent.fill(page.elementLocator(input), value);
  await screen.updateComplete;
  return input;
}
