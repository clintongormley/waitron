import { beforeEach, describe, expect, it } from "vitest";
import {
  codeMessage,
  codeOf,
  hasCodeMessage,
  readFailure,
  panelReadFailure,
  readFailureText,
  refusedPermission,
  registerCodeMessages,
} from "./codes.js";
import { setLocale } from "./i18n.js";

beforeEach(() => {
  registerCodeMessages({
    "password.invalid": {
      en: "Incorrect password, try again",
      es: "Contraseña incorrecta, inténtalo de nuevo",
    },
  });
  setLocale("es-ES");
});

it("resolves a registered code to its Spanish copy", () => {
  expect(codeMessage("password.invalid", "es")).toBe("Contraseña incorrecta, inténtalo de nuevo");
});

it("resolves a registered code to its English copy", () => {
  expect(codeMessage("password.invalid", "en")).toBe("Incorrect password, try again");
});

it("degrades an unregistered code to GENERIC, never the raw code", () => {
  const message = codeMessage("totally.made.up", "en");
  expect(message).toBe("Request unsuccessful, please try again.");
  expect(message).not.toBe("totally.made.up");
});

it("words GENERIC in every language the dashboard offers", () => {
  expect(codeMessage("totally.made.up", "es")).toBe(
    "No se pudo completar la solicitud. Inténtalo de nuevo.",
  );
  expect(codeMessage("totally.made.up", "ca-ES")).toBe(
    "No s’ha pogut completar la sol·licitud. Torna-ho a provar.",
  );
  expect(codeMessage("totally.made.up", "ca-ES-valencia")).toBe(
    "No s’ha pogut completar la sol·licitud. Torna-ho a provar.",
  );
  expect(codeMessage("totally.made.up", "gl-ES")).toBe(
    "Non se puido completar a solicitude. Téntao de novo.",
  );
});

it("degrades a prototype-chain code (toString/constructor) to GENERIC, never undefined", () => {
  for (const code of ["toString", "constructor", "valueOf", "hasOwnProperty"]) {
    expect(codeMessage(code, "en")).toBe("Request unsuccessful, please try again.");
  }
});

it("says whether a code has words of its own, never counting prototype names", () => {
  expect(hasCodeMessage("password.invalid")).toBe(true);
  expect(hasCodeMessage("settings.out_of_date")).toBe(true);
  for (const code of ["totally.made.up", "toString", "constructor"]) {
    expect(hasCodeMessage(code), code).toBe(false);
  }
});

it("shows the supplied subject and includes only a known reason for a failed read", () => {
  const subject = "Users could not be loaded.";
  expect(readFailureText("server.internal", subject, "Generic fallback")).toBe(subject);
  expect(readFailureText("unknown", subject, "Generic fallback")).toBe(subject);
  expect(readFailureText("password.invalid", subject, "Access was refused.")).toBe(
    "Users could not be loaded. Access was refused.",
  );
  expect(readFailureText("password.invalid", undefined, "Access was refused.")).toBe(
    "Access was refused.",
  );
  expect(readFailureText("password.invalid", subject, "")).toBe(subject);
});

it("readFailure names the subject alone for an unknown cause and flags an unreachable box", () => {
  setLocale("en");
  const subject = "Periods could not be loaded.";
  expect(readFailure(new Error("down"), subject)).toEqual({ message: subject, unreachable: false });
  expect(readFailure({ code: "password.invalid" }, subject)).toEqual({
    message: "Periods could not be loaded. Incorrect password, try again",
    unreachable: false,
  });
  expect(readFailure({ code: "password.invalid" }, subject, "").message).toBe(subject);
  expect(readFailure({ code: "connection.failed" }, subject).unreachable).toBe(true);
  expect(readFailure({ code: "connection.failed", status: 503 }, subject).unreachable).toBe(false);
});

describe("codeOf", () => {
  it("returns the code when the rejection carries one", () => {
    expect(codeOf({ code: "x" })).toBe("x");
  });

  it("falls back to server.internal when the rejection carries no code", () => {
    expect(codeOf({})).toBe("server.internal");
  });

  it("uses the supplied fallback when the rejection carries no code", () => {
    expect(codeOf({}, "x")).toBe("x");
  });

  it("prefers the code over a supplied fallback", () => {
    expect(codeOf({ code: "z" }, "f")).toBe("z");
  });

  it("ignores a code that is not a string", () => {
    expect(codeOf({ code: 9 })).toBe("server.internal");
  });

  it("ignores a browser DOMException's numeric code", () => {
    expect(codeOf(new DOMException("Not supported", "NotSupportedError"), "f")).toBe("f");
  });

  it("falls back for an undefined rejection", () => {
    expect(codeOf(undefined)).toBe("server.internal");
  });

  it("falls back for a null rejection", () => {
    expect(codeOf(null)).toBe("server.internal");
  });
});

it("explains a settings clash in English and Spanish", () => {
  expect(codeMessage("settings.out_of_date", "en")).toBe(
    "Someone else saved these settings while you were editing. Save again to replace their change with yours.",
  );
  expect(codeMessage("settings.out_of_date", "es")).toBe(
    "Otra persona guardó estos ajustes mientras editabas. Vuelve a guardar para sustituir su cambio por el tuyo.",
  );
});

it("one panel gives a lost connection priority, otherwise names the first failed read", () => {
  const reasons = readFailure({ status: 500 }, "Reasons");
  const limit = readFailure({ status: 500 }, "Limit");
  const offline = readFailure({ code: "connection.failed" }, "Limit");
  expect(panelReadFailure(reasons, limit)).toBe(reasons);
  expect(panelReadFailure(reasons, offline)).toBe(offline);
  expect(panelReadFailure(undefined, limit)).toBe(limit);
  expect(panelReadFailure(undefined, undefined)).toBeUndefined();
});

describe("refusedPermission", () => {
  it("names the permission a not-permitted refusal names", () => {
    expect(
      refusedPermission({
        code: "authorization.not_permitted",
        params: { permission: "sale.refund" },
      }),
    ).toBe("sale.refund");
  });

  it("names none for another refusal, or a not-permitted one naming none", () => {
    expect(refusedPermission({ code: "bill.refund_not_stuck", params: { permission: "x" } })).toBe(
      undefined,
    );
    expect(refusedPermission({ code: "authorization.not_permitted" })).toBe(undefined);
    expect(
      refusedPermission({ code: "authorization.not_permitted", params: { permission: 7 } }),
    ).toBe(undefined);
    expect(refusedPermission(null)).toBe(undefined);
  });
});
