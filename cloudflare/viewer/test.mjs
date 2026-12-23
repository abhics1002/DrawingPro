import assert from "node:assert/strict";
import worker from "./worker.mjs";
const request = (id) =>
  new Request("https://drawingpro.app/_drawing", {
    headers: {
      "X-Drawing-Id": id,
      "X-Drawing-Key": "resource-key",
      cookie: "session=private",
      authorization: "Bearer private",
    },
  });
const file = { type: "excalidraw", elements: [] };
let calls = 0;
globalThis.fetch = async (url, options) => {
  calls++;
  assert.equal(url.hostname, "drive.usercontent.google.com");
  assert.equal(url.searchParams.get("resourcekey"), "resource-key");
  assert.deepEqual(options.headers, {});
  assert.equal(options.redirect, "error");
  return Response.json(file);
};
assert.equal((await worker.fetch(request("../foo"))).status, 404);
assert.equal(calls, 0);
const health = await worker.fetch(
  new Request("https://drawingpro.app/_drawing"),
);
assert.equal((await health.json()).status, "ready");
assert.equal(calls, 0);
const response = await worker.fetch(request("public_id"));
assert.equal(response.headers.get("Cache-Control"), "private, no-store");
assert.deepEqual(await response.json(), file);
for (const result of [
  new Response(null, { status: 403 }),
  new Response("<html>login</html>"),
  Response.json({ type: "other", elements: [] }),
  new Response("x", { headers: { "Content-Length": "17000000" } }),
]) {
  globalThis.fetch = async () => result;
  assert.equal((await worker.fetch(request("public_id"))).status, 404);
}
console.log("Public viewer checks passed");
