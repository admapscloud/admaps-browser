// modules/admaps-browser/scripts/install.mjs
// Downloading into Foundry. A release, a backdrop, a token or a whole set comes from admaps.cloud by this device's
// token and lands in Data exactly where the site's archive puts it: maps under _ADMaps/<Theme>/<Name>/ (with the shared
// _ADMaps/constructor tiles their scenes use), backdrops into the backdrops folder (_Backdrops), tokens into the tokens
// folder (_Tokens). A map's scenes are imported into the scene folder «ADMaps»: one for each JSON that is no other's
// variation (flags admaps-scene-switch: a variation names a JSON or the picture beside it). The first is opened.
//
// The archives are store-only zips with the sizes in every local header (the site's server/lib/zipstream.mjs): they
// are read as they arrive, one file at a time, and each file goes up to Foundry before the next is read — a big
// release never sits in memory whole.
//
// What was installed is written to the module's persistent storage (modules/admaps-browser/storage/installed.json):
// Data is shared by every world, and so is this list. A release put in by hand is found by its files.

import { MODULE_ID, mintLink, acceptTerms, fetchFile } from "./site.mjs";
import { L, esc } from "./text.mjs";

const REG_FILE = "installed.json";
const SCENE_FOLDER = "ADMaps";
const SWITCH = "admaps-scene-switch";

// ------------------------------------------------------------------ Foundry's files

/** Core's file picker: foundry.applications.apps in 13 and 14, the global in 12. */
export const filePicker = () => foundry.applications?.apps?.FilePicker?.implementation ?? globalThis.FilePicker;
const enc = (path) => path.split("/").map(encodeURIComponent).join("/");
export const route = (path) => foundry.utils.getRoute(enc(path));
const ext = (fmt) => (fmt === "webp" ? "webp" : "webm");

/** Is the file there (a request for its head; Data is served as it lies). */
export async function exists(path) {
  try {
    const res = await fetch(route(path), { method: "HEAD", cache: "no-store" });
    return res.ok;
  } catch (_e) { return false; }
}

const made = new Set();
/** The folder and every one above it; an existing one is fine. */
async function mkdirs(dir) {
  let cur = "";
  for (const part of dir.split("/").filter(Boolean)) {
    cur = cur ? `${cur}/${part}` : part;
    if (made.has(cur)) continue;
    try { await filePicker().createDirectory("data", cur, {}); }
    catch (e) { if (!/exist/i.test(String(e?.message))) throw e; }
    made.add(cur);
  }
}

/**
 * A path from outside (an archive's entry, a file name from the catalogue) as a plain relative path under Data, or
 * null: no backslashes, no drive, no leading slash, no «..» or «.» segments, no empty ones, not a folder. Core's server
 * keeps the FOLDER inside Data; the file's own name it takes as it comes — so nothing from the site names the path.
 */
export function safeRel(name) {
  const s = String(name ?? "");
  if (!s || s.includes("\\") || s.includes("\0") || /^[A-Za-z]:/.test(s) || s.startsWith("/") || s.endsWith("/")) return null;
  const parts = s.split("/");
  if (parts.some((p) => p === "" || p === "." || p === "..")) return null;
  return parts.join("/");
}

/** One file into Data: path relative to Data, the bytes as Blob parts. */
export async function putFile(path, parts) {
  if (safeRel(path) !== path) throw new Error(L("err.broken"));
  const cut = path.lastIndexOf("/");
  const dir = path.slice(0, cut);
  const name = path.slice(cut + 1);
  await mkdirs(dir);
  const r = await filePicker().upload("data", dir, new File(parts, name), {}, { notify: false });
  if (!r?.path) throw new Error(L("err.upload", { file: name }));
  return r.path;
}

// ------------------------------------------------------------------ the archive, as it arrives

const u16 = (b, o) => b[o] | (b[o + 1] << 8);
const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

