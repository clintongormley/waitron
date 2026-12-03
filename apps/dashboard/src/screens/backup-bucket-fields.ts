import { html, type TemplateResult } from "lit";
import { ifDefined } from "lit/directives/if-defined.js";
import type { CustomBucket } from "./backup-destination-model.js";
import { passwordVisibility, t } from "../i18n/t.js";
type BucketField = keyof CustomBucket;

export interface BucketFieldRow {
  field: BucketField;
  name: string;
  labelKey: Parameters<typeof t>[0];
  requiredKey?: Parameters<typeof t>[0];
}

export const BUCKET_FIELDS: BucketFieldRow[] = [
  { field: "endpoint", name: "endpoint", labelKey: "stream.form.endpoint" },
  {
    field: "region",
    name: "region",
    labelKey: "stream.form.region",
    requiredKey: "stream.form.region_required",
  },
  {
    field: "bucket",
    name: "name",
    labelKey: "stream.form.bucket",
    requiredKey: "stream.form.bucket_required",
  },
  { field: "prefix", name: "prefix", labelKey: "stream.form.prefix" },
  {
    field: "accessKeyId",
    name: "access-key-id",
    labelKey: "stream.form.access_key_id",
    requiredKey: "stream.form.access_key_id_required",
  },
  {
    field: "secretAccessKey",
    name: "secret-access-key",
    labelKey: "stream.form.secret_access_key",
    requiredKey: "stream.form.secret_access_key_required",
  },
];

export function missingBucketField(
  values: CustomBucket,
  row: BucketFieldRow,
  secretRequired: boolean,
): boolean {
  return (
    (row.field === "secretAccessKey" ? secretRequired : row.requiredKey !== undefined) &&
    values[row.field].trim() === ""
  );
}

export function renderBucketField(
  row: BucketFieldRow,
  options: {
    namePrefix: string;
    testPrefix?: string;
    value: string;
    error: string;
    required: boolean;
    hint?: string;
    change: (value: string) => void;
    keydown?: (event: KeyboardEvent) => void;
  },
): TemplateResult {
  const secret = row.field === "secretAccessKey";
  return html`<wt-input
    name=${options.namePrefix + row.name}
    data-test=${ifDefined(options.testPrefix === undefined ? undefined : options.testPrefix + row.name)}
    autocapitalize="none"
    autocorrect="off"
    spellcheck="false"
    label=${t(row.labelKey)}
    .required=${options.required}
    type=${secret ? "password" : "text"}
    .passwordVisibility=${secret ? { ...passwordVisibility(), show: t("stream.form.show_secret"), hide: t("stream.form.hide_secret") } : undefined}
    autocomplete=${secret ? "new-password" : "off"}
    hint=${options.hint ?? ""}
    .value=${options.value}
    .error=${options.error}
    @keydown=${options.keydown}
    @wt-change=${(event: CustomEvent<{ value: string }>) => {
      event.stopPropagation();
      options.change(event.detail.value);
    }}
  ></wt-input>`;
}
