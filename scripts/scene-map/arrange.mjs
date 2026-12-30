// ADMaps Browser, the scene map — changes what lies in a folder while keeping its order: another width, a subfolder that is put
// beside another one or leaves.
//
// The contents are read as a tree of regions:
//   { cards }            a block of cards in rows
//   { kid, isFull }      a subfolder; isFull — it takes the whole width of its region
//   { rows: [...] }      regions one under another
//   { cols: [...] }      regions side by side; isFull — together they take the whole width
// `gap` of a region — the empty rows of the table above it. The tree is then laid out in the new width: what took the
// whole width does so again, columns share it, cards that no longer fit move on to the next row.

import { CARD, CELL, GAP, HEAD, PAD, _cols, _frameH, _frameW } from "./layout.mjs";

const _sum = (list, of) => list.reduce((n, it) => n + of(it), 0);
const _pitch = (h) => Math.ceil((h + GAP) / CELL.h);                      // the rows of the table a frame takes
const _colsIn = (width) => Math.floor((width + GAP) / CELL.w);
const _near = (a, b) => Math.abs(a - b) < 1;

/* ---------------------------------------- reading ---------------------------------------- */

function _read(layout, id) {
  const { w, h } = layout.folders[id], { folders, cards } = layout.contents(id);
  const node = { id, w, h, total: cards.length };
  const frames = [];
  for (const f of folders) {
    const r = layout.folders[f];
    if (r?.p !== id) continue;
    const kid = _read(layout, f);
    node.total += kid.total;
    frames.push({ kid, x: r.x, y: r.y, w: r.w, h: r.h });
  }
  const bands = _bands(frames, "y", "h").map((some) => _split(some, { x: PAD, w: w - PAD * 2 }, "x"));

  // The cards go between the subfolders; those beside one stand above it
  const blocks = bands.map(() => []).concat([[]]);
  for (const c of cards) {
    const r = layout.scenes[c];
    if (r?.p !== id) continue;
    const after = bands.filter((b) => r.y >= b.y + b.h / 2).length;
    if (bands.some((b) => r.y < b.y + b.h && b.y < r.y + CARD.h)) node.isMixed = true;
    blocks[after].push({ id: c, x: r.x, y: r.y });
  }
  const rows = [];
  blocks.forEach((some, i) => {
    if (some.length) rows.push(_block(some, w, node.isMixed));
    if (bands[i]) rows.push(bands[i]);
  });
  _setGaps(rows, HEAD);
  node.region = { rows };
  return node;
}

/** Groups of rects that overlap along the axis, in its order. */
function _bands(list, at, size) {
  const out = [];
  let end = -Infinity;
  for (const r of [...list].sort((a, b) => a[at] - b[at])) {
    if (r[at] >= end) out.push([]);
    out.at(-1).push(r);
    end = Math.max(end, r[at] + r[size]);
  }
  return out;
}

const _box = (list) => {
  const x = Math.min(...list.map((r) => r.x)), y = Math.min(...list.map((r) => r.y));
  return { x, y, w: Math.max(...list.map((r) => r.x + r.w)) - x, h: Math.max(...list.map((r) => r.y + r.h)) - y };
};

/** Subfolders as columns of rows of columns… `space` — the part of the width they stand in. */
function _split(list, space, axis, isStuck = false) {
  const box = _box(list), isFull = _near(box.x, space.x) && _near(box.w, space.w);
  if (list.length === 1) return { ...box, kid: list[0].kid, isFull };
  const groups = axis === "x" ? _bands(list, "x", "w") : _bands(list, "y", "h");
  if (groups.length === 1) {
    if (!isStuck) return _split(list, space, axis === "x" ? "y" : "x", true);
    // Neither rows nor columns: one under another
    return { ...box, rows: [...list].sort((a, b) => a.y - b.y || a.x - b.x).map((r) => _split([r], space, "x")) };
  }
  if (axis === "y") {
    const rows = groups.map((g) => _split(g, space, "x"));
    _setGaps(rows, box.y);
    return { ...box, rows };
  }
  return { ...box, isFull, cols: groups.map((g) => { const b = _box(g); return _split(g, b, "y"); }) };
}

