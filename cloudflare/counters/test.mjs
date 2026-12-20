import { DatabaseSync } from "node:sqlite";
import assert from "node:assert/strict";
import worker from "./worker.mjs";

const db = new DatabaseSync(":memory:");
const env = {
  COUNTS: {
    prepare(sql) {
      return {
        bind(...args) {
          return () => db.prepare(sql).run(...args);
        },
        run: () => db.exec(sql),
      };
    },
    batch(stmts) {
      for (const s of stmts) typeof s === "function" ? s() : s.run();
    },
  },
};
const origin = "https://drawingpro.app";
async function post(event, extra = {}, body = null) {
  const request = new Request(origin + "/_counts/event", {
    method: "POST",
    headers: {
      origin,
      "X-DrawingPro-Count": event,
      "User-Agent": "Mozilla/5.0 (iPhone) Mobile Safari/604.1",
      "CF-Connecting-IP": "192.0.2.1",
      ...extra,
    },
    body,
  });
  if (extra.origin === null) request.headers.delete("origin");
  request.cf = { country: "US" };
  return (await worker.fetch(request, env)).status;
}
for (const e of ["login", "drawing", "pageview", "pageview"])
  assert.equal(await post(e), 204);
assert.equal(await post("pageview", { "Sec-GPC": "1" }), 204);
assert.equal(await post("login", { origin: "https://example.org" }), 400);
assert.equal(await post("duration"), 400);
assert.equal(await post("drawing", {}, "extra"), 400);
const rows = db
  .prepare("SELECT metric,bucket,total FROM counts ORDER BY metric")
  .all();
assert.deepEqual(
  rows.map((r) => Object.values(r)),
  [
    ["browser", "Safari", 2],
    ["country", "US", 2],
    ["device", "Mobile", 2],
    ["drawing", "all", 1],
    ["login", "all", 1],
    ["pageview", "all", 2],
  ],
);
const same = { "Sec-Fetch-Site": "same-origin" };
assert.equal(await post("login", {}, ""), 204);
assert.equal(await post("login", { ...same, origin: "null" }, ""), 204);
assert.equal(await post("login", { ...same, origin: null }), 204);
assert.equal(await post("login", { origin: "null" }), 400);
assert.equal(await post("login", { origin: null }), 400);
assert.equal(
  await post("login", { ...same, origin: "https://example.org" }),
  400,
);
assert.equal(await post("login", { "Sec-Fetch-Site": "cross-site" }), 400);
assert.equal(await post("login", { "Content-Length": "0" }, "x"), 400);
assert.equal(
  db.prepare("SELECT total FROM counts WHERE metric='login'").get().total,
  4,
);
console.log("Counter checks passed");
