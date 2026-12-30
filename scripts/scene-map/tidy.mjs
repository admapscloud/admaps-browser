// ADMaps Browser, the scene map — lays everything inside a folder anew.
//
// First the cards that lie in the folder directly, row by row, then its subfolders. A subfolder with enough cards for a
// whole row is as wide as the folder; the smaller ones stand side by side, equally high. The same inside each of them.
// Many widths of the folder are tried, and the one with the fewest holes that is close to the present one is taken.

import { CELL, GAP, HEAD, PAD, _cols, _frameH, _frameW, _rows } from "./layout.mjs";

const COLS_MAX = 16;
const ROW_MAX = 5;                 // small subfolders side by side
const BORDERS = PAD * 2;           // how much wider than its columns a subfolder makes the folder
const ORDERS = 12;                 // how many orders of the small subfolders are tried
const REACH = CELL.w / 2;          // the layout lets a frame be wider than its columns by less than this
const RATIO = 1.7;                 // the shape of the whole that is aimed at

const _spare = (w) => w - _frameW(Math.floor(_cols(w)));
const _sum = (list, of) => list.reduce((n, it) => n + of(it), 0);

/** @param {import("./layout.mjs").Layout} layout
 *  @param {string} id   the folder; its corner stays where it is */
export function tidy(layout, id) {
  const node = _read(layout, id), r = layout.folders[id], was = { w: r.w, h: r.h };
  const score = ({ w, h, ragged }) => {
    const change = Math.log(w / was.w), higher = Math.max(0, Math.log(h / was.h));
    return 1 - node.total * CELL.w * CELL.h / (w * h) + 0.12 * ragged + 0.1 * Math.abs(Math.log(w / h / RATIO))
      + (change > 0 ? 0.5 : -0.2) * change + 0.2 * higher;
  };
  const best = _shapes(node).reduce((a, b) => score(b) < score(a) ? b : a);
  Object.assign(r, { w: best.w, h: best.h });
  _put(layout, node, best);
  layout.resized(id);
}

function _read(layout, id) {
  const { folders, cards } = layout.contents(id), kids = folders.map((f) => _read(layout, f));
  return { id, cards, kids, total: cards.length + _sum(kids, (k) => k.total), plans: new Map() };
}

/** What the folder looks like at each of the widths it can have. */
function _shapes(node) {
  if (node.shapes) return node.shapes;
  node.shapes = [];
  for (let c = 1; c <= Math.clamp(node.total, 2, COLS_MAX); c++) for (let k = 0; k <= (node.kids.length ? ROW_MAX : 0); k++) {
    const plan = _plan(node, _frameW(c) + k * BORDERS);
    // Only a subfolder at the right edge holds a width that is not a whole number of columns
    if (plan && (!k || plan.isHeld)) node.shapes.push(plan);
  }
  return node.shapes;
}

/** Lays out the folder at the given width.
 *  @returns {{w, h, items: {kid, x, y, w, h}[], ragged: number, isHeld: boolean}|null}   ragged — the gaps at the right
 *           edge, in columns; null — a subfolder does not fit */
function _plan(node, w) {
  if (!node.plans.has(w)) node.plans.set(w, _makePlan(node, w));
  return node.plans.get(w);
}

function _makePlan(node, w) {
  const cols = Math.floor(_cols(w)), inner = w - PAD * 2, items = [];
  let row = Math.ceil(node.cards.length / cols), h = _frameH(Math.max(1, row)), ragged = 0, isHeld = false;
  const add = (kids, widths, gap) => {
    const plans = kids.map((kid, i) => _plan(kid, widths[i]));
    if (plans.includes(null)) return false;
    const highest = Math.max(...plans.map((p) => p.h)), high = kids.length > 1 ? _frameH(Math.ceil(_rows(highest))) : highest;
    let x = PAD;
    const y = HEAD + row * CELL.h;
    kids.forEach((kid, i) => {
      items.push({ kid, x: Math.round(x), y, w: widths[i], h: high });
      x += widths[i] + gap;
    });
    row += Math.ceil((high + GAP) / CELL.h);
    h = y + high + PAD;
    ragged += _sum(plans, (p) => p.ragged);
    return true;
  };

  const wide = node.kids.filter((k) => k.total >= cols), small = node.kids.filter((k) => k.total < cols);
  const full = _spare(inner) < REACH ? inner : _frameW(Math.floor(_cols(inner)));
  if (node.kids.length && _cols(inner) < 1) return null;
  for (const kid of wide) {
    if (!add([kid], [full], GAP)) return null;
    ragged += (inner - full) / CELL.w;
    if (full === inner) isHeld = true;
  }
  const shelves = small.length ? _shelves(small, inner) : [];
  if (!shelves) return null;
  for (const { kids, shapes } of shelves) {
    const { widths, gap, isFlush, rest } = _stretch(kids, shapes, inner);
    if (!add(kids, widths, gap)) return null;
    ragged += rest / CELL.w;
    if (isFlush) isHeld = true;
  }
  return { w, h, items, ragged, isHeld };
}

