// ADMaps Browser, the scene map — where everything lies on the board. No DOM here.
//
// Stored (world setting "layout"):
//   folders: { [folderId]: { p, x, y, w, h } }
//   scenes:  { [sceneId]:  { p, x, y } }
// p — the folder the position was made for (null — the open board), x/y — from the top left corner of that folder's
// frame. When the document has moved to another folder elsewhere (sidebar), p no longer matches and the item is placed
// anew in the first free spot.
//
// Everything stands on a table with cells of one card. Frames start at a cell or in the middle of one (otherwise the
// distance between two of them would be a whole card), and their size is a whole number of columns and rows. A frame
// inside another one takes its columns too, but has borders of its own: there the outer frame lies close around it.

export const GAP = 20;
export const PAD = 20;
export const TAB = 80;             // the strip above the panel where the tab with the folder's name stands
export const HEAD = TAB + PAD;     // where the contents begin
export const CARD = { w: 320, h: 150 };
export const CELL = { w: 340, h: 180 };   // a card with the space around it
const FRAME_STEP = { w: CELL.w / 2, h: CELL.h };

export const _frameW = (cols) => cols * CELL.w + PAD * 2 - (CELL.w - CARD.w);
export const _frameH = (rows) => rows * CELL.h + HEAD + PAD - (CELL.h - CARD.h);
export const _cols = (w) => (w - _frameW(0)) / CELL.w;
export const _rows = (h) => (h - _frameH(0)) / CELL.h;
const _step = (r) => r.isFrame ? FRAME_STEP : CELL;
const _hit = (a, b, gap) => a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;

export class Layout {
  /** Documents that are being moved right now: id → the new folder id. The document itself changes a moment later. */
  pending = new Map();
  /** Folders that are being deleted right now: they are not on the board any more. */
  gone = new Set();

  constructor(data) { this.load(data); }

  load(data) {
    this.folders = foundry.utils.deepClone(data?.folders ?? {});
    this.scenes = foundry.utils.deepClone(data?.scenes ?? {});
  }

  toObject() { return { folders: this.folders, scenes: this.scenes }; }

  parentOf(doc) {
    if (this.pending.has(doc.id)) return this.pending.get(doc.id);
    return doc.folder?.id ?? null;
  }

  /* ---------------------------------------- tree ---------------------------------------- */

  /** Rebuilds the tree from the documents: what lies in which folder. */
  readTree() {
    const folders = game.folders.filter((f) => f.type === "Scene" && !this.gone.has(f.id));
    const byParent = (docs) => {
      const map = new Map();
      for (const d of docs) {
        const p = this.parentOf(d);
        if (!map.has(p)) map.set(p, []);
        map.get(p).push(d);
      }
      return map;
    };
    this._subfolders = byParent(folders);
    this._cards = byParent(game.scenes.contents);
    this._parent = new Map(folders.map((f) => [f.id, this.parentOf(f)]));
  }

  /** Brings the layout in line with the documents: forgets the deleted ones, places the new ones.
   *  @returns {boolean} whether any position has changed */
  refresh() {
    this.readTree();
    let changed = false;
    for (const id of Object.keys(this.folders)) if (!game.folders.has(id)) { delete this.folders[id]; changed = true; }
    for (const id of Object.keys(this.scenes)) if (!game.scenes.has(id)) { delete this.scenes[id]; changed = true; }
    if (this._align(null)) changed = true;
    if (this._place(null)) { this._align(null); changed = true; }
    return changed;
  }

  parentFolder(id) { return this._parent.get(id) ?? null; }

  isInside(id, ancestor) {
    for (let p = id; p; p = this.parentFolder(p)) if (p === ancestor) return true;
    return false;
  }

  depth(id) { let n = 0; for (let p = id; p; p = this.parentFolder(p)) n++; return n; }

  height(id) { return 1 + Math.max(0, ...(this._subfolders.get(id) ?? []).map((f) => this.height(f.id))); }

  /** The ids of what lies in the folder, in the order of the sidebar. */
  contents(id) {
    const ids = (docs) => this._sorted(id, docs ?? []).map((d) => d.id);
    return { folders: ids(this._subfolders.get(id)), cards: ids(this._cards.get(id)) };
  }

  /** Rects inside a frame (or on the open board), except the given items. */
  siblings(parent, except = []) {
    const out = [];
    for (const f of this._subfolders.get(parent) ?? []) {
      const r = this.folders[f.id];
      if (r && !except.includes(f.id) && r.p === parent) out.push({ x: r.x, y: r.y, w: r.w, h: r.h, isFrame: true });
    }
    for (const s of this._cards.get(parent) ?? []) {
      const r = this.scenes[s.id];
      if (r && !except.includes(s.id) && r.p === parent) out.push({ x: r.x, y: r.y, ...CARD });
    }
    return out;
  }