function _block(cards, w, isMixed) {
  cards.sort((a, b) => a.y - b.y || a.x - b.x);
  const y = cards[0].y, x0 = PAD + (w - _frameW(Math.floor(_cols(w)))) / 2, cols = Math.floor(_cols(w));
  const spots = cards.map((c) => ({ col: Math.round((c.x - x0) / CELL.w), row: Math.round((c.y - y) / CELL.h) }));
  const isPacked = isMixed || spots.every((s, i) => s.col === i % cols && s.row === Math.floor(i / cols));
  return { y, h: (spots.at(-1).row + 1) * CELL.h - GAP, cards: cards.map((c) => c.id), spots, isPacked };
}

function _setGaps(rows, top) {
  let next = top;
  for (const r of rows) {
    r.gap = Math.max(0, Math.round((r.y - next) / CELL.h));
    next = r.y + _pitch(r.h) * CELL.h;
  }
}

/* ---------------------------------------- editing ---------------------------------------- */

/** The path to the subfolder in the tree: regions from the outermost to its own. */
function _find(region, id) {
  if (region.kid?.id === id) return [region];
  for (const r of region.rows ?? region.cols ?? []) {
    const path = _find(r, id);
    if (path) return [region, ...path];
  }
  return null;
}

const _replace = (list, old, ...now) => list.splice(list.indexOf(old), 1, ...now);

/** Takes the subfolder out; those that shared the width with it share it anew. */
function _remove(node, id) {
  const path = _find(node.region, id);
  if (!path) return;
  for (let i = path.length - 2; i >= 0; i--) {
    const list = path[i].rows ?? path[i].cols;
    _replace(list, path[i + 1]);
    if (!i || list.length > 1) return;
    if (list.length === 1) {
      const [only] = list, up = path[i - 1];
      Object.assign(only, { gap: path[i].gap ?? 0, x: path[i].x, w: path[i].w });
      if (path[i].cols) only.isFull = path[i].isFull;
      _replace(up.rows ?? up.cols, path[i], only);
      return;
    }
  }
}

/** @param {{id: string|null, side: "left"|"right"|"above"|"below", isBand: boolean}} to   beside which subfolder; isBand —
 *         above or below everything that stands in one row with it */
function _insert(node, leaf, to) {
  const path = to.id && _find(node.region, to.id);
  if (!path) { node.region.rows.push(leaf); return; }
  const isAfter = to.side === "right" || to.side === "below";
  const put = (list, by) => list.splice(list.indexOf(by) + (isAfter ? 1 : 0), 0, leaf);
  const own = path.at(-1), up = path.at(-2);
  if (to.side === "above" || to.side === "below") {
    if (to.isBand || up.rows) {
      const by = to.isBand ? path[1] : own;
      if (!isAfter) { leaf.gap = by.gap ?? 0; by.gap = 0; }
      put(to.isBand ? node.region.rows : up.rows, by);
      return;
    }
    _replace(up.cols, own, { rows: isAfter ? [own, leaf] : [leaf, own], x: own.x, w: own.w });
    leaf.isFull = own.isFull = true;
    return;
  }
  leaf.isFull = own.isFull = true;
  if (up.cols) {
    put(up.cols, own);
    up.isFull = up.isEqual = true;
  } else {
    const cols = isAfter ? [own, leaf] : [leaf, own];
    _replace(up.rows, own, { cols, gap: own.gap ?? 0, isFull: true, isEqual: true });
    own.gap = 0;
  }
}

/* ---------------------------------------- laying ----------------------------------------- */

/** The narrowest a region can be: columns then stand one under another. */
function _minWidth(region) {
  if (region.cards) return CARD.w;
  if (region.kid) return _minFrame(region.kid);
  return Math.max(...(region.rows ?? region.cols).map(_minWidth), 0);
}
const _minFrame = (node) => Math.max(_frameW(1), _minWidth(node.region) + PAD * 2);

/** How much wider than its columns of cards a region wants to be because of the borders of the subfolders in it. */
function _borders(region) {
  if (region.kid) return region.isFull ? PAD * 2 + _borders(region.kid.region) : 0;
  if (region.cols) return region.isFull ? _sum(region.cols, _borders) : 0;
  return Math.max(0, ...(region.rows ?? []).map(_borders));
}