/**
 * Read a store-only zip from a Response: each file whole, handed to onEntry(name, parts, size) before the next is
 * read; onBytes(n) — every chunk that came. The table of contents at the tail is read through, not used: the site
 * counts a download done only when its last byte is taken.
 */
export async function readZip(res, onEntry, onBytes) {
  const reader = res.body.getReader();
  let buf = new Uint8Array(0);
  const pull = async () => {
    const { value, done } = await reader.read();
    if (done) return false;
    onBytes?.(value.length);
    if (!buf.length) buf = value;
    else { const b = new Uint8Array(buf.length + value.length); b.set(buf); b.set(value, buf.length); buf = b; }
    return true;
  };
  const need = async (n) => { while (buf.length < n) if (!(await pull())) throw new Error(L("err.broken")); };
  for (;;) {
    await need(4);
    if (u32(buf, 0) !== 0x04034b50) break;   // the table of contents: no files after it
    await need(30);
    const flags = u16(buf, 6), method = u16(buf, 8), size = u32(buf, 18), nameLen = u16(buf, 26), extraLen = u16(buf, 28);
    if (method !== 0 || (flags & 8)) throw new Error(L("err.broken"));
    await need(30 + nameLen + extraLen);
    const name = new TextDecoder().decode(buf.subarray(30, 30 + nameLen));
    buf = buf.subarray(30 + nameLen + extraLen);
    const parts = [];
    let left = size;
    while (left > 0) {
      if (!buf.length && !(await pull())) throw new Error(L("err.broken"));
      const take = Math.min(left, buf.length);
      parts.push(buf.subarray(0, take));
      buf = buf.subarray(take);
      left -= take;
    }
    await onEntry(name, parts, size);
  }
  buf = new Uint8Array(0);
  while (await pull()) buf = new Uint8Array(0);
}

// ------------------------------------------------------------------ what is installed

let reg = null;
const regUrl = () => `${route(`modules/${MODULE_ID}/storage/${REG_FILE}`)}?t=${Date.now()}`;

/** { maps: {release: {fmt, dir, at}}, backdrops: {slug: {webp, webm}}, tokens: {key: path}, sets: {group: dir} }. */
export async function registry() {
  if (reg) return reg;
  try {
    const res = await fetch(regUrl(), { cache: "no-store" });
    reg = res.ok ? await res.json() : {};
  } catch (_e) { reg = {}; }
  if (!reg || typeof reg !== "object") reg = {};
  for (const k of ["maps", "backdrops", "tokens", "sets"]) reg[k] ??= {};
  return reg;
}

async function saveRegistry() {
  const file = new File([JSON.stringify(reg)], REG_FILE, { type: "application/json" });
  await mkdirs(`modules/${MODULE_ID}/storage`);
  await filePicker().uploadPersistent(MODULE_ID, "", file, {}, { notify: false });
}

/**
 * A version's name before 02.12.2026: its mark rode behind «~» (Boss~left), now behind «__» (Boss__left) — Foundry 14
 * on Windows refuses every path with «~». A release downloaded before has the old names in Data and in its scenes.
 */
const MARK_RE = /__([A-Za-z0-9_]+)$/;
export const legacySlug = (slug) => String(slug ?? "").replace(MARK_RE, "~$1");

/** The release's own folder, by the site's layout: _ADMaps/<theme — the first tag>/<name before «--»>. */
export function mapDir(r) {
  const v = r?.versions?.[0];
  if (!v?.slug) return null;
  return `_ADMaps/${v.tags?.[0] ?? ""}/${String(v.slug).split("--")[0]}`;
}

