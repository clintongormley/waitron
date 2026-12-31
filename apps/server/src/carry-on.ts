import { ENVIRONMENT_RECOVERY_WORDS } from "./i18n/recovery-actions.js";
import { mountLiveRestore } from "./recovery-setup.js";
import type { KeyRing } from "@waitron/credentials";
import "./errors.js";
import type { Context, Hono } from "hono";
import {
  AppError,
  BOX_CANNOT_START,
  FALLBACK_LOCALE,
  formatRecentMinute,
  hasCode,
  isAppError,
} from "@waitron/shared";
import {
  readSettings,
  readNodeMembership,
  persistNodeMembershipIfNewer,
  BUSINESS_DAY_SETTINGS,
  withNodeTransaction,
  withTransaction,
  type Database,
  type NodeDatabase,
} from "@waitron/db";
import {
  authorizeManager,
  checkManagerPassword,
  endManagementSession,
  foldedLoginEmail,
  loginManager,
  withInspectorAdmitted,
} from "@waitron/identity";
import { eq } from "drizzle-orm";
import { mintNextMembershipDocument } from "./membership-mint.js";
import {
  appendHandoverEventTx,
  nodeHandoverRestriction,
  readHandoverRestriction,
  type HandoverRestriction,
} from "@waitron/node-db";
import {
  LIVE_BOX_WORDS,
  SHUTDOWN_WAIT_WORDS,
  WAITING_PAGE_WORDS,
  type CarryOnWords,
  type WaitingUiLocale,
} from "./i18n/waiting-page.js";
import { lastSaleAt } from "./box-health.js";
import { knownZone } from "./venue-time-zone.js";
import { resolveLoginLocale } from "./login-locale.js";
import type { NewerBucketMain } from "./stream-host.js";
import type { Logger } from "./logger.js";
import { requireNodeOperationHttps } from "./node-operation-https.js";
import { createPasswordThrottle, type PasswordThrottle } from "./password-throttle.js";
import { isSecure } from "./encrypted-connection.js";
import { FORM_MESSAGE_STYLE } from "@waitron/ui-core/form-message-style";
import { escapeHtml } from "./html-page.js";
import { formLine, pageLanguage, renderLogoBoxPage } from "./guide-pages.js";
import { readSuccessor, successorText, type OldBoxDownloadState } from "./restricted-page.js";
import {
  emergencyStop,
  knownHandoverSuccessor,
  type StartPeerCheckOutcome,
} from "./start-peer-check.js";
import {
  failureFields,
  otherBoxPhrase,
  withBoxAddress,
  openBoxButton,
  renderShutdownWaitingPage,
  renderWaitingPage,
  pageReturnPath,
  type WaitingPageSection,
} from "./waiting-page.js";

// Leave room for the disconnected replacement to finish switching or remove this box.
const TAKEOVER_TERM_STEP = 100;

/**
 * What a carry-on finds once any re-ask in flight has settled. A peer's answer wins over the
 * person's statement (Ruling R16): a live replacement rules out taking over.
 */
export type CarryOnTurn =
  | { kind: "live" | "failed" }
  /** A re-ask answered other than `wait`: the start goes on with that answer. */
  | { kind: "answered"; outcome: StartPeerCheckOutcome }
  /** An earlier carry-on already ended the wait. */
  | { kind: "carried-on" }
  /** The box is stepping down or shutting down. */
  | { kind: "stopped" }
  | {
      kind: "go";
      /**
       * Inside the transaction that records the decision: whether the box still waits. A stepdown
       * or shutdown that began before it refuses the record; one that begins after it wins over
       * `finish`.
       */
      claim: () => Promise<boolean>;
      /**
       * Ends the wait as carried on unless a stepdown or shutdown began after `claim`; says whether
       * it did.
       * The decision is recorded either way.
       */
      finish: () => boolean;
      /** Gives the turn up without ending the wait. */
      abandon: () => void;
    };