/** @returns {{rows: number, put: (x, row, rows, isStretched, out) => void}}   rows — of the table; put — writes the
 *           rects, `rows` high if stretched */
function _lay(region, width) {
  if (region.cards) return _layCards(region, width);
  if (region.kid) return _layKid(region, width);
  if (region.cols) return _layCols(region, width);
  const lays = region.rows.map((r) => ({ gap: r.gap ?? 0, ..._lay(r, width) }));
  return {
    rows: _sum(lays, (l) => l.gap + l.rows),
    put(x, row, rows, isStretched, out) {
      const end = row + rows;
      lays.forEach((l, i) => {
        row += l.gap;
        l.put(x, row, i === lays.length - 1 && isStretched ? end - row : l.rows, isStretched, out);
        row += l.rows;
      });
    },
  };
}

function _layCards({ cards, spots, isPacked }, width) {
  const cols = Math.max(1, _colsIn(width));
  const at = isPacked || spots.some((s) => s.col >= cols) ? cards.map((_, i) => ({ col: i % cols, row: Math.floor(i / cols) })) : spots;
  const left = (width - (cols * CELL.w - GAP)) / 2;
  return {
    rows: Math.max(...at.map((s) => s.row)) + 1,
    put(x, row, _rows, _isStretched, out) {
      cards.forEach((id, i) => out.push({ id, isCard: true, x: x + left + at[i].col * CELL.w, y: HEAD + (row + at[i].row) * CELL.h }));
    },
  };
}

function _layKid({ kid, isFull }, width) {
  const w = isFull ? width : Math.min(kid.w, width), plan = w === kid.w ? null : _layFrame(kid, w), h = plan?.h ?? kid.h;
  return {
    rows: _pitch(h),
    put(x, row, rows, isStretched, out) {
      out.push({ id: kid.id, x, y: HEAD + row * CELL.h, w, h: isStretched ? _frameH(rows - 1) : h, plan });
    },
  };
}

function _layCols(region, width) {
  const { cols } = region, room = width - GAP * (cols.length - 1), own = _sum(cols, (c) => c.w ?? 0);
  if (!region.isFull && region.w <= width) {
    const lays = cols.map((c) => _lay(c, c.w));
    return {
      rows: Math.max(...lays.map((l) => l.rows)),
      put(x, row, _rows, _isStretched, out) { lays.forEach((l, i) => l.put(x + cols[i].x - region.x, row, l.rows, false, out)); },
    };
  }
  const isEqual = region.isEqual || cols.every((c) => Math.abs(c.w - cols[0].w) <= 2);
  const widths = cols.map((c) => {
    if (isEqual) return Math.floor(room / cols.length);
    if (_near(own, room)) return c.w;
    return _frameW(Math.max(1, Math.round(_cols(c.w / own * room))));
  });
  widths[widths.length - 1] += room - _sum(widths, (w) => w);
  if (cols.some((c, i) => widths[i] < _minWidth(c))) {
    // Too narrow for all of them side by side
    const half = Math.ceil(cols.length / 2), part = (some) => some.length > 1 ? { cols: some, isFull: true, isEqual } : some[0];
    const parts = [part(cols.slice(0, half)), part(cols.slice(half))].map((p) => ({ ...p, isFull: true, gap: 0 }));
    return _lay({ rows: parts }, width);
  }
  const lays = cols.map((c, i) => _lay(c, widths[i]));
  return {
    rows: Math.max(...lays.map((l) => l.rows)),
    put(x, row, rows, _isStretched, out) {
      lays.forEach((l, i) => {
        l.put(x, row, rows, true, out);
        x += widths[i] + GAP;
      });
    },
  };
}

function _layFrame(node, w) {
  const out = [], lay = _lay(node.region, w - PAD * 2);
  lay.put(PAD, 0, lay.rows, false, out);
  const bottom = (r) => r.isCard ? r.y + CARD.h : r.y + r.h;
  return { w, h: Math.max(_frameH(1), ...out.map((r) => bottom(r) + PAD)), out };
}