/** Is the release in Data, and how: { fmt, dir } | null. The list first; a release put in by hand — by its files. */
export async function probeMap(r) {
  const R = await registry();
  const v = r.versions?.[0];
  if (!v) return null;
  const known = R.maps[r.release];
  if (known && await exists(`${known.dir}/${v.slug}.${ext(known.fmt)}`)) return known;
  // Downloaded under the old names («~mark») — still there to open. Foundry 14 on Windows does not give such a file
  // out (its HEAD is a 400), so there the release counts as not downloaded: it comes anew under the new names.
  const old = legacySlug(v.slug);
  if (old !== v.slug && known && await exists(`${known.dir}/${old}.${ext(known.fmt)}`)) return { ...known, legacy: true };
  const dir = mapDir(r);
  for (const fmt of ["webm", "webp"]) {
    if (await exists(`${dir}/${v.slug}.${fmt}`)) return { fmt, dir, byHand: true };
    if ((old !== v.slug) && await exists(`${dir}/${old}.${fmt}`)) return { fmt, dir, byHand: true, legacy: true };
  }
  return null;
}

export async function probeBackdrop(r, kind, dir) {
  return r[kind] ? exists(`${dir}/${r[kind].file}`) : false;
}

export async function probeToken(r, dir) {
  return r.token?.file ? exists(`${dir}/${r.group}/${r.token.file}`) : false;
}

// ------------------------------------------------------------------ scenes

const safeDecode = (s) => { try { return decodeURIComponent(s); } catch (_e) { return s; } };
const fileName = (p) => safeDecode(String(p ?? "")).split("?")[0].split("/").pop();
/** A file's name without its extension: a JSON and the picture beside it share it, webm and webp alike. */
const stem = (p) => fileName(p).replace(/\.[^.]+$/, "");

/**
 * The world's scenes of a release that this module made (its flag — wherever they were moved since). A scene put in
 * by hand is the visitor's own: not opened, not repointed. «Open» makes a missing one anew in «ADMaps» (the owner,
 * 22.10.2026: a deleted one is made again there, to be moved on — not an old one found by its picture).
 */
export function scenesOf(r) {
  return game.scenes.filter((s) => s.getFlag(MODULE_ID, "release") === r.release);
}

async function sceneFolder() {
  const f = game.folders.find((x) => x.type === "Scene" && x.name === SCENE_FOLDER && !x.folder);
  return f ?? getDocumentClass("Folder").create({ name: SCENE_FOLDER, type: "Scene" });
}

/**
 * The scene JSONs to import, one scene each, the main one (opened by «Open») first. A JSON named by another's variations
 * belongs to that scene — as the JSON itself or as the picture beside it; a variation may have its own: Onyx Dragon Lair,
 * Fort Joy. Every JSON nobody names is a scene of its own (the owner, 02.11.2026). Main: the first that carries
 * variations, else the first. The order is the site's order of versions (the first is the release's own picture):
 * the archive comes sorted by name, a variation often first.
 */
function pickScenes(jsons, r) {
  const scenes = jsons.map((j) => {
    try {
      const data = JSON.parse(j.text);
      return data && typeof data === "object" && ("walls" in data || "background" in data) ? { ...j, data } : null;
    } catch (_e) { return null; }
  }).filter(Boolean);
  const order = (r.versions ?? []).map((v) => `${v.slug}.json`);
  // A scene exported under the old «fvtt-Scene-<name>.json» spelling is that version too (the site's retag says so).
  const rank = (j) => { const i = order.indexOf(fileName(j.path).replace(/^fvtt-Scene-/i, "")); return i < 0 ? order.length : i; };
  scenes.sort((a, b) => rank(a) - rank(b));
  const vars = (j) => {
    const list = j.data.flags?.[SWITCH]?.config?.variations;
    return Array.isArray(list) ? list : [];
  };
  const kids = (j) => {
    const named = new Set(vars(j).map((v) => stem(v?.file)));
    return scenes.filter((k) => k !== j && named.has(stem(k.path)));
  };
  const named = new Set(scenes.flatMap(kids));
  const roots = scenes.filter((j) => !named.has(j));
  const seen = new Set();
  const walk = (j) => { if (!seen.has(j)) { seen.add(j); kids(j).forEach(walk); } };
  roots.forEach(walk);
  // Variations naming each other, a ring with no way in: its first stands for it.
  for (const j of scenes) if (!seen.has(j)) { roots.push(j); walk(j); }
  const main = roots.find((j) => vars(j).length) ?? roots[0];
  return main ? [main, ...roots.filter((j) => j !== main)] : [];
}

