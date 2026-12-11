export function readSetupCloudReturn(storage: Storage, allowDemo: boolean, allowLive: boolean) {
  const outcome = storage.getItem("waitron-setup-cloud-result");
  if (!outcome) return;
  storage.removeItem("waitron-setup-cloud-result");
  const saved = storage.getItem("waitron-setup-cloud-return");
  storage.removeItem("waitron-setup-cloud-return");
  if (!saved) return;
  let data: { mode?: unknown; locale?: unknown; admin?: Record<string, unknown> } | null;
  try {
    data = JSON.parse(saved);
  } catch {
    return;
  }
  if (!data) return;
  const { mode, locale, admin } = data;
  if (mode !== "prepare" && !(mode === "demo" && allowDemo) && !(mode === "live" && allowLive))
    return;
  const tab = storage.getItem("waitron-setup-cloud-tab");
  const heldAdmin =
    tab &&
    typeof admin?.firstNames === "string" &&
    typeof admin.lastNames === "string" &&
    typeof admin.displayName === "string" &&
    typeof admin.email === "string"
      ? {
          firstNames: admin.firstNames,
          lastNames: admin.lastNames,
          displayName: admin.displayName,
          email: admin.email,
          password: "",
          pin: "",
        }
      : undefined;
  return { outcome, mode, locale, tab, heldAdmin } as const;
}
