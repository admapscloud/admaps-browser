// modules/admaps-browser/scripts/vfx.mjs
// ADMaps Browser — VFX: animated effects from admaps.cloud for Sequencer and Automated Animations.
//
// An effect is a handful of small webm files (a ranged one — a file per distance, an area one — a single file), a
// Sequencer key that never changes (adm.weapon.hook_chain.01) and its names in the module's languages. Downloaded, its
// files lie in Data under admaps/vfx/<id>/, and admaps/vfx/installed.json lists what is there — Data is shared by every
// world, and so is this list.
//
// The Sequencer database is built from what is installed, not from a list inside the module: the GM's browser copies
// the list into a world setting (vfxDb), every client registers the namespace «adm» from it — at load and again
// whenever the setting changes, so an effect downloaded mid-game plays for everybody without a reload.
//
// Automated Animations, when it is active: the GM's browser adds a preset per effect, named «ADM <the effect's name
// in the interface language>» — once. A preset of that name already there is left alone; one the GM deleted is not
// brought back (the world setting vfxMade remembers what was done).

import { MODULE_ID, token, fetchFile, loadVfx } from "./site.mjs";
import { L, esc } from "./text.mjs";
import { filePicker, putFile, route } from "./install.mjs";

export const VFX_DIR = "admaps/vfx";
const REG_FILE = "installed.json";
const NAMESPACE = "adm";
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_]{0,79}$/;
const FILE_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,159}\.webm$/;
const KEY_RE = /^adm(?:\.[a-z0-9_]+){2,4}$/;
const DEFAULT_TEMPLATE = [200, 200, 200];
const KINDS = ["ranged", "template", "token"];   // JB2A's: 200 px a square, the source and the target a square in from the edges

// ------------------------------------------------------------------ what is installed

let reg = null;

/** Is the list there. Asked through the file picker: a plain request for a missing file would be a 404 in the console. */
async function hasRegistry() {
  try {
    const r = await filePicker().browse("data", VFX_DIR);
    return (r?.files ?? []).some((f) => String(f).split("/").pop() === REG_FILE);
  } catch (_e) { return false; }   // no folder yet
}

/** { effects: { <id>: { key, kind, version, sig, tpl, files: {<k>: <file>}, name, names, aa, at } } } */
export async function vfxRegistry({ fresh = false } = {}) {
  if (reg && !fresh) return reg;
  let j = null;
  if (await hasRegistry()) {
    try {
      const res = await fetch(`${route(`${VFX_DIR}/${REG_FILE}`)}?t=${Date.now()}`, { cache: "no-store" });
      if (res.ok) j = await res.json();
    } catch (_e) { /* unreadable — as empty */ }
  }
  reg = j && typeof j === "object" && j.effects && typeof j.effects === "object" ? j : { effects: {} };
  return reg;
}

async function saveRegistry() {
  await putFile(`${VFX_DIR}/${REG_FILE}`, [JSON.stringify(reg)]);
}

/** What an effect's files are, in one line: a new version on the site reads differently from the one installed. */
export const sigOf = (it) => `${it.version ?? 1}:${Object.keys(it.files ?? {}).sort()
  .map((k) => `${k}=${it.files[k].crc32 ?? it.files[k].bytes ?? ""}`).join(",")}`;

/** "none" | "done" | "update" — the site's effect against the installed list (already read). */
export function fxState(it) {
  const have = reg?.effects?.[it.id];
  return !have ? "none" : have.sig === sigOf(it) ? "done" : "update";
}

// ------------------------------------------------------------------ those who watch (the open window)

const watchers = new Set();
/** Called whenever the installed list changed. Returns the way to stop. */
export function onVfxChange(fn) {
  watchers.add(fn);
  return () => watchers.delete(fn);
}
const changed = () => { for (const fn of watchers) try { fn(); } catch (e) { console.error(e); } };

// ------------------------------------------------------------------ downloading