export interface CarryOnDeps {
  db: Database;
  node: NodeDatabase;
  nodeId: string;
  /** Unlocks a stored authenticator secret, so a person who has one can sign in. */
  credentialKeyRing: KeyRing;
  restoreApp?: () => Hono;
  restoreOnlyUrl?: string;
  emergency?: HandoverRestriction;
  /** Whether a request reached the box over HTTPS from this page; tests replace it. */
  secure?: (c: Context) => boolean;
  livePage: (
    c: Context,
    locale: WaitingUiLocale,
    destination: string,
    lastSale: string,
    download?: OldBoxDownloadState,
    refused?: boolean,
  ) => string | undefined;
  waitingForSpare: (other: string, locale: WaitingUiLocale) => boolean;
  peerNodeIds: () => readonly string[];
  addressesOf: (ids: readonly string[]) => Promise<readonly (string | null)[]>;
  chartTerm: () => Promise<number>;
  /** Takes the one carry-on turn, after any re-ask in flight has settled. */
  beginCarryOn: () => Promise<CarryOnTurn>;
  readNewerMain?: () => Promise<NewerBucketMain | null>;
  shutdown?: () => Promise<void>;
  /** Shared with any other password form on the page, so one email gets one set of attempts. */
  throttle?: PasswordThrottle;
  log: Logger;
}

type Field = "email" | "password" | "totp" | "switchedOff" | "noOtherRecovery";

interface FormView {
  email: string;
  switchedOff: boolean;
  noOtherRecovery: boolean;
  /** Whether the form asks for the authenticator or a recovery code. */
  askCode: boolean;
  missing: Field[];
  /** The bottom message: the form's generic sentence, or a refusal that marks no field. */
  message?: string;
}

const BLANK: FormView = {
  email: "",
  switchedOff: false,
  noOtherRecovery: false,
  askCode: false,
  missing: [],
};

class NoLongerWaiting extends Error {}

/** `successor` is HTML, from `successorText`. */
function knownBody(
  successor: string,
  words: CarryOnWords,
  back: boolean,
  destination = "/",
): string {
  const link = back
    ? `<p><a href="${escapeHtml(destination)}">${escapeHtml(words.back)}</a></p>\n`
    : "";
  return `<p role="alert">${escapeHtml(words.knownHandover[0])}${successor}${escapeHtml(words.knownHandover[1])}</p>
${link}`;
}

/** A sign-in form's email field, holding `value`; `invalid` is its error attributes or "". */
export function emailInput(
  id: string,
  value: string,
  invalid: string,
  nativeRequired = true,
): string {
  return `<input type="email" id="${escapeHtml(id)}" name="email" autocomplete="username" ${nativeRequired ? "required" : 'aria-required="true"'} value="${escapeHtml(value)}"${invalid}>`;
}

/** A sign-in form's authenticator code field; `invalid` is its error attributes or "". */
export function codeInput(id: string, invalid: string, required = false): string {
  return `<input type="text" id="${escapeHtml(id)}" name="totp" inputmode="numeric" autocomplete="one-time-code"${required ? " required" : ""}${invalid}>`;
}

