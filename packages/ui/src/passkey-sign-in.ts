import {
  browserSupportsWebAuthnAutofill,
  startAuthentication,
  WebAuthnAbortService,
  type AuthenticationResponseJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from "@simplewebauthn/browser";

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
