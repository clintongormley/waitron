import {
  WtDeleteDialog,
  type DeleteDialogCopy,
} from "@waitron/ui-core/components/wt-delete-dialog";
import { WtLozenge } from "@waitron/ui-core/components/wt-lozenge";
import { WtBanner } from "@waitron/ui-core/components/wt-banner";
import { WtIconButton } from "@waitron/ui-core/components/wt-icon-button";
import { trackIconTooltip } from "@waitron/ui-core/icon-button";
import { dangerPanelStyles } from "@waitron/ui-core/danger-panel";
import * as core from "@waitron/ui-core";
import { WtInput } from "@waitron/ui-core/components/wt-input";
import { applyTokens } from "@waitron/ui-core/tokens";
import { submitOnEnter } from "@waitron/ui-core/submit-on-enter";
import { WAITRON_DEFAULTS } from "@waitron/ui-core/theme/waitron";
import { createLeaveCoordinator, type DraftScope } from "@waitron/ui-core/unsaved-changes";

import { StatusDot } from "@waitron/ui-core/components/dashboard-status-dot";
import { WtDisclosure } from "@waitron/ui-core/components/wt-disclosure";

if (
  StatusDot !== core.StatusDot ||
  customElements.get("dashboard-status-dot") !== StatusDot ||
  WtDisclosure !== core.WtDisclosure ||
  customElements.get("wt-disclosure") !== WtDisclosure
) {
  throw new Error("Status dot or disclosure entry points disagree");
}
const disclosure = document.createElement("wt-disclosure");
disclosure.heading = "Backups";
document.body.append(disclosure);
await disclosure.updateComplete;
const chevron = disclosure.shadowRoot!.querySelector("wt-icon")!;
await chevron.updateComplete;
if (chevron.shadowRoot!.querySelector("path")?.getAttribute("d") !== core.CHEVRON_DOWN_PATH) {
  throw new Error("Missing disclosure arrow");
}
disclosure.remove();

if (
  WtDeleteDialog !== core.WtDeleteDialog ||
  customElements.get("wt-delete-dialog") !== WtDeleteDialog
) {
  throw new Error("Confirm window entry points disagree");
}
const words: DeleteDialogCopy = {
  heading: "Delete 2 backups?",
  refusals: "Why they can't be deleted",
  ends: "What will end",
  removes: "What will be removed",
  irreversible: "This can't be undone.",
  cancel: "Cancel",
  confirm: "Delete",
  retry: "Try again",
  loading: "Checking",
  item: (item) => item.targets.map((target) => target.name).join(", "),
  refusal: (refusal) => refusal.code,
};
const impact: core.DeleteImpact = {
  target: { id: "backups", name: "2 backups" },
  refusals: [],
  ends: [],
  removes: [{ key: "backup", count: 1, targets: [{ id: "a", name: "Monday" }] }],
};
const confirmWindow = document.createElement("wt-delete-dialog");
confirmWindow.copy = words;
confirmWindow.impact = impact;
let confirmed = "";
confirmWindow.addEventListener("wt-delete-confirm", (event) => {
  confirmed = (event as CustomEvent<{ id: string }>).detail.id;
});
document.body.append(confirmWindow);
confirmWindow.open = true;
await confirmWindow.updateComplete;
const modal = confirmWindow.shadowRoot!.querySelector("wt-modal")!;
await modal.updateComplete;
if (!modal.shadowRoot!.querySelector("dialog")!.matches(":modal")) {
  throw new Error("The confirm window did not open");
}
confirmWindow.shadowRoot!.querySelector<core.WtButton>('[data-test="delete-confirm"]')!.click();
document.body.dataset.confirmed = confirmed;
confirmWindow.open = false;
await confirmWindow.updateComplete;
confirmWindow.remove();

if (createLeaveCoordinator !== core.createLeaveCoordinator) {
  throw new Error("Entry points have distinct leave coordinators");
}
const coordinator = createLeaveCoordinator(async () => "keep", window);
let name = "initial";
const id = {};
const scope: DraftScope<string> = coordinator.register({
  id,
  current: () => name,
  snapshot: (value) => value,
  equal: (a, b) => a === b,
  restore: (value) => {
    name = value;
  },
});
name = "edited";
scope.changed();
let leaves = 0;
const kept = await coordinator.request({
  scopes: [id],
  reason: "navigation",
  proceed: () => {
    leaves++;
  },
});
if (kept !== "kept" || leaves !== 0 || name !== "edited") {
  throw new Error("The packed coordinator lost an unsaved draft");
}
scope.commit(name);
const saved = await coordinator.request({
  scopes: [id],
  reason: "navigation",
  proceed: () => {
    leaves++;
  },
});
document.body.dataset.leaveOutcomes = `${kept}/${saved}/${leaves}`;
coordinator.dispose();

