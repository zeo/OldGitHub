import assert from "node:assert/strict";
import test from "node:test";
import { withDom } from "./dom-helper.mjs";
import { openFileFinder } from "../src/views/file-finder.ts";

test("finder moves selection without rewriting unchanged rows, then resets on search", async (t) => {
  const restore = withDom('<button id="before">Before</button>');
  const previousFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = previousFetch; restore(); });

  const paths = Array.from({ length: 60 }, (_, i) => `dir/file-${i}.js`);
  globalThis.fetch = async (url) => url.includes("/tree-list/")
    ? Response.json({ paths })
    : new Response('<script type="application/json">{"refInfo":{"name":"main","currentOid":"finder-test"}}</script>');
  let frame;
  window.requestAnimationFrame = (cb) => { frame = cb; return 1; };
  const button = document.querySelector("#before");
  button.focus();
  let destination;
  openFileFinder("octo", "finder", "/octo/finder/tree/main", (path) => { destination = path; });
  await new Promise((resolve) => setImmediate(resolve));
  const input = document.querySelector(".oldgh-finder__input");
  const list = document.querySelector(".oldgh-finder__list");
  const key = (key) => input.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
  const search = (value) => { input.value = value; input.dispatchEvent(new Event("input")); frame(0); };
  const selected = () => [...list.children].filter((row) => row.getAttribute("aria-selected") === "true");
  assert.equal(list.children.length, 50);
  assert.deepEqual(selected(), [list.firstElementChild]);

  let writes = 0;
  for (const row of list.children) {
    const set = row.setAttribute.bind(row);
    row.setAttribute = (name, value) => { if (name === "aria-selected") writes++; set(name, value); };
  }
  key("ArrowUp");
  assert.deepEqual(selected(), [list.lastElementChild]);
  key("ArrowDown");
  assert.deepEqual(selected(), [list.firstElementChild]);
  assert.equal(writes, 4);

  search("no-such-result");
  key("ArrowDown"); key("Enter");
  assert.equal(destination, undefined);
  assert.deepEqual(selected(), []);
  search("file-59");
  assert.equal(list.children.length, 1);
  key("ArrowDown");
  assert.deepEqual(selected(), [list.firstElementChild]);
  key("Enter");
  assert.equal(destination, "/octo/finder/blob/main/dir/file-59.js");
  assert.equal(document.activeElement, button);
  assert.equal(document.querySelector(".oldgh-finder"), null);
});
