import { ACCENTED_INPUTS } from "./english-only-server-fixtures.js";
import { DASHBOARD_WORDING } from "./english-only-dashboard-keeps.js";

export const DASHBOARD_WIDGET_KEEPS = {
  "apps/dashboard/src/widgets/alert-format.test.ts": { reason: DASHBOARD_WORDING, findings: 8 },
  "apps/dashboard/src/widgets/alerts-bell.a11y.test.ts": {
    reason: "renders an alert with the fiscal module’s rejection code",
    findings: 1,
  },
  "apps/dashboard/src/widgets/alerts-bell.test.ts": { reason: DASHBOARD_WORDING, findings: 6 },
  "apps/dashboard/src/widgets/allergen-choices.test.ts": { reason: DASHBOARD_WORDING, findings: 1 },
  "apps/dashboard/src/widgets/allergen-dietary-picker.test.ts": {
    reason: DASHBOARD_WORDING,
    findings: 1,
  },
  "apps/dashboard/src/widgets/category-form.test.ts": { reason: ACCENTED_INPUTS, findings: 2 },
  "apps/dashboard/src/widgets/content-suggestions-bar.test.ts": {
    reason: DASHBOARD_WORDING,
    findings: 9,
  },
  "apps/dashboard/src/widgets/content-translations-dialog.a11y.test.ts": {
    reason: "uses multibyte input at the translation size limit",
    findings: 1,
  },
  "apps/dashboard/src/widgets/content-translations-dialog.review.test.ts": {
    reason: "uses multibyte input at the translation size limit",
    findings: 2,
  },
  "apps/dashboard/src/widgets/content-translations-dialog.test.ts": {
    reason: "checks translated labels, accented search and multibyte input limits",
    findings: 13,
  },
  "apps/dashboard/src/widgets/content-translations-model.multilingual.test.ts": {
    reason: "uses multibyte input at the translation size limit",
    findings: 4,
  },
  "apps/dashboard/src/widgets/content-translations-model.test.ts": {
    reason: "uses multibyte input at the translation size limit",
    findings: 3,
  },
  "apps/dashboard/src/widgets/course-delete-copy.test.ts": {
    reason: DASHBOARD_WORDING,
    findings: 6,
  },
  "apps/dashboard/src/widgets/course-list.test.ts": {
    reason: DASHBOARD_WORDING,
    findings: 1,
  },
  "apps/dashboard/src/widgets/device-delete-copy.test.ts": {
    reason: DASHBOARD_WORDING,
    findings: 12,
  },
  "apps/dashboard/src/widgets/device-home-preview.a11y.test.ts": {
    reason: DASHBOARD_WORDING,
    findings: 1,
  },
  "apps/dashboard/src/widgets/device-home-preview.test.ts": {
    reason: "checks translated labels and accented names in search or sorting",
    findings: 7,
  },
  "apps/dashboard/src/widgets/email-settings-form.test.ts": {
    reason: DASHBOARD_WORDING,
    findings: 2,
  },
  "apps/dashboard/src/widgets/extra-list-form.test.ts": { reason: DASHBOARD_WORDING, findings: 15 },
  "apps/dashboard/src/widgets/form-fields.test.ts": { reason: DASHBOARD_WORDING, findings: 10 },
  "apps/dashboard/src/widgets/image-upload.test.ts": { reason: DASHBOARD_WORDING, findings: 2 },
  "apps/dashboard/src/widgets/invoice-email-dialog.test.ts": {
    reason: DASHBOARD_WORDING,
    findings: 7,
  },
  "apps/dashboard/src/widgets/menu-document-tree.test.ts": {
    reason: DASHBOARD_WORDING,
    findings: 3,
  },
  "apps/dashboard/src/widgets/menu-patch-dialog.test.ts": {
    reason: "checks translated labels and accented names in search or sorting",
    findings: 12,
  },
  "apps/dashboard/src/widgets/menu-patch-review.test.ts": {
    reason: DASHBOARD_WORDING,
    findings: 11,
  },
  "apps/dashboard/src/widgets/menu-preview-top.test.ts": { reason: DASHBOARD_WORDING, findings: 2 },
  "apps/dashboard/src/widgets/menu-preview-tree.test.ts": {
    reason: DASHBOARD_WORDING,
    findings: 5,
  },
  "apps/dashboard/src/widgets/menu-preview.test.ts": {
    reason: DASHBOARD_WORDING,
    findings: 15,
  },
  "apps/dashboard/src/widgets/menu-publications.test.ts": {
    reason: DASHBOARD_WORDING,
    findings: 29,
  },
  "apps/dashboard/src/widgets/menu-structure-table.test.ts": {
    reason: "checks translated labels and accented names in search or sorting",
    findings: 4,
  },
  "apps/dashboard/src/widgets/option-list-form.test.ts": { reason: DASHBOARD_WORDING, findings: 8 },
  "apps/dashboard/src/widgets/order-detail-dialog.delivery.test.ts": {
    reason: DASHBOARD_WORDING,
    findings: 14,
  },
  "apps/dashboard/src/widgets/order-detail-dialog.test.ts": {
    reason: DASHBOARD_WORDING,
    findings: 33,
  },
  "apps/dashboard/src/widgets/order-reprint-dialog.test.ts": {
    reason: DASHBOARD_WORDING,
    findings: 4,
  },
  "apps/dashboard/src/widgets/person-form.test.ts": { reason: DASHBOARD_WORDING, findings: 2 },
  "apps/dashboard/src/widgets/price-source.test.ts": { reason: DASHBOARD_WORDING, findings: 10 },
  "apps/dashboard/src/widgets/printer-delete-copy.test.ts": {
    reason: DASHBOARD_WORDING,
    findings: 3,
  },
  "apps/dashboard/src/widgets/product-browser.test.ts": { reason: DASHBOARD_WORDING, findings: 38 },
  "apps/dashboard/src/widgets/product-editor.test.ts": { reason: DASHBOARD_WORDING, findings: 41 },
  "apps/dashboard/src/widgets/product-list.test.ts": { reason: DASHBOARD_WORDING, findings: 6 },
  "apps/dashboard/src/widgets/purchase-form.test.ts": { reason: DASHBOARD_WORDING, findings: 3 },
  "apps/dashboard/src/widgets/reader-delete-copy.test.ts": {
    reason: DASHBOARD_WORDING,
    findings: 16,
  },
  "apps/dashboard/src/widgets/receipt-language.test.ts": { reason: DASHBOARD_WORDING, findings: 2 },
  "apps/dashboard/src/widgets/recovery-pack-dialog.test.ts": {
    reason: DASHBOARD_WORDING,
    findings: 13,
  },
  "apps/dashboard/src/widgets/section-add-products.test.ts": {
    reason: "checks translated labels and accented names in search or sorting",
    findings: 2,
  },
  "apps/dashboard/src/widgets/section-details-form.test.ts": {
    reason: DASHBOARD_WORDING,
    findings: 5,
  },
  "apps/dashboard/src/widgets/staff-list.test.ts": { reason: DASHBOARD_WORDING, findings: 1 },
  "apps/dashboard/src/widgets/theme-names.test.ts": {
    reason: "checks normalization of combining accents before truncation",
    findings: 2,
  },
  "apps/dashboard/src/widgets/theme-text.test.ts": { reason: DASHBOARD_WORDING, findings: 1 },
  "apps/dashboard/src/widgets/unit-form.test.ts": { reason: DASHBOARD_WORDING, findings: 1 },
  "apps/dashboard/src/widgets/variant-form.test.ts": { reason: DASHBOARD_WORDING, findings: 3 },
};
