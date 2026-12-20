import { matchLocale, SUPPORTED_LOCALE_CODES, FALLBACK_LOCALE } from "@waitron/shared";
import { html, render } from "lit";
import {
  applyTokens,
  startWithPopover,
  registerIcons,
  startThemeChoice,
  startVenueTheme,
} from "@waitron/ui";
import {
  BUILD_CHANGED_EVENT,
  createInstrumentedFetch,
  installErrorCapture,
  watchBuild,
} from "@waitron/diagnostics";
import { createRequest, LiveConnection } from "@waitron/dashboard-kit";
import { DASHBOARD_MODULES } from "@waitron/dashboard-modules";
import { mountPublicModulePage } from "./public-module-page.js";
import { createFreshSignInGate } from "./api/fresh-sign-in.js";
import type { FreshSignInDialog } from "./widgets/fresh-sign-in-dialog.js";
import { DashboardApi } from "./api/client.js";
import { diag, setReportBuild } from "./diagnostics.js";
import { createSessionEpoch, createSessionSignals } from "./session-signals.js";
import { DASHBOARD_ICONS } from "./icons.js";
import "./dashboard-app.js";
import "./screens/attendance-corrections-screen.js";
import "./screens/hours-approval-screen.js";

applyTokens(document.documentElement);
startThemeChoice(document.documentElement);
registerIcons(DASHBOARD_ICONS);
const app = document.querySelector<HTMLElement>("#app")!;
const matched = matchLocale(
  navigator.languages.map((range, index) => ({ range, index, weight: 1 })),
  SUPPORTED_LOCALE_CODES,
  FALLBACK_LOCALE,
);
const publicLocale = matched === "en-GB" ? "en" : matched === "es-ES" ? "es" : matched;
startWithPopover(
  () => {
    if (
      !mountPublicModulePage(app, location.pathname, DASHBOARD_MODULES, { locale: publicLocale })
    ) {
      startSessionDashboard();
    }
  },
  (error) =>
    diag.record("error", "ui.popover_load_failed", {
      errorType: error instanceof Error ? error.name : "Unknown",
    }),
);

function startSessionDashboard(): void {
  const instrumentedFetch = createInstrumentedFetch(
    watchBuild(fetch, {
      origin: location.origin,
      onFirstBuild: setReportBuild,
      onChange: () => window.dispatchEvent(new Event(BUILD_CHANGED_EVENT)),
    }),
    diag,
  );
  startVenueTheme(document.documentElement, { fetchImpl: instrumentedFetch });

  installErrorCapture(window, diag);

  const underlyingEpoch = createSessionEpoch();
  const epoch = {
    current: underlyingEpoch.current,
    advance: () => {
      freshSignIn.cancel();
      return underlyingEpoch.advance();
    },
  };
  const sessionGeneration = epoch.current;
  const signals = createSessionSignals({ sessionGeneration });
  const freshSignIn = createFreshSignInGate({
    sessionGeneration,
    prompt: async (signal, context) => {
      const shell = app.querySelector("dashboard-app")!;
      await shell.updateComplete;
      return shell
        .shadowRoot!.querySelector<FreshSignInDialog>("dashboard-fresh-sign-in-dialog")!
        .show(signal, context);
    },
  });
  const api = new DashboardApi(
    "",
    instrumentedFetch,
    signals.reportError,
    signals.reportActivity,
    false,
    { sessionGeneration, freshSignIn },
  );
  const liveUpdates = new LiveConnection(api.liveData, {
    sessionGeneration,
    onSessionInvalid: (code, generation) => signals.reportError(code, generation),
  });
  render(
    html`<dashboard-app
      .api=${api}
      .sessionEpoch=${epoch}
      .liveUpdates=${liveUpdates}
      .request=${freshSignIn.wrap(
        createRequest({
          fetchImpl: instrumentedFetch,
          onError: signals.reportError,
          onSuccess: signals.reportActivity,
          sessionGeneration,
        }),
      )}
    ></dashboard-app>`,
    app,
  );
}
