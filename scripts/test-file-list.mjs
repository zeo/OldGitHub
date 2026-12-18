import assert from "node:assert/strict";
import test from "node:test";
import { getFileList } from "../src/adapters/repo-files.ts";
import { clearPageCache, loadPagePayload } from "../src/adapters/_page.ts";
import { withDom } from "./dom-helper.mjs";

const page = (oid) => `<script type="application/json">{"refInfo":{"name":"feature/x","listCacheKey":"v0:1","currentOid":"${oid}"}}</script>`;

test("reads the ref from the code page and the paths from tree-list", async (t) => {
  const prevFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = prevFetch; });
  const seen = [];
  globalThis.fetch = async (url) => {
    seen.push(url);
    if (url.includes("/tree-list/")) return Response.json({ paths: ["a.ts", "b/c.ts"] });
    return new Response(page("1".repeat(40)));
  };
  const files = await getFileList("octo", "hello", "/octo/hello/tree/feature/x/src");
  assert.deepEqual(files, { ref: "feature/x", paths: ["a.ts", "b/c.ts"] });
  assert.deepEqual(seen, ["https://github.com/octo/hello/tree/feature/x/src", `https://github.com/octo/hello/tree-list/${"1".repeat(40)}`]);
});

test("falls back to the git trees api when tree-list fails", async (t) => {
  const prevFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = prevFetch; });
  globalThis.fetch = async (url) => {
    if (url.includes("/tree-list/")) return new Response("{}", { status: 404 });
    if (url.startsWith("https://api.github.com/")) {
      return Response.json({ tree: [{ path: "src", type: "tree" }, { path: "src/x.ts", type: "blob" }] });
    }
    return new Response(page("2".repeat(40)));
  };
  const files = await getFileList("octo", "hello", "/octo/hello/blob/feature/x/a.ts");
  assert.deepEqual(files.paths, ["src/x.ts"]);
});

test("reports a page without refInfo", async (t) => {
  const prevFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = prevFetch; });
  globalThis.fetch = async () => new Response("<html></html>");
  await assert.rejects(getFileList("octo", "hello", "/octo/hello/tree/main"), /no refInfo/);
});

test("shares the code view's in-flight HTML and reuses it on repeated finder opens", async (t) => {
  const restore = withDom();
  const prevFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = prevFetch; clearPageCache(); restore(); });
  const upper = "/octo/finder/blob/Main/Foo.js";
  const lower = "/octo/finder/blob/main/foo.js";
  const oid = "3".repeat(40);
  const lowerOid = "4".repeat(40);
  const pageFor = (name, currentOid) => `<script type="application/json" data-target="react-app.embeddedData">${JSON.stringify({
    payload: { codeViewBlobLayoutRoute: { refInfo: { name, currentOid } } },
  })}</script>`;
  const seen = [];
  let release;
  const wait = new Promise((resolve) => { release = resolve; });
  globalThis.fetch = async (url, init) => {
    seen.push(url);
    assert.equal(init?.credentials, "include");
    if (url.endsWith("/tree-list/" + oid)) return Response.json({ paths: ["Foo.js"] });
    if (url.endsWith("/tree-list/" + lowerOid)) return Response.json({ paths: ["foo.js"] });
    if (url.endsWith(lower)) return new Response(pageFor("main", lowerOid));
    assert.ok(url.endsWith(upper), url);
    await wait;
    return new Response(pageFor("Main", oid));
  };

  const view = loadPagePayload(upper);
  const finder = getFileList("octo", "finder", upper);
  release();
  await view;
  assert.deepEqual(await finder, { ref: "Main", paths: ["Foo.js"] });
  assert.deepEqual(await getFileList("octo", "finder", upper), { ref: "Main", paths: ["Foo.js"] });
  assert.deepEqual(await getFileList("octo", "finder", lower), { ref: "main", paths: ["foo.js"] });
  assert.deepEqual(seen, [
    "https://github.com" + upper, "https://github.com/octo/finder/tree-list/" + oid,
    "https://github.com" + lower, "https://github.com/octo/finder/tree-list/" + lowerOid,
  ]);
  await assert.rejects(getFileList("octo", "finder", "//invalid.example/blob/Main/Foo.js"), /cross-origin/);
  assert.equal(seen.length, 4);
});