  /* -------------------------------------- placing --------------------------------------- */

  _sorted(parent, docs) {
    const mode = game.folders.get(parent)?.sorting ?? "a";
    return [...docs].sort(mode === "m" ? (a, b) => a.sort - b.sort : (a, b) => a.name.localeCompare(b.name, game.i18n.lang));
  }

  /** Places everything in the frame that has no position yet, the nested frames first (their size is needed). */
  _place(parent) {
    let changed = false;
    const frames = [...(this._subfolders.get(parent) ?? [])].sort((a, b) => a.sort - b.sort);
    for (const f of frames) if (this._place(f.id)) changed = true;

    const isNew = (doc, store) => !store[doc.id] || store[doc.id].p !== parent || !Number.isFinite(store[doc.id].x);
    const newFrames = frames.filter((f) => isNew(f, this.folders));
    const allCards = this._cards.get(parent) ?? [];
    const newCards = this._sorted(parent, allCards.filter((s) => isNew(s, this.scenes)));
    const rect = parent ? (this.folders[parent] ??= { p: undefined }) : null;
    if (!newFrames.length && !newCards.length) return this._fit(parent) || changed;

    const cols = Math.max(1, Math.ceil(Math.sqrt(allCards.length * 0.8)));
    const cardsWidth = cols * CELL.w - GAP;

    if (parent) {
      const widest = Math.max(0, ...newFrames.map((f) => this.folders[f.id].w));
      // A folder that has something in it already keeps its width: what comes goes to the free cells, then below
      const limit = this.siblings(parent).length ? Math.max(1, Math.floor(_cols(rect.w))) * CELL.w - GAP
        : PAD + Math.max(cardsWidth, widest, (rect.w ?? 0) - PAD * 2);
      for (const s of newCards) this.scenes[s.id] = { p: parent, ...this._firstFree(parent, CARD, limit) };
      for (const f of newFrames) {
        const r = this.folders[f.id];
        Object.assign(r, { p: parent }, this._firstFree(parent, { w: r.w, h: r.h, isFrame: true }, limit, [f.id]));
      }
    } else {
      this._placeOnBoard(newFrames, newCards, cols);
    }
    this._fit(parent);
    return true;
  }

  /** The open board: frames in rows, then the scenes without a folder as one block. Of several row widths the one
   *  that makes the whole best fit a wide screen. */
  _placeOnBoard(frames, cards, cols) {
    const rows = Math.ceil(cards.length / cols);
    const block = { w: Math.min(cards.length, cols) * CELL.w - GAP, h: rows * CELL.h - GAP };
    const sizes = frames.map((f) => this.folders[f.id]);
    const area = [...this.siblings(null), ...sizes, ...(cards.length ? [block] : [])]
      .reduce((a, r) => a + (r.w + FRAME_STEP.w) * (r.h + FRAME_STEP.h), 0);
    const widest = Math.max(block.w, ...sizes.map((r) => r.w));
    const bySize = [...frames].sort((a, b) => this.folders[b.id].h - this.folders[a.id].h);
    let best = null;
    for (const order of [frames, bySize]) for (let k = 1; k <= 3; k += 0.1) {
      const limit = Math.max(widest, Math.sqrt(area) * k);
      for (const r of sizes) r.p = undefined;
      for (const f of order) {
        const r = this.folders[f.id];
        Object.assign(r, { p: null }, this._firstFree(null, { w: r.w, h: r.h, isFrame: true }, limit, [f.id]));
      }
      const at = cards.length ? this._firstFree(null, block, limit) : null;
      const all = [...this.siblings(null), ...(at ? [{ ...at, ...block }] : [])];
      const w = Math.max(...all.map((r) => r.x + r.w)) - Math.min(...all.map((r) => r.x));
      const h = Math.max(...all.map((r) => r.y + r.h)) - Math.min(...all.map((r) => r.y));
      const score = Math.max(w / 16, h / 9);
      if (!best || score < best.score) best = { score, at, spots: sizes.map((r) => ({ x: r.x, y: r.y })) };
    }
    sizes.forEach((r, i) => Object.assign(r, best.spots[i]));
    cards.forEach((s, i) => {
      this.scenes[s.id] = { p: null, x: best.at.x + (i % cols) * CELL.w, y: best.at.y + Math.floor(i / cols) * CELL.h };
    });
  }

