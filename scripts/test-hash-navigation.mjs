import assert from "node:assert/strict";
import test from "node:test";
import { withDom } from "./dom-helper.mjs";
import { dispatchRoute } from "../src/router/dispatch.ts";

const repo = "https://github.com/octocat/app";
const compare = (ref, hash = "") => new URL(repo + "/compare/main..." + ref + hash);

test("deferred hash scrolling cannot affect a newer comparison view", async (t) => {
  t.after(withDom("<!doctype html><main></main>", repo));
  t.mock.method(globalThis, "fetch", async (url) => {
    if (url === repo || String(url).endsWith(".diff")) return new Response("");
    assert.equal(url, "https://api.github.com/repos/octocat/app");
    return Response.json({ full_name: "octocat/app", stargazers_count: 0 });
  });

  const pending = new Map();
  let id = 0;
  t.mock.method(window, "setTimeout", (fn, delay) => {
    pending.set(++id, { fn, delay });
    return id;
  });
  t.mock.method(window, "clearTimeout", (id) => pending.delete(id));
  const runTimer = (delay) => {
    const entry = Array.from(pending).find(([, timer]) => timer.delay === delay);
    assert.ok(entry, "Missing scheduled " + delay + "ms hash retry");
    pending.delete(entry[0]);
    entry[1].fn();
  };
  const scrolls = [];
  const addTarget = (name, view) => {
    const target = document.createElement("div");
    target.id = name;
    target.scrollIntoView = () => scrolls.push(view);
    const body = document.querySelector(".oldgh-repo-compare");
    assert.ok(body);
    body.append(target);
  };

  await dispatchRoute(compare("first", "#reused"));
  await dispatchRoute(compare("second"));
  addTarget("reused", "stale-first-retry");
  runTimer(80);

  await dispatchRoute(compare("third", "#reused"));
  runTimer(80); // The target does not exist yet; schedule the second retry.
  await dispatchRoute(compare("fourth"));
  addTarget("reused", "stale-second-retry");
  runTimer(400);

  await dispatchRoute(compare("fifth", "#current"));
  addTarget("current", "active-route");
  runTimer(80);

  assert.deepEqual(scrolls, ["active-route"]);
});

test("rendered Markdown deep links resolve an encoded heading without losing literal IDs", async (t) => {
  const page = repo + "/blob/main/guide.md";
  t.after(withDom("<!doctype html><main></main>", repo));
  const headings = ["įvadas", "a+b & c", "café", "caf%C3%A9", "100%"];
  t.mock.method(globalThis, "fetch", async (url) => {
    if (url === repo) return new Response("");
    if (url === "https://api.github.com/repos/octocat/app") return Response.json({ full_name: "octocat/app" });
    assert.equal(url, page);
    const embedded = JSON.stringify({ payload: {
      codeViewBlobLayoutRoute: { refInfo: { name: "main" }, path: "guide.md", blob: {} },
      "codeViewBlobLayoutRoute.StyledBlob": { rawLines: ["# Guide"] },
      codeViewBlobRoute: { richText: headings.map((id) => `<h2 id="${id}">Heading</h2>`).join("") },
    } });
    return new Response(`<script type="application/json" data-target="react-app.embeddedData">${embedded}</script>`);
  });
  const targets = [];
  t.mock.method(HTMLElement.prototype, "scrollIntoView", function () { targets.push(this.id); });

  for (const hash of ["#%C4%AFvadas", "#a+b%20%26%20c", "#caf%C3%A9", "#100%"]) {
    await dispatchRoute(new URL(page + hash));
  }
  assert.deepEqual(targets, ["įvadas", "a+b & c", "caf%C3%A9", "100%"]);
});
