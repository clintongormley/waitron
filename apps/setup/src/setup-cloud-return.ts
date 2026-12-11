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
  if (mode === "prepare" || (mode === "demo" && allowDemo) || (mode === "live" && allowLive))
    return { outcome, mode, locale, admin } as const;
}
