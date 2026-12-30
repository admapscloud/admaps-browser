// ADMaps Browser, the scene map — the panel with the favorite scenes on the left of the board. Without favorites there is no panel;
// the first one brings it up, and then the handle hides and shows it. Dragging a card changes the order.

import { MODULE_ID } from "../site.mjs";
import { save, read } from "./store.mjs";

const DRAG_START = 4;              // px the mouse has to travel before a press becomes a drag
const EDGE = 40;                   // px from the end of the list where a dragged card scrolls it…
const SCROLL_SPEED = 600;          // …px per second

const _el = (tag, cls, parent) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  parent.appendChild(e);
  return e;
};

export class Favorites {
  /** @param {HTMLElement} root
   *  @param {object} board  makeCard, paintCard — the cards look and work like those of the board;
   *                         onOpen(id) — double click; onChange() — a scene has been added or removed */
  constructor(root, board) {
    this.board = board;
    this.ids = [...read("sceneMapFavorites")];
    const L = (key) => game.i18n.localize(`ADMAPS_BROWSER.sceneMap.${key}`);
    this.el = _el("div", "asm-favorites", root);
    this.handle = _el("button", "asm-handle", this.el);
    this.handle.type = "button";
    this.handle.setAttribute("aria-label", L("favoritesToggle"));
    this.handle.innerHTML = '<i class="asm-arrow fa-solid"></i>';
    this.handle.addEventListener("click", () => this._setOpen(!this.isOpen));
    _el("div", "asm-ftitle", this.el).textContent = L("favorites");
    this.list = _el("div", "asm-flist", this.el);
    this.list.addEventListener("dblclick", (ev) => {
      const card = ev.target.closest(".asm-star") ? null : ev.target.closest(".asm-card");
      if (card) board.onOpen(card.dataset.entryId);
    });
    this.list.addEventListener("pointerdown", (ev) => this._onDown(ev));
    this.list.addEventListener("pointermove", (ev) => this._onMove(ev));
    this.list.addEventListener("pointerup", (ev) => { if (ev.pointerId === this._drag?.pointer) this._endDrag(true); });
    this.list.addEventListener("pointercancel", () => this._endDrag(false));
    this._show(game.settings.get(MODULE_ID, "sceneMapFavoritesOpen"));
  }
  cards = new Map();               // scene id → element
  _drag = null;                    // the pressed card
  _found = null;                   // ids of the scenes the search has left; null — all of them

  /** The search on the board works here as well. */
  filter(ids) {
    this._found = ids;
    for (const [id, el] of this.cards) el.classList.toggle("is-out", !!ids && !ids.has(id));
  }

  /** The part of the screen the panel takes on the left, px. */
  get width() { return this.isOpen && !this.el.hidden ? this.el.getBoundingClientRect().right : 0; }

  has(id) { return this.ids.includes(id); }

  load(ids) {
    this.ids = [...ids];
    this.paint();
    this.board.onChange();
  }

  toggle(id) {
    if (this.el.hidden) this._setOpen(true);
    this.load(this.has(id) ? this.ids.filter((i) => i !== id) : [...this.ids, id]);
    save("sceneMapFavorites", this.ids.filter((i) => game.scenes.has(i)));
  }

  paint() {
    const ids = this.ids.filter((id) => game.scenes.has(id));
    for (const [id, el] of this.cards) if (!ids.includes(id)) { el.remove(); this.cards.delete(id); }
    for (const id of ids) {
      const scene = game.scenes.get(id);
      let el = this.cards.get(id);
      if (!el) {
        this.cards.set(id, el = this.board.makeCard(scene));
        el.classList.add("is-favorite");
        this.list.append(el);
      }
      this.board.paintCard(el, scene);
    }
    if (!this.isDragging) this._arrange(ids);
    this.filter(this._found);
    this.el.hidden = !ids.length;
  }

  _arrange(ids) {
    ids.forEach((id, i) => {
      const el = this.cards.get(id), there = this.list.children[i];
      if (el && there !== el) this.list.insertBefore(el, there ?? null);
    });
  }

  /* --------------------------------------- order ----------------------------------------- */

  get isDragging() { return !!this._drag?.moved; }

  _onDown(ev) {
    const el = ev.target.closest(".asm-card");
    if (ev.button !== 0 || !el || ev.target.closest(".asm-star")) return;
    this._drag = { el, pointer: ev.pointerId, start: ev.clientY, y: ev.clientY, moved: false };
  }

  _onMove(ev) {
    const d = this._drag;
    if (!d || ev.pointerId !== d.pointer) return;
    d.y = ev.clientY;
    if (!d.moved) {
      if (Math.abs(d.y - d.start) < DRAG_START) return;
      d.moved = true;
      d.grab = d.start - d.el.getBoundingClientRect().top;
      this.list.setPointerCapture(d.pointer);
      d.el.classList.add("is-dragged");
      this._scroll();
    }
    this._follow();
  }

  /** The card is under the mouse, its place in the list is where its middle has passed the middles of the others. */
  _follow() {
    const { el, y, grab } = this._drag, { list } = this;
    const max = list.scrollHeight - el.offsetHeight;
    const top = Math.clamp(y - grab - list.getBoundingClientRect().top + list.scrollTop, 0, max);
    const middle = top + el.offsetHeight / 2, of = (e) => e.offsetTop + e.offsetHeight / 2;
    // The neighbor that is seen: the search may have taken some out
    const next = (side) => { let e = el; do e = e[side]; while (e?.classList.contains("is-out")); return e; };
    for (let e; (e = next("previousElementSibling")) && middle < of(e);) e.before(el);
    for (let e; (e = next("nextElementSibling")) && middle > of(e);) e.after(el);
    el.style.transform = `translateY(${top - el.offsetTop}px)`;
  }

  /** A long list scrolls while the card is held at its end. */
  _scroll(last = performance.now()) {
    const d = this._drag, now = performance.now(), step = SCROLL_SPEED * (now - last) / 1000;
    if (!d) return;
    if (!d.el.isConnected) { this._endDrag(false); return; }        // removed meanwhile, or the board is closed
    const box = this.list.getBoundingClientRect(), before = this.list.scrollTop;
    if (d.y < box.top + EDGE) this.list.scrollTop -= step;
    else if (d.y > box.bottom - EDGE) this.list.scrollTop += step;
    if (this.list.scrollTop !== before) this._follow();
    requestAnimationFrame(() => { if (this._drag === d) this._scroll(now); });
  }

  cancelDrag() { this._endDrag(false); }

  _endDrag(keep) {
    const d = this._drag;
    this._drag = null;
    if (!d?.moved) return;
    if (this.list.hasPointerCapture(d.pointer)) this.list.releasePointerCapture(d.pointer);
    d.el.classList.remove("is-dragged");
    d.el.style.transform = "";
    const ids = [...this.list.children].map((el) => el.dataset.entryId);
    if (keep && ids.join() !== this.ids.join()) {
      this.ids = ids;
      save("sceneMapFavorites", ids);
    }
    this.paint();
  }

  _setOpen(on) {
    if (on === this.isOpen) return;
    game.settings.set(MODULE_ID, "sceneMapFavoritesOpen", on);
    this._show(on);
  }

  _show(on) {
    this.isOpen = on;
    this.el.classList.toggle("is-hidden", !on);
    const arrow = this.handle.querySelector(".asm-arrow").classList;
    arrow.toggle("fa-chevron-right", !on);
    arrow.toggle("fa-chevron-left", on);
  }
}