function _write(layout, id, { out }) {
  for (const { id: item, isCard, plan, ...rect } of out) {
    (isCard ? layout.scenes : layout.folders)[item] = { p: id, ...rect };
    if (plan) _write(layout, item, plan);
  }
}

/* ---------------------------------------- actions ---------------------------------------- */

/** The width and the height the folder gets when its corner is dragged there. The contents are laid out in it.
 *  @param {import("./layout.mjs").Layout} layout   as it was before the dragging */
export function resizeFolder(layout, id, w, h) {
  const r = layout.folders[id], node = _read(layout, id);
  // Cards beside a subfolder: their places are kept as long as there is room for them
  if (node.isMixed && w > layout.minSize(id).w - CELL.w / 4) { Object.assign(r, layout.wholeSize(id, w, h)); return; }
  const min = _minFrame(node), borders = _borders(node.region), widths = [r.w, ...layout.edges(id)];
  for (let c = 1; c <= 1 + Math.max(1, Math.ceil(_cols(w))); c++) widths.push(_frameW(c) + borders);
  r.w = [...widths, Math.max(min, _frameW(1) + borders)].filter((v) => v >= min)
    .reduce((a, b) => Math.abs(b - w) < Math.abs(a - w) ? b : a);
  if (r.w !== node.w) _write(layout, id, _layFrame(node, r.w));
  r.h = layout.wholeSize(id, r.w, h).h;
}

/** Puts the subfolder into the folder beside another subfolder.
 *  @param {{id: string|null, side: string, isBand?: boolean}} to   see _insert; no id — under everything else */
export function putBeside(layout, id, into, to) {
  closeUp(layout, id, into);
  // The folder it leaves may be laid out anew as well: it must not be found there any more
  if (layout.folders[id].p !== into) layout.pending.set(id, into);
  layout.readTree();
  layout.resized(_withOuter(layout, into, () => _rearrange(layout, into, id, to)));
}

/** Before a subfolder goes to another folder: those it stood with take its place. Not where cards stand beside
 *  subfolders, they would be moved too. */
export function closeUp(layout, id, into) {
  const from = layout.folders[id].p;
  if (from && from !== into && layout.folders[from] && !_read(layout, from).isMixed) {
    _withOuter(layout, from, () => _rearrange(layout, from, id));
  }
}

/** Changes a folder; what stands under it in the outer ones moves up or down with its bottom edge.
 *  @returns {string} the outermost folder that has followed */
function _withOuter(layout, id, change) {
  const outer = [];
  for (let p = layout.parentFolder(id); p; p = layout.parentFolder(p)) {
    outer.push({ id: p, node: _read(layout, p), isTight: layout.folders[p].h <= layout.minSize(p).h });
  }
  change();
  for (const { id: p, node, isTight } of outer) {
    const r = layout.folders[p], { w, h } = layout.folders[id], leaf = _find(node.region, id)?.at(-1);
    if (!leaf || node.isMixed || w !== leaf.kid.w) break;
    leaf.kid.h = h;
    const plan = _layFrame(node, r.w);
    _write(layout, p, plan);
    r.h = isTight ? plan.h : Math.max(r.h, plan.h);
    id = p;
  }
  return id;
}

/** @param {object} [to]   where the subfolder comes; none — it leaves */
function _rearrange(layout, id, moving, to) {
  const r = layout.folders[id], isTight = r.h <= layout.minSize(id).h, node = _read(layout, id);
  _remove(node, moving);
  if (to) {
    const kid = _read(layout, moving), leaf = { kid, w: kid.w, isFull: kid.total >= _colsIn(r.w - PAD * 2) };
    _insert(node, leaf, to);
  }
  let plan = _layFrame(node, Math.max(r.w, _minFrame(node)));
  // On the open board a folder may get a little wider, if that gives its subfolders another column
  if (to && !layout.parentFolder(id)) {
    const w = _frameW(Math.floor(_cols(r.w))) + _borders(node.region);
    const wider = w > r.w && _layFrame(node, w);
    if (wider && wider.h < plan.h) plan = wider;
  }
  _write(layout, id, plan);
  r.w = plan.w;
  r.h = isTight ? plan.h : Math.max(r.h, plan.h);
}
