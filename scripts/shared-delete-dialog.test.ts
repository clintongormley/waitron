import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { sourceFilesIn } from "./no-till-as-issuer.mjs";

const root = join(import.meta.dirname, "..");
const dialog = /<wt-(modal|dialog)\b[\s\S]*?<\/wt-\1>/g;
const button =
  /<(wt-button|button)\b(?:(?!<\/?(?:wt-)?button\b)[\s\S])*?>\s*(Delete|Remove|\$\{[^{}]*\})\s*<\/\1\s*>/g;
const deleteLabel = /^(Delete|Remove)$|["'][\w.]+\.(?:delete|remove|confirm_delete)["']/;
const deleteConfirm = /\bdata-test=["']confirm-delete["']/;

// Keep the counts for existing confirmations and actions that only remove an attachment or draft.
const existing = {
  "apps/dashboard/src/screens/access-roles-screen.ts": 1,
  "apps/dashboard/src/screens/device-profiles-screen.ts": 1,
  "apps/dashboard/src/screens/email-settings-panel.ts": 1,
  "apps/dashboard/src/screens/floor-plan-editor.ts": 1,
  "apps/dashboard/src/screens/profile-screen.ts": 1,
  "apps/dashboard/src/widgets/image-upload.ts": 1,
  "apps/dashboard/src/widgets/menu-delete-dialog.ts": 1,
  "apps/till/src/widgets/late-send-dialog.ts": 1,
  "packages/staffing/src/dashboard/shift-edit-dialog.ts": 2,
  "packages/venue-service/src/dashboard/floor-plan-set-delete-dialog.ts": 1,
  "packages/venue-service/src/dashboard/period-delete-dialog.ts": 1,
  "packages/venue-service/src/dashboard/season-delete-dialog.ts": 1,
  "packages/venue-service/src/dashboard/special-day-painter.ts": 1,
};

test("screens use the shared delete confirmation", () => {
  const found: Record<string, number> = {};
  for (const directory of ["apps", "packages"]) {
    for (const file of sourceFilesIn(root, directory)) {
      if (!file.endsWith(".ts") || file.endsWith(".test.ts")) continue;
      const source = readFileSync(join(root, file), "utf8");
      for (const [markup] of source.matchAll(dialog)) {
        const labels = [...markup.matchAll(button)].filter(
          ([tag, , label]) => deleteLabel.test(label!) && !deleteConfirm.test(tag),
        );
        const markers = [...markup.matchAll(new RegExp(deleteConfirm, "g"))];
        const count = labels.length + markers.length;
        if (count) found[file] = (found[file] ?? 0) + count;
      }
    }
  }
  expect(found, "Use wt-delete-dialog for saved-item confirmations").toEqual(existing);
});
