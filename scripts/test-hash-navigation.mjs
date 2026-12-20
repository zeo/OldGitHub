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
