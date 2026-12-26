import { putCredential, type KeyRing } from "@waitron/credentials";
import { saveSettings, withTransaction, type Database } from "@waitron/db";
import { PAYMENTS_SETTINGS, readPaymentsSettings } from "@waitron/payments";

export function setTipsForTest(db: Database, tipsEnabled: boolean) {
  return withTransaction(db, async (tx) => {
    const { doc, revision } = await readPaymentsSettings(tx);
    await saveSettings(tx, PAYMENTS_SETTINGS, {
      doc: { ...doc, tipsEnabled },
      expectedRevision: revision,
      personId: null,
    });
  });
}

export function setPhonePaymentForTest(db: Database, phonePayment: boolean, ring?: KeyRing) {
  return withTransaction(db, async (tx) => {
    if (ring)
      await putCredential(tx, ring, {
        personId: null,
        purpose: "payments.sumup",
        value: { apiKey: "synthetic", merchantCode: "MC" },
      });
    const { doc, revision } = await readPaymentsSettings(tx);
    await saveSettings(tx, PAYMENTS_SETTINGS, {
      doc: { ...doc, phonePayment },
      expectedRevision: revision,
      personId: null,
    });
  });
}
