import { html, type TemplateResult } from "lit";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-button.js";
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
  read: Suggestion,
  useHolder = false,
): TaxDetails {
  const { holder, nameDiffers } = read;
  if (useHolder && holder.taxId) {
    return {
      legalName: holder.legalName ?? edits.legalName ?? saved.legalName,
      taxId: holder.taxId,
    };
  }
  if (saved.taxId && holder.taxId !== saved.taxId) return { ...saved, ...edits };
  return {
    legalName: nameDiffers ? (holder.legalName ?? saved.legalName) : saved.legalName,
    taxId: saved.taxId || holder.taxId || "",
    ...edits,
  };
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
  const other = read?.holder.taxId && read.holder.taxId !== details.taxId;
  const locked =
    !!unknownCard ||
    mode !== "preparation" ||
    (read?.holder.kind === "company" && !!read.holder.taxId && !other);
  const renamed = saved.legalName !== details.legalName;
  const reason =
    mode === "live" ? labels.live : mode === "demo" ? t("aeat_certificate.dialog.demo") : "";
  const changedId =
    saved.taxId && details.taxId && saved.taxId !== details.taxId
      ? t("aeat_certificate.dialog.changed_id", { a: saved.taxId, b: details.taxId })
      : "";
  const edit = (key: keyof TaxDetails) => (event: CustomEvent<{ value: string }>) => {
    event.stopPropagation();
    change({ [key]: event.detail.value });
  };
  return html` ${
      other
        ? html`<p>${t("aeat_certificate.validate.other_taxpayer")}</p>
            ${
              mode === "preparation"
                ? html`<dl class="details">${holderRow(read.holder)}</dl>
                    <wt-button
                      variant="secondary"
                      ?disabled=${busy}
                      @click=${() => change(certificateDetails(saved, details, read, true))}
                      >${t("aeat_certificate.dialog.use_holder")}</wt-button
                    >`
                : null
            }`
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
    ${changedId ? html`<p>${changedId}</p>` : null}
    ${mode === "live" && renamed ? html`<p class="note">${labels.note}</p>` : null}`;
}
