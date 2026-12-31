import {
  WebAuthnError,
  startRegistration,
  type AuthenticationResponseJSON,
  type PublicKeyCredentialCreationOptionsJSON,
  type RegistrationResponseJSON,
} from "@simplewebauthn/browser";
import {
  linkAddress,
  requestPasskeyAssertion,
  wrongAddressOr,
} from "@waitron/ui/src/passkey-sign-in.js";
import type { TemplateResult } from "lit";
import type { PasskeyChallenge } from "./api/account-api.js";
import { codeMessage, paramsOf } from "./i18n/codes.js";

/**
 * A `WebAuthnError`'s `.code` is a library constant (e.g. `ERROR_AUTHENTICATOR_GENERAL_ERROR`), not a
 * wire code, so `codeOf` would read it as the code and show the generic banner. A raw DOMException
 * named NotAllowedError or AbortError also counts as cancelled, in case one reaches the catch
 * without the library's wrapper.
 */
export function classifyPasskeyRegistrationError(
  error: unknown,
): "cancelled" | "already_registered" | "failed" | null {
  if (isCancellation(error)) return "cancelled";
  if (!(error instanceof WebAuthnError)) return null;
  if (error.name === "InvalidStateError") return "already_registered";
  return "failed";
}

/**
 * A cancellation comes first. Every other thrown `Error` is a failed sign-in, and its own `.code`, a
 * WebAuthn library constant among them, is never read as a code. Anything else returns `null` and
 * the caller passes it to `codeOf`.
 */
export function classifyPasskeySignInError(error: unknown): "cancelled" | "failed" | null {
  if (isCancellation(error)) return "cancelled";
  return error instanceof Error ? "failed" : null;
}

function isCancellation(error: unknown): boolean {
  return (
    error instanceof Error && (error.name === "NotAllowedError" || error.name === "AbortError")
  );
}

export function authenticateWithPasskey(
  challenge: PasskeyChallenge,
): Promise<AuthenticationResponseJSON> {
  return requestPasskeyAssertion(challenge.options).catch((error: unknown) => {
    throw wrongAddressOr(error, challenge.options.rpId, challenge.origin);
  });
}

export function registerPasskey(challenge: PasskeyChallenge): Promise<RegistrationResponseJSON> {
  const optionsJSON = challenge.options as unknown as PublicKeyCredentialCreationOptionsJSON;
  return startRegistration({ optionsJSON }).catch((error: unknown) => {
    throw wrongAddressOr(error, optionsJSON.rp?.id, challenge.origin);
  });
}

/** `error`'s params for `code`'s words, passed only for `passkey.wrong_address` so that no other
 * refusal's words change. */
export function passkeyParams(code: string, error: unknown): { address?: unknown } | undefined {
  return code === "passkey.wrong_address" ? paramsOf(error) : undefined;
}

/** `code`'s words, with an address they name from `params` drawn as a link. */
export function linkedCodeMessage(
  code: string,
  params: Parameters<typeof codeMessage>[2],
): string | TemplateResult {
  return linkAddress(
    codeMessage(code, undefined, params),
    params,
    code === "cloud.wrong_address" ? "/cloud" : undefined,
  );
}
