import { html, type TemplateResult } from "lit";
import type {
  DashboardModuleContext,
  DashboardPermissionContinuation,
  GoLiveCertificate,
} from "@waitron/dashboard-kit";
import { DASHBOARD_MODULES } from "@waitron/dashboard-modules";
import type { DemoBarLink } from "@waitron/ui/src/components/wt-demo-bar.js";
import { capturePhoneLink, openOnPhone } from "@waitron/ui/src/open-on-phone.js";
import type { DashboardApi } from "./api/client.js";
import { t } from "./i18n/t.js";
import "./screens/go-live-screen.js";

const ADDRESS = "/go-live";

/** Go live's place in the Preparation bar: during a run everybody reads of it. */
export function goLiveLinks(running: boolean, mayGoLive: boolean): DemoBarLink[] {
  const label = t(running ? "go_live.running_title" : "go_live.title");
  if (mayGoLive) return [{ label, href: ADDRESS }];
  return running ? [{ label }] : [];
}

/** `capturePhoneLink`, where Go live opens on a phone too. */
export function captureBoxScreenLink(
  event: Event,
  options: Parameters<typeof capturePhoneLink>[1],
): void {
  const link = event
    .composedPath()
    .find((node) => node instanceof HTMLAnchorElement && node.pathname === ADDRESS);
  if (!(link instanceof HTMLAnchorElement) || (event as MouseEvent).button > 1)
    return capturePhoneLink(event, options);
  event.preventDefault();
  openOnPhone({ ...options, heading: t("go_live.from_phone") }, link, new URL(link.href));
}

const certificates = new WeakMap<DashboardModuleContext, GoLiveCertificate>();

/** The tax module's part of the page, one for as long as its context lasts. */
function certificateFor(
  contexts: ReadonlyMap<string, DashboardModuleContext>,
): GoLiveCertificate | undefined {
  for (const { module, goLiveCertificate } of DASHBOARD_MODULES) {
    const context = contexts.get(module);
    if (!context || !goLiveCertificate) continue;
    const made = certificates.get(context) ?? goLiveCertificate.create(context);
    certificates.set(context, made);
    return made;
  }
}

/** The page in its frame, which has neither the menu nor the Preparation bar. */
export function goLivePage(page: {
  banner: TemplateResult;
  safeMode: boolean;
  api: DashboardApi;
  moduleContexts: ReadonlyMap<string, DashboardModuleContext>;
  sessionKey: string;
  personId: string;
  venueName: string;
  permissionContinuation: DashboardPermissionContinuation;
  localeSelected: (event: CustomEvent<{ code: string }>) => void;
  cancelled: () => void;
  identityChanged: () => void;
  done: (event: CustomEvent<Promise<void> | undefined>) => void;
}): TemplateResult {
  return html`<div class="login-page" @wt-locale-selected=${page.localeSelected}>
    ${page.banner}
    <main class="body">
      <dashboard-go-live
        .api=${page.api}
        .certificate=${certificateFor(page.moduleContexts)}
        .sessionKey=${page.sessionKey}
        .safeMode=${page.safeMode}
        .personId=${page.personId}
        .venueName=${page.venueName}
        .permissionContinuation=${page.permissionContinuation}
        @go-live-cancelled=${page.cancelled}
        @venue-identity-changed=${page.identityChanged}
        @go-live-done=${page.done}
      ></dashboard-go-live>
    </main>
  </div>`;
}
