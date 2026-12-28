import { TOP_LEVEL_NON_REPO } from "@/router/resolve";
import { AdapterFailure } from "./index";

const TTL_MS = 30_000;
const MAX_ENTRIES = 50;
const cache = new Map<string, { html: Promise<string>; expires: number }>();
const pageHtmlCache = new Map<string, { html: Promise<string>; expires: number }>();
let firstLoad: { url: string; html: string; expires: number } | null = null;

function normalizedUrl(url: string): string {
  const u = new URL(url, "https://github.com");
  u.hash = "";
  u.searchParams.sort();
  // Only GitHub logins and repository names are case-insensitive.
  // Refs, file paths and opaque query values (e.g. cursors) must stay distinct.
  const parts = u.pathname.split("/");
  const owner = parts[1]?.toLowerCase();
  if (owner && !TOP_LEVEL_NON_REPO.has(owner)) {
    parts[1] = owner;
    if (parts[2]) parts[2] = parts[2].toLowerCase();
    u.pathname = parts.join("/");
  }
  return u.href;
}

// the hard-loaded document already is the html the first adapter would fetch for this url
export function keepFirstLoad(): void {
  firstLoad = { url: normalizedUrl(location.href), html: document.documentElement.outerHTML, expires: Date.now() + TTL_MS };
}

export function clearFirstLoad(): void {
  firstLoad = null;
}

export function clearPageCache(): void {
  cache.clear();
  pageHtmlCache.clear();
}

export function takeFirstLoad(url: string): string | null {
  if (!firstLoad || firstLoad.expires <= Date.now() || firstLoad.url !== normalizedUrl(url)) return null;
  const { html } = firstLoad;
  firstLoad = null;
  return html;
}

function pruneMap(map: Map<string, { html: Promise<string>; expires: number }>, now: number): void {
  for (const [k, entry] of map) if (entry.expires <= now) map.delete(k);
  while (map.size >= MAX_ENTRIES) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

// concurrent callers share one request; a failed request is not kept
export function fetchRepoPage(owner: string, repo: string): Promise<string> {
  const key = `${owner.toLowerCase()}/${repo.toLowerCase()}`;
  const now = Date.now();
  const cached = cache.get(key);
  if (cached && cached.expires > now) return cached.html;
  pruneMap(cache, now);

  const html = loadRepoPage(owner, repo);
  cache.set(key, { html, expires: now + TTL_MS });
  html.catch(() => cache.get(key)?.html === html && cache.delete(key));
  return html;
}

export function forgetRepoPage(owner: string, repo: string): void {
  const slug = `${owner.toLowerCase()}/${repo.toLowerCase()}`;
  cache.delete(slug);
  pageHtmlCache.delete(`https://github.com/${slug}`);
}

async function loadRepoPage(owner: string, repo: string): Promise<string> {
  const url = `https://github.com/${owner}/${repo}`;
  const kept = takeFirstLoad(url);
  if (kept) return kept;
  const resp = await fetch(url, {
    credentials: "include",
    headers: { Accept: "text/html" },
  });
  if (!resp.ok) {
    throw new AdapterFailure("fetchRepoPage", `${owner}/${repo} responded ${resp.status}`);
  }
  return resp.text();
}

export async function fetchPageHtml(url: string, { refresh = false } = {}): Promise<string> {
  const resolved = new URL(url, "https://github.com");
  if (resolved.origin !== "https://github.com") {
    throw new AdapterFailure("fetchPageDoc", `refusing cross-origin page fetch: ${resolved.origin}`);
  }

  const kept = takeFirstLoad(resolved.href);
  if (kept !== null) {
    // store first-load html so sibling adapters reading the same url in the same navigation don't refetch
    const key = normalizedUrl(resolved.href);
    const p = Promise.resolve(kept);
    pruneMap(pageHtmlCache, Date.now());
    pageHtmlCache.set(key, { html: p, expires: Date.now() + TTL_MS });
    return p;
  }
  const key = normalizedUrl(resolved.href);
  const now = Date.now();
  if (refresh) pageHtmlCache.delete(key);
  const cached = pageHtmlCache.get(key);
  if (cached && cached.expires > now) return cached.html;
  pruneMap(pageHtmlCache, now);

  const p = fetch(resolved.href, { credentials: "include", headers: { Accept: "text/html" } }).then((resp) => {
    if (!resp.ok) throw new AdapterFailure("fetchPageDoc", `${resolved.pathname} responded ${resp.status}`);
    return resp.text();
  });
  pageHtmlCache.set(key, { html: p, expires: now + TTL_MS });
  p.catch(() => pageHtmlCache.get(key)?.html === p && pageHtmlCache.delete(key));
  return p;
}

export async function fetchPageDoc(url: string): Promise<Document> {
  return parseRepoPage(await fetchPageHtml(url));
}

export async function loadPagePayload(url: string): Promise<unknown> {
  return readPagePayload(url, await fetchPageHtml(url));
}

// github sometimes leaves the script out of the page, but serves the same route data as json at the page's own url
export async function readPagePayload(url: string, html: string): Promise<unknown> {
  try {
    return extractEmbeddedPayload(parseRepoPage(html));
  } catch (err) {
    if (!(err instanceof AdapterFailure)) throw err;
    const payload = await fetchPageJson(url);
    if (!payload) throw err;
    return payload;
  }
}

export async function fetchPageJson(url: string): Promise<Record<string, unknown> | null> {
  try {
    const r = await fetch(new URL(url, "https://github.com").href, { credentials: "include", headers: { Accept: "application/json" } });
    if (!r.ok) return null;
    const j = (await r.json()) as unknown;
    return j && typeof j === "object" && !Array.isArray(j) ? (j as Record<string, unknown>) : null;
  } catch (err) {
    if (err instanceof TypeError || err instanceof SyntaxError) return null;
    throw err;
  }
}

// github's own previous and next links keep its cursor, which for tags is ?after=<tag>
export function pageLinks(doc: ParentNode): { prev: string | null; next: string | null } {
  const links = Array.from(doc.querySelectorAll(".pagination a[href], .paginate-container a[href]"));
  const find = (label: string): string | null => links.find((a) => a.textContent?.trim() === label)?.getAttribute("href") ?? null;
  return { prev: find("Previous"), next: find("Next") };
}

export function parseRepoPage(html: string): Document {
  return new DOMParser().parseFromString(html, "text/html");
}

export function extractEmbeddedPayload(doc: Document): unknown {
  const script = doc.querySelector<HTMLScriptElement>(
    'script[type="application/json"][data-target="react-app.embeddedData"]',
  );
  if (!script || !script.textContent) {
    throw new AdapterFailure("extractEmbeddedPayload", "react-app.embeddedData script not found");
  }
  try {
    return JSON.parse(script.textContent) as unknown;
  } catch (err) {
    throw new AdapterFailure("extractEmbeddedPayload", "invalid JSON in embeddedData", { cause: err });
  }
}