/** An effect's files into Data, the list updated, the world told. onProgress(0…1). */
export async function installVfx(it, onProgress) {
  const files = Object.entries(it?.files ?? {});
  if (!ID_RE.test(String(it?.id)) || !KEY_RE.test(String(it?.key)) || !files.length
    || files.some(([, f]) => !FILE_RE.test(String(f?.file)))) throw new Error(L("err.broken"));
  const total = files.reduce((s, [, f]) => s + (Number(f.bytes) || 0), 0) || 1;
  let got = 0;
  for (const [, f] of files) {
    const res = await fetchFile(`/vfxfile/${it.id}/${f.file}`);
    const reader = res.body.getReader();
    const parts = [];
    let size = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      parts.push(value);
      size += value.length;
      got += value.length;
      onProgress?.(Math.min(1, got / total));
    }
    if (Number(f.bytes) > 0 && size !== Number(f.bytes)) throw new Error(L("err.broken"));
    await putFile(`${VFX_DIR}/${it.id}/${f.file}`, parts);
  }
  const r = await vfxRegistry({ fresh: true });
  r.effects[it.id] = {
    key: it.key, kind: KINDS.includes(it.kind) ? it.kind : "ranged", version: it.version ?? 1, sig: sigOf(it),
    // «token» — анимированный токен (папка «существа»): с ним приходят настройки токена, без них ролик не сойдётся с кольцом
    ...(it.kind === "token" ? { token: tokenSpec(it.token) } : {}),
    tpl: Array.isArray(it.sequencer?.template) ? it.sequencer.template.map(Number) : null,
    parts: it.sequencer?.parts && typeof it.sequencer.parts === "object" ? it.sequencer.parts : null,
    files: Object.fromEntries(files.map(([k, f]) => [k, f.file])),
    name: String(it.name ?? ""), names: it.names ?? {}, aa: it.aa ?? {}, at: Date.now(),
  };
  await saveRegistry();
  await publish();
  return {};
}

/** The installed list into the world (every client registers from it), the presets, the watchers. The GM's side. */
async function publish() {
  const r = await vfxRegistry();
  const db = Object.fromEntries(Object.entries(r.effects).map(([id, e]) =>
    [id, { key: e.key, kind: e.kind, tpl: e.tpl ?? null, parts: e.parts ?? null, files: e.files, names: e.names ?? {}, aa: e.aa ?? {} }]));
  if (game.user?.isGM) {
    const now = game.settings.get(MODULE_ID, "vfxDb") ?? {};
    if (JSON.stringify(now) !== JSON.stringify(db)) await game.settings.set(MODULE_ID, "vfxDb", db);
    await ensurePresets().catch((e) => console.warn("ADMaps Browser | Automated Animations presets:", e));
  }
  changed();
}

// ------------------------------------------------------------------ Sequencer

/**
 * The Sequencer entries of what the world has installed: { _templates, weapon: { hook_chain: { "01": … } }, … }.
 *
 * Most effects are one entry under their key. An effect of several parts — a rift on the ground in two variants and
 * the burst at its end, downloaded together — lists them in parts: { <key>: { files: { 05ft: <files key>, … } } } for a
 * ranged one, { <key>: { file: <files key> } } for a single video.
 */