function formSection(
  view: FormView,
  other: string,
  locale: WaitingUiLocale,
  destination: string,
  spare: boolean,
  shutdown?: (typeof SHUTDOWN_WAIT_WORDS)[WaitingUiLocale],
  restore = false,
): string {
  const words = WAITING_PAGE_WORDS[locale].carryOn;
  const invalid = (field: Field) =>
    view.missing.includes(field)
      ? `${view.missing[0] === field ? " autofocus" : ""} aria-invalid="true"`
      : "";
  const checked = (on: boolean) => (on ? " checked" : "");
  const code = view.askCode
    ? `<p><label for="carry-on-totp">${escapeHtml(words.totp)} <span class="required">*</span></label></p>
<p>${codeInput("carry-on-totp", ' aria-required="true"' + invalid("totp"))}</p>
<p><label for="carry-on-recovery-code">${escapeHtml(words.recoveryCode)}</label></p>
<p><input type="text" id="carry-on-recovery-code" name="recoveryCode" autocomplete="off"${view.missing.includes("totp") ? ' aria-invalid="true"' : ""}></p>
`
    : "";
  const bottom =
    view.message === undefined ? "" : `${formLine(view.message, "carry-on-message")}\n`;
  const intro = restore
    ? `<h2>${escapeHtml(ENVIRONMENT_RECOVERY_WORDS[locale].recoverTitle)}</h2><p>${escapeHtml(BOX_CANNOT_START[locale].salesLost)}</p>`
    : shutdown
      ? ""
      : `<h2>${escapeHtml(words.heading)}</h2>`;
  const off = withBoxAddress(spare ? words.spareOff : words.switchedOff, other, locale);
  const choices = shutdown
    ? ""
    : `<p><label><input type="checkbox" id="carry-on-switched-off" name="switchedOff" value="yes" aria-required="true"${checked(view.switchedOff)}${invalid("switchedOff")}> ${off} <span class="required">*</span></label></p>
<p><label><input type="checkbox" id="carry-on-no-other-recovery" name="noOtherRecovery" value="yes" aria-required="true"${checked(view.noOtherRecovery)}${invalid("noOtherRecovery")}> ${escapeHtml(words.noOtherRecovery)} <span class="required">*</span></label></p>
`;
  const actions = shutdown
    ? `<button class="secondary" type="submit" name="decision" value="keep">${escapeHtml(shutdown.keep)}</button> <button type="submit" name="decision" value="carry">${escapeHtml(shutdown.carry)}</button>`
    : restore
      ? `<button type="submit" name="decision" value="restore">${escapeHtml(ENVIRONMENT_RECOVERY_WORDS[locale].recoverTitle)}</button>`
      : `<button type="submit">${escapeHtml(words.action)}</button>`;
  return `${intro}
<form method="post" action="/carry-on" id="carry-on" class="box-form">
<input type="hidden" name="returnTo" value="${escapeHtml(destination)}">
<p><label for="carry-on-email">${escapeHtml(words.email)} <span class="required">*</span></label></p>
<p>${emailInput("carry-on-email", view.email, invalid("email"), false)}</p>
<p><label for="carry-on-password">${escapeHtml(words.password)} <span class="required">*</span></label></p>
<p><input type="password" id="carry-on-password" name="password" autocomplete="current-password" aria-required="true"${view.askCode && !view.missing.length ? " autofocus" : invalid("password")}></p>
${code}${choices}${bottom}<p class="recovery-actions">${actions}</p>
</form>
<script>
(() => {
  const form = document.getElementById("carry-on");
  const required = [...form.querySelectorAll('[aria-required=true]:not([name=totp])')];
  const codes = [form.elements.totp, form.elements.recoveryCode].filter(Boolean);
  const filled = (field) => (field.type === "checkbox" ? field.checked : field.value.trim() !== "");
  let attempted = !!form.querySelector('[aria-invalid="true"]');
  const update = () => {
    if (!attempted) return;
    const needsCode = codes.length > 0 && !codes.some(filled);
    for (const field of required) field.ariaInvalid = filled(field) ? null : "true";
    for (const field of codes) field.ariaInvalid = needsCode ? "true" : null;
    const ready = required.every(filled) && !needsCode;
    for (const button of form.querySelectorAll("button")) button.disabled = !ready;
  };
  form.addEventListener("submit", event => {
    attempted = true;
    update();
    const first = form.querySelector('[aria-invalid=true]');
    if (!first) return;
    event.preventDefault();
    form.querySelector("#carry-on-message")?.remove();
    first.focus();
  });
  form.addEventListener("input", update);
  form.addEventListener("change", update);
  update();
  form.querySelector('[aria-invalid=true]')?.focus();
})();
</script>
`;
}

function postedSecurely(c: Context): boolean {
  try {
    requireNodeOperationHttps(c);
    return true;
  } catch {
    return false;
  }
}

const refresh = (destination: string) =>
  `<meta http-equiv="refresh" content="5; url=${escapeHtml(destination)}">\n`;

const flowPage = (locale: WaitingUiLocale, title: string, body: string, head = "") =>
  renderLogoBoxPage(locale, title, `<h1>${escapeHtml(title)}</h1>\n${body}`, "", head);

