import { WebAuthnError } from "@simplewebauthn/browser";
import { render } from "lit";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PasskeyChallenge } from "./api/account-api.js";
import {
  authenticateWithPasskey,
  classifyPasskeyRegistrationError,
  classifyPasskeySignInError,
  linkAddress,
} from "./passkey-errors.js";

// Build a WebAuthnError the way @simplewebauthn/browser's identifyRegistrationError does: no explicit
// `name`, so the constructor takes it from the wrapped DOMException's name.
function webAuthnError(
  causeName: string,
  code: import("@simplewebauthn/browser").WebAuthnErrorCode,
): WebAuthnError {
  return new WebAuthnError({
    message: "ceremony failed",
    code,
    cause: new DOMException("x", causeName),
  });
}

describe("classifyPasskeyRegistrationError", () => {
  it("classifies a cancelled or aborted prompt as cancelled", () => {
    expect(
      classifyPasskeyRegistrationError(
        webAuthnError("NotAllowedError", "ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY"),
      ),
    ).toBe("cancelled");
    expect(
      classifyPasskeyRegistrationError(webAuthnError("AbortError", "ERROR_CEREMONY_ABORTED")),
    ).toBe("cancelled");
    // A raw cancellation that never reached the wrapper is still cancelled.
    expect(classifyPasskeyRegistrationError(new DOMException("x", "NotAllowedError"))).toBe(
      "cancelled",
    );
  });

  it("classifies an already-registered device", () => {
    expect(
      classifyPasskeyRegistrationError(
        webAuthnError("InvalidStateError", "ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED"),
      ),
    ).toBe("already_registered");
  });

  it("classifies any other WebAuthn ceremony failure as failed", () => {
    expect(
      classifyPasskeyRegistrationError(
        webAuthnError("UnknownError", "ERROR_AUTHENTICATOR_GENERAL_ERROR"),
      ),
    ).toBe("failed");
    expect(
      classifyPasskeyRegistrationError(
        webAuthnError("NotSupportedError", "ERROR_AUTHENTICATOR_NO_SUPPORTED_PUBKEYCREDPARAMS_ALG"),
      ),
    ).toBe("failed");
  });

  it("returns null for a non-ceremony failure so the caller falls through to server-code handling", () => {
    expect(classifyPasskeyRegistrationError({ code: "totp.invalid" })).toBeNull();
    expect(classifyPasskeyRegistrationError({ code: "passkey.challenge_expired" })).toBeNull();
    // startRegistration's two plain Errors carry no ceremony name → not classified here.
    expect(
      classifyPasskeyRegistrationError(new Error("WebAuthn is not supported in this browser")),
    ).toBeNull();
    expect(
      classifyPasskeyRegistrationError(new Error("Registration was not completed")),
    ).toBeNull();
  });

  it("returns null, never cancelled, for a non-Error value, even one carrying a cancellation name", () => {
    expect(
      classifyPasskeyRegistrationError({
        name: "NotAllowedError",
        code: "passkey.challenge_expired",
      }),
    ).toBeNull();
    expect(
      classifyPasskeyRegistrationError({ name: "AbortError", code: "passkey.challenge_expired" }),
    ).toBeNull();
    expect(classifyPasskeyRegistrationError(null)).toBeNull();
    expect(classifyPasskeyRegistrationError(undefined)).toBeNull();
  });
});

