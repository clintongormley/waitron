import { isSecure } from "./encrypted-connection.js";
import { escapeHtml } from "./html-page.js";
import { ENVIRONMENT_RECOVERY_WORDS, RESTORE_DISCARD_WORDS } from "./i18n/recovery-actions.js";
import { START_AGAIN_PAGE_WORDS } from "./i18n/start-again-page.js";
import type { Context, Hono } from "hono";
import { verifyPassword } from "@waitron/identity";
import { beginStartAgainGuess } from "@waitron/provisioning";
import { AppError, hasCode, isAppError, type SupportedLocale } from "@waitron/shared";
import type { Logger } from "./logger.js";
import { errnoOf } from "./errno.js";
import {
  formBody,
  bottomText,
  passwordInput,
  type StartAgainMessage,
} from "./recovery-start-again.js";
import { outgoingOf, restartAfterResponse } from "./restart-after-response.js";
import { boxMessageLocale, formLine } from "./guide-pages.js";
import { sentFromThisOrigin } from "./own-page.js";

export type RecoverySignIn = { email: string; password: string } | { masterKey: string };
type VerifySignIn = (input: RecoverySignIn) => Promise<void>;
export type AuthorizeAdministrator = (check: readonly string[] | VerifySignIn) => Promise<void>;
export type AdministratorChoiceDeps = {
  path: string;
  openSetup?: (c: Context, stop: boolean, passwordChecked: boolean) => Response;
  eventPrefix?: string;
  unexpectedFailure?: "failed" | "notFinished";
} & (
  | {
      stateDir: string;
      throttleId: string;
      namedOrMasterKey?: boolean;
      stagedKey?: (key: string) => Promise<boolean>;
      choose: (authorize: AuthorizeAdministrator) => Promise<string>;
      onFinished: () => Promise<void>;
    }
  | { saveBackup: (masterKey: string, c: Context) => Promise<Response> }
);
export type AdministratorView = {
  locale: SupportedLocale;
  secure: boolean;
  message?: StartAgainMessage;
  email?: string;
  useKey?: boolean;
  setupEntry?: string | undefined;
  stopped?: boolean;
  recover?: boolean;
  unfinished?: boolean;
  /** The choice is made, and the box restarts. */
  restarting?: boolean;
};

/** A choice's own page: its form. `above` stands over the first page's
 * Try again when that page takes its place. */
export type ChoiceDrawn = { form: string; style?: string } | { above: string };
export function choiceClosed(
  { locale, message }: AdministratorView,
  text: { notFinished: string; unavailable: string },
): ChoiceDrawn {
  if (message === undefined) return { above: "" };
  if (message.kind === "notFinished") return { above: formLine(text.notFinished) };
  const insecure = message.kind === "insecure";
  return { above: formLine(insecure ? bottomText(message, locale) : text.unavailable) };
}

