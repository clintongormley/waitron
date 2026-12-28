import type { Hono } from "hono";

/** The report of a box that did not start, and `both`: the report and the page together. */
export async function reportAndPage(app: Pick<Hono, "request">, language = "en-GB") {
  const read = async (path: string) => {
    const answer = await app.request(path, { headers: { "Accept-Language": language } });
    return { status: answer.status, body: await answer.text() };
  };
  const [page, report] = [await read("/"), await read("/recovery-api/report")];
  return { page, report: report.body, both: page.body + report.body };
}
