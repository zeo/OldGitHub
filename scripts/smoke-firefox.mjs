// Load the exact XPI using the same unsigned temporary-install path as about:debugging.
// All GitHub pages below are synthetic responses intercepted by the test browser.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:net";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
const xpi = resolve("oldgithub-v" + pkg.version + "-firefox.xpi");
const id = "oldgithub@rot.lt";
const listener = createServer().listen(0, "127.0.0.1");
await once(listener, "listening");
const port = listener.address().port;
await new Promise((ok) => listener.close(ok));
const driver = spawn("geckodriver", ["--host", "127.0.0.1", "--port", String(port)]);
driver.stdout.pipe(process.stdout);
driver.stderr.pipe(process.stderr);

const http = async (method, path, body) => {
  const r = await fetch("http://127.0.0.1:" + port + path, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: { "content-type": "application/json" },
    signal: AbortSignal.timeout(60000),
  });
  const reply = (await r.json()).value;
  if (!r.ok) throw new Error(method + " " + path + ": " + JSON.stringify(reply));
  return reply;
};
// signed-in repository pages whose html lacks the embedded data, so the extension has to read their json
const refInfo = { name: "main", currentOid: "1".repeat(40) };
const repoPages = new Map([
  ["/oldgh-fixture/app", { codeViewRepoRoute: {
    refInfo,
    tree: { items: [{ name: "home.ts", path: "home.ts", contentType: "file" }] },
    overview: {},
  } }],
  ["/oldgh-fixture/app/tree/main/src", { codeViewTreeRoute: {
    refInfo,
    path: "src",
    tree: { items: [{ name: "nested.ts", path: "src/nested.ts", contentType: "file" }] },
  } }],
]);
async function until(get, what, ms = 10000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const value = await get();
    if (value) return value;
    await delay(50);
  }
  throw new Error("Timed out waiting for " + what);
}