export function mountAdministratorChoice(
  app: Hono,
  deps: AdministratorChoiceDeps,
  render: (view: AdministratorView) => Promise<string>,
  log?: Logger,
) {
  const record = (level: "info" | "warn", event: string, fields: Record<string, unknown>) => {
    try {
      log?.(level, event, fields);
    } catch {
      /* The completed choice must still be answered. */
    }
  };
  let completed = false;
  let unfinished = false;
  app.post(deps.path, async (c) => {
    const locale = boxMessageLocale(c);
    const secure = isSecure(c);
    c.header("Cache-Control", "no-store");
    c.header("Vary", "Accept-Language");
    let signIn: Pick<AdministratorView, "email" | "useKey"> = {};
    const answer = async (
      status: 200 | 400 | 403 | 409 | 429,
      message?: StartAgainMessage,
      stopped?: boolean,
    ) =>
      c.html(
        await render({
          locale,
          secure,
          ...signIn,
          ...(message === undefined ? {} : { message }),
          ...(c.req.query("recover") !== undefined ? { recover: true } : {}),
          ...(stopped ? { stopped } : {}),
          ...(unfinished ? { unfinished } : {}),
          ...(completed ? { restarting: true } : {}),
        }),
        status,
      );
    if (completed || unfinished) return answer(409, { kind: "notFinished" });
    if (!secure) return answer(403, { kind: "insecure" });
    if (!sentFromThisOrigin(c)) return answer(403, { kind: "otherPage" });
    let missing = false;
    try {
      const form = new URLSearchParams(await formBody(c));
      const fields =
        "saveBackup" in deps
          ? ["masterKey", "choice"]
          : deps.namedOrMasterKey
            ? ["password", "choice", "email", "masterKey"]
            : deps.stagedKey
              ? ["password", "choice", "masterKey"]
              : ["password", "choice"];
      if (
        [...form.keys()].some((key) => !fields.includes(key)) ||
        [...form.keys()].length !== new Set(form.keys()).size
      )
        return answer(400, { kind: "choiceMissing" });
      const choice = form.get("choice");
      if (choice === "keep")
        return deps.openSetup?.(c, true, false) ?? answer(200, undefined, true);
      if (choice !== "move") return answer(400, { kind: "choiceMissing" });
      if ("saveBackup" in deps) {
        const key = form.get("masterKey");
        if (!key) return answer(400, { kind: "passwordMissing" });
        return await deps.saveBackup(key, c);
      }
      const password = form.get("password") ?? "";
      const email = form.get("email")?.trim() ?? "";
      const masterKey = form.get("masterKey") ?? "";
      if (deps.stagedKey && form.has("masterKey") && form.has("password"))
        return answer(400, { kind: "choiceMissing" });
      if (deps.namedOrMasterKey || deps.stagedKey) {
        signIn = form.has("masterKey") ? { useKey: true } : { email };
        if (form.has("masterKey") && !masterKey) return answer(400, { kind: "passwordMissing" });
      }
      if (
        deps.namedOrMasterKey &&
        (masterKey ? !!(email || password) : !email && (!deps.openSetup || !!password))
      )
        return answer(400, { kind: "choiceMissing" });
      if (!deps.openSetup && !password && !masterKey)
        return answer(400, { kind: "passwordMissing" });
      let passwordChecked = false;
      const folder = await deps.choose(async (check) => {
        if (!password && !masterKey) {
          missing = true;
          throw new AppError("setup.owner_required", {});
        }
        const finish = await beginStartAgainGuess(deps.stateDir, deps.throttleId, new Date());
        let verified = false;
        try {
          if (masterKey && deps.stagedKey) verified = await deps.stagedKey(masterKey);
          else if (typeof check === "function") {
            await check(masterKey ? { masterKey } : { email, password });
            verified = true;
          } else
            for (const hash of check)
              if (await verifyPassword(password, hash)) {
                verified = true;
                break;
              }
        } catch {
          verified = false;
        }
        if (!verified) throw new AppError("setup.owner_required", {});
        await finish("success");
        passwordChecked = true;
      });
      if (deps.openSetup) {
        const response = deps.openSetup(c, false, passwordChecked);
        record("info", "recovery.setup_opened", { password: passwordChecked });
        return response;
      }
      completed = true;
      restartAfterResponse(outgoingOf(c), deps.onFinished, log);
      record("info", `${deps.eventPrefix ?? "recovery.environment"}_moved`, { folder });
      return await answer(200);
    } catch (error) {
      if (missing) return answer(400, { kind: "passwordMissing" });
      if (isAppError(error) && hasCode(error, "password.throttled")) {
        c.header("Retry-After", String(error.params.retryAfterSeconds));
        return answer(429, {
          kind: "throttled",
          minutes: Math.ceil(error.params.retryAfterSeconds / 60),
        });
      }
      if (isAppError(error) && hasCode(error, "setup.owner_required"))
        return answer(403, { kind: "wrongPassword" });
      if (isAppError(error) && hasCode(error, "setup.not_ready"))
        return answer(409, { kind: "notOffered" });
      record("warn", `${deps.eventPrefix ?? "recovery.environment"}_move_failed`, {
        errorCode: isAppError(error) ? error.code : null,
        errno: errnoOf(error) ?? null,
        reason: isAppError(error) ? (error.reason ?? null) : null,
      });
      if (isAppError(error) && hasCode(error, "setup.start_again_set_aside_unavailable"))
        return answer(409, { kind: "moveUnavailable" });
      if (isAppError(error) && hasCode(error, "setup.environment_move_unfinished"))
        unfinished = true;
      return answer(409, {
        kind: unfinished ? "notFinished" : (deps.unexpectedFailure ?? "notFinished"),
      });
    }
  });
}

