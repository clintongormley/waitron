import { html, nothing } from "lit";
import { MAIN_SILENT_MS, type ServerRouter } from "../api/server-router.js";
import { clockTime, fill, t } from "../i18n/t.js";
import { serverConnectionNotice } from "./server-connection-notice.js";
import "./main-server-strip.js";
import { PAGE_NOTICE } from "./page-notices.js";

interface MainServerStrip {
  spareAnswering: boolean;
}

export function mainServerStripFor(
  router: ServerRouter | undefined,
  showCloud: boolean,
): MainServerStrip | undefined {
  const since = router?.mainSilentSince ?? null;
  const spare = router?.spare;
  if (since === null || (spare === undefined && !showCloud) || Date.now() - since < MAIN_SILENT_MS)
    return undefined;
  return { spareAnswering: spare?.answering ?? false };
}

interface ServerNoticeControls {
  fullScreen: boolean;
  switchBusy: boolean;
  refused: boolean;
  showCloud: boolean;
  cloudBusy: boolean;
  cloudRefused: boolean;
  switchToSpare: () => void;
  startInCloud: () => void;
  /** Reads again what failed while no box answered. */
  retryLists: () => Promise<void>;
  /** The Floor's own notice already says the box cannot be reached, with its own retry. */
  floorSaysUnreachable: boolean;
  floorReadAt?: number;
}

async function tryNow(router: ServerRouter | undefined, retryLists?: () => Promise<void>) {
  await router?.checkNow();
  if (router?.noBoxAnswering === false) await retryLists?.();
}

export function renderShellServerNotice(
  router: ServerRouter | undefined,
  strip: MainServerStrip | undefined,
  controls: ServerNoticeControls,
) {
  if (strip !== undefined)
    return html`<till-main-server-strip
      class=${controls.fullScreen ? nothing : PAGE_NOTICE}
      .panel=${controls.fullScreen}
      .modal=${controls.fullScreen}
      .switchBusy=${controls.switchBusy}
      .noBoxAnswering=${router?.noBoxAnswering ?? false}
      .spareAnswering=${strip.spareAnswering}
      .showSwitch=${controls.fullScreen}
      .refused=${controls.refused}
      .showCloud=${controls.showCloud}
      .cloudBusy=${controls.cloudBusy}
      .cloudRefused=${controls.cloudRefused}
      .showTryNow=${controls.fullScreen || !controls.floorSaysUnreachable}
      .silentSince=${router?.mainSilentSince ?? null}
      .lastAnsweredAt=${router?.mainLastAnsweredAt ?? null}
      @switch-to-spare=${controls.switchToSpare}
      @start-in-cloud=${controls.startInCloud}
      @try-now=${() => void tryNow(router, controls.retryLists)}
    ></till-main-server-strip>`;
  if (
    !router?.waiting ||
    (controls.floorSaysUnreachable && (router.noBoxAnswering || controls.floorReadAt === undefined))
  )
    return nothing;
  return connectionNotice(router, controls.retryLists, controls.floorReadAt);
}

export function payConnectionNotice(router: ServerRouter | undefined, unconfirmed: boolean) {
  return unconfirmed && router?.waiting
    ? serverConnectionNotice(router.noBoxAnswering, router.waitingFor)
    : connectionNotice(router);
}

function connectionNotice(
  router: ServerRouter | undefined,
  retryLists?: () => Promise<void>,
  floorReadAt?: number,
) {
  if (!router?.waiting) return nothing;
  return serverConnectionNotice(router.noBoxAnswering, router.waitingFor, {
    label: "server.try_again",
    run: () => void tryNow(router, retryLists),
    detail:
      floorReadAt === undefined
        ? undefined
        : fill(t("floor.last_read"), { time: clockTime(floorReadAt) }),
  });
}
