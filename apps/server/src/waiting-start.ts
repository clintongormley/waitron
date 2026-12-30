import type { KeyRing } from "@waitron/credentials";
import type { Hono, MiddlewareHandler } from "hono";
import type { Context } from "hono";
import type { Database, NodeDatabase } from "@waitron/db";

import type { SignedMembershipDocument } from "@waitron/membership";
import type { WaitronModule } from "@waitron/module";
import { codeOf } from "@waitron/server-kit";
import type { NewerBucketMain } from "./stream-host.js";
import type { StartedServer } from "./boot.js";
import { mountCarryOn, type CarryOnTurn } from "./carry-on.js";
import type { DeploymentEnvironment } from "./config.js";
import { mountDeclarationPages } from "./declaration-pages.js";
import { isSecure } from "./encrypted-connection.js";
import { createHandoverGate } from "./handover-gate.js";
import { stepDown, type StepDownRequest, type StepDownResult } from "./handover-stepdown.js";
import { healthApp, type HealthState } from "./health.js";
import { RESTRICTED_DOWNLOAD_WORDS } from "./i18n/restricted-page.js";
import { WAITING_PAGE_WORDS, type WaitingUiLocale } from "./i18n/waiting-page.js";
import type { Logger } from "./logger.js";
import { mountNodeApi } from "./node-api.js";
import { oldBoxDataRoute, type OldBoxDataDeps } from "./old-box-data-page.js";
import { createPasswordThrottle } from "./password-throttle.js";
import { downloadForm, renderRestrictedPage, type OldBoxDownloadState } from "./restricted-page.js";
import type { StartPeerCheckOutcome } from "./start-peer-check.js";
import { escapeHtml } from "./html-page.js";
import {
  failureFields,
  renderBucketWaitingPage,
  renderWaitingPage,
  WAITING_HEADER,
  waitingPageAnswer,
  waitingPageRoute,
  type WaitingPageSection,
} from "./waiting-page.js";

export const WAIT_RECHECK_MS = 15_000;

/** What the routes of the waiting start may ask of it. */
export interface WaitingHooks {
  /** Writes the restriction, then closes the waiting start and restarts the process. */
  stepDown: (request: StepDownRequest) => Promise<StepDownResult>;
}

export interface WaitingStartDeps {
  /** The start's health state; `/health` answers that the box takes no sales while it waits. */
  health: HealthState;
  now: () => Date;
  venueDir?: string;
  nodeId: string;
  environment: DeploymentEnvironment;
  readMembership: () => Promise<SignedMembershipDocument | null>;
  /** The venue's cross-origin layer for `/api/*`, as the full start has. */
  cors: MiddlewareHandler;
  /**
   * The check that a change carrying the dashboard's sign-in cookie came from the box's own page;
   * the full start's, so both apps answer it the same.
   */
  pageCheck: MiddlewareHandler;
  /** The boxes this one waits for, as the check that began the wait named them. */
  waitingOn: readonly string[];
  spareIds?: readonly string[];
  reply?: StartPeerCheckOutcome["reply"];
  /** Another box says that it replaced this one or does not know it: no wait for a spare. */
  pauseSales?: true;
  /** The page's name for each box (`readBoxAddresses`: its address, never its venue name). */
  addressesOf: (ids: readonly string[]) => Promise<readonly (string | null)[]>;
  /**
   * Signs in the person who carries on as the main box or downloads this box's data; without it the
   * page offers neither form.
   */
  carryOn?: {
    restoreApp?: () => Hono;
    successorUrl?: string;
    restoreOnlyUrl?: string;
    emergency?: import("@waitron/node-db").HandoverRestriction;
    db: Database;
    credentialKeyRing: KeyRing;
    /** What this box's data download asks for its invoice records. */
    modules: readonly WaitronModule[];
    readNewerMain?: () => Promise<NewerBucketMain | null>;
    shutdown?: () => Promise<void>;
    /** Whether a request reached the box over HTTPS from the page; tests replace it. */
    secure?: (c: Context) => boolean;
    /**
     * Offers the download's passkey sign-in; without it the download asks for email and password
     * only.
     */
    passkey?: OldBoxDataDeps["passkey"];
  };
  /** The peer routes, mounted on the waiting start's own app. */
  routes: ((app: Hono, hooks: WaitingHooks) => void)[];
  node: NodeDatabase;
  /**
   * Emails the managers while `silent` names boxes this one waits for; returns what drops the try
   * under way.
   */
  emailManagers?: (silent: () => readonly string[], ended: AbortSignal) => () => void;
  /** The start check, asked again every `intervalMs` until it answers other than `wait`. */
  recheck: ((signal: AbortSignal) => Promise<StartPeerCheckOutcome>) | undefined;
  intervalMs: number;
  bucketDeadline?: AbortSignal;
  /**
   * Called as a carry-on takes its turn, before it waits for the re-ask in flight (`turn`), and
   * as it claims the wait inside the transaction that records it (`claimed`). Tests only.
   */
  onCarryOn?: (stage: "turn" | "claimed") => void | Promise<void>;
  /**
   * Binds the waiting start's listeners; `close` closes them and nothing else. `steppingDown` turns
   * true when a stepdown closes the gate, before the admitted requests drain and `close` runs.
   */
  listen: (app: Hono, steppingDown: () => boolean) => { close(): Promise<void> };
  closeStore: () => Promise<void>;
  restart: () => void;
  log: Logger;
}

