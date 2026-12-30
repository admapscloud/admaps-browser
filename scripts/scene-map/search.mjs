// ADMaps Browser, the scene map — search by name (no DOM). A name has to contain every word of the query; a word may also begin
// one of the tags. Nothing found — the same text as if typed on the other keyboard layout (English / Russian), then
// with typos in the name.

const EN = "qwertyuiop[]asdfghjkl;'zxcvbnm,.`", RU = "йцукенгшщзхъфывапролджэячсмитьбюё";
const swap = (from, to) => (s) => [...s.toLowerCase()].map((c) => (from.includes(c) ? to[from.indexOf(c)] : c)).join("");
const LAYOUTS = [swap(RU, EN), swap(EN, RU)];

// Cyrillic letters that look like Latin ones get into names by accident («Сonstructor» with a Cyrillic С)
const CONFUSABLE = { а: "a", в: "b", е: "e", к: "k", м: "m", н: "h", о: "o", р: "p", с: "c", т: "t", у: "y", х: "x" };
const fold = (s) => s.toLowerCase().replace(/ё/g, "е").replace(/[авекмнорстух]/g, (c) => CONFUSABLE[c])
  .replace(/[^\p{L}\p{N}]+/gu, " ").trim();

// A short word may have a typo only next to others («King fo the Hill»): alone it would match anything
const typosAllowed = (length, alone) => (length < 3 ? (alone ? 0 : 1) : length < 7 ? 1 : 2);

/** How many edits (a letter wrong, missing, extra, two swapped) turn the text into the beginning of the word. */
function typos(text, word) {
  let before = [], prev = Array.from({ length: word.length + 1 }, (_, j) => j);
  for (let i = 1; i <= text.length; i++) {
    const row = [i];
    for (let j = 1; j <= word.length; j++) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (text[i - 1] === word[j - 1] ? 0 : 1));
      if (text[i - 1] === word[j - 2] && text[i - 2] === word[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1);
    }
    [before, prev] = [prev, row];
  }
  return Math.min(...prev);
}

/** 0 — the name begins with the query, 1 — a word of it does, 2 — it is somewhere inside; null — no match. */
function exact(query, name) {
  const solid = name.replaceAll(" ", "").includes(query.replaceAll(" ", ""));   // «townroof», «smugglerslair»
  if (!solid && !query.split(" ").every((w) => name.includes(w))) return null;
  return name.startsWith(query) ? 0 : ` ${name}`.includes(` ${query}`) ? 1 : 2;
}

const TAG_MIN = 2;                 // letters: one would begin some tag of almost any map

const beginsTag = (word, tags) => word.length >= TAG_MIN && ` ${tags}`.includes(` ${word}`);

/** 3 — every word of the query is in the name or begins a tag; null — no match. */
const tagged = (query, name, tags) => (tags && query.split(" ").every((w) => name.includes(w) || beginsTag(w, tags)) ? 3 : null);

const variants = (query) => [query, ...LAYOUTS.map((f) => f(query))].map(fold).filter((q, i, all) => q && all.indexOf(q) === i);

/** Those of the tags that the query names. */
export function namedTags(query, tags) {
  const words = variants(query).flatMap((q) => q.split(" "));
  return tags.filter((tag) => words.some((w) => beginsTag(w, fold(tag))));
}

/** The number of typos in the whole query; null — too many. */
function similar(query, name) {
  let sum = 0;
  const words = query.split(" ");
  for (const text of words) {
    const n = name.includes(text) ? 0 : Math.min(...name.split(" ").map((word) => typos(text, word)));
    if (n > typosAllowed(text.length, words.length === 1)) return null;
    sum += n;
  }
  return sum;
}

/** @param {{id: string, name: string, tags?: string[]}[]} items
 *  @param {boolean} [withTypos]
 *  @returns {string[]|null} ids, the best first; null — there is nothing to search for */
export function search(query, items, withTypos = true) {
  if (!fold(query)) return null;
  const queries = variants(query);
  // Not a spread of the item: the id of a Foundry document is a getter, a spread would lose it
  const names = items.map(({ id, name, tags }) => ({ id, name, folded: fold(name), tags: fold((tags ?? []).join(" ")) }));
  for (const match of withTypos ? [exact, similar] : [exact]) for (const q of queries) {
    let found = names.map((it) => ({ ...it, score: match(q, it.folded) ?? (match === exact ? tagged(q, it.folded, it.tags) : null) })).filter((it) => it.score !== null);
    if (!found.length) continue;
    if (match === similar) {                    // only the closest: the rest is noise
      const best = Math.min(...found.map((it) => it.score));
      found = found.filter((it) => it.score === best);
    }
    return found.sort((a, b) => a.score - b.score || a.name.localeCompare(b.name)).map((it) => it.id);
  }
  return [];
}
