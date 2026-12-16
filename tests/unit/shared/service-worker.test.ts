import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

/**
 * Runs the REAL public/sw.js in a fake worker scope (D92). The rule under test: the cache only ever
 * holds the static offline.html, offline.css, offline.js and three brand images, fetched without cookies — never a signed-in page.
 */
const ORIGIN = "https://app.test";
const OFFLINE_HTML = "<html><body>Você está sem internet</body></html>";

function worker(network: (request: Request) => Promise<Response>) {
  const handlers = new Map<string, (event: unknown) => void>();
  const store = new Map<string, Response>();
  const writes: string[] = [];
  const fetched: Request[] = [];
  const cache = {
    put: vi.fn(async (key: string | Request, res: Response) => {
      const k = typeof key === "string" ? key : new URL(key.url).pathname;
      writes.push(k);
      store.set(k, res);
    }),
    addAll: vi.fn(async (requests: Request[]) => {
      for (const r of requests) {
        fetched.push(r);
        await cache.put(r, await network(r));
      }
    }),
  };
  const caches = {
    open: vi.fn(async () => cache),
    keys: vi.fn(async () => ["izcool-offline-v2", "izcool-offline-v4"]),
    delete: vi.fn(async () => true),
    match: vi.fn(async (key: string) => store.get(key)?.clone()),
  };
  const fetch = vi.fn(async (input: Request | string) => {
    const request = typeof input === "string" ? new Request(new URL(input, ORIGIN)) : input;
    fetched.push(request);
    return network(request);
  });
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, fn: (event: unknown) => void) => handlers.set(type, fn),
    skipWaiting: vi.fn(async () => undefined),
    clients: { claim: vi.fn(async () => undefined) },
  };
  // The worker builds same-origin Requests from relative URLs.
  const LocalRequest = class extends Request {
    constructor(input: string | Request, init?: RequestInit) {
      super(typeof input === "string" ? new URL(input, ORIGIN) : input, init);
    }
  };
  runInNewContext(readFileSync("public/sw.js", "utf8"), { self, caches, fetch, Request: LocalRequest, Response, URL, Promise });

  async function install() {
    const waits: Promise<unknown>[] = [];
    handlers.get("install")!({ waitUntil: (p: Promise<unknown>) => waits.push(p) });
    await Promise.all(waits);
  }
  async function activate() {
    const waits: Promise<unknown>[] = [];
    handlers.get("activate")!({ waitUntil: (p: Promise<unknown>) => waits.push(p) });
    await Promise.all(waits);
  }
  /** null = the worker let the browser handle it (no respondWith). */
  async function request(path: string, init: RequestInit & { navigate?: boolean } = {}) {
    const box: { answer: Promise<Response> | null } = { answer: null };
    const req = new Request(`${ORIGIN}${path}`, init);
    if (init.navigate) Object.defineProperty(req, "mode", { value: "navigate" });
    handlers.get("fetch")!({ request: req, respondWith: (p: Promise<Response>) => (box.answer = p) });
    return box.answer ? await box.answer : null;
  }
  return { install, activate, request, writes, fetched, caches };
}

const online = async (request: Request) =>
  new URL(request.url).pathname === "/offline.html" ? new Response(OFFLINE_HTML, { headers: { "content-type": "text/html" } }) : new Response(`page ${new URL(request.url).pathname}`);
const offline = async (): Promise<Response> => {
  throw new TypeError("Failed to fetch");
};

describe("service worker (D92)", () => {
  it("installs only the static offline page and its own files, fetched without cookies", async () => {
    const sw = worker(online);
    await sw.install();
    expect(sw.writes).toEqual(["/offline.html", "/offline.css", "/offline.js", "/brand/izcool-pass-logo.svg", "/brand/izcool-pass-logo-negativo.svg", "/brand/zeca.svg"]);
    expect(sw.fetched.every((r) => r.credentials === "omit")).toBe(true);
  });

  it("serves signed-in pages from the network and never stores them", async () => {
    const sw = worker(online);
    await sw.install();
    const before = sw.writes.length;
    const page = await sw.request("/carteirinha", { navigate: true, headers: { cookie: "sb-x-auth-token=secret" } });
    expect(await page?.text()).toBe("page /carteirinha");
    expect(await sw.request("/instituicao/membros", { navigate: true })).not.toBeNull();
    expect(sw.writes.length).toBe(before);
  });

  it("shows the offline page when a page cannot load", async () => {
    let up = true;
    const sw = worker((r) => (up ? online(r) : offline()));
    await sw.install();
    up = false;
    expect(await (await sw.request("/carteirinha", { navigate: true }))?.text()).toContain("Você está sem internet");
    expect(await (await sw.request("/offline.css"))?.text()).toBe("page /offline.css");
    expect(await (await sw.request("/offline.js"))?.text()).toBe("page /offline.js");
  });

  it("leaves photos, logos, APIs and form posts to the browser", async () => {
    const sw = worker(online);
    for (const path of ["/api/fotos/1", "/api/logos/a/b.webp", "/_next/static/chunks/app.js", "/_next/static/css/app.css", "/manifest.webmanifest"]) {
      expect(await sw.request(path)).toBeNull();
    }
    expect(await sw.request("/instituicao/configuracoes", { method: "POST", body: "x" })).toBeNull();
    expect(sw.writes).toEqual([]);
  });

  it("drops caches of older versions on activate", async () => {
    const sw = worker(online);
    await sw.activate();
    expect(sw.caches.delete).toHaveBeenCalledWith("izcool-offline-v2");
    expect(sw.caches.delete).not.toHaveBeenCalledWith("izcool-offline-v4");
  });
});
