import {
  browserSupportsWebAuthnAutofill,
  startAuthentication,
  WebAuthnAbortService,
  type AuthenticationResponseJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from "@simplewebauthn/browser";
import { html, type TemplateResult } from "lit";

export function requestPasskeyAssertion(
  options: unknown,
  mode: "prompt" | "autofill" = "prompt",
): Promise<AuthenticationResponseJSON> {
  return startAuthentication({
    optionsJSON: options as PublicKeyCredentialRequestOptionsJSON,
    useBrowserAutofill: mode === "autofill",
    // Autofill callers render the input in a shadow root, outside the library's document search.
    verifyBrowserAutofillInput: mode !== "autofill",
  });
}

export async function supportsPasskeyAutofill(): Promise<boolean> {
  try {
    return await browserSupportsWebAuthnAutofill();
  } catch {
    return false;
  }
}

export function cancelPasskeyAuthentication(): void {
  WebAuthnAbortService.cancelCeremony();
}

/** A `SecurityError` while the passkey's site name is not this page's host is taken as the
 * browser refusing this address; `origin` is an address the server names where passkeys for that
 * site name work. */
export function wrongAddressOr(error: unknown, rpId: unknown, origin: unknown): unknown {
  if (!(error instanceof Error) || error.name !== "SecurityError") return error;
  if (typeof rpId !== "string" || rpId === location.hostname) return error;
  const url = typeof origin === "string" ? URL.parse(origin) : null;
  if (url === null || (url.protocol !== "https:" && url.protocol !== "http:")) return error;
  return { code: "passkey.wrong_address", params: { address: url.origin } };
}

/** `message` with the address `params` names drawn as a link to it. */
export function linkAddress(
  message: string,
  params: { address?: unknown } | undefined,
  path = "",
): string | TemplateResult {
  const address = params?.address;
  if (typeof address !== "string") return message;
  const protocol = URL.parse(address)?.protocol;
  const at = protocol === "https:" || protocol === "http:" ? message.indexOf(address) : -1;
  if (at < 0) return message;
  const end = at + address.length;
  return html`${message.slice(0, at)}<a href=${address + path}>${address}</a>${message.slice(end)}`;
}
