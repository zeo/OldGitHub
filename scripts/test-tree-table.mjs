import assert from "node:assert/strict";
import test from "node:test";
import { withDom } from "./dom-helper.mjs";
import { hydrateTreeTable, renderTreeTable } from "../src/views/_tree-table.ts";

test("tree hydration sanitizes each repeated commit label once without merging different links", async (t) => {
  t.after(withDom());
  const originalFetch = globalThis.fetch;
  const createElement = document.createElement.bind(document);
  let parses = 0;
  document.createElement = (name, ...args) => {
    if (name === "template") parses++;
    return createElement(name, ...args);
  };
  t.after(() => { globalThis.fetch = originalFetch; });
  const ctx = { owner: "octo", repo: "app", branch: "main", basePath: "" };
  const names = ["a.ts", "b.ts", "c.ts", "d.ts"];
  const host = "https://github.com/octo/app/commit/";
  const markup = (oid) => `<a href="${host}${oid}" data-oldgh-test="hide">Commit &amp; check</a>`;
  globalThis.fetch = async (url) => {
    assert.equal(url, "https://github.com/octo/app/tree-commit-info/main");
    return Response.json({ entries: {
      "a.ts": { shortMessageHtmlLink: { value: markup("one") } },
      "b.ts": { shortMessageHtmlLink: { value: markup("one") } },
      "c.ts": { shortMessageHtmlLink: { value: markup("two") } },
    } });
  };
  const root = document.createElement("div");
  root.innerHTML = renderTreeTable(ctx, names.map((name) => ({ name, path: name, isDirectory: false })));
  await hydrateTreeTable(root, ctx);
  const cells = [...root.querySelectorAll("[data-msg]")];
  const links = cells.slice(0, 3).map((cell) => cell.querySelector("a"));
  assert.deepEqual(links.map((link) => link.getAttribute("href")), [
    "/octo/app/commit/one", "/octo/app/commit/one", "/octo/app/commit/two",
  ]);
  assert.ok(links.every((link) => link.textContent === "Commit & check" && !link.hasAttribute("data-oldgh-test")));
  assert.equal(cells[3].textContent, "—");
  assert.equal(parses, 2);
});
