import { html, render } from "lit";
import { applyTokens, startWithPopover, startThemeChoice } from "@waitron/ui";
import { createInstrumentedFetch, installErrorCapture, watchBuild } from "@waitron/diagnostics";
import { diag, setReportBuild } from "./diagnostics.js";
import { makeBrowserUuid } from "@waitron/shared";
import { SetupApi } from "./api/client.js";
import "./setup-app.js";
import "./screens/handover-screen.js";
import { matchBrowserLocale } from "./i18n/match-browser-locale.js";
import { setLocale } from "./i18n/t.js";
import { type RestoreClockPage } from "./screens/restore-clock-waiting.js";
import "./screens/restore-clock-waiting.js";

applyTokens(document.documentElement);
startThemeChoice(document.documentElement);

const app = document.querySelector<HTMLElement>("#app")!;
const transport = createInstrumentedFetch(
  watchBuild(fetch, { origin: location.origin, onFirstBuild: setReportBuild, onChange() {} }),
  diag,
  { makeId: makeBrowserUuid },
);
installErrorCapture(window, diag);
startWithPopover(
  () => {
    if (document.querySelector("setup-recovery-reset")) {
      void import("./screens/recovery-reset.js");
      return;
    }
    const waiting = document.querySelector<HTMLElement>("#restore-clock-waiting");
    if (waiting?.dataset.restoreClock !== undefined) {
      setLocale(document.documentElement.lang);
      const languages = document.querySelector(".box-languages");
      const page = JSON.parse(waiting.dataset.restoreClock) as RestoreClockPage;
      const receivedAt = Number(waiting.dataset.receivedAt);
      // The box's reading predates the bundle, so carry it forward over the wait for the script.
      if (Number.isFinite(receivedAt)) page.boxAt += Math.max(0, performance.now() - receivedAt);
      render(
        html`<setup-restore-clock-waiting .page=${page} .api=${new SetupApi("", transport)}
          >${languages}</setup-restore-clock-waiting
        >`,
        waiting,
      );
      return;
    }
    const emergency = location.pathname === "/handover/emergency";
    const operation = /^\/handover\/([^/]+)$/.exec(location.pathname);
    if (emergency || operation) {
      setLocale(matchBrowserLocale(navigator.languages));
      render(
        html`<setup-handover-screen
          .api=${new SetupApi("", transport)}
          .emergency=${emergency}
          operationId=${emergency ? "" : decodeURIComponent(operation![1]!)}
        ></setup-handover-screen>`,
        app,
      );
    } else {
      render(html`<setup-app .api=${new SetupApi("", transport)}></setup-app>`, app);
    }
  },
  (error) =>
    diag.record("error", "ui.popover_load_failed", {
      errorType: error instanceof Error ? error.name : "Unknown",
    }),
);