  /** Fits the frame to its contents: one that already lies on the board also makes room for itself. */
  _fit(id) {
    if (!id) return false;
    const r = this.folders[id], min = this.minSize(id);
    if (r.w >= min.w && r.h >= min.h) return false;
    if (Number.isFinite(r.x) && r.p === this.parentFolder(id)) this.settle(id);
    else this._grow(id);
    return true;
  }

  /** The corner of the first cell. In a folder that is wider than its columns, the cards stand in the middle. */
  _base(parent, isFrame = false) {
    if (!parent) return { x: 0, y: 0 };
    const w = this.folders[parent]?.w;
    const spare = isFrame || !w ? 0 : w - _frameW(Math.max(1, Math.floor(_cols(w))));
    return { x: PAD + spare / 2, y: HEAD };
  }

  /** Where a frame may begin inside a folder: at the left edge, at the right one, close to another frame. */
  _frameXs(parent, size, taken) {
    const right = (this.folders[parent].w ?? 0) - PAD - size.w, xs = [PAD, right];
    for (const s of taken) if (s.isFrame) xs.push(s.x + s.w + GAP, s.x - GAP - size.w);
    // A little too wide is fine: the folder grows by less than half a card
    return [...new Set(xs)].filter((x) => x === PAD || (x > PAD && x < right + CELL.w / 2)).sort((a, b) => a - b);
  }

  /** The first free cell, row by row. */
  _firstFree(parent, size, limit, except = []) {
    const sib = this.siblings(parent, except), step = _step(size), base = this._base(parent, size.isFrame);
    const x0 = parent ? base.x : Math.floor(Math.min(0, ...sib.map((r) => r.x)) / step.w) * step.w;
    const y0 = parent ? base.y : Math.floor(Math.min(0, ...sib.map((r) => r.y)) / step.h) * step.h;
    let xs;
    if (parent && size.isFrame) xs = this._frameXs(parent, size, sib);
    else { xs = [x0]; for (let x = x0 + step.w; x + size.w <= x0 + limit; x += step.w) xs.push(x); }
    for (let y = y0; ; y += step.h) for (const x of xs) {
      if (!sib.some((s) => _hit({ x, y, w: size.w, h: size.h }, s, GAP))) return { x, y };
    }
  }

  /** The free cells nearest to the wanted places, one for each of the items. A folder does not get wider for them:
   *  when its columns are full, a new row begins.
   *  @param {{x, y, w, h, isFrame?}[]} wants
   *  @param {string[]} [except]   ids of the items themselves: their present places count as free */
  nearestFree(parent, wants, except = []) {
    const taken = this.siblings(parent, except);
    return wants.map((want) => {
      const at = this._nearest(parent, want, taken);
      taken.push({ ...want, ...at });
      return at;
    });
  }

  _nearest(parent, want, taken) {
    const step = _step(want), base = this._base(parent, want.isFrame), first = parent ? 0 : -Infinity;
    const isFree = (x, y) => !taken.some((s) => _hit({ x, y, w: want.w, h: want.h }, s, GAP));
    let best = null, bestD = Infinity;
    const wy = Math.max((want.y - base.y) / step.h, first), cy = Math.round(wy);

    if (parent && want.isFrame) {
      for (const x of this._frameXs(parent, want, taken)) for (let n = 0; ; n++) {
        const rows = [cy + n, cy - n].filter((r) => r >= 0 && isFree(x, base.y + r * step.h));
        if (!rows.length) continue;
        const y = base.y + rows.sort((a, b) => Math.abs(a - wy) - Math.abs(b - wy))[0] * step.h;
        const d = Math.hypot(x - want.x, y - want.y);
        if (d < bestD) { best = { x, y }; bestD = d; }
        break;
      }
      return best;
    }

    const last = parent ? Math.max(0, Math.floor(_cols(this.folders[parent].w)) - 1) : Infinity;
    const wx = Math.clamp((want.x - base.x) / step.w, first, last), cx = Math.round(wx);
    const test = (c, r) => {
      if (c < first || c > last || r < first) return;
      const d = Math.hypot((c - wx) * step.w, (r - wy) * step.h);
      if (d >= bestD) return;
      const at = { x: base.x + c * step.w, y: base.y + r * step.h };
      if (isFree(at.x, at.y)) { best = at; bestD = d; }
    };
    // Ring by ring, until the next ring is farther than what is found
    for (let n = 0; !best || (n - 0.5) * Math.min(step.w, step.h) < bestD; n++) {
      for (let i = -n; i <= n; i++) { test(cx + i, cy - n); if (n) test(cx + i, cy + n); }
      for (let i = 1 - n; i < n; i++) { test(cx - n, cy + i); test(cx + n, cy + i); }
    }
    return best;
  }