function entriesOf(installed) {
  const out = { _templates: {} };
  const put = (key, value) => {
    // adm.weapon.hook_chain.01 → weapon → hook_chain → "01"
    const path = key.split(".").slice(1);
    let node = out;
    for (const part of path.slice(0, -1)) node = (node[part] && typeof node[part] === "object") ? node[part] : (node[part] = {});
    node[path.at(-1)] = value;
  };
  for (const [id, e] of Object.entries(installed ?? {})) {
    const names = Object.values(e?.files ?? {});
    if (!ID_RE.test(id) || !KEY_RE.test(String(e?.key)) || !names.length || names.some((f) => !FILE_RE.test(String(f)))) continue;
    const at = (f) => `${VFX_DIR}/${id}/${f}`;
    const tpl = Array.isArray(e.tpl) && e.tpl.length === 3 && e.tpl.every(Number.isFinite) ? e.tpl : DEFAULT_TEMPLATE;
    const ranged = (files) => {
      const name = `t${tpl.join("_")}`;
      out._templates[name] = tpl;
      return { _template: name, ...Object.fromEntries(Object.entries(files).map(([k, f]) => [k, at(f)])) };
    };
    if (e.parts && typeof e.parts === "object") {
      for (const [key, p] of Object.entries(e.parts)) {
        if (!KEY_RE.test(key) || !p || typeof p !== "object") continue;
        if (typeof p.file === "string") { if (e.files[p.file]) put(key, at(e.files[p.file])); continue; }
        const files = Object.fromEntries(Object.entries(p.files ?? {}).map(([k, fk]) => [k, e.files[fk]]).filter(([, f]) => f));
        if (Object.keys(files).length) put(key, ranged(files));
      }
      continue;
    }
    put(e.key, e.kind === "template" || e.kind === "token" ? at(e.files.file ?? names[0]) : ranged(e.files));
  }
  return out;
}

// Not before Sequencer says it is ready: its database is there earlier, but a namespace registered then makes every
// module that registers the same one afterwards warn «already registered». Until then the world's list just waits.
let sequencerReady = false;
Hooks.once("sequencerReady", () => { sequencerReady = true; registerVfx(); });

/**
 * Register the namespace «adm» in Sequencer from the world's list — the whole of it anew (Sequencer replaces a
 * namespace's entries). Every client: at Sequencer's ready and whenever the list changes.
 */
export async function registerVfx() {
  const DB = globalThis.Sequencer?.Database;
  if (!sequencerReady || !DB?.registerEntries) return false;
  let installed = {};
  try { installed = game.settings.get(MODULE_ID, "vfxDb") ?? {}; } catch (_e) { /* not registered yet */ }
  let entries = entriesOf(installed);
  // The owner's own module «ADMaps FX» (never published; on its way out) registers the same namespace from its own
  // folder. While it is active its entries stay underneath, so nothing it gives is lost when this one registers.
  // Its database is taken from its API without waiting: at load this runs inside Sequencer's «sequencerReady», and
  // Sequencer sets up the scene's persistent effects right after that call — an await here let them start before
  // «adm» held this list, and an effect keyed only here failed to load («Invalid Asset»). The import is only for an
  // older ADMaps FX without the API.
  // TODO: remove with the module.
  const fxModule = game.modules.get("admaps-fx");
  if (fxModule?.active) {
    let fxDb = fxModule.api?.database ?? null;
    if (!fxDb) {
      try {
        fxDb = (await import(foundry.utils.getRoute("modules/admaps-fx/scripts/admaps-fx.mjs")))?.ADMFX_DATABASE ?? null;
      } catch (_e) { /* as if it were not there */ }
    }
    if (fxDb) entries = foundry.utils.mergeObject(foundry.utils.deepClone(fxDb), entries);
  }
  const any = Object.keys(entries).some((k) => k !== "_templates");
  if (!any && !DB.entries?.[NAMESPACE]) return false;   // nothing of ours, nothing to replace
  try {
    // Sequencer 4 processes EVERY path ever flattened under the namespace (Database#_processEntries) — the paths of
    // a previous registration (a removed VFX, the old list) made it throw and leave «adm» empty. Drop them first.
    const pre = `${NAMESPACE}.`;
    if (Array.isArray(DB.flattenedEntries)) DB.flattenedEntries = DB.flattenedEntries.filter((e) => !String(e).startsWith(pre));
    if (Array.isArray(DB.flattenedEntriesAdvanced)) DB.flattenedEntriesAdvanced = DB.flattenedEntriesAdvanced.filter((e) => !String(e?.path ?? "").startsWith(pre));
    DB.registerEntries(NAMESPACE, entries, false, true);
    return true;
  } catch (e) {
    console.warn("ADMaps Browser | Sequencer:", e);
    return false;
  }
}

// ------------------------------------------------------------------ Automated Animations

