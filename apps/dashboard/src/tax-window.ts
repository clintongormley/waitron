import type { TaxWindow } from "@waitron/dashboard-kit";
import type { DashboardApi } from "./api/client.js";
import { wasSignInCancelled } from "./api/fresh-sign-in.js";
import { codeOf, paramsOf } from "./i18n/codes.js";
import { t } from "./i18n/t.js";
import { taxRefusal } from "./screens/venue-tax-refusal.js";

/** The saved tax details, and how the certificate window saves them. */
export async function openTaxWindow(
  api: DashboardApi,
  intent: () => "prepare" | "demo" | "live" | undefined,
): Promise<TaxWindow> {
  const {
    issuer: { legalName, taxId },
  } = await api.getVenueDetails();
  const opened = intent() ?? "live";
  const window: TaxWindow = {
    saved: { legalName, taxId },
    mode: opened === "prepare" ? "preparation" : opened,
    get labels() {
      return {
        name: t("venue_details.legal_name"),
        live: t("venue_details.tax_id_live"),
        note: t("venue_details.legal_name_note"),
        continue: t("action.continue"),
      };
    },
    taxRefusal,
    wasSignInCancelled,
    async save(body, signal, installed) {
      try {
        return await api.saveTaxDetails(body, signal, installed);
      } catch (error) {
        if (
          codeOf(error) === "venue.detail_changed" ||
          (codeOf(error) === "sif.identity_change_waiting" &&
            paramsOf(error)?.reason === "head_moved")
        ) {
          const fresh = await api.getVenueDetails().catch(() => undefined);
          if (fresh)
            window.saved = { legalName: fresh.issuer.legalName, taxId: fresh.issuer.taxId };
        }
        throw error;
      } finally {
        api.liveData.invalidate([{ type: "taxpayer" }]);
      }
    },
  };
  return window;
}