  /** The card in the cell nearest to the wanted place; beside the cells (over the folder's name, say) there is none. */
  cardAt(parent, want) {
    const base = this._base(parent);
    const x = base.x + Math.round((want.x - base.x) / CELL.w) * CELL.w;
    const y = base.y + Math.round((want.y - base.y) / CELL.h) * CELL.h;
    return (this._cards.get(parent) ?? []).find((s) => {
      const r = this.scenes[s.id];
      return r?.p === parent && r.x === x && r.y === y;
    })?.id ?? null;
  }

  /** Puts on the table what is not on it, and fits the sizes of the folders. What stands right stays. */
  _align(parent) {
    let changed = false;
    const folder = this.folders[parent];
    // The middle for the cards depends on the width, the width on what is inside, and the inner frames reach the edge
    for (let guard = 0; guard < 5; guard++) {
      let again = false;
      for (const f of this._subfolders.get(parent) ?? []) if (this._align(f.id)) again = true;
      if (this._alignItems(parent)) again = true;
      if (folder?.w) {
        const size = this.wholeSize(parent, folder.w, folder.h);
        if (size.w !== folder.w || size.h !== folder.h) {
          const isBigger = size.w > folder.w || size.h > folder.h, { h } = folder;
          Object.assign(folder, size);
          // The neighbours make room; otherwise the folder itself would have to look for another place
          if (isBigger && Number.isFinite(folder.x) && folder.p === this.parentFolder(parent)) this._pushAside(parent, h);
          again = true;
        }
      }
      if (!again) break;
      changed = true;
    }
    return changed;
  }

  _alignItems(parent) {
    const items = [], taken = [];
    for (const f of this._subfolders.get(parent) ?? []) {
      const r = this.folders[f.id];
      if (r?.p === parent && Number.isFinite(r.x)) items.push({ r, w: r.w, h: r.h, isFrame: true });
    }
    for (const s of this._cards.get(parent) ?? []) {
      const r = this.scenes[s.id];
      if (r?.p === parent && Number.isFinite(r.x)) items.push({ r, ...CARD });
    }
    const loose = items.filter((it) => {
      const { r, w, h, isFrame } = it, step = _step(it), base = this._base(parent, isFrame), box = { x: r.x, y: r.y, w, h, isFrame };
      const right = (parent && isFrame ? r.x >= PAD : (r.x - base.x) % step.w === 0)
        && (r.y - base.y) % step.h === 0 && !taken.some((s) => _hit(box, s, GAP));
      if (right) taken.push(box);
      return !right;
    });
    loose.sort((a, b) => a.r.y - b.r.y || a.r.x - b.r.x);
    for (const it of loose) {
      const box = { x: it.r.x, y: it.r.y, w: it.w, h: it.h, isFrame: it.isFrame };
      Object.assign(it.r, this._nearest(parent, box, taken));
      taken.push({ ...box, x: it.r.x, y: it.r.y });
    }
    return loose.length > 0;
  }

  /* --------------------------------------- frames --------------------------------------- */

  /** The smallest size at which the frame still holds everything in it: whole columns and rows of cards, and close
   *  around the inner frames. */
  minSize(id) {
    const base = this._base(id);
    let w = _frameW(1), h = _frameH(1);
    for (const r of this.siblings(id)) {
      w = Math.max(w, r.isFrame ? r.x + r.w + PAD : _frameW(Math.round((r.x - base.x) / CELL.w) + 1));
      h = Math.max(h, r.y + r.h + PAD);
    }
    return { w, h };
  }

  /** Puts the cards that have just come to the folder one after another. A new folder takes the shape they had and the
   *  place nearest to it.
   *  @param {string[]} ids
   *  @param {{p, x, y}[]} before   where they were */
  gather(folder, ids, before, isNew) {
    const r = this.folders[folder] ??= { p: this.parentFolder(folder), x: PAD, y: HEAD };
    const cards = ids.map((id, i) => ({ id, ...before[i] })).sort((a, b) => a.y - b.y || a.x - b.x);
    for (const c of cards) this.scenes[c.id] = { p: undefined };
    if (isNew) {
      const own = cards.filter((c) => c.p === r.p);
      const cols = Math.min(cards.length, new Set(own.map((c) => c.x)).size || 1);
      Object.assign(r, { w: _frameW(cols), h: _frameH(Math.ceil(cards.length / cols)) });
      if (own.length) {
        const want = { x: Math.min(...own.map((c) => c.x)) - PAD, y: Math.min(...own.map((c) => c.y)), w: r.w, h: r.h, isFrame: true };
        Object.assign(r, this.nearestFree(r.p, [want], [folder])[0]);
      }
    }
    const limit = Math.floor(_cols(r.w)) * CELL.w - GAP;
    for (const c of cards) this.scenes[c.id] = { p: folder, ...this._firstFree(folder, CARD, limit) };
  }