let session;
let socket;
try {
  await until(() => http("GET", "/status").then((s) => s.ready, () => false), "geckodriver");
  const started = await http("POST", "/session", {
    capabilities: { alwaysMatch: {
      browserName: "firefox",
      acceptInsecureCerts: false,
      webSocketUrl: true,
      "moz:firefoxOptions": {
        args: ["-headless"],
      },
    } },
  });
  session = "/session/" + started.sessionId;
  console.log("Firefox", started.capabilities.browserVersion);
  const post = (path, body) => http("POST", session + path, body);
  const js = (script) => post("/execute/sync", { script, args: [] });
  const installed = await post("/moz/addon/install", { path: xpi, temporary: true });
  assert.equal(installed, id);

  socket = new WebSocket(started.capabilities.webSocketUrl);
  await once(socket, "open");
  let next = 0;
  let fixtureError;
  const replies = new Map();
  const bidi = (method, params) => new Promise((ok, fail) => {
    const message = ++next;
    const timeout = setTimeout(() => {
      replies.delete(message);
      fail(new Error("BiDi timed out: " + method));
    }, 10000);
    replies.set(message, { ok, fail, timeout });
    socket.send(JSON.stringify({ id: message, method, params }));
  });
  socket.addEventListener("message", ({ data }) => {
    const msg = JSON.parse(data);
    const pending = replies.get(msg.id);
    if (pending) {
      replies.delete(msg.id);
      clearTimeout(pending.timeout);
      if (msg.type === "error") pending.fail(Object.assign(new Error(JSON.stringify(msg)), { code: msg.error }));
      else pending.ok(msg.result);
    }
    if (msg.method !== "network.beforeRequestSent" || !msg.params.isBlocked) return;
    const { request } = msg.params;
    const { hostname, pathname } = new URL(request.url);
    const payload = repoPages.get(pathname);
    const json = payload && request.headers.some((h) => h.name.toLowerCase() === "accept" && h.value.value === "application/json");
    const page = !!payload || ["/oldgithub-signed-out", "/new", "/oldgh-fixture/example"].includes(pathname);
    const body = json ? JSON.stringify({ payload }) : page
      ? '<!doctype html><meta charset="utf-8">' +
        (pathname === "/oldgithub-signed-out" ? "" : '<meta name="user-login" content="oldgh-fixture">') +
        '<title>Fixture</title><body><main id="native-fixture">Native page</main></body>'
      : 'Not found in fixture: ' + hostname + pathname;
    void bidi("network.provideResponse", {
      request: request.request,
      statusCode: page ? 200 : 404,
      headers: [{ name: "content-type", value: { type: "string", value: (json ? "application/json" : "text/html") + "; charset=utf-8" } }],
      body: { type: "string", value: body },
    }).catch((cause) => {
      // firefox can drop a page's background requests when the test navigates away, so nothing is left to answer
      if (!page && cause.code === "no such request") return;
      // Only label known synthetic paths, never a query string or arbitrary request path.
      const label = page || pathname === "/favicon.ico" || pathname === "/notifications/beacon/count"
        ? pathname : "/[other]";
      fixtureError ??= new Error("Could not serve Firefox fixture: " + hostname + label, { cause });
    });
  });
  await bidi("session.subscribe", { events: ["network.beforeRequestSent"] });
  await bidi("network.addIntercept", {
    phases: ["beforeRequestSent"],
    urlPatterns: ["github.com", "gist.github.com", "api.github.com", "github.githubassets.com"].map((hostname) => ({
      type: "pattern", protocol: "https", hostname,
    })),
  });

  async function visit(url) {
    if (fixtureError) throw fixtureError;
    await post("/url", { url });
    if (fixtureError) throw fixtureError;
  }

  await visit("https://github.com/oldgithub-signed-out");
  await until(() => js('return localStorage.getItem("oldgh:signed-out-cache") === "1" && !document.documentElement.hasAttribute("data-oldgh") && !!document.getElementById("native-fixture")'), "signed-out GitHub stays native");

  await visit("https://github.com/new");
  await until(() => js('return !!document.querySelector(".oldgh-header .oldgh-header__user") && !!document.getElementById("native-fixture")'), "GitHub classic header with native form body");
  await until(() => js('return !!document.querySelector("link[data-oldgh-stylesheet]")?.sheet'), "GitHub packaged stylesheet");

  // WebDriver may not navigate straight to an extension page. Open Options
  // through the handler used by the extension's existing GitHub links instead.
  const github = await http("GET", session + "/window");
  await until(() => js('if (!document.body || !document.querySelector(".oldgh-header__user")) return false; const link = document.createElement("button"); link.setAttribute("data-oldgh-open-options", ""); document.body.append(link); link.click(); link.remove(); return true;'), "GitHub menu is ready to open Options");
  const options = await until(async () => (await http("GET", session + "/window/handles")).find((h) => h !== github), "extension opens Options in a tab");
  await post("/window", { handle: options });
  await until(async () => /^moz-extension:\/\/[^/]+\/src\/options\/index\.html$/.test(await http("GET", session + "/url")), "Firefox Options route");
  // Don't inject automation into a privileged moz-extension page. Use the
  // public-facing theme menu in the content script and then reopen the fixture.
  await post("/window", { handle: github });
  await until(() => js('const menu = document.querySelector("[data-oldgh-theme-menu]"); const button = menu?.querySelector(\'button[data-theme="dark"]\'); if (!button) return false; menu.open = true; button.click(); return true;'), "GitHub theme menu is ready");
  await until(() => js('return document.documentElement.dataset.oldghTheme === "dark"'), "dark theme applied");
  await visit("https://github.com/new");
  await until(() => js('return document.documentElement.dataset.oldghTheme === "dark" && !!document.querySelector(".oldgh-header__logo")'), "theme survives reload");
  await visit("https://gist.github.com/oldgh-fixture/example");
  await until(() => js('return document.documentElement.dataset.oldghMounted === "gist-passthrough" && document.querySelector(".oldgh-header__logo")?.href === "https://github.com/" && !!document.getElementById("native-fixture")'), "Gist classic header with native body");

  for (const [path, file] of [["/oldgh-fixture/app", "home.ts"], ["/oldgh-fixture/app/tree/main/src", "src/nested.ts"]]) {
    await visit("https://github.com" + path);
    await until(() => js(`return !!document.querySelector('a[href="/oldgh-fixture/app/blob/main/${file}"]') && !document.querySelector(".oldgh-body-error")`), path + " renders without embedded data");
  }

  await post("/moz/addon/uninstall", { id });
  await visit("https://github.com/new");
  assert.equal(await js('return !!document.querySelector(".oldgh-header")'), false);
  console.log("Firefox temporarily installed exact XPI; background, settings, signed-out safety, GitHub, repository pages and Gist passed.");
} finally {
  socket?.close();
  if (session) await http("DELETE", session).catch(() => undefined);
  driver.kill();
}