const AA = "autoanimations";
export const aaActive = () => !!game.modules.get(AA)?.active
  && game.settings.settings.has(`${AA}.aaAutorec-range`) && game.settings.settings.has(`${AA}.aaAutorec-templatefx`);

/** «ADM <name>» — in the interface language when the effect has it, in English otherwise. */
export const presetName = (e) => `ADM ${e?.names?.[game.i18n.lang] || e?.names?.en || e?.name || ""}`.trim();

const SOUND_OFF = { enable: false, delay: 0, repeat: 1, repeatDelay: 250, startTime: 0, volume: 0.75 };
const STATIC_VIDEO = { dbSection: "static", menuType: "spell", animation: "curewounds", variant: "01", color: "blue", enableCustom: false, customPath: "" };
const SIDE_OPTIONS = {
  addTokenWidth: false, anchor: "0.5", contrast: 0, delay: 0, elevation: 1000, fadeIn: 250, fadeOut: 500, isMasked: false,
  isRadius: false, opacity: 1, repeat: 1, repeatDelay: 250, saturate: 0, size: 1, tint: false, tintColor: "#FFFFFF", zIndex: 1,
};
/** The parts every preset has and ours leaves off: the secondary, source and target animations, the sound alone. */
const sides = () => foundry.utils.deepClone({
  macro: { enable: false, playWhen: "0" },
  secondary: { enable: false, video: STATIC_VIDEO, sound: SOUND_OFF, options: { ...SIDE_OPTIONS, isRadius: true, isWait: false, size: 1.5 } },
  soundOnly: { sound: SOUND_OFF },
  source: { enable: false, video: STATIC_VIDEO, sound: SOUND_OFF, options: { ...SIDE_OPTIONS, isWait: true } },
  target: { enable: false, video: STATIC_VIDEO, sound: SOUND_OFF, options: { ...SIDE_OPTIONS, persistent: false, unbindAlpha: false, unbindVisibility: false } },
});