export function mountCarryOn(
  app: Hono,
  deps: CarryOnDeps,
): (
  ...args: [...Parameters<WaitingPageSection>, OldBoxDownloadState?]
) => Promise<{ page: string } | { section: string; sale: string; blocked?: boolean }> {
  const passwordThrottle = deps.throttle ?? createPasswordThrottle();
  const lastSale = async (locale: WaitingUiLocale) => {
    if (deps.shutdown) return "";
    try {
      const at = await lastSaleAt(deps.db, false, deps.nodeId);
      if (at === null) return "";
      const timeZone = knownZone((await readSettings(deps.db, BUSINESS_DAY_SETTINGS)).doc.timeZone);
      const when = formatRecentMinute(at, locale, { timeZone });
      return `<p>${escapeHtml(WAITING_PAGE_WORDS[locale].lastSale)} <strong>${escapeHtml(when)}</strong></p>\n`;
    } catch (error) {
      deps.log("warn", "waiting_page.last_sale_failed", failureFields(error));
      return "";
    }
  };
  const renderPage = (
    other: string,
    locale: WaitingUiLocale,
    section: string,
    destination: string,
    sale = "",
    blocked = false,
  ) =>
    deps.shutdown === undefined
      ? renderWaitingPage(
          other,
          locale,
          section,
          destination,
          deps.waitingForSpare(other, locale) ? "spare" : undefined,
          sale,
          blocked,
        )
      : renderShutdownWaitingPage(locale, section, destination);
  const successorName = async (id: string | null, locale: WaitingUiLocale) =>
    id === null
      ? `<strong>${escapeHtml(otherBoxPhrase([null], locale))}</strong>`
      : successorText(
          await readSuccessor({ venue: deps.db, node: deps.node, nodeId: deps.nodeId }, id),
          locale,
        );

  const openRestore =
    deps.restoreApp &&
    mountLiveRestore(app, deps.restoreApp, deps.secure ?? isSecure, deps.beginCarryOn);
  let refusedUrl = deps.restoreOnlyUrl;
  const backupNotice = (locale: WaitingUiLocale, url: string) => {
    const words = WAITING_PAGE_WORDS[locale].carryOn;
    const other =
      url === ""
        ? ""
        : `<h2>${escapeHtml(LIVE_BOX_WORDS[locale].there)}</h2>${openBoxButton(url, words.openMain)}`;
    return formLine(words.bucketMain) + other;
  };
  app.post("/carry-on", async (c) => {
    const locale = pageLanguage(
      WAITING_PAGE_WORDS,
      resolveLoginLocale(c.req.header("Accept-Language"), FALLBACK_LOCALE),
      "en-GB",
    );
    const words = WAITING_PAGE_WORDS[locale].carryOn;
    const shutdown = deps.shutdown === undefined ? undefined : SHUTDOWN_WAIT_WORDS[locale];
    c.header("Cache-Control", "no-store");
    c.header("Vary", "Accept-Language");
    const other = otherBoxPhrase(
      await deps.addressesOf(deps.peerNodeIds()).catch(() => []),
      locale,
    );
    let destination = "/";
    let restoring = false;
    const drawForm = (view: FormView) =>
      (restoring && refusedUrl !== undefined ? backupNotice(locale, refusedUrl) : "") +
      formSection(
        view,
        other,
        locale,
        destination,
        deps.waitingForSpare(other, locale),
        shutdown,
        restoring,
      );
    const page = async (
      section: string,
      status: 200 | 400 | 401 | 403 | 409 | 429 | 500,
      blocked = restoring,
    ) =>
      c.html(
        renderPage(other, locale, section, destination, await lastSale(locale), blocked),
        status,
      );
    const known = async (successor: string | null) =>
      c.html(
        flowPage(
          locale,
          words.knownTitle,
          knownBody(await successorName(successor, locale), words, true, destination),
        ),
        409,
      );
    const restarting = () =>
      c.html(
        flowPage(locale, words.restartingTitle, `<p>${escapeHtml(words.restarting)}</p>\n`),
        409,
      );
    const carriedOn = () => {
      c.header("Connection", "close");
      return c.html(
        flowPage(
          locale,
          words.carriedOnTitle,
          `<p>${escapeHtml(words.carriedOnBody)}</p>\n`,
          refresh(destination),
        ),
        200,
      );
    };

    const failed = (error: unknown, shown: FormView = BLANK) => {
      deps.log("warn", "waiting_start.carry_on_failed", failureFields(error));
      return page(drawForm({ ...shown, message: words.failed }), 500);
    };

    let form: Awaited<ReturnType<typeof c.req.parseBody>>;
    try {
      form = await c.req.parseBody();
    } catch (error) {
      return failed(error);
    }
    const text = (key: string) => (typeof form[key] === "string" ? form[key] : "");
    destination = pageReturnPath(text("returnTo"));
    restoring = text("decision") === "restore";
    if (restoring && !openRestore) return c.notFound();

    let knownBefore: string | null;
    try {
      knownBefore = deps.emergency ? null : await knownHandoverSuccessor(deps.node, deps.nodeId);
    } catch (error) {
      return failed(error);
    }
    if (knownBefore !== null) return known(knownBefore);
    if (!(deps.secure ?? postedSecurely)(c)) return page(`${formLine(words.insecure)}\n`, 403);

    if (deps.restoreOnlyUrl !== undefined && !restoring) {
      restoring = true;
      return page(drawForm(BLANK), 409);
    }
    const view: FormView = {
      ...BLANK,
      email: text("email").trim(),
      switchedOff: form.switchedOff === "yes",
      noOtherRecovery: form.noOtherRecovery === "yes",
      askCode: "totp" in form || "recoveryCode" in form,
      missing: [],
    };
    const password = text("password");
    const totp = text("totp").trim();
    const recoveryCode = text("recoveryCode").trim();
    if (view.email === "") view.missing.push("email");
    // A round trip clears both secrets, even when only one was missing.
    if (
      view.askCode &&
      (view.email === "" || password === "" || (totp === "" && recoveryCode === ""))
    )
      view.missing.push("password", "totp");
    else if (password === "") view.missing.push("password");
    if (!shutdown && !view.switchedOff) view.missing.push("switchedOff");
    if (!shutdown && !view.noOtherRecovery) view.missing.push("noOtherRecovery");
    if (view.missing.length > 0) return page(drawForm(view), 400);

    const refused = (message: string, status: 401 | 403 | 429, askCode = view.askCode) =>
      page(drawForm({ ...view, askCode, message }), status);

    let personId: string;
    try {
      const finishAttempt = passwordThrottle.begin(foldedLoginEmail(view.email));
      try {
        const checked = await checkManagerPassword(deps.db, { email: view.email }, password);
        personId = await withTransaction(deps.db, async (tx) => {
          const session = await loginManager(
            tx,
            {
              email: view.email,
              password,
              ...(totp === "" ? {} : { totp }),
              ...(recoveryCode === "" ? {} : { recoveryCode }),
              totpKeyRing: deps.credentialKeyRing,
              checked,
            },
            "confirmation",
          );
          const { authorizedBy } = await withInspectorAdmitted(() =>
            authorizeManager(tx, { managementSessionId: session.token, permission: "node.manage" }),
          );
          await endManagementSession(tx, session.token, "operation_finished");
          return authorizedBy;
        });
      } catch (error) {
        finishAttempt(isAppError(error) && error.code === "password.invalid" ? "invalid" : "error");
        throw error;
      }
      finishAttempt("success");
    } catch (error) {
      if (!isAppError(error)) return failed(error, view);
      if (hasCode(error, "totp.required")) {
        view.askCode = true;
        return page(drawForm(view), 401);
      }
      if (hasCode(error, "password.invalid")) return refused(words.signInRefused, 401);
      if (hasCode(error, "authorization.not_permitted")) return refused(words.notPermitted, 403);
      if (hasCode(error, "password.throttled"))
        return refused(words.throttled(Math.ceil(error.params.retryAfterSeconds / 60)), 429);
      return failed(error, view);
    }

    if (shutdown && text("decision") !== "carry")
      return page(`<p role="status">${escapeHtml(shutdown.kept)}</p>` + drawForm(BLANK), 200);

    const turn = await deps.beginCarryOn();
    switch (turn.kind) {
      case "failed":
        return page(drawForm({ ...view, message: words.failed }), 500);
      case "live": {
        const live = deps.livePage(c, locale, destination, await lastSale(locale), undefined, true);
        return live === undefined
          ? page(formLine(words.peerAnsweredTitle), 409)
          : c.html(live, 409);
      }
      case "stopped":
        return restarting();
      case "carried-on":
        return carriedOn();
      case "answered":
        if (turn.outcome.result === "superseded") {
          if (turn.outcome.plannedOperationId !== undefined)
            return known(turn.outcome.successorNodeId);
          return c.html(
            renderLogoBoxPage(
              locale,
              words.peerAnsweredTitle,
              `<h1>${escapeHtml(words.peerAnsweredTitle)}</h1>` +
                formLine(LIVE_BOX_WORDS[locale].refused) +
                `<p><a href="${escapeHtml(destination)}">${escapeHtml(words.back)}</a></p>`,
              FORM_MESSAGE_STYLE,
            ),
            409,
          );
        }
        return c.html(
          flowPage(
            locale,
            words.peerAnsweredTitle,
            `<p>${escapeHtml(words.peerAnswered)}</p>\n`,
            refresh(destination),
          ),
          200,
        );
    }
    try {
      const newer = await deps.readNewerMain?.();
      if (restoring || newer != null) {
        turn.abandon();
        if (!newer) return page(drawForm({ ...view, message: words.failed }), 409);
        const eligible =
          openRestore &&
          (deps.emergency
            ? newer.successorNodeId === deps.emergency.successorNodeId
            : deps.peerNodeIds().includes(newer.successorNodeId));
        if (eligible) refusedUrl = newer.contactUrl;
        if (restoring && eligible) return openRestore(c);
        restoring = !!eligible;
        return page(
          restoring ? drawForm(BLANK) : backupNotice(locale, newer.contactUrl),
          409,
          true,
        );
      }
      const stop = deps.emergency;
      if (stop) {
        const held = await readNodeMembership(deps.db);
        if (!held || !emergencyStop(stop, held))
          throw new AppError("handover.known_handover", { successorNodeId: stop.successorNodeId });
        if (held.signerNodeId !== deps.nodeId || held.body.term === stop.membershipTerm) {
          const next = await mintNextMembershipDocument(
            { db: deps.db, node: deps.node, ring: deps.credentialKeyRing },
            {
              heldDocument: held,
              minTerm: held.body.term + TAKEOVER_TERM_STEP,
              signerNodeId: deps.nodeId,
              verifyHeld: "stored-keys",
              nodes: held.body.nodes.map((row) =>
                row.nodeId === deps.nodeId
                  ? { ...row, standing: "serving-primary" as const }
                  : row.nodeId === stop.successorNodeId
                    ? { ...row, standing: "serving-secondary" as const }
                    : row,
              ),
            },
          );
          if (!(await persistNodeMembershipIfNewer(deps.db, next)))
            throw new AppError("handover.known_handover", {
              successorNodeId: stop.successorNodeId,
            });
        }
      }
      await withNodeTransaction(deps.node, async (tx) => {
        if (stop) {
          const current = await readHandoverRestriction(tx, deps.nodeId);
          const saved = await readNodeMembership(deps.db);
          if (
            !current ||
            current.recordedAt.getTime() !== stop.recordedAt.getTime() ||
            current.successorNodeId !== stop.successorNodeId ||
            saved?.signerNodeId !== deps.nodeId ||
            !emergencyStop(current, saved)
          )
            throw new AppError("handover.known_handover", {
              successorNodeId: stop.successorNodeId,
            });
          await tx
            .delete(nodeHandoverRestriction)
            .where(eq(nodeHandoverRestriction.nodeId, deps.nodeId));
        }
        // A stepdown may have recorded a handover since the check above; it wins.
        const since = await knownHandoverSuccessor(tx, deps.nodeId);
        if (since !== null)
          throw new AppError("handover.known_handover", { successorNodeId: since });
        if (!(await turn.claim())) throw new NoLongerWaiting();
        if (deps.shutdown !== undefined) await deps.shutdown();
        else
          await appendHandoverEventTx(tx, {
            nodeId: deps.nodeId,
            operationId: null,
            kind: "carried_on_without_peer",
            detail: {
              personId,
              peerNodeIds: [...deps.peerNodeIds()],
              chartTerm: await deps.chartTerm(),
            },
          });
      });
    } catch (error) {
      turn.abandon();
      if (isAppError(error) && hasCode(error, "handover.known_handover"))
        return known(error.params.successorNodeId);
      if (error instanceof NoLongerWaiting) return restarting();
      return failed(error, view);
    }
    if (!turn.finish())
      return c.html(
        flowPage(
          locale,
          words.restartingTitle,
          `<p>${escapeHtml(words.restartingAfterRecord)}</p>\n`,
        ),
        409,
      );
    deps.log("info", "waiting_start.carried_on", { peerNodeIds: deps.peerNodeIds() });
    return carriedOn();
  });

  return async (c, other, locale, destination, download) => {
    const words = WAITING_PAGE_WORDS[locale].carryOn;
    const shutdown = deps.shutdown === undefined ? undefined : SHUTDOWN_WAIT_WORDS[locale];
    const successor = deps.emergency ? null : await knownHandoverSuccessor(deps.node, deps.nodeId);
    if (successor !== null)
      return {
        page: flowPage(
          locale,
          words.knownTitle,
          knownBody(await successorName(successor, locale), words, false),
        ),
      };
    const sale = await lastSale(locale);
    const live = deps.livePage(c, locale, destination, sale, download);
    if (live !== undefined) return { page: live };
    const secure = (deps.secure ?? isSecure)(c);
    const url = refusedUrl;
    const blocked = secure && url !== undefined;
    const section = secure
      ? (blocked ? backupNotice(locale, url) : "") +
        formSection(
          BLANK,
          other,
          locale,
          destination,
          deps.waitingForSpare(other, locale),
          shutdown,
          blocked,
        )
      : `<p>${escapeHtml(words.insecure)}</p>\n`;
    return shutdown
      ? { page: renderPage(other, locale, section, destination) }
      : { section, sale, blocked };
  };
}