/** Import a scene JSON into the folder «ADMaps» — the way core imports one (migrated to this core), its own thumbnail. */
async function importScene(r, data, fmt, key) {
  const folder = await sceneFolder();
  const cls = getDocumentClass("Scene");
  let src = foundry.utils.deepClone(data);
  try {
    if (typeof cls.fromImport === "function") src = game.scenes.fromCompendium(await cls.fromImport(src), { clearFolder: true });
  } catch (e) {
    // A scene from a newer core than this one: created as it is (core drops what it does not know).
    console.warn(`${MODULE_ID} | ${e.message}`);
  }
  delete src._id;
  delete src.thumb;   // the studio's world path; core draws its own on create
  src.folder = folder.id;
  src.navigation = false;
  delete src.active;
  foundry.utils.setProperty(src, `flags.${MODULE_ID}`, { release: r.release, fmt, scene: key });
  return cls.create(src);
}

/**
 * The release's scene JSONs in Data: the ones its download noted. Without them (put in by hand, or downloaded before
 * a release could have several scenes) — the pick of the JSONs in its folder as they are, named as it was made, not
 * always as the site's versions are now.
 */
async function findScenes(r, dir) {
  const read = async (path) => {
    try {
      const res = await fetch(route(path), { cache: "no-store" });
      return res.ok ? { path, text: await res.text() } : null;
    } catch (_e) { return null; }
  };
  const readAll = async (paths) => (await Promise.all(paths.map(read))).filter(Boolean);
  const noted = (await registry()).maps[r.release];
  const listed = pickScenes(await readAll(noted?.scenes ?? []), r);
  if (listed.length) return listed;
  let files = [];
  try { files = (await filePicker().browse("data", enc(dir))).files ?? []; } catch (_e) { /* no such folder */ }
  const paths = files.map(safeDecode).filter((p) => /\.json$/i.test(p));
  if (noted?.main && !paths.includes(noted.main)) paths.push(noted.main);
  return pickScenes(await readAll(paths), r);
}

const placing = new Map();   // release → its scenes being made (a second click must not make them twice)
const sceneKey = (s) => s.getFlag(MODULE_ID, "scene");

/**
 * The scenes of these JSONs that this world lacks are made; returns the main one's scene. A scene whose key is no JSON's
 * and no version's keeps its tokens when a JSON has its name: its version was renamed on the site (tags are in the file's
 * name, not in the scene's). A scene made before a release could have several carries no key; it is the JSON its name
 * tells apart, else the JSON «legacy», the main one the download noted back then — with no note at all, the main one now.
 */
function placeScenes(r, roots, fmt, legacy) {
  if (placing.has(r.release)) return placing.get(r.release);
  const run = (async () => {
    const have = scenesOf(r);
    const keys = new Set(roots.map((j) => stem(j.path)));
    const versions = new Set((r.versions ?? []).map((v) => v.slug));
    // A scene keyed by a version's old name («~mark», before 02.12.2026) is that version's scene, not a free one.
    const olds = new Set([...keys, ...versions].map(legacySlug));
    const free = have.filter((s) => !keys.has(sceneKey(s)) && !versions.has(sceneKey(s)) && !olds.has(sceneKey(s)));
    const own = legacy ?? stem(roots[0]?.path);
    const bearers = (s) => roots.filter((q) => q.data.name === s.name).length;
    let first = null;
    for (const [i, j] of roots.entries()) {
      const key = stem(j.path);
      let scene = have.find((s) => sceneKey(s) === key);
      if (!scene && (legacySlug(key) !== key)) {
        scene = have.find((s) => sceneKey(s) === legacySlug(key)) ?? null;
        if (scene) await scene.update({ [`flags.${MODULE_ID}.scene`]: key });
      }
      if (!scene) {
        const old = free.find((s) => s.name === j.data.name && (sceneKey(s) || key === own || bearers(s) === 1))
          ?? (key === own ? free.find((s) => !sceneKey(s) && !bearers(s)) : null);
        if (old) free.splice(free.indexOf(old), 1);
        try {
          if (old) { await old.update({ [`flags.${MODULE_ID}.scene`]: key }); scene = old; }
          else scene = await importScene(r, j.data, fmt, key);
        } catch (e) {
          if (!i) throw e;   // the main one is what was asked for; another's failure does not cost it
          console.warn(`${MODULE_ID} | ${j.path}: ${e.message}`);
        }
      }
      if (!i) first = scene;
    }
    return first;
  })().finally(() => placing.delete(r.release));
  placing.set(r.release, run);
  return run;
}