/** A preset's id, as Automated Animations makes its own. crypto.randomUUID wants a secure page — Foundry is often plain http. */
function uuid() {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** A preset as Automated Animations keeps it: the effect by its Sequencer key, the module's own defaults around it. */
function presetOf(e, label) {
  const id = uuid();
  if (e.aa?.menu === "templatefx") {
    return {
      id, label, menu: "templatefx", ...sides(),
      primary: {
        video: { dbSection: "templatefx", menuType: ["circle", "cone", "ray", "square"].includes(e.aa.shape) ? e.aa.shape : "circle",
          animation: "calllightning", variant: "01", color: "blue", enableCustom: true, customPath: e.key },
        sound: foundry.utils.deepClone(SOUND_OFF),
        options: {
          contrast: 0, delay: 0, elevation: 1000, isMasked: true, isWait: false, occlusionAlpha: 0.5, occlusionMode: "3", opacity: 1,
          persistent: false, persistType: "sequencerground", playbackRate: 1, removeTemplate: true, repeat: 1, repeatDelay: 250,
          rotate: 0, saturate: 0, scale: String(e.aa.scale ?? "1"), tint: false, tintColor: "#FFFFFF", zIndex: 1,
        },
      },
    };
  }
  return {
    id, label, menu: "range", ...sides(),
    levels3d: {
      type: "explosion",
      data: { color01: "#FFFFFF", color02: "#FFFFFF", spritePath: "modules/levels-3d-preview/assets/particles/dust.png" },
      sound: { enable: false },
      secondary: { enable: false, data: { color01: "#FFFFFF", color02: "#FFFFFF", spritePath: "modules/levels-3d-preview/assets/particles/dust.png" } },
    },
    primary: {
      video: { dbSection: "range", menuType: "weapon", animation: "arrow", variant: "regular", color: "regular", enableCustom: true, customPath: e.key },
      sound: foundry.utils.deepClone(SOUND_OFF),
      options: {
        contrast: 0, delay: 0, elevation: 1000, isReturning: false, isWait: false, onlyX: false, opacity: 1, playbackRate: 1,
        repeat: 1, repeatDelay: 250, saturate: 0, tint: false, tintColor: "#FFFFFF", zIndex: 1,
      },
    },
  };
}

/**
 * A preset an effect of several parts asks for (aa.presets[i]):
 *   { names, menu: "range", key, wait, elevation, secondary: { key, size, elevation } } — the projectile by its key and,
 *     once it is done (wait — ms, negative: that much before its end), the second animation at the target, size —
 *     its radius in squares;
 *   { names, menu: "ontoken", key, size, elevation, playOn, persistent } — one animation on a token: the target
 *     ("default") or the one who acts ("source"); persistent — it stays (loops) until taken off;
 *   { names, menu: "templatefx", key, shape, scale, elevation, persistent } — one animation on the area template.
 * elevation 0 puts it under the tokens (Automated Animations plays it a level below the one given).
 * Any of them may carry tint: "#rrggbb" — the preset comes tinted (a grey effect, e.g. slime, coloured by the Tint option);
 * with it, contrast and saturation (numbers) — the Tint option's other two fields (black slime: near-black + contrast).
 * An ontoken one may carry fixedRotation: true — it does not turn with the token (the system reads unbindRotation).
 * An ontoken one may carry tokenScale: N — sized to the token (width = token × 1.5 × N) instead of a radius in squares.
 */
function presetOfSpec(s, label) {
  const id = uuid();
  // tint: "#rrggbb" — пресет с окраской (Tint): серый эффект (слизь) красится в нужный цвет одним ключом Sequencer;
  // к окраске — contrast и saturation (поля Tint в AA): чёрная слизь — почти чёрный цвет + контраст, иначе выходит серой
  const tinted = (p) => {
    if (!/^#[0-9a-f]{6}$/i.test(String(s.tint ?? ""))) return p;
    Object.assign(p.primary.options, { tint: true, tintColor: s.tint });
    for (const k of ["contrast", "saturation"]) if (Number.isFinite(Number(s[k])) && s[k] !== null && s[k] !== "") p.primary.options[k] = Number(s[k]);
    return p;
  };
  const elev = (v) => (Number.isFinite(Number(v)) ? Number(v) : 1000);
  const video = (menu, key) => ({ ...(menu === "range"
    ? { dbSection: "range", menuType: "weapon", animation: "arrow", variant: "regular", color: "regular" }
    : { dbSection: "static", menuType: "spell", animation: "curewounds", variant: "01", color: "blue" }), enableCustom: true, customPath: key });
  const base = sides();
  if (s.menu === "templatefx") {
    const p = presetOf({ key: s.key, aa: { menu: "templatefx", shape: s.shape, scale: s.scale } }, label);
    p.id = id;
    // persistent — держится, пока лежит шаблон, и уходит вместе с ним
    Object.assign(p.primary.options, { elevation: elev(s.elevation), persistent: !!s.persistent,
      persistType: s.persistent ? "attachtemplate" : "sequencerground" });
    // вторая анимация на той же области (Water Pulse: каст поверх токенов + разлив под ними, с задержкой):
    // система играет её тем же размером, что основную (× size), в той же точке, со своей высотой и задержкой
    if (s.secondary && KEY_RE.test(String(s.secondary.key))) {
      p.secondary = {
        enable: true, video: video("ontoken", s.secondary.key), sound: foundry.utils.deepClone(SOUND_OFF),
        options: { ...SIDE_OPTIONS, elevation: elev(s.secondary.elevation), isRadius: true, isWait: false,
          size: Number(s.secondary.size) || 1, delay: Number(s.secondary.delay) || 0 },
      };
    }
    return tinted(p);
  }
  if (s.menu === "ontoken") {
    return tinted({
      id, label, menu: "ontoken", ...base,
      levels3d: presetOf({ key: s.key }, label).levels3d,
      primary: {
        video: video("ontoken", s.key), sound: foundry.utils.deepClone(SOUND_OFF),
        // tokenScale — размер пропорционально токену (не радиусом в клетках): ширина = токен × 1.5 × tokenScale (как в AA);
        // слизь на персонаже одинаково обнимает и мелкий, и огромный токен
        options: { ...SIDE_OPTIONS, elevation: elev(s.elevation), isRadius: !(Number(s.tokenScale) > 0), isWait: false, persistent: !!s.persistent, playbackRate: 1,
          playOn: ["default", "source", "target", "both"].includes(s.playOn) ? s.playOn : "default", size: Number(s.tokenScale) > 0 ? Number(s.tokenScale) : Number(s.size) || 1,
          unbindAlpha: false, unbindVisibility: false,
          // fixedRotation — не вращать с токеном (статус «в слизи»: потёки всегда вниз); читает система (jb2a.mjs)
          unbindRotation: !!s.fixedRotation },
      },
    });
  }
  const p = presetOf({ key: s.key }, label);
  p.id = id;
  const wait = Number(s.wait);
  Object.assign(p.primary.options, { elevation: elev(s.elevation), isWait: Number.isFinite(wait), delay: Number.isFinite(wait) ? wait : 0 });
  if (s.secondary && KEY_RE.test(String(s.secondary.key))) {
    p.secondary = {
      enable: true, video: video("ontoken", s.secondary.key), sound: foundry.utils.deepClone(SOUND_OFF),
      options: { ...SIDE_OPTIONS, elevation: elev(s.secondary.elevation), isRadius: true, isWait: false, size: Number(s.secondary.size) || 1 },
    };
  }
  return tinted(p);
}

/**
 * A preset for every installed effect that has none yet (the GM, Automated Animations active, the gear's switch on).
 * Each effect is dealt with once: a preset of its name already in the menu is the GM's own and is left as it is.
 * An effect of several parts may ask for several presets (aa.presets) — each is dealt with once in the same way.
 * Returns how many were added.
 */
export async function ensurePresets() {
  if (!game.user?.isGM || !aaActive() || !game.settings.get(MODULE_ID, "vfxPresets")) return 0;
  const installed = game.settings.get(MODULE_ID, "vfxDb") ?? {};
  const made = foundry.utils.deepClone(game.settings.get(MODULE_ID, "vfxMade") ?? {});
  const same = (a, b) => String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();
  // What is to be made: { mark (in vfxMade), menu, label, make() }.
  const todo = [];
  for (const [id, e] of Object.entries(installed)) {
    if (!KEY_RE.test(String(e?.key))) continue;
    if (e.kind === "token") continue;                        // анимированный токен — не анимация атаки, пресета AA нет
    if (Array.isArray(e.aa?.presets)) {
      e.aa.presets.forEach((s, i) => {
        const mark = `${id}#${i}`;
        if (made[mark] || !s || !KEY_RE.test(String(s.key)) || !["range", "ontoken", "templatefx"].includes(s.menu)) return;
        const label = presetName({ names: s.names });
        todo.push({ mark, menu: s.menu, label, make: () => presetOfSpec(s, label) });
      });
      continue;
    }
    if (made[id]) continue;
    const label = presetName(e);
    todo.push({ mark: id, menu: e.aa?.menu === "templatefx" ? "templatefx" : "range", label, make: () => presetOf(e, label) });
  }
  let added = 0, touched = false;
  for (const menu of ["range", "templatefx", "ontoken"]) {
    const mine = todo.filter((t) => t.menu === menu && t.label && t.label !== "ADM");
    const key = `aaAutorec-${menu}`;
    if (!mine.length || !game.settings.settings.has(`${AA}.${key}`)) continue;
    const now = game.settings.get(AA, key);
    const list = Array.isArray(now) ? foundry.utils.deepClone(now) : [];
    let grew = false;
    for (const t of mine) {
      if (list.some((p) => same(p?.label, t.label))) { made[t.mark] = "kept"; touched = true; continue; }
      const preset = t.make();
      list.push(preset);
      made[t.mark] = preset.id;
      grew = touched = true;
      added++;
    }
    if (grew) await game.settings.set(AA, key, list);
  }
  if (touched) await game.settings.set(MODULE_ID, "vfxMade", made);
  return added;
}

// ------------------------------------------------------------------ at load, and after signing in

let checking = null;

/**
 * The GM's browser, once the world is ready (and again after signing in):
 * the installed list into this world (it may have grown in another one), the presets; then, signed in and with
 * «Notify about new VFX» on, the site's shelf against the list — new effects are told about once, and with
 * «Auto-download new VFX» on (and the tier that opens them) they and the updates of the installed ones are downloaded.
 */
export function checkVfx() {
  checking ??= run().catch((e) => console.warn("ADMaps Browser | VFX:", e)).finally(() => { checking = null; });
  return checking;
}

async function run() {
  if (!game.user?.isGM) return;
  const r = await vfxRegistry({ fresh: true });
  if (Object.keys(r.effects).length) await publish();   // only ever adds: an unreadable list empties nothing
  if (!token() || !game.settings.get(MODULE_ID, "vfxNotify")) return;
  const shelf = await loadVfx().catch(() => null);
  if (!shelf?.items?.length) return;
  const shown = game.settings.get(MODULE_ID, "vfxSeen");
  const seen = shown && typeof shown === "object" ? { ...shown } : {};
  // «Soon» effects are not downloadable yet: neither told about nor fetched — they count as new
  // the day they open. To Big Boss (shelf.soonAccess) they are downloadable now — ready as the rest
  // (the owner, 20.11.2026).
  const ready = shelf.items.filter((it) => !it.soon || shelf.soonAccess);
  const fresh = ready.filter((it) => !r.effects[it.id] && !seen[it.id]);
  const stale = ready.filter((it) => r.effects[it.id] && r.effects[it.id].sig !== sigOf(it));
  // Told about once, however it goes from here.
  if (fresh.length) {
    for (const it of fresh) seen[it.id] = 1;
    await game.settings.set(MODULE_ID, "vfxSeen", seen);
  }
  // A long list (the first load: every effect is new) names four and counts the rest.
  const names = (list) => {
    const all = list.map((it) => esc(it.name));
    return all.length > 4 ? `${all.slice(0, 4).join(", ")} +${all.length - 4}` : all.join(", ");
  };
  if (shelf.access && game.settings.get(MODULE_ID, "vfxAuto") && (fresh.length || stale.length)) {
    const got = [];
    for (const it of [...fresh, ...stale]) {
      try { await installVfx(it); got.push(it); }
      catch (e) { console.warn(`ADMaps Browser | VFX «${it.name}»:`, e); }
    }
    if (got.length) ui.notifications.info(L("fx.autoDone", { n: got.length, names: names(got) }));
    else if (fresh.length) ui.notifications.info(L("fx.newOnes", { n: fresh.length, names: names(fresh) }));
  } else if (fresh.length) {
    ui.notifications.info(L("fx.newOnes", { n: fresh.length, names: names(fresh) }));
  }
}


// ------------------------------------------------------------------ animated tokens (kind "token", the «creature» folder)

/**
 * A token effect's settings: without them the video would not meet the token's ring the way it was drawn. scale —
 * the token's image scale (texture.scaleX/Y, the mirror kept), subject — ring.subject.scale (how the image sits in the
 * ring: its round cut on the inner edge of the ring's colour band), ring — the dynamic ring on, lockRotation — the
 * image does not turn with the token (drips hang down). Only when the effect names them: anchorX/anchorY — the image's
 * anchor (what point of the frame sits in the token's centre), width/height — the token's size in grid spaces.
 */
export function tokenSpec(t) {
  const num = (v, d, lo, hi) => (Number.isFinite(Number(v)) && Number(v) >= lo && Number(v) <= hi ? Number(v) : d);
  const out = { scale: num(t?.scale, 1, .1, 10), subject: num(t?.subject, 1, .1, 10), ring: t?.ring !== false, lockRotation: t?.lockRotation !== false };
  for (const [k, lo, hi] of TOKEN_EXTRA) {
    const v = t?.[k] == null ? null : num(t[k], null, lo, hi);
    if (v !== null) out[k] = v;
  }
  return out;
}

/** The optional settings: name, range, where the token keeps it. */
const TOKEN_EXTRA = [["anchorX", -1, 2, "texture.anchorX"], ["anchorY", -1, 2, "texture.anchorY"], ["width", .5, 20, "width"], ["height", .5, 20, "height"]];

const TOKEN_FLAG = "tokenFx";   // on the token: { id, was: { what the token had before } } — to give it back

/** An update that takes one of this module's flags off. Foundry 14 deletes a key by the `_del` value and warns about
 *  the old «-=» form on every update; 12–13 know only «-=». */
const unsetFlag = (key) => (Number(game.release?.generation) >= 14 && globalThis._del
  ? { [`flags.${MODULE_ID}.${key}`]: globalThis._del }
  : { [`flags.${MODULE_ID}.-=${key}`]: null });

/** The selected tokens on the scene, or a warning. */
function chosenTokens() {
  const list = (globalThis.canvas?.tokens?.controlled ?? []).map((t) => t.document).filter((d) => d?.isOwner);
  if (!list.length) ui.notifications.warn(L("fx.noToken"));
  return list;
}

/** The installed animated token onto the selected tokens: its video for the image, its settings for the rest. */
export async function applyTokenFx(it) {
  const e = (await vfxRegistry()).effects?.[it?.id];
  if (!e || e.kind !== "token") return 0;
  const file = e.files?.file ?? Object.values(e.files ?? {})[0];
  if (!FILE_RE.test(String(file))) return 0;
  const spec = tokenSpec(e.token ?? it.token);
  const docs = chosenTokens();
  for (const d of docs) {
    const sx = Math.sign(d.texture.scaleX || 1), sy = Math.sign(d.texture.scaleY || 1);
    const kept = d.getFlag(MODULE_ID, TOKEN_FLAG)?.was;   // already one of ours: the very first look stays the one to return to
    const extraNow = { anchorX: d.texture.anchorX, anchorY: d.texture.anchorY, width: d.width, height: d.height };
    const was = kept ? { ...extraNow, ...kept } : { src: d.texture.src, scaleX: d.texture.scaleX, scaleY: d.texture.scaleY,
      ring: d.ring.enabled, subject: d.ring.subject.scale, lockRotation: d.lockRotation, ...extraNow };
    // an effect that does not name a setting leaves the token's own — and gives back what the previous effect had changed
    const extra = Object.fromEntries(TOKEN_EXTRA.map(([k, , , path]) => [path, spec[k] ?? was[k]]));
    await d.update({
      ...extra,
      "texture.src": `${VFX_DIR}/${it.id}/${file}`, "texture.scaleX": sx * spec.scale, "texture.scaleY": sy * spec.scale,
      "ring.enabled": spec.ring, "ring.subject.scale": spec.subject, lockRotation: spec.lockRotation,
      [`flags.${MODULE_ID}.${TOKEN_FLAG}`]: { id: it.id, was },
    });
  }
  if (docs.length) ui.notifications.info(L("fx.applied", { n: docs.length }));
  return docs.length;
}

/** The selected tokens back to how they were before an animated token was put on them. */
export async function revertTokenFx() {
  const docs = chosenTokens();
  let n = 0;
  for (const d of docs) {
    const w = d.getFlag(MODULE_ID, TOKEN_FLAG)?.was;
    if (!w) continue;
    await d.update({
      ...Object.fromEntries(TOKEN_EXTRA.filter(([k]) => w[k] != null).map(([k, , , path]) => [path, w[k]])),
      "texture.src": w.src, "texture.scaleX": w.scaleX, "texture.scaleY": w.scaleY,
      "ring.enabled": w.ring, "ring.subject.scale": w.subject, lockRotation: w.lockRotation,
      ...unsetFlag(TOKEN_FLAG),
    });
    n++;
  }
  if (docs.length) ui.notifications.info(L("fx.reverted", { n }));
  return n;
}