export type WaitEnd =
  | { kind: "checked"; outcome: StartPeerCheckOutcome }
  | { kind: "carried-on" }
  | { kind: "timed-out" }
  /** Closed by a shutdown or a stepdown: the store is closed and the start must not go on. */
  | { kind: "stopped" };

export interface WaitingStart {
  /** What the start answers while it waits; `close` stops the wait and closes the store. */
  server: StartedServer;
  /**
   * Settles once the listeners and timer are gone; a `checked` or `carried-on` start goes on.
   * Rejects when the listeners fail to close as the wait ends other than `stopped`, unless a
   * stepdown went ahead.
   */
  ended: Promise<WaitEnd>;
  /** Takes the carry-on turn, as the carry-on route does. */
  beginCarryOn: () => Promise<CarryOnTurn>;
}

export function startWaiting(deps: WaitingStartDeps): WaitingStart {
  const { log } = deps;
  const app = healthApp(deps.health, deps.now, {
    ...(deps.venueDir === undefined ? {} : { venueDir: deps.venueDir }),
  });
  const gate = createHandoverGate({ cors: deps.cors });
  app.use("*", gate.middleware);
  app.use("*", deps.pageCheck);
  mountDeclarationPages(app, {}, log);
  app.use("/api/*", deps.cors);
  mountNodeApi(
    app,
    {
      nodeId: deps.nodeId,
      acceptingSales: false,
      waitingFor: (standing) => {
        if (deps.bucketDeadline !== undefined) return "bucket";
        const waits = standing === "serving-primary" && waitingOn.length > 0 && !pauseSales;
        return waits ? "spare" : undefined;
      },
      environment: deps.environment,
      readMembership: deps.readMembership,
    },
    log,
  );
  let waitingOn = deps.waitingOn;
  let { reply, pauseSales } = deps;
  let section: WaitingPageSection | undefined;
  if (deps.carryOn !== undefined) {
    const { carryOn } = deps;
    const throttle = createPasswordThrottle();
    const livePage = (
      c: Context,
      locale: WaitingUiLocale,
      destination: string,
      lastSale: string,
      download?: OldBoxDownloadState,
      refused = false,
    ) => {
      if (!reply) return undefined;
      const secure = (carryOn.secure ?? isSecure)(c);
      c.header(WAITING_HEADER, reply.main ?? "answered");
      const form = downloadForm(
        RESTRICTED_DOWNLOAD_WORDS[locale].waiting,
        locale,
        secure,
        download,
        destination,
        carryOn.passkey !== undefined,
        "secondary",
      );
      return renderWaitingPage("", locale, form, destination, {
        ...reply,
        lastSale,
        secure,
        refused,
      });
    };
    const waitingForSpare = (other: string, locale: WaitingUiLocale) =>
      waitingOn.length === 1 &&
      deps.spareIds?.includes(waitingOn[0]!) === true &&
      other !== WAITING_PAGE_WORDS[locale].otherBox;
    const carryOnSection =
      carryOn.successorUrl !== undefined
        ? undefined
        : mountCarryOn(app, {
            ...carryOn,
            node: deps.node,
            nodeId: deps.nodeId,
            livePage,
            waitingForSpare,
            peerNodeIds: () => waitingOn,
            addressesOf: deps.addressesOf,
            chartTerm: async () => (await deps.readMembership())?.body.term ?? 0,
            beginCarryOn: () => beginCarryOn(),
            throttle,
            log,
          });
    const below = async (
      c: Context,
      other: string,
      locale: WaitingUiLocale,
      destination: string,
      download?: OldBoxDownloadState,
    ): Promise<string | { page: string }> => {
      const secure = (carryOn.secure ?? isSecure)(c);
      if (carryOnSection === undefined)
        return {
          page: renderRestrictedPage(
            { planned: false, returnState: null, successorUrl: carryOn.successorUrl, download },
            locale,
            secure,
          ),
        };
      let drawn: { section: string; sale: string; blocked?: boolean } | { page: string };
      let downloadAction: "primary" | "secondary" = "secondary";
      try {
        drawn = await carryOnSection(c, other, locale, destination, download);
      } catch (error) {
        if (carryOn.shutdown !== undefined) throw error;
        log("warn", "waiting_page.section_failed", failureFields(error));
        downloadAction = "primary";
        drawn = {
          sale: "",
          section: `<p>${escapeHtml(WAITING_PAGE_WORDS[locale].carryOn.unavailable)}</p>\n`,
        };
      }
      if ("page" in drawn) return drawn;
      const intro = RESTRICTED_DOWNLOAD_WORDS[locale].waiting;
      const sectionHtml =
        drawn.section +
        downloadForm(
          intro,
          locale,
          secure,
          download,
          destination,
          carryOn.passkey !== undefined,
          downloadAction,
        );
      return {
        page: renderWaitingPage(
          other,
          locale,
          sectionHtml,
          destination,
          waitingForSpare(other, locale) ? "spare" : undefined,
          drawn.sale,
          drawn.blocked,
        ),
      };
    };
    if (carryOn.shutdown === undefined || carryOnSection !== undefined) section = below;
    if (carryOn.shutdown === undefined)
      oldBoxDataRoute({
        venue: carryOn.db,
        log,
        modules: carryOn.modules,
        totpKeyRing: carryOn.credentialKeyRing,
        secure: carryOn.secure,
        passkey: carryOn.passkey,
        throttle,
        // A waiting box holds no handover restriction: it did not hand over in a planned handover.
        planned: async () => false,
        answer: (c, status, download) =>
          waitingPageAnswer(
            c,
            () => deps.addressesOf(waitingOn),
            log,
            (c, other, locale, destination) => below(c, other, locale, destination, download),
            status,
            download.returnTo ?? "/",
          ),
      })(app);
  }
  if (deps.bucketDeadline !== undefined)
    section = async (_c, _other, locale, destination) => ({
      page: renderBucketWaitingPage(locale, destination),
    });
  waitingPageRoute(() => deps.addressesOf(waitingOn), log, section)(app);

  let resolveEnd: (end: WaitEnd) => void = () => {};
  let failEnd: (error: unknown) => void = () => {};
  const ended = new Promise<WaitEnd>((resolve, reject) => {
    resolveEnd = resolve;
    failEnd = reject;
  });
  let leaving = false;
  let left: Promise<void> = Promise.resolve();
  // Set before the stepdown's first await, so an answer that lands while the restriction is being
  // written never continues the start the stepdown is about to restart.
  let steppingDown = false;
  let timer: NodeJS.Timeout | undefined;
  let inAsk = false;
  let stepdownsInFlight = 0;
  const stepdowns = new Set<Promise<StepDownResult>>();
  // The latest re-ask, settled once it has decided whether the wait ends (`endedWith` is then
  // set). The store stays open until it has settled, and a carry-on waits for it.
  let asking: Promise<void> = Promise.resolve();
  const abortAsk = new AbortController();
  let endedWith: WaitEnd | null = null;
  // While a carry-on holds its turn no new re-ask starts, so none can answer after the carry-on
  // has looked; turns are taken one at a time, so a second carry-on sees the first's outcome.
  let carrying = false;
  let carryOnTurn: Promise<void> = Promise.resolve();

  /** A second caller gets the leave already under way, so a stepdown's close waits for it. */
  const leave = (end: WaitEnd): Promise<void> => {
    if (!leaving) {
      leaving = true;
      left = finish(end);
    }
    return left;
  };

  const finish = async (end: WaitEnd): Promise<void> => {
    endedWith = end;
    clearTimeout(timer);
    timer = undefined;
    deps.bucketDeadline?.removeEventListener("abort", timeOut);
    abortAsk.abort();
    let closeFailure: { error: unknown } | null = null;
    try {
      await listeners.close();
    } catch (error) {
      closeFailure = { error };
    }
    // A stepdown under way can still be refused before it closes the gate, so `steppingDown` is
    // read only once each has gone ahead or been refused. None waits for this close: its close and
    // restart run after its answer.
    while (stepdowns.size > 0) await Promise.allSettled([...stepdowns]);
    if (closeFailure !== null) {
      if (end.kind !== "stopped" && !steppingDown) {
        // A listener still bound would hold the port the full start needs: the start fails.
        log("error", "waiting_start.close_failed", { errorCode: codeOf(closeFailure.error) });
        failEnd(closeFailure.error);
        return;
      }
      log("warn", "waiting_start.close_failed", { errorCode: codeOf(closeFailure.error) });
    }
    // A stepdown that went ahead is restarting the box, so the start that was about to go on stops
    // instead.
    const stopped = end.kind === "stopped" || steppingDown;
    if (stopped) {
      endedWith = { kind: "stopped" };
      await asking;
      await deps.closeStore();
    } else {
      if (end.kind === "timed-out") await asking;
      deps.health.takesNoSales = false;
    }
    resolveEnd(stopped ? { kind: "stopped" } : end);
  };

  const stepDownWhileWaiting = async (request: StepDownRequest): Promise<StepDownResult> => {
    steppingDown = true;
    dropEmail?.();
    stepdownsInFlight += 1;
    try {
      return await stepDown(
        {
          node: deps.node,
          nodeId: deps.nodeId,
          gate,
          // Nothing runs in the background while the box waits but the re-ask and the managers'
          // email, both stopped by `steppingDown`.
          duties: { aborts: [], closers: [] },
          close: () => leave({ kind: "stopped" }),
          restart: deps.restart,
          log,
        },
        request,
      );
    } catch (error) {
      // Refused before the gate closed: nothing was stopped and no restart is coming.
      if (stepdownsInFlight === 1 && !gate.isClosed()) {
        steppingDown = false;
        resume();
      }
      throw error;
    } finally {
      stepdownsInFlight -= 1;
    }
  };
  const hooks: WaitingHooks = {
    stepDown: (request) => {
      const stepping = stepDownWhileWaiting(request);
      stepdowns.add(stepping);
      const forget = (): void => void stepdowns.delete(stepping);
      stepping.then(forget, forget);
      return stepping;
    },
  };
  for (const mount of deps.routes) mount(app, hooks);

  const schedule = (): void => {
    if (deps.recheck === undefined) return;
    timer = setTimeout(() => {
      timer = undefined;
      asking = ask();
    }, deps.intervalMs);
  };

  /** Restarts the re-asks a stepdown stopped, unless a re-ask is still due or under way. */
  const resume = (): void => {
    if (timer === undefined && !inAsk && !carrying && !leaving) schedule();
  };

  let lastCheck: StartPeerCheckOutcome | null = null;
  const ask = async (): Promise<void> => {
    inAsk = true;
    let outcome: StartPeerCheckOutcome | null = null;
    try {
      outcome = (await deps.recheck?.(abortAsk.signal)) ?? null;
    } catch (error) {
      log("warn", "waiting_start.recheck_failed", { errorCode: codeOf(error) });
    }
    lastCheck = outcome;
    inAsk = false;
    if (leaving || steppingDown) return;
    if (outcome !== null && outcome.result !== "wait") {
      // Not awaited: closing the listeners waits for requests in flight, and a carry-on awaiting
      // this re-ask is one of them.
      void leave({ kind: "checked", outcome });
      return;
    }
    if (outcome) ({ reply, pauseSales } = outcome);
    if (outcome?.waitingOn !== undefined) waitingOn = outcome.waitingOn;
    if (!carrying) schedule();
  };

  const beginCarryOn = async (): Promise<CarryOnTurn> => {
    const previous = carryOnTurn;
    let release: () => void = () => {};
    carryOnTurn = new Promise((done) => (release = done));
    await previous;
    carrying = true;
    clearTimeout(timer);
    timer = undefined;
    // Not awaited: an await here would itself give a re-ask answered by the seam time to finish.
    void Promise.resolve(deps.onCarryOn?.("turn")).catch(() => {});
    await asking;
    if (!leaving && !steppingDown && deps.recheck !== undefined) {
      asking = ask();
      await asking;
    }
    const done = (): void => {
      carrying = false;
      if (!leaving && !steppingDown) schedule();
      release();
    };
    if (endedWith !== null || steppingDown) {
      const end = endedWith;
      done();
      if (end?.kind === "checked") return { kind: "answered", outcome: end.outcome };
      return end?.kind === "carried-on" ? { kind: "carried-on" } : { kind: "stopped" };
    }
    if (deps.recheck !== undefined && (lastCheck === null || lastCheck.peerAnswered)) {
      done();
      return { kind: lastCheck === null ? "failed" : "live" };
    }
    return {
      kind: "go",
      claim: async () => {
        if (leaving || steppingDown) return false;
        await deps.onCarryOn?.("claimed");
        return true;
      },
      finish: () => {
        const waiting = !leaving && !steppingDown;
        if (waiting) void leave({ kind: "carried-on" });
        done();
        return waiting;
      },
      abandon: done,
    };
  };

  deps.health.takesNoSales = true;
  const listeners = deps.listen(app, gate.isClosed);
  const dropEmail = deps.emailManagers?.(
    () => (reply?.main || pauseSales || steppingDown ? [] : waitingOn),
    abortAsk.signal,
  );
  const timeOut = () => void leave({ kind: "timed-out" });
  if (deps.bucketDeadline?.aborted) timeOut();
  else {
    deps.bucketDeadline?.addEventListener("abort", timeOut, { once: true });
    schedule();
  }
  log("info", "waiting_start.waiting", { waitingOn });

  return {
    server: {
      health: deps.health,
      close: async () => {
        await leave({ kind: "stopped" });
        // A failed end is the start's failure, already carried by `ended` to whoever awaits it.
        await ended.catch(() => {});
      },
    },
    ended,
    beginCarryOn,
  };
}