describe("classifyPasskeySignInError", () => {
  it("classifies a cancelled or aborted prompt as cancelled", () => {
    expect(
      classifyPasskeySignInError(
        webAuthnError("NotAllowedError", "ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY"),
      ),
    ).toBe("cancelled");
    expect(classifyPasskeySignInError(webAuthnError("AbortError", "ERROR_CEREMONY_ABORTED"))).toBe(
      "cancelled",
    );
    expect(classifyPasskeySignInError(new DOMException("x", "NotAllowedError"))).toBe("cancelled");
    expect(classifyPasskeySignInError(new DOMException("x", "AbortError"))).toBe("cancelled");
  });

  it("classifies any other WebAuthn ceremony failure as failed", () => {
    expect(
      classifyPasskeySignInError(
        webAuthnError("UnknownError", "ERROR_AUTHENTICATOR_GENERAL_ERROR"),
      ),
    ).toBe("failed");
    expect(classifyPasskeySignInError(webAuthnError("SecurityError", "ERROR_INVALID_DOMAIN"))).toBe(
      "failed",
    );
  });

  it("classifies any other thrown Error as failed, even one carrying a string code", () => {
    expect(classifyPasskeySignInError(new Error("WebAuthn is not supported in this browser"))).toBe(
      "failed",
    );
    expect(classifyPasskeySignInError(new SyntaxError("Unexpected token '<'"))).toBe("failed");
    expect(
      classifyPasskeySignInError(Object.assign(new Error("x"), { code: "session.expired" })),
    ).toBe("failed");
  });

  it("returns null for a plain object carrying a code so the caller reads it", () => {
    expect(classifyPasskeySignInError({ code: "passkey.challenge_expired" })).toBeNull();
    expect(classifyPasskeySignInError({ code: "connection.failed" })).toBeNull();
  });

  it("returns null, never cancelled, for a non-Error value, even one carrying a cancellation name", () => {
    expect(
      classifyPasskeySignInError({ name: "NotAllowedError", code: "passkey.challenge_expired" }),
    ).toBeNull();
    expect(
      classifyPasskeySignInError({ name: "AbortError", code: "passkey.challenge_expired" }),
    ).toBeNull();
    expect(classifyPasskeySignInError(null)).toBeNull();
    expect(classifyPasskeySignInError(undefined)).toBeNull();
  });
});

describe("authenticateWithPasskey", () => {
  afterEach(() => vi.restoreAllMocks());

  const refusedAt = (origin: unknown): Promise<unknown> => {
    vi.spyOn(navigator.credentials, "get").mockRejectedValueOnce(
      new DOMException("x", "SecurityError"),
    );
    return authenticateWithPasskey({
      challengeHandle: "h1",
      options: { challenge: "AQID", rpId: "waitron.local" },
      origin,
    } as PasskeyChallenge).catch((error: unknown) => error);
  };

  it("names the box's address when the browser refuses the passkey at another address", async () => {
    expect(await refusedAt("https://waitron.local/login")).toEqual({
      code: "passkey.wrong_address",
      params: { address: "https://waitron.local" },
    });
  });

  it("names no address when the server's address is not a web address", async () => {
    for (const origin of ["ftp://waitron.local", "not an address", undefined]) {
      const error = await refusedAt(origin);
      expect(error, String(origin)).not.toHaveProperty("code", "passkey.wrong_address");
      expect((error as Error).name, String(origin)).toBe("SecurityError");
    }
  });
});

describe("linkAddress", () => {
  const drawn = (message: string, address: string) => {
    const host = document.createElement("div");
    render(linkAddress(message, { address }), host);
    return host;
  };

  it("draws a plain-http address as a link to it", () => {
    const host = drawn(
      "Passkeys for the box at http://waitron.local cannot be used at this address.",
      "http://waitron.local",
    );
    expect(host.textContent).toBe(
      "Passkeys for the box at http://waitron.local cannot be used at this address.",
    );
    expect(host.querySelector("a")?.getAttribute("href")).toBe("http://waitron.local");
  });

  it("leaves the words unlinked when the address is not a web address or is not in them", () => {
    expect(linkAddress("Open javascript:alert(1) now.", { address: "javascript:alert(1)" })).toBe(
      "Open javascript:alert(1) now.",
    );
    expect(linkAddress("Open the box to use one.", { address: "https://waitron.local" })).toBe(
      "Open the box to use one.",
    );
  });
});