/** The release's scenes in this world — those missing imported from their JSONs in Data; then the main one opened. */
export async function openScene(r, info) {
  const main = (await registry()).maps[r.release]?.main;
  const placed = await placeScenes(r, await findScenes(r, info.dir), info.fmt, main ? stem(main) : undefined);
  // By the download's note first: the main one's JSON may be gone from Data, and its scene is still the one.
  const all = scenesOf(r);
  const noKey = all.find((s) => !sceneKey(s));
  const scene = (main && (all.find((s) => sceneKey(s) === stem(main)) || noKey)) || placed || noKey || all[0];
  if (!scene) throw new Error(L("err.noScene"));
  await scene.view();
  return scene;
}

/**
 * Other format, same scenes: what shows the release's versions points to the new files — the picture, the original and
 * the variations, the tiles (webm ↔ webp; lite is the same names). Each scene from its own format: Data and the list
 * are shared by every world, a scene may be behind them. Only to files that are there: not every version has both.
 */
async function repointScenes(r, dir, was, to) {
  const scenes = scenesOf(r);
  const moving = (s) => { const from = s.getFlag(MODULE_ID, "fmt") ?? was; return from && ext(from) !== ext(to); };
  // 02.12.2026: the site renamed the version marks «~mark» → «__mark». A scene still naming the old files follows them —
  // any extension: the picture, its JSON, a variation. The old files stay in Data beside (core gives a module no way to
  // delete a file; the caller names them).
  const renames = (r.versions ?? []).map((v) => [`${dir}/${legacySlug(v.slug)}.`, `${dir}/${v.slug}.`]).filter(([a, b]) => a !== b);
  const naming = (s) => renames.length > 0 && ((t) => renames.some(([a]) => t.includes(a)))(safeDecode(JSON.stringify(s._source)));
  const todo = scenes.filter((s) => moving(s) || naming(s));
  if (!todo.length) return;
  const there = await Promise.all(r.versions.map((v) => exists(`${dir}/${v.slug}.${ext(to)}`)));
  const slugs = r.versions.filter((_v, i) => there[i]).map((v) => v.slug);
  for (const scene of todo) {
    const from = scene.getFlag(MODULE_ID, "fmt") ?? was;
    const reformat = moving(scene);
    const swap = (s) => {
      let t = String(s ?? "");
      for (const [a, b] of renames) t = t.replaceAll(a, b);
      if (reformat) for (const sl of slugs) t = t.replaceAll(`${dir}/${sl}.${ext(from)}`, `${dir}/${sl}.${ext(to)}`);
      return t;
    };
    const upd = { [`flags.${MODULE_ID}`]: { release: r.release, fmt: to } };
    const onLevels = game.release?.generation >= 14;   // there a scene's pictures live on its levels
    if (!onLevels) {
      if (scene.background?.src) upd["background.src"] = swap(safeDecode(scene.background.src));
      if (scene.foreground) upd.foreground = swap(safeDecode(scene.foreground));
    }
    const cfg = scene.flags?.[SWITCH]?.config;
    if (cfg?.originalFile) upd[`flags.${SWITCH}.config.originalFile`] = swap(cfg.originalFile);
    if (Array.isArray(cfg?.variations)) {
      upd[`flags.${SWITCH}.config.variations`] = cfg.variations.map((v) => (typeof v?.file === "string" ? { ...v, file: swap(safeDecode(v.file)) } : v));
    }
    // the JSON whose surroundings are on the scene (ADMaps Tools' variations) — renamed with it
    const env = scene.flags?.[SWITCH]?.currentEnv;
    if (typeof env === "string" && swap(safeDecode(env)) !== safeDecode(env)) upd[`flags.${SWITCH}.currentEnv`] = swap(safeDecode(env));
    await scene.update(upd);
    if (onLevels) {
      const levels = [];
      for (const l of scene.levels ?? []) {
        const row = { _id: l.id };
        for (const side of ["background", "foreground"]) {
          const src = safeDecode(l[side]?.src ?? "");
          if (swap(src) !== src) row[`${side}.src`] = swap(src);
        }
        if (Object.keys(row).length > 1) levels.push(row);
      }
      if (levels.length) await scene.updateEmbeddedDocuments("Level", levels);
    }
    const tiles = [];
    for (const t of scene.tiles ?? []) {
      const src = safeDecode(t.texture?.src ?? "");
      const next = swap(src);
      if (next !== src) tiles.push({ _id: t.id, "texture.src": next });
    }
    if (tiles.length) await scene.updateEmbeddedDocuments("Tile", tiles);
  }
}

