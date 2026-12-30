import { html, type TemplateResult } from "lit";
import "@waitron/ui/src/components/wt-input.js";
import { getCountryPack } from "@waitron/country-packs";
import { t } from "./strings.js";
import { currentLocale, type TaxDetails } from "@waitron/dashboard-kit";
import { pickStaffText } from "@waitron/shared";
import { AGENCY_TEST_STRINGS } from "./agency-test.js";
import { holderRow } from "./certificate-fields.js";
import type { CertificateRead } from "./client.js";

type Suggestion = Pick<Extract<CertificateRead, { outcome: "read" }>, "holder" | "nameDiffers">;

export function certificateDetails(
  saved: TaxDetails,
  edits: Partial<TaxDetails>,
  { holder, nameDiffers }: Suggestion,
): TaxDetails {
  if (saved.taxId && holder.taxId !== saved.taxId) return { ...saved, ...edits };
  return {
    legalName: nameDiffers ? (holder.legalName ?? saved.legalName) : saved.legalName,
    taxId: saved.taxId || holder.taxId || "",
    ...edits,
  };
}

/** What the fields hold, as the box reads it: the saved tax ID typed another way is no change. */
export function checkedDetails(saved: TaxDetails, { legalName, taxId }: TaxDetails): TaxDetails {
  const id = getCountryPack("ES")?.taxIdentifier?.validate(taxId);
  const same = id?.valid && id.normalized === saved.taxId;
  return { legalName: legalName.trim(), taxId: same ? saved.taxId : taxId };
}

interface DetailFields {
  saved: TaxDetails;
  details: TaxDetails;
  read?: Suggestion;
  until?: string;
  expired?: boolean;
  mode: "preparation" | "live" | "demo";
  labels: { name: string; live: string; note: string };
  refusal?: { field: keyof TaxDetails; message: string };
  unknownId?: boolean;
  unknownCard?: boolean;
  busy: boolean;
  change(edit: Partial<TaxDetails>): void;
}

export function detailFields({
  saved,
  details,
  labels,
  change,
  mode,
  read,
  until,
  expired,
  refusal,
  unknownId,
  unknownCard,
  busy,
}: DetailFields): TemplateResult {
  // Never by what is typed: a line that came and went would move the field under the typing.
  const other = saved.taxId && read?.holder.taxId && read.holder.taxId !== saved.taxId;
  const locked = !!unknownCard || mode !== "preparation";
  const renamed = saved.legalName !== details.legalName;
  const reason =
    mode === "live" ? labels.live : mode === "demo" ? t("aeat_certificate.dialog.demo") : "";
  const edit = (key: keyof TaxDetails) => (event: CustomEvent<{ value: string }>) => {
    event.stopPropagation();
    change({ [key]: event.detail.value });
  };
  return html` ${
      other
        ? mode === "preparation"
          ? html`<dl class="details">${holderRow(read.holder)}</dl>`
          : html`<p>${t("aeat_certificate.validate.other_taxpayer")}</p>`
        : null
    }
    <wt-input
      name="legalName"
      required
      ?disabled=${busy}
      label=${labels.name}
      .value=${details.legalName}
      ?invalid=${refusal?.field === "legalName"}
      .error=${refusal?.field === "legalName" ? refusal.message : ""}
      @wt-change=${edit("legalName")}
    ></wt-input>
    <wt-input
      name="taxId"
      label=${t("aeat_certificate.tax_id")}
      ?required=${!locked}
      ?disabled=${busy || locked}
      .value=${details.taxId}
      ?invalid=${unknownId || refusal?.field === "taxId"}
      .error=${refusal?.field === "taxId" ? refusal.message : unknownId ? pickStaffText(AGENCY_TEST_STRINGS.unknown_id, currentLocale()).replace("{taxId}", () => details.taxId) : ""}
      .helpText=${reason}
      @wt-change=${edit("taxId")}
    ></wt-input>
    ${until ? html`<wt-input name="validUntil" disabled label=${t("aeat_certificate.valid_until")} .value=${until} ?invalid=${expired} .error=${expired ? t("aeat_certificate.expired_on", { date: until }) : ""}></wt-input>` : null}
    ${mode === "live" && renamed ? html`<p class="note">${labels.note}</p>` : null}`;
}