  /** The widths at which an inner frame ends where something else does: at the edge of the outer one, with another
   *  frame, or right before it. */
  edges(id) {
    const r = this.folders[id], outer = this.folders[r?.p];
    if (!outer?.w) return [];
    const ends = [outer.w - PAD];
    for (const s of this.siblings(r.p, [id])) if (s.isFrame) ends.push(s.x + s.w, s.x - GAP);
    return ends.map((x) => x - r.x).filter((w) => w > 0);
  }

  /** The nearest size with whole columns and rows, or the smallest one for the contents of the folder, if given; see
   *  also edges. */
  wholeSize(id, w, h) {
    const min = id ? this.minSize(id) : { w: _frameW(1), h: _frameH(1) };
    const nearest = (v, min, count, size, more = []) => [...more, min, size(Math.floor(count(v))), size(Math.ceil(count(v))), size(Math.ceil(count(min)))]
      .filter((o) => o >= min).reduce((a, b) => Math.abs(b - v) < Math.abs(a - v) ? b : a);
    return { w: nearest(w, min.w, _cols, _frameW, this.edges(id)), h: nearest(h, min.h, _rows, _frameH) };
  }

  /** Grows the frame to hold its contents. */
  _grow(id) {
    if (!id) return false;
    const r = this.folders[id], min = this.minSize(id);
    if (r.w >= min.w && r.h >= min.h) return false;
    r.w = Math.max(r.w ?? 0, min.w);
    r.h = Math.max(r.h ?? 0, min.h);
    return true;
  }

  /** After the frame has got another size: neighbours are pushed aside, the outer ones grow. */
  resized(id) {
    this._pushAside(id);
    this.settle(this.parentFolder(id));
  }

  /** After a change inside a frame: grows it and all the outer ones, neighbours are pushed aside. */
  settle(id) {
    for (let p = id; p; p = this.parentFolder(p)) {
      const { h } = this.folders[p];
      if (!this._grow(p)) break;
      this._pushAside(p, h);
    }
    this._align(null);
  }

  /** What stood under something goes down with it, not to the side.
   *  @param {number} [h]   how high the frame was */
  _pushAside(id, h) {
    const parent = this.parentFolder(id);
    const items = [
      ...(this._subfolders.get(parent) ?? []).map((f) => this.folders[f.id]),
      ...(this._cards.get(parent) ?? []).map((s) => this.scenes[s.id]),
    ].filter((r) => r?.p === parent);
    const box = (r) => ({ x: r.x, y: r.y, w: r.w ?? CARD.w, h: r.h ?? CARD.h });
    const first = this.folders[id], queue = [first];
    const was = new Map(items.map((r) => [r, box(r)]));
    if (h) was.get(first).h = h;
    const isUnder = (b, a) => b.y >= a.y + a.h && b.x < a.x + a.w && a.x < b.x + b.w;
    for (let guard = 0; queue.length && guard < 500; guard++) {
      const a = queue.shift(), A = box(a);
      for (const b of items) {
        const B = box(b);
        if (b === a || b === first || !_hit(A, B, GAP)) continue;
        const right = A.x + A.w + GAP - B.x, down = A.y + A.h + GAP - B.y;
        const isDown = right >= down || isUnder(was.get(b), was.get(a));
        const isFrame = b.w !== undefined, step = _step({ isFrame }), base = this._base(parent, isFrame);
        if (!isDown && parent && isFrame) b.x = A.x + A.w + GAP;
        else if (!isDown) b.x = base.x + Math.ceil((B.x + right - base.x) / step.w) * step.w;
        else b.y = base.y + Math.ceil((B.y + down - base.y) / step.h) * step.h;
        queue.push(b);
      }
    }
  }

  /** The frame's corner in board coordinates. */
  origin(id) {
    let x = 0, y = 0;
    for (let p = id; p; p = this.parentFolder(p)) { x += this.folders[p].x; y += this.folders[p].y; }
    return { x, y };
  }

  bounds() {
    const all = this.siblings(null);
    if (!all.length) return { x: 0, y: 0, w: 1, h: 1 };
    const x = Math.min(...all.map((r) => r.x)), y = Math.min(...all.map((r) => r.y));
    return { x, y, w: Math.max(...all.map((r) => r.x + r.w)) - x, h: Math.max(...all.map((r) => r.y + r.h)) - y };
  }
}
