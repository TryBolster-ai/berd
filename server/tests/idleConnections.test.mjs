import assert from "node:assert/strict";
import http from "node:http";
import { after, before, test } from "node:test";
import { startServer } from "./helpers.mjs";

let hq;
before(async () => {
  hq = await startServer();
});
after(() => hq.close());

test("an idle connection outlives the ten minutes that the load balancer keeps it", async (t) => {
  const agent = new http.Agent({ keepAlive: true });
  t.after(() => agent.destroy());
  const headers = await new Promise((resolve, reject) =>
    http
      .get(`${hq.base}/health`, { agent }, (res) => {
        res.resume();
        resolve(res.headers);
      })
      .on("error", reject),
  );
  const [, seconds] = headers["keep-alive"].match(/timeout=(\d+)/);
  // `idle_timeout` in docs/BOLSTER_HQ_HANDOFF.md.
  assert.ok(Number(seconds) > 600, headers["keep-alive"]);
});
