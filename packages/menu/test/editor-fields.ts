export function editorFields<T extends object>(value: T) {
  const body = { ...value } as T &
    Partial<Record<"inherited" | "takeawayVatChanges" | "declarationMenus", unknown>>;
  delete body.inherited;
  delete body.takeawayVatChanges;
  delete body.declarationMenus;
  return body;
}
