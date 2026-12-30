// ADMaps Browser, the scene map — what the catalogue of admaps.cloud gives to the search: the tags of the maps the world
// has, and the maps that suit what is typed and that the world does not have yet. The catalogue is loaded once, when the
// search is first used; the text itself is not sent anywhere.

import { MODULE_ID, loadMaps } from "../site.mjs";
import { mapOf } from "./compat.mjs";
import { search } from "./search.mjs";

const MAX = 3;
const MIN_LETTERS = 2;             // one letter suits almost any map

let maps = [];
let byName = new Map();            // the release by its own name and by those of its files, see _nameOf
let loading = null;

/** @returns {Promise<boolean>}   whether the maps are here; if the site has not answered, the next call asks again */
export function loadShop() {
  loading ??= loadMaps().then((list) => {
    maps = list;
    byName = new Map(list.flatMap((r) => [[r.release, r], ...(r.versions ?? []).map((v) => [_nameOf(v.slug ?? ""), r])]));
    return true;
  }).catch(() => { loading = null; return false; });
  return loading;
}

const _decode = (path) => { try { return decodeURIComponent(path); } catch (_e) { return path; } };
/** «…/Kraken_Cave/Kraken_Cave--Nature-Water__Night.webm» → «kraken_cave»: all the versions of a map share it. */
const _nameOf = (path) => _decode(path).split("/").pop().replace(/\.\w+$/, "").split("--")[0].toLowerCase();

/** The files a scene stands on. A map of several floors may lie in tiles, over an empty background. */
function _filesOf(scene) {
  const map = mapOf(scene);
  return map ? [map] : scene.tiles.map((t) => t.texture?.src).filter(Boolean);
}

/** The releases a scene stands on, by their own names and those of the files: put in by this module or by hand. */
function _namesOf(scene) {
  const release = scene.flags?.[MODULE_ID]?.release;
  return new Set([...(release ? [release] : []), ..._filesOf(scene).map(_nameOf)]);
}

/** «…--Nature-Water__Night.webm» → Nature, Water: our files carry their tags, known to the catalogue or not. */
const _tagsIn = (path) => _decode(path).split("/").pop().match(/--([^_~.]+)/)?.[1].split("-") ?? [];

/** @returns {string[]}   the tags of the map the scene stands on, of all its versions */
export function tagsOf(scene) {
  const tags = [..._namesOf(scene)].flatMap((name) => byName.get(name)?.tags ?? []);
  return [...new Set([...tags, ..._filesOf(scene).flatMap(_tagsIn)])];
}

/** @returns {{release: string, title: string, tags: string[]}[]}  the best first: by the title, then by the tags, the
 *           newer ones first; with typos only if there is nothing else */
export function offers(query) {
  if (query.trim().length < MIN_LETTERS || !maps.length) return [];
  const have = new Set(game.scenes.contents.flatMap((s) => [..._namesOf(s)]));
  const pool = maps.filter((r) => !have.has(r.release) && !(r.versions ?? []).some((v) => have.has(_nameOf(v.slug ?? ""))));
  const titles = pool.map((r) => ({ id: r.release, name: r.title ?? "" }));
  const words = pool.map((r) => ({ id: r.release, name: [r.title, ...(r.tags ?? []), r.search ?? ""].join(" ") }));
  const byTitle = search(query, titles, false) ?? [], byWords = new Set(search(query, words, false));
  let ids = [...new Set([...byTitle, ...pool.map((r) => r.release).filter((id) => byWords.has(id))])];
  if (!ids.length) ids = search(query, titles) ?? [];
  return ids.slice(0, MAX).map((id) => pool.find((r) => r.release === id));
}
