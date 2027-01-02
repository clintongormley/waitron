import { expect, it } from "vitest";
import { t } from "./t.js";

it.each([
  ["en-GB", "Pay {amount} on {bill}", "reopen this bill", "take this payment", "close this bill"],
  [
    "es-ES",
    "Cobrar {amount} en {bill}",
    "reabrir esta cuenta",
    "cobrar este pago",
    "cerrar esta cuenta",
  ],
  [
    "ca-ES",
    "Cobra {amount} a {bill}",
    "reobrir aquest compte",
    "cobrar aquest pagament",
    "tancar aquest compte",
  ],
  [
    "ca-ES-valencia",
    "Cobra {amount} en {bill}",
    "reobrir este compte",
    "cobrar este pagament",
    "tancar este compte",
  ],
  [
    "gl-ES",
    "Cobra {amount} · {bill}",
    "reabrir esta conta",
    "cobrar este pagamento",
    "pechar esta conta",
  ],
  [
    "eu-ES",
    "Kobratu {amount} · {bill}",
    "kontu hau berriro irekitzeko",
    "ordainketa hau kobratzeko",
    "kontu hau ixteko",
  ],
])(
  "names the Pay window and each sign-in for a reopened bill in %s",
  (locale, pay, reopen, take, close) => {
    expect(t("orders.detail.pay_title", locale)).toBe(pay);
    expect(t("permission_sign_in.reopen_bill", locale)).toBe(reopen);
    expect(t("permission_sign_in.take_payment", locale)).toBe(take);
    expect(t("permission_sign_in.close_bill", locale)).toBe(close);
  },
);
