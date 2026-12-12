import { AppError, readVariable } from "@waitron/shared";
import { CLOUD_SIGN_IN_CALLBACK } from "./cloud-sign-in.js";
import "./errors.js";

export function loadCloudOrigin(env: NodeJS.ProcessEnv): string | undefined {
  const value = readVariable(env, "WAITRON_CLOUD_ORIGIN");
  if (!value) return undefined;
  try {
    const url = new URL(value);
    if (
      url.origin !== value ||
      url.username ||
      url.password ||
      !(
        url.protocol === "https:" ||
        (readVariable(env, "WAITRON_ENV") === "dev" &&
          url.protocol === "http:" &&
          ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname))
      )
    )
      throw new Error();
    return value;
  } catch {
    throw new AppError("server.config_invalid", {
      variable: "WAITRON_CLOUD_ORIGIN",
      reason: "secure_origin_required",
    });
  }
}
export function loadCloudSignInCallback(
  env: NodeJS.ProcessEnv,
  managementOrigin: string,
): string | undefined {
  const variable = "WAITRON_TEST_CLOUD_SIGN_IN_CALLBACK";
  const value = readVariable(env, variable);
  if (readVariable(env, "WAITRON_ENV") === "production") return undefined;
  const demoVariable = "WAITRON_DEMO_CLOUD_SIGN_IN";
  const demo = readVariable(env, demoVariable);
  if (demo) {
    if (demo !== "enabled")
      throw new AppError("server.config_invalid", {
        variable: demoVariable,
        reason: "not_enabled",
      });
    const origin = URL.parse(managementOrigin);
    if (!origin || origin.protocol !== "https:" || origin.origin !== managementOrigin)
      throw new AppError("server.config_invalid", {
        variable: demoVariable,
        reason: "secure_origin_required",
      });
    if (value || !readVariable(env, "WAITRON_CLOUD_ORIGIN"))
      throw new AppError("server.config_invalid", {
        variable: demoVariable,
        reason: "cloud_origin_without_test_callback_required",
      });
    return new URL(CLOUD_SIGN_IN_CALLBACK, origin).href;
  }
  if (!value) return undefined;
  const expected = `${managementOrigin}${CLOUD_SIGN_IN_CALLBACK}`;
  if (!expected.startsWith("https://") || value !== expected)
    throw new AppError("server.config_invalid", { variable, reason: "secure_origin_required" });
  return value;
}