if (WtInput !== core.WtInput || customElements.get("wt-input") !== WtInput) {
  throw new Error("Entry points have distinct component implementations");
}
const app = document.querySelector<HTMLElement>("#app")!;
applyTokens(app);
app.style.cssText =
  "background:var(--wt-color-bg);color:var(--wt-color-text);font-family:var(--wt-font-family);padding:var(--wt-space-4);min-height:100vh;box-sizing:border-box";
document.body.style.margin = "0";
core.registerIcons({ account: "M2 2h12v12H2z" });
app.innerHTML = `<wt-card>
<h1 slot="header">Sign in</h1>
<form novalidate>
<wt-form-error-summary heading="There is a problem with this form"></wt-form-error-summary>
<wt-input id="email" label="Email" name="email" autocomplete="email" type="email" required></wt-input>
<wt-input id="password" label="Password" name="password" autocomplete="current-password" type="password" required>
<wt-button id="reveal" slot="end" aria-label="Show password"><wt-icon name="account"></wt-icon></wt-button>
</wt-input>
<wt-form-actions><wt-button id="submit" variant="primary">Sign in</wt-button></wt-form-actions>
</form><p>Submissions: <span id="submissions">0</span></p><wt-spinner label="Loading example" hidden></wt-spinner>
</wt-card>`;
const email = app.querySelector<WtInput>("#email")!;
const password = app.querySelector<WtInput>("#password")!;
const reveal = app.querySelector<core.WtButton>("#reveal")!;
const button = app.querySelector<core.WtButton>("#submit")!;
const summary = app.querySelector("wt-form-error-summary")!;
let count = 0;
reveal.addEventListener("click", () => {
  password.type = password.type === "password" ? "text" : "password";
  reveal.ariaLabel = password.type === "password" ? "Show password" : "Hide password";
});
app.querySelector("form")!.addEventListener("keydown", (event) => submitOnEnter(event, button));
button.addEventListener("click", () => {
  email.error = email.shadowRoot!.querySelector("input")!.validity.valid
    ? ""
    : "Enter a valid email address.";
  password.error = password.value ? "" : "Enter your password.";
  summary.errors = [email.error, password.error].filter(Boolean);
  if (summary.errors.length) (email.error ? email : password).focus();
  else app.querySelector("#submissions")!.textContent = String(++count);
});
await Promise.all(
  [...app.querySelectorAll("*")].map((el) =>
    "updateComplete" in el ? el.updateComplete : undefined,
  ),
);
const sheets = document.adoptedStyleSheets.length;
core.applyTokens(app);
if (sheets !== document.adoptedStyleSheets.length) throw new Error("Duplicate document sheet");
const nestedHost = document.createElement("div");
app.append(nestedHost);
const shadow = nestedHost.attachShadow({ mode: "open" });
const nested = document.createElement("div");
nested.id = "nested-theme";
nested.style.color = "var(--wt-color-text)";
shadow.append(nested);
applyTokens(nested);
applyTokens(nested);
if (shadow.adoptedStyleSheets.length !== 1) throw new Error("Duplicate shadow sheet");
document.body.dataset.themePrimary = WAITRON_DEFAULTS.light["--wt-color-primary"];
if (
  WtBanner !== core.WtBanner ||
  WtIconButton !== core.WtIconButton ||
  WtLozenge !== core.WtLozenge ||
  trackIconTooltip !== core.trackIconTooltip ||
  dangerPanelStyles !== core.dangerPanelStyles
) {
  throw new Error("Shared component entry points disagree");
}
const back = document.createElement("wt-icon");
back.name = "chevron-left";
document.body.append(back);
await back.updateComplete;
document.body.dataset.back = back.shadowRoot!.querySelector("path")?.getAttribute("d") ?? "";
document.body.dataset.recent = core.formatRecentMinute("2026-12-23T23:30:00Z", "es", {
  now: new Date("2026-12-24T23:30:00Z"),
  timeZone: "Europe/Madrid",
});
back.remove();
document.body.dataset.ready = "true";