/** Splits the small subfolders into rows so that all of them together are the lowest. */
function _shelves(kids, inner) {
  const rowsOf = (shape) => Math.ceil(_rows(shape.h));
  const heights = [...new Set(kids.flatMap((k) => _shapes(k).map(rowsOf)))];
  const fits = new Map(kids.map((k) => {
    // For each height, the narrowest shape
    const shapes = [..._shapes(k)].sort((a, b) => a.w - b.w || a.ragged - b.ragged);
    return [k, new Map(heights.map((rows) => [rows, shapes.find((s) => rowsOf(s) <= rows)]))];
  }));
  let result = null;
  for (const order of _orders(kids)) {
    const best = [{ cost: 0 }];
    for (let to = 1; to <= order.length; to++) for (let from = Math.max(0, to - ROW_MAX); from < to; from++) {
      if (!best[from]) continue;
      const some = order.slice(from, to);
      for (const rows of heights) {
        const shapes = some.map((k) => fits.get(k).get(rows));
        if (shapes.includes(undefined) || _sum(shapes, (s) => s.w + GAP) - GAP > inner) continue;
        const cost = best[from].cost + rows + 1;
        if (!best[to] || cost < best[to].cost) best[to] = { cost, from, kids: some, shapes };
      }
    }
    const last = best[order.length];
    if (!last || result?.cost <= last.cost) continue;
    result = { cost: last.cost, shelves: [] };
    for (let i = order.length; i; i = best[i].from) result.shelves.unshift(best[i]);
  }
  return result?.shelves ?? null;
}

function _orders(kids) {
  const out = [kids, [...kids].sort((a, b) => b.total - a.total)];
  let seed = 7;
  const random = (n) => (seed = seed * 16807 % 2147483647) % n;
  while (kids.length > 2 && out.length < ORDERS) {
    const next = [...kids];
    for (let i = next.length - 1; i > 0; i--) { const j = random(i + 1); [next[i], next[j]] = [next[j], next[i]]; }
    out.push(next);
  }
  return out;
}

/** Makes the subfolders of a row reach the right edge: whole columns to those that have cards for them, the rest to the
 *  last one, or between them. */
function _stretch(kids, shapes, inner) {
  const widths = shapes.map((s) => s.w), last = widths.length - 1;
  let free = inner - _sum(widths, (w) => w + GAP) + GAP, gap = GAP;
  while (free >= CELL.w) {
    const rows = kids.map((k, i) => {
      const n = k.cards.length, c = Math.round(_cols(widths[i]));
      return k.kids.length || c >= n ? 0 : Math.ceil(n / c);
    });
    const i = rows.indexOf(Math.max(...rows));
    if (!rows[i]) break;
    widths[i] += CELL.w;
    free -= CELL.w;
  }
  if (free >= REACH) return { widths, gap, isFlush: false, rest: free };
  if (_spare(widths[last]) + free < REACH) widths[last] += free;
  else if (last) gap += free / last;
  else return { widths, gap, isFlush: false, rest: free };
  return { widths, gap, isFlush: true, rest: 0 };
}

/** Writes the places of everything in the folder. */
function _put(layout, { id, cards }, { w, items }) {
  const cols = Math.floor(_cols(w)), left = PAD + _spare(w) / 2;
  cards.forEach((card, i) => {
    layout.scenes[card] = { p: id, x: left + (i % cols) * CELL.w, y: HEAD + Math.floor(i / cols) * CELL.h };
  });
  for (const { kid, ...rect } of items) {
    layout.folders[kid.id] = { p: id, ...rect };
    _put(layout, kid, _plan(kid, rect.w));
  }
}
