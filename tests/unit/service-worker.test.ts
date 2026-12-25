/** Runs public/sw.js against a fake Cache Storage. */
import { runInNewContext } from "node:vm";
import { eq, ok, run, src } from "./_state-harness";

type Handler = (event: Record<string, unknown>) => void;

function boot(network: () => Promise<Response>) {
  const handlers: Record<string, Handler> = {};
  const stores = new Map<string, Map<string, Response>>();
  const key = (r: string | { url: string }) => (typeof r === "string" ? r : new URL(r.url).pathname);
  const caches = {
    open: async (name: string) => {
      const store = stores.get(name) ?? new Map<string, Response>();
      stores.set(name, store);
      return {
        addAll: async (urls: string[]) => urls.forEach((u) => store.set(u, new Response(`precached ${u}`))),
        put: async (r: { url: string }, res: Response) => void store.set(key(r), res),
      };
    },
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
    match: async (r: string | { url: string }) =>
      [...stores.values()].map((s) => s.get(key(r))).find(Boolean),
  };
  const self = {
    addEventListener: (type: string, h: Handler) => { handlers[type] = h; },
    location: { origin: "https://x.test" }, skipWaiting: async () => {}, clients: {},
  };
  runInNewContext(src("public", "sw.js"), { self, caches, fetch: network, URL, Response, Promise });

  const dispatch = async (type: string, event: Record<string, unknown>) => {
    let result: unknown;
    handlers[type]({ ...event, waitUntil: (p: unknown) => { result = p; }, respondWith: (p: unknown) => { result = p; } });
    const value = await result;
    await new Promise((r) => setTimeout(r, 0)); // let the background cache.put finish
    return value as Response;
  };
  const get = (path: string, mode = "no-cors") =>
    dispatch("fetch", { request: { method: "GET", url: `https://x.test${path}`, mode } });
  return { dispatch, get, caches };
}

const CHUNK = "/_next/static/a.js";

run("service worker", [
  ["a failed asset is not cached, a good one is", async () => {
    let status = 503;
    const sw = boot(async () => new Response("x", { status }));
    await sw.get(CHUNK);
    ok(!(await sw.caches.match(CHUNK)), "503 was cached");
    status = 200;
    await sw.get(CHUNK);
    ok(Boolean(await sw.caches.match(CHUNK)), "200 was not cached");
  }],
  ["offline navigation after logout still shows the offline page", async () => {
    const sw = boot(async () => { throw new Error("offline"); });
    await sw.dispatch("install", {});
    await sw.dispatch("message", { data: "CLEAR_CACHE" });
    eq(await (await sw.get("/dashboard", "navigate")).text(), "precached /offline", "offline page");
  }],
]);
