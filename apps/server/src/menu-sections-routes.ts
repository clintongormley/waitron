import { addProducts, removeMember } from "@waitron/menu";
import { type Logger, requireManagementSession, readJsonBody } from "@waitron/server-kit";
import type { Hono, Context } from "hono";
import type { GatedWork } from "./content-translations-api.js";
import { run } from "./menu-api-errors.js";
import { requireUuidParam, idList } from "./menu-request-fields.js";

export function mountSectionRoutes(app: Hono, gated: GatedWork, log: Logger): void {
  const members = "/management-api/sections/:id/members";
  const member = `${members}/:memberId` as const;
  const sectionId = (c: Context) => requireUuidParam(c.req.param("id")!, "SectionId");
  const memberId = (c: Context) => requireUuidParam(c.req.param("memberId")!, "SectionMemberId");

  app.post(`${members}/products`, (c) =>
    run(c, log, async () => {
      const session = requireManagementSession(c);
      const id = sectionId(c);
      const body = await readJsonBody<{ productIds?: unknown }>(c);
      const productIds = idList(body.productIds, "productIds", "ProductId");
      return c.json(await gated(c, session, (tx) => addProducts(tx, id, productIds)));
    }),
  );
  app.delete(member, (c) =>
    run(c, log, async () => {
      const session = requireManagementSession(c);
      const id = sectionId(c);
      const held = memberId(c);
      await gated(c, session, (tx) => removeMember(tx, id, held));
      return c.body(null, 204);
    }),
  );
}
