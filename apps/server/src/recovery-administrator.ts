import { isSecure } from "./encrypted-connection.js";
import { escapeHtml } from "./html-page.js";
import { ENVIRONMENT_RECOVERY_WORDS } from "./i18n/recovery-actions.js";
import { WAITING_PAGE_WORDS } from "./i18n/waiting-page.js";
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

export type AuthorizeAdministrator = (hashes: readonly string[]) => Promise<void>;
export interface AdministratorChoiceDeps {
  path: string;
  stateDir: string;
  throttleId: string;
  choose: (authorize: AuthorizeAdministrator) => Promise<string>;
  onFinished: () => Promise<void>;
  openSetup?: (c: Context, stop: boolean, passwordChecked: boolean) => Response;
  eventPrefix?: string;
  unexpectedFailure?: "failed" | "notFinished";
}
export type AdministratorView = {
  locale: SupportedLocale;
  secure: boolean;
  message?: StartAgainMessage;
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
    const answer = async (
      status: 200 | 400 | 403 | 409 | 429,
      message?: StartAgainMessage,
      stopped?: boolean,
    ) =>
      c.html(
        await render({
          locale,
          secure,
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
      if (
        [...form.keys()].some((key) => !["password", "choice"].includes(key)) ||
        [...form.keys()].length !== new Set(form.keys()).size
      )
        return answer(400, { kind: "choiceMissing" });
      const choice = form.get("choice");
      if (choice === "keep")
        return deps.openSetup?.(c, true, false) ?? answer(200, undefined, true);
      if (choice !== "move") return answer(400, { kind: "choiceMissing" });
      const password = form.get("password") ?? "";
      if (!deps.openSetup && !password) return answer(400, { kind: "passwordMissing" });
      let passwordChecked = false;
      const folder = await deps.choose(async (hashes) => {
        if (!password) {
          missing = true;
          throw new AppError("setup.owner_required", {});
        }
        const finish = await beginStartAgainGuess(deps.stateDir, deps.throttleId, new Date());
        let verified = false;
        try {
          for (const hash of hashes)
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
): string {
  const shared = START_AGAIN_PAGE_WORDS[locale];
  const passwordId = id ?? "start-again-password";
  const errorId = id ? `${passwordId}-error` : "environment-password-error";
  const passwordError =
    message?.kind === "wrongPassword" ? ENVIRONMENT_RECOVERY_WORDS[locale].wrong : "";
  const passwordMark = message?.kind === "passwordMissing" ? ' autofocus aria-invalid="true"' : "";
  return `<div class="field"><label for="${escapeHtml(passwordId)}">${escapeHtml(shared.password)} <span class="required">*</span></label>
${passwordInput(passwordError === "" ? passwordMark : ` autofocus aria-invalid="true" aria-describedby="${escapeHtml(errorId)}"`, passwordId)}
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
  withoutPassword?: boolean;
  passwordId?: string;
  listed?: string;
  secureDetail?: string;
  variant?: "secondary" | "danger";
  /** Gives Stop the focus when the form opens. */
  focusStop?: boolean;
}): string {
  const { locale, secure, message } = input;
  const shared = START_AGAIN_PAGE_WORDS[locale];
  const text = input.text ?? ENVIRONMENT_RECOVERY_WORDS[locale];
  let error = "";
  switch (message?.kind) {
    case "moveUnavailable":
      error = input.listed === undefined ? text.unavailable : shared.moveUnavailable;
      break;
    case "notFinished":
      error = input.text?.notFinished ?? shared.notFinished;
      break;
    case "throttled":
      error = shared.throttled(message.minutes);
      break;
    case "choiceMissing":
      error = WAITING_PAGE_WORDS[locale].carryOn.failed;
      break;
    case "passwordMissing":
    case "wrongPassword":
      break;
    default:
      if (message !== undefined) error = bottomText(message, locale);
  }
  const explanation = `<p>${escapeHtml(text.detail)}</p>`;
  if (!secure)
    return `${explanation}${error === "" ? `<p>${escapeHtml(shared.insecureForm)}</p>` : formLine(error)}`;
  return `${explanation}${input.secureDetail === undefined ? "" : `<p>${escapeHtml(input.secureDetail)}</p>`}<form method="post" action="${escapeHtml(input.path ?? "/recovery-api/environment/start-again")}" class="box-form" novalidate>
${input.listed === undefined ? "" : `<input type="hidden" name="listed" value="${escapeHtml(input.listed)}">`}
${input.withoutPassword ? "" : administratorPasswordField(locale, message, input.passwordId)}
${error === "" ? "" : formLine(error)}
<p class="recovery-actions"><button class="secondary" type="submit" name="choice" value="${input.listed === undefined ? "keep" : "stop"}" formnovalidate${input.focusStop && message === undefined ? " autofocus" : ""}>${escapeHtml(text.stop)}</button>
<button class="${input.variant ?? "danger"}" type="submit" name="choice" value="move">${escapeHtml(text.move)}</button></p>
</form>`;
}
