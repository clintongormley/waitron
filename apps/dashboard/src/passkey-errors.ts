import {
  WebAuthnError,
  startAuthentication,
  startRegistration,
  type AuthenticationResponseJSON,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON,
} from "@simplewebauthn/browser";
import { html, type TemplateResult } from "lit";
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
  const optionsJSON = challenge.options as unknown as PublicKeyCredentialRequestOptionsJSON;
  return startAuthentication({ optionsJSON }).catch((error: unknown) => {
    throw wrongAddressOr(error, optionsJSON.rpId, challenge.origin);
  });
}

export function registerPasskey(challenge: PasskeyChallenge): Promise<RegistrationResponseJSON> {
  const optionsJSON = challenge.options as unknown as PublicKeyCredentialCreationOptionsJSON;
  return startRegistration({ optionsJSON }).catch((error: unknown) => {
    throw wrongAddressOr(error, optionsJSON.rp?.id, challenge.origin);
  });
}

/** A `SecurityError` while the passkey's site name is not this page's host is taken as the
 * browser refusing this address; `origin` is the address the server chose that site name for. */
function wrongAddressOr(error: unknown, rpId: unknown, origin: unknown): unknown {
  if (!(error instanceof Error) || error.name !== "SecurityError") return error;
  if (typeof rpId !== "string" || rpId === location.hostname) return error;
  const url = typeof origin === "string" ? URL.parse(origin) : null;
  if (url === null || (url.protocol !== "https:" && url.protocol !== "http:")) return error;
  return { code: "passkey.wrong_address", params: { address: url.origin } };
}

/** `error`'s params for `code`'s words, passed only for `passkey.wrong_address` so that no other
 * refusal's words change. */
export function passkeyParams(code: string, error: unknown): { address?: unknown } | undefined {
  return code === "passkey.wrong_address" ? paramsOf(error) : undefined;
}

/** `message` with the address `params` names drawn as a link to it. */
export function linkAddress(
  message: string,
  params: { address?: unknown } | undefined,
): string | TemplateResult {
  const address = params?.address;
  if (typeof address !== "string") return message;
  const protocol = URL.parse(address)?.protocol;
  const at = protocol === "https:" || protocol === "http:" ? message.indexOf(address) : -1;
  if (at < 0) return message;
  const end = at + address.length;
  return html`${message.slice(0, at)}<a href=${address}>${address}</a>${message.slice(end)}`;
}

/** `code`'s words, with the address a `passkey.wrong_address` refusal carries drawn as a link. */
export function linkedCodeMessage(code: string, error: unknown): string | TemplateResult {
  const params = passkeyParams(code, error);
  return linkAddress(codeMessage(code, undefined, params), params);
}
