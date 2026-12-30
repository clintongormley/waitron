import { afterEach, expect, test } from "vitest";
import * as core from "@waitron/ui-core";
import * as legacy from "./index.js";
import * as details from "./detail-list.js";
import { cleanup, mount } from "./test-helpers.js";
import * as banner from "./components/wt-banner.js";
import * as lozenge from "./components/wt-lozenge.js";
import * as icon_button from "./components/wt-icon-button.js";
import * as button from "./components/wt-button.js";
import * as input from "./components/wt-input.js";
import * as textarea from "./components/wt-textarea.js";
import * as card from "./components/wt-card.js";
import * as disclosure from "./components/wt-disclosure.js";
import * as icon from "./components/wt-icon.js";
import * as spinner from "./components/wt-spinner.js";
import * as form_actions from "./components/wt-form-actions.js";
import * as form_error_summary from "./components/wt-form-error-summary.js";
import * as delete_dialog from "./components/wt-delete-dialog.js";
import * as modal from "./components/wt-modal.js";
import * as dialog from "./components/wt-dialog.js";
import * as placeholder from "./components/wt-placeholder.js";
import * as selecting_header from "./components/wt-selecting-header.js";
import * as row_actions from "./components/wt-row-actions.js";

afterEach(cleanup);

test("the detail list has one implementation across entry points", () => {
  expect(core.detailRow).toBe(legacy.detailRow);
  expect(core.detailRow).toBe(details.detailRow);
  expect(core.detailListStyles).toBe(legacy.detailListStyles);
  expect(core.detailListStyles).toBe(details.detailListStyles);
});

test("wt-button has one implementation across entry points", () => {
  expect(core.WtButton).toBe(legacy.WtButton);
  expect(core.WtButton).toBe(button.WtButton);
  expect(customElements.get("wt-button")).toBe(core.WtButton);
});
test("wt-input has one implementation across entry points", () => {
  expect(core.WtInput).toBe(legacy.WtInput);
  expect(core.WtInput).toBe(input.WtInput);
  expect(customElements.get("wt-input")).toBe(core.WtInput);
});
test("wt-textarea has one implementation across entry points", () => {
  expect(core.WtTextarea).toBe(legacy.WtTextarea);
  expect(core.WtTextarea).toBe(textarea.WtTextarea);
  expect(customElements.get("wt-textarea")).toBe(core.WtTextarea);
});
test("wt-card has one implementation across entry points", () => {
  expect(core.WtCard).toBe(legacy.WtCard);
  expect(core.WtCard).toBe(card.WtCard);
  expect(customElements.get("wt-card")).toBe(core.WtCard);
});
test("wt-disclosure has one implementation across entry points", () => {
  expect(core.WtDisclosure).toBe(legacy.WtDisclosure);
  expect(core.WtDisclosure).toBe(disclosure.WtDisclosure);
  expect(customElements.get("wt-disclosure")).toBe(core.WtDisclosure);
});
test("wt-icon has one implementation across entry points", () => {
  expect(core.WtIcon).toBe(legacy.WtIcon);
  expect(core.WtIcon).toBe(icon.WtIcon);
  expect(customElements.get("wt-icon")).toBe(core.WtIcon);
});
test("wt-spinner has one implementation across entry points", () => {
  expect(core.WtSpinner).toBe(legacy.WtSpinner);
  expect(core.WtSpinner).toBe(spinner.WtSpinner);
  expect(customElements.get("wt-spinner")).toBe(core.WtSpinner);
});
test("wt-form-actions has one implementation across entry points", () => {
  expect(core.WtFormActions).toBe(legacy.WtFormActions);
  expect(core.WtFormActions).toBe(form_actions.WtFormActions);
  expect(customElements.get("wt-form-actions")).toBe(core.WtFormActions);
});
test("wt-form-error-summary has one implementation across entry points", () => {
  expect(core.WtFormErrorSummary).toBe(legacy.WtFormErrorSummary);
  expect(core.WtFormErrorSummary).toBe(form_error_summary.WtFormErrorSummary);
  expect(customElements.get("wt-form-error-summary")).toBe(core.WtFormErrorSummary);
});

test("icons registered through core render through the facade", async () => {
  const path = "M1 1L8 8";
  core.registerIcons({ "compatibility-probe": path });
  const icon = await mount('<wt-icon name="compatibility-probe"></wt-icon>');
  expect(icon.shadowRoot!.querySelector("path")!.getAttribute("d")).toBe(path);
});

test("both entry points share identifier state and token installation", async () => {
  expect(core.uniqueId).toBe(legacy.uniqueId);
  const ids = [core.uniqueId("compat"), legacy.uniqueId("compat"), core.uniqueId("compat")];
  expect(new Set(ids).size).toBe(3);
  expect(core.applyTokens).toBe(legacy.applyTokens);
  const el = await mount("<div></div>");
  const count = document.adoptedStyleSheets.length;
  core.applyTokens(el);
  legacy.applyTokens(el);
  expect(document.adoptedStyleSheets).toHaveLength(count);
});

test("wt-banner has one implementation across entry points", () => {
  expect(core.WtBanner).toBe(legacy.WtBanner);
  expect(core.WtBanner).toBe(banner.WtBanner);
  expect(customElements.get("wt-banner")).toBe(core.WtBanner);
});

test("wt-lozenge has one implementation across entry points", () => {
  expect(core.WtLozenge).toBe(legacy.WtLozenge);
  expect(core.WtLozenge).toBe(lozenge.WtLozenge);
  expect(customElements.get("wt-lozenge")).toBe(core.WtLozenge);
});

test("wt-icon-button has one implementation across entry points", () => {
  expect(core.WtIconButton).toBe(legacy.WtIconButton);
  expect(core.WtIconButton).toBe(icon_button.WtIconButton);
  expect(customElements.get("wt-icon-button")).toBe(core.WtIconButton);
});

test.each([
  ["wt-delete-dialog", core.WtDeleteDialog, legacy.WtDeleteDialog, delete_dialog.WtDeleteDialog],
  ["wt-modal", core.WtModal, legacy.WtModal, modal.WtModal],
  ["wt-dialog", core.WtDialog, legacy.WtDialog, dialog.WtDialog],
  ["wt-placeholder", core.WtPlaceholder, legacy.WtPlaceholder, placeholder.WtPlaceholder],
  [
    "wt-selecting-header",
    core.WtSelectingHeader,
    legacy.WtSelectingHeader,
    selecting_header.WtSelectingHeader,
  ],
])("%s has one implementation across entry points", (tag, shared, facade, deep) => {
  expect(shared).toBe(facade);
  expect(shared).toBe(deep);
  expect(customElements.get(tag)).toBe(shared);
});

test("a menu's choices have one set of styles across entry points", () => {
  expect(row_actions.actionChoiceStyles).toBe(core.actionChoiceStyles);
  expect(row_actions.actionDividerStyles).toBe(core.actionDividerStyles);
});
