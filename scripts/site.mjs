// modules/admaps-browser/scripts/site.mjs
// ADMaps Browser — the site's side: the three catalogues, sign-in by code, who is signed in.
//
// admaps.cloud lets any origin read its catalogues and its API by token (CORS without cookies: a Foundry page is
// a third party to the site, its cookie never comes along). The token is this device's own: Foundry asks the site
// for a short code, the person confirms it on admaps.cloud/link/ where they are signed in with Patreon, and the
// site hands the token out once (server/lib/device.mjs). It is kept in this browser only (a client setting).

export const MODULE_ID = "admaps-browser";
const TIMEOUT_MS = 15000;

export const base = () => String(game.settings.get(MODULE_ID, "server") || "https://admaps.cloud").replace(/\/+$/, "");
export const token = () => game.settings.get(MODULE_ID, "token") || "";
export const storedUser = () => game.settings.get(MODULE_ID, "user") || {};

async function call(path, { method = "GET", body, auth = true } = {}) {
  const headers = {};
  if (body) headers["content-type"] = "application/json";
  if (auth && token()) headers.authorization = `Bearer ${token()}`;
  const res = await fetch(base() + path, {
    method, headers, body: body ? JSON.stringify(body) : undefined, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  let data = null;
  try { data = await res.json(); } catch (_e) { /* not JSON — the status says it */ }
  return { status: res.status, data };
}

/** One of the site's catalogues: «catalog» (the maps), «tokens», «backdrops». */
async function get(name) {
  const res = await fetch(`${base()}/data/${name}.json`, { cache: "no-cache", signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/** The maps' releases alone, for the search of the scene map (scene-map/shop.mjs). */
export async function loadMaps() {
  const { releases } = await get("catalog");
  if (!Array.isArray(releases)) throw new Error("no releases");
  return releases;
}

/** The three shelves, each on its own: one failing does not take the others with it. Facets — the site's tag lists. */
export async function loadCatalogs() {
  const [maps, tokens, backdrops] = await Promise.allSettled([get("catalog"), get("tokens"), get("backdrops")]);
  const err = (r) => (r.status === "rejected" ? String(r.reason?.message ?? r.reason) : null);
  const list = (v) => (Array.isArray(v) ? v : []);
  return {
    maps: list(maps.value?.releases),
    tokens: list(tokens.value?.tokens),
    sets: list(tokens.value?.sets),
    backdrops: list(backdrops.value?.releases),
    facets: { maps: list(maps.value?.facets), tokens: list(tokens.value?.facets), backdrops: list(backdrops.value?.facets) },
    errors: { maps: err(maps), tokens: err(tokens), backdrops: err(backdrops) },
  };
}

/**
 * The effects' shelf (VFX): { access, soonAccess, minUsd, items, facets } — to a guest too: the site opened the section
 * to everyone on 30.11.2026 (access and soonAccess are false then). null — the site does not open it to this visitor (it
 * answers 404 then, as for an address that is not there). access — may he download them (the tier). A failed request
 * throws: «not open» and «no answer» are not the same thing.
 */
export async function loadVfx() {
  const r = await call("/api/vfx");
  if (r.status !== 200 || !Array.isArray(r.data?.items)) return null;
  return r.data;
}

// An effect's cover and demo: fetched here (with the device's token when there is one — they were behind it until the
// site opened them to everyone on 30.11.2026) and handed out as a blob: address, kept for the session (a new version
// has a new key).
const fxBlobs = new Map();
/** The address of an effect's «thumb.webp» | «cover.webp» | «demo.webm» for an <img> or a <video>; null — it did not come. */
export function fxMedia(r, name) {
  const key = `${r.id}/${name}?${r.v ?? ""}`;
  if (!fxBlobs.has(key)) {
    const v = r.v ? `?v=${encodeURIComponent(r.v)}` : "";
    fxBlobs.set(key, fetchFile(`/vfxmedia/${r.id}/${name}${v}`)
      .then((res) => res.blob())
      .then((b) => URL.createObjectURL(b))
      .catch(() => { fxBlobs.delete(key); return null; }));
  }
  return fxBlobs.get(key);
}

async function forget() {
  await game.settings.set(MODULE_ID, "token", "");
  await game.settings.set(MODULE_ID, "user", {});
}

/**
 * Who the visitor is — the site's /api/me as it is: signed in by this device's token, or a guest (the site answers a
 * guest too: the campaigns with their tiers, which the buttons and «Access» name). A token revoked on the site signs out.
 */
export async function fetchMe() {
  let r = await call("/api/me");
  if (r.status === 401 && token()) {
    await forget();
    r = await call("/api/me", { auth: false });
  }
  if (r.status !== 200 || !r.data) throw new Error(r.data?.message || `HTTP ${r.status}`);
  return r.data;
}

/** A code for this device: { device, code, verifyUrl, interval, expiresIn }. */
export async function startLogin() {
  const label = `Foundry ${game.version ?? ""} · ${location.host}`.replace(/\s+·/, " ·");
  const r = await call("/api/device/start", { method: "POST", body: { label }, auth: false });
  if (r.status !== 200 || !r.data?.code) throw new Error(r.data?.message || `HTTP ${r.status}`);
  // The page to confirm the code on — a web address, or none (the code alone is shown then).
  return { ...r.data, verifyUrl: /^https?:\/\//i.test(String(r.data.verifyUrl ?? "")) ? r.data.verifyUrl : null };
}

/** Has the code been confirmed on the site? { done, user } | { pending } | { error: denied | expired | failed }. */
export async function pollLogin(device) {
  const r = await call("/api/device/poll", { method: "POST", body: { device }, auth: false });
  if (r.status === 200 && r.data?.token) {
    await game.settings.set(MODULE_ID, "token", r.data.token);
    await game.settings.set(MODULE_ID, "user", r.data.user ?? {});
    return { done: true, user: r.data.user ?? {} };
  }
  if (r.status === 202 || r.status === 429) return { pending: true };
  if (r.status === 403) return { error: "denied" };
  if (r.status === 410) return { error: "expired" };
  return { error: "failed", message: r.data?.message || `HTTP ${r.status}` };
}

/**
 * What the site's download statistics learn with each download (the README says so): Foundry's version and this
 * module's — nothing else, no world, no address. As the body's `client` of /api/link, and as the query
 * (?foundry=…&module=…) of a file download; a site that does not record them passes them by.
 */
export function clientInfo() {
  return { foundry: String(game.version ?? ""), module: String(game.modules.get(MODULE_ID)?.version ?? "") };
}

/** A site path with clientInfo() in its query. */
function withClient(path) {
  const { foundry, module } = clientInfo();
  return `${path}${path.includes("?") ? "&" : "?"}${new URLSearchParams({ foundry, module })}`;
}

/**
 * A one-time link to a release's archive (the site's own /api/link, the picker's request): parts — the sets
 * (fv — the Foundry video with its scenes and props, fi — the stills, which then carry the scenes too), fmt — webm or
 * lite. { url, bytes, lite } | { error, message } (terms, tier, quota, rate, …).
 */
export async function mintLink(release, parts, fmt) {
  const r = await call("/api/link", { method: "POST", body: { release, parts, fmt, client: clientInfo() } });
  if (r.status === 200 && onSite(r.data?.url)) return r.data;
  return { error: r.data?.error || `http${r.status}`, message: r.data?.message || `HTTP ${r.status}` };
}

/** A path on the site itself (/d/…, /b/…): the device's token goes nowhere else. */
const onSite = (path) => /^\/(?!\/)/.test(String(path ?? ""));

/** The site's terms of use, accepted once (the picker asks for it before the first link). */
export async function acceptTerms() {
  const r = await call("/api/terms/accept", { method: "POST", body: {} });
  return r.status === 200;
}

/**
 * A purchase code from a Patreon post — the field on the site's «Your exclusives» (/api/code; the site takes it by this
 * device's token too). { release, title, already, codes } — codes: every release he now holds by a code or the 4K bonus;
 * or { error: auth | limit | retired | bad | failed }. A request that did not reach the site throws.
 */
export async function redeemCode(code) {
  const r = await call("/api/code", { method: "POST", body: { code: String(code ?? "").trim() } });
  if (r.status === 200 && r.data?.ok) return r.data;
  const said = ["auth", "limit", "retired", "bad"].includes(r.data?.error) ? r.data.error : "failed";
  return { error: r.status === 401 ? "auth" : r.status === 429 ? "limit" : said };
}

/** A file from the site by this device's token: an archive /d/…, a backdrop /b/…, tokens /t/…. The Response. */
export async function fetchFile(path) {
  if (!onSite(path)) throw new Error(`HTTP 400`);
  const res = await fetch(base() + withClient(path), {
    headers: token() ? { authorization: `Bearer ${token()}` } : {}, cache: "no-store",
  });
  if (!res.ok) {
    let text = "";
    try { text = (await res.text()).slice(0, 200); } catch (_e) { /* no body */ }
    throw Object.assign(new Error(text || `HTTP ${res.status}`), { status: res.status });
  }
  return res;
}

/** Sign out: the site forgets this device's token, and so does this browser. */
export async function signOut() {
  try { if (token()) await call("/api/device/signout", { method: "POST" }); } catch (_e) { /* offline — forget it here anyway */ }
  await forget();
}