export function administratorPasswordField(
  locale: SupportedLocale,
  message: StartAgainMessage | undefined,
  id?: string,
  masterKey?: { keyLabel: string; keyRefused: string },
  focus = false,
  label?: string,
): string {
  const shared = START_AGAIN_PAGE_WORDS[locale];
  const passwordId = id ?? "start-again-password";
  const errorId = id ? `${passwordId}-error` : "environment-password-error";
  const passwordError =
    message?.kind === "wrongPassword"
      ? (masterKey?.keyRefused ??
        (label
          ? RESTORE_DISCARD_WORDS[locale].wrongPassword
          : ENVIRONMENT_RECOVERY_WORDS[locale].wrong))
      : "";
  const passwordMark =
    message?.kind === "passwordMissing"
      ? ' autofocus aria-invalid="true"'
      : focus
        ? " autofocus"
        : "";
  return `<div class="field"><label for="${escapeHtml(passwordId)}">${escapeHtml(masterKey?.keyLabel ?? label ?? shared.password)} <span class="required">*</span></label>
${passwordInput(passwordError === "" ? passwordMark : ` autofocus aria-invalid="true" aria-describedby="${escapeHtml(errorId)}"`, passwordId, masterKey ? "masterKey" : "password")}
${passwordError === "" ? "" : `<p id="${escapeHtml(errorId)}">${escapeHtml(passwordError)}</p>`}</div>`;
}

export function renderEnvironmentSection(input: {
  locale: SupportedLocale;
  secure: boolean;
  message?: StartAgainMessage;
  text?: {
    detail: string;
    unavailable: string;
    move: string;
    stop: string;
    notFinished?: string;
  };
  path?: string;
  fields?: (refusal?: string) => string;
  passwordId?: string;
  listed?: string;
  secureDetail?: string | string[];
  variant?: "secondary" | "danger";
  /** Gives Stop the focus when the form opens. */
  focusStop?: boolean;
}): string {
  const { locale, secure, message } = input;
  const text = input.text ?? ENVIRONMENT_RECOVERY_WORDS[locale];
  let error = "";
  if (message?.kind === "moveUnavailable") error = text.unavailable;
  else if (message?.kind === "notFinished" && input.text?.notFinished)
    error = input.text.notFinished;
  else if (message) error = bottomText(message, locale);
  const explanation = `<p>${escapeHtml(text.detail)}</p>`;
  if (!secure) return `${explanation}${error === "" ? "" : formLine(error)}`;
  const details = [input.secureDetail ?? []]
    .flat()
    .map((line) => `<p>${escapeHtml(line)}</p>`)
    .join("");
  return `${explanation}${details}<form method="post" action="${escapeHtml(input.path ?? "/recovery-api/environment/start-again")}" class="box-form" novalidate>
${input.listed === undefined ? "" : `<input type="hidden" name="listed" value="${escapeHtml(input.listed)}">`}
${input.fields ? input.fields(error || undefined) : administratorPasswordField(locale, message, input.passwordId) + (error ? formLine(error) : "")}
<p class="recovery-actions"><button class="secondary" type="submit" name="choice" value="${input.listed === undefined ? "keep" : "stop"}" formnovalidate${input.focusStop && message === undefined ? " autofocus" : ""}>${escapeHtml(text.stop)}</button>
<button class="${input.variant ?? "danger"}" type="submit" name="choice" value="move">${escapeHtml(text.move)}</button></p>
</form>`;
}