// ------------------------------------------------------------------ downloading

/** The site's refusals, in the module's words. */
const REFUSALS = { tier: "err.tier", quota: "err.quota", rate: "err.rate", concurrent: "err.concurrent", syncing: "err.syncing", missing: "err.missing", hidden: "err.missing", toobig: "err.toobig" };
const refusal = (r) => new Error(REFUSALS[r.error] ? L(REFUSALS[r.error]) : (r.message || r.error));

/** The terms of use, once: their page on the site, and «Accept» here. */
async function askTerms(base) {
  const { DialogV2 } = foundry.applications.api;
  const ok = await DialogV2.confirm({
    window: { title: L("terms.title") },
    content: `<p>${esc(L("terms.body"))}</p><p><a href="${esc(`${base}/terms/`)}" target="_blank" rel="noopener">${esc(L("terms.read"))}</a></p>`,
    yes: { label: L("terms.accept") },
    no: { label: L("cancel") },
    rejectClose: false,
  });
  return ok ? acceptTerms() : false;
}

/**
 * A release into Data and its scenes into the world. fmt — webm | lite | webp, as the visitor may have it (see the
 * caller); onProgress(0..1). Returns { fmt, dir } — what was installed.
 */
export async function installMap(r, { fmt, base, onProgress }) {
  const was = await probeMap(r);   // before the new files land: a release by hand is known by them
  const parts = fmt === "webp" ? ["fi"] : ["fv"];
  let link = await mintLink(r.release, parts, fmt === "lite" ? "lite" : "webm");
  if (link.error === "terms") {
    if (!(await askTerms(base))) return null;
    link = await mintLink(r.release, parts, fmt === "lite" ? "lite" : "webm");
  }
  if (link.error) throw refusal(link);
  const res = await fetchFile(link.url);
  const total = link.bytes || Number(res.headers.get("content-length")) || 0;
  let got = 0;
  const first = r.versions[0].slug;
  let dir = null;   // the release's folder as the archive has it (by its first version's file)
  const jsons = [];
  await readZip(res, async (name, data) => {
    // The license sits at the archive's root; here — in the release's own folder, not in Data's. Every entry stays
    // under _ADMaps/: an archive naming anything else is not the site's.
    const path = safeRel(name.includes("/") ? name : `${dir ?? mapDir(r)}/${name}`);
    if (!path || !path.startsWith("_ADMaps/")) throw new Error(L("err.broken"));
    if (!dir && path.slice(path.lastIndexOf("/") + 1).startsWith(`${first}.`)) dir = path.slice(0, path.lastIndexOf("/"));
    if (/\.json$/i.test(path)) jsons.push({ path, text: await new Blob(data).text() });
    await putFile(path, data);
  }, (n) => { got += n; onProgress?.(total ? Math.min(1, got / total) : 0); });
  dir ??= mapDir(r);

  // What came: lite only when the site had light copies to give.
  const installed = fmt === "webp" ? "webp" : link.lite ? "lite" : "webm";
  const roots = pickScenes(jsons, r);
  const R = await registry();
  const noted = R.maps[r.release]?.main;
  R.maps[r.release] = { fmt: installed, dir, main: roots[0]?.path ?? null, scenes: roots.map((j) => j.path), at: Date.now() };
  await saveRegistry();
  // The scenes already in this world keep their tokens: only their pictures move to the new files.
  await repointScenes(r, dir, was?.fmt, installed);
  await placeScenes(r, roots, installed, noted ? stem(noted) : undefined);
  await noteLeftovers(r, dir);
  return { fmt: installed, dir };
}

/**
 * The files the release had under its old names («~mark», before 02.12.2026) are still in its folder: the download
 * brought the new ones and the scenes moved to them, but core gives a module no way to delete a file. The visitor is
 * told how many and where (a folder listing shows them even where Foundry 14 for Windows does not give them out).
 */
async function noteLeftovers(r, dir) {
  const olds = new Set((r.versions ?? []).filter((v) => legacySlug(v.slug) !== v.slug).map((v) => legacySlug(v.slug)));
  if (!olds.size) return;
  const found = [];
  const look = async (d, depth) => {
    let res = null;
    try { res = await filePicker().browse("data", enc(d)); } catch (_e) { return; }
    for (const f of res?.files ?? []) if (olds.has(stem(f))) found.push(safeDecode(f));
    if (depth > 0) for (const sub of res?.dirs ?? []) await look(safeDecode(sub), depth - 1);
  };
  await look(dir, 1);
  if (found.length) {
    console.info(`${MODULE_ID} | old files of «${r.release}», no longer used:`, found);
    ui.notifications.info(L("renamedLeftovers", { release: r.title ?? r.release, n: found.length, dir }), { permanent: true });
  }
}

/** A backdrop's file (webp or webm) into the backdrops folder. */
export async function installBackdrop(r, kind, dir, onProgress) {
  const f = r[kind];
  const name = safeRel(f.file);
  if (!name || name.includes("/")) throw new Error(L("err.broken"));   // a file name, nothing more
  const res = await fetchFile(`/b/${encodeURIComponent(r.backdrop)}/${encodeURIComponent(name)}`);
  const blob = await streamed(res, f.bytes, onProgress);
  const path = await putFile(`${dir}/${name}`, [blob]);
  const R = await registry();
  R.backdrops[r.backdrop] = { ...(R.backdrops[r.backdrop] ?? {}), [kind]: path };
  await saveRegistry();
  return path;
}

/** One token with its portrait (key) or a whole set (group), into the tokens folder as the site lays them out. */
export async function installTokens({ key = null, group = null }, dir, onProgress) {
  const res = await fetchFile(key ? `/t/one/${key}.zip` : `/t/set/${group}.zip`);
  const total = Number(res.headers.get("content-length")) || 0;
  let got = 0;
  await readZip(res, async (name, data) => {
    // Under the tokens folder only: the site's _Tokens/ is dropped, the rest must be a plain relative path.
    const rel = safeRel(name.replace(/^_Tokens\//, ""));
    if (!rel) throw new Error(L("err.broken"));
    await putFile(`${dir}/${rel}`, data);
  }, (n) => { got += n; onProgress?.(total ? Math.min(1, got / total) : 0); });
  const R = await registry();
  if (key) R.tokens[key] = dir;
  else R.sets[group] = dir;
  await saveRegistry();
}

/** A whole response as one Blob, counting as it comes. */
async function streamed(res, total, onProgress) {
  const reader = res.body.getReader();
  const parts = [];
  let got = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.length;
    onProgress?.(total ? Math.min(1, got / total) : 0);
  }
  return new Blob(parts);
}
