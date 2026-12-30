// ADMaps Browser, the scene map — the board itself: elements, camera, mouse.
//
// Mouse: left on a card — drag it (into another frame = into another folder), left on a frame — drag the frame, the
// corner — resize it, left on the empty board / right / middle anywhere — pan, wheel — zoom, right click on a card
// or on the name of a folder — the scene directory's own menu, double click — view the scene. With Shift: a click adds
// a card to the selection or takes it out, a drag selects with a rectangle; dragging one of the selected cards moves
// them all. Ctrl+Z takes back the last change, Ctrl+Y or Ctrl+Shift+Z makes it again.

import { MODULE_ID } from "../site.mjs";
import { openMap } from "../browser.mjs";
import { boardMenu, createDialog, directoryMenu, mapOf, menuEntry, openWindows } from "./compat.mjs";
import { askSubfolder } from "./subfolder-dialog.mjs";
import { closeUp, putBeside, resizeFolder } from "./arrange.mjs";
import { tidy } from "./tidy.mjs";
import { Layout, CARD, GAP, PAD, TAB } from "./layout.mjs";
import { History } from "./history.mjs";
import { Favorites } from "./favorites.mjs";
import { Preview } from "./preview.mjs";
import { pauseCanvas } from "./canvas-pause.mjs";
import { save, read } from "./store.mjs";
import { SearchBar } from "./search-bar.mjs";

const ZOOM_MIN = 0.05, ZOOM_MAX = 2;
const DRAG_START = 4;              // px the mouse has to travel before a press becomes a drag
const DOUBLE_CLICK = 400;          // ms
const SELECT_RING = 3;             // px on screen: the outline of a selected card
const TITLE_SIZE = 48;             // px at 100%, see .asm-tab: the names of the folders zoom together with the cards

const STILL = 180;                 // ms without a move of the camera after which it counts as standing
const SHOW_ZOOM = 0.8;             // how close the camera comes to a card that was looked for
const SIDE_WIDTH = 300;            // px, the search, the favorites and their handle
const FOLDER_ICON = '<i class="fa-solid fa-folder-plus"></i>';

const _el = (tag, cls, parent) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  parent?.appendChild(e);
  return e;
};

class Board {
  root = null;
  layout = null;
  frames = new Map();              // folder id → element
  cards = new Map();               // scene id → element
  selected = new Set();            // scene ids
  found = null;                    // ids of the scenes the search has left on the board; null — all of them
  cam = null;                      // stays while the page is open; after a reload the whole board is shown
  history = new History();         // stays while the page is open
  _sending = Promise.resolve();    // the documents go to their folders one change after another
  _moves = new Map();              // document id → its latest change of folder that is still under way
  _press = null;                   // what the pressed mouse button is doing
  _dirty = false;                  // the layout has changes that are not saved yet

  get isOpen() { return !!this.root; }

  /* ------------------------------------- open / close ------------------------------------ */

  open() {
    if (this.isOpen || !game.user.isGM) return;
    this.layout = new Layout(read("sceneMapLayout"));
    this._sceneAtOpen = canvas.scene?.id ?? null;
    this._windowsAtOpen = new Set(openWindows());

    this.root = _el("div");
    this.root.id = "adm-scene-map";
    this.world = _el("div", "asm-world", this.root);
    const close = _el("button", "asm-close", this.root);
    close.type = "button";
    close.setAttribute("aria-label", game.i18n.localize("ADMAPS_BROWSER.sceneMap.close"));
    close.innerHTML = '<i class="fa-solid fa-xmark"></i>';
    close.addEventListener("click", () => this.close());
    document.body.appendChild(this.root);
    this.preview = new Preview(this.root);
    const side = _el("div", "asm-side", this.root);
    this.search = new SearchBar(side, {
      onFilter: (ids, isTyped) => this._filter(ids, isTyped), onPick: (id) => this._showCard(id),
      onOffer: (release) => this._windowsAtOpen.delete(openMap(release)),       // Escape closes it, not the board
    });

    const on = (type, fn, opts) => this.root.addEventListener(type, fn.bind(this), opts);
    on("pointerdown", this._onDown);
    on("pointermove", this._onMove);
    on("pointerup", this._onUp);
    on("pointercancel", this._onCancel);
    on("pointerover", this._onOver);
    on("pointerleave", () => this.preview.hover(null));
    on("wheel", this._onWheel, { passive: false });
    // Before the menu's own listener: the right button that has panned the board does not open a menu
    on("contextmenu", (ev) => {
      if (this._panned) { ev.preventDefault(); ev.stopImmediatePropagation(); return; }
      this._menuAt = { x: ev.clientX, y: ev.clientY };
      this.root.classList.toggle("is-empty-place", ev.target === this.root);     // the menu below looks for it
    }, { capture: true });
    this._onKey = this._onKey.bind(this);
    window.addEventListener("keydown", this._onKey, { capture: true });

    on("click", (ev) => {
      const star = ev.target.closest(".asm-star");
      if (star) this.favorites.toggle(star.closest(".asm-card").dataset.entryId);
    });
    this.favorites = new Favorites(side, {
      makeCard: (scene) => this._makeCard(scene), paintCard: (el, scene) => this._paintCard(el, scene),
      onOpen: (id) => this._viewScene(id), onChange: () => this._paintStars(),
    });

    // The menus of the scene directory itself, for scenes and for folders: the same entries, the same hooks for modules.
    // There the buttons on a folder create things in it, here the menu does
    directoryMenu(this.root, ".asm-card[data-entry-id]", "Scene", () => [this._gatherOption()]);
    directoryMenu(this.root, ".asm-tab", "Folder", () => this._createOptions());
    boardMenu(this.root, ".is-empty-place", this._boardOptions());

    this.sync();
    if (!this.cam || !this._anythingInView()) this._fitView();
    this._applyCamera();
    if (this._dirty) this._save();
    this._resumeCanvas = pauseCanvas();
  }

  /** The entries of the folder's menu that create something in it. */
  _createOptions() {
    const idOf = (tab) => tab.closest(".asm-frame").dataset.folderId;
    const under = (tab) => { const { left, bottom } = tab.getBoundingClientRect(); return { x: left, y: bottom }; };
    return [
      menuEntry({
        label: "ADMAPS_BROWSER.sceneMap.createSubfolder", icon: FOLDER_ICON,
        visible: (tab) => this.layout.depth(idOf(tab)) < CONST.FOLDER_MAX_DEPTH,
        onClick: (tab) => this._create(Folder, idOf(tab), under(tab)),
      }),
      menuEntry({
        label: "ADMAPS_BROWSER.sceneMap.createScene", icon: `<i class="${CONFIG.Scene.sidebarIcon}"></i>`,
        onClick: (tab) => this._create(Scene, idOf(tab), under(tab)),
      }),
      menuEntry({
        label: "ADMAPS_BROWSER.sceneMap.tidy", icon: '<i class="fa-solid fa-table-cells-large"></i>',
        visible: (tab) => this.layout.siblings(idOf(tab)).length > 0,
        onClick: (tab) => {
          const done = this.history.start(this.layout);
          tidy(this.layout, idOf(tab));
          done();
          this._save();
          this.requestSync();
        },
      }),
    ];
  }

  /** The entry of the scene's menu that sends the card, or all the selected ones, to a subfolder of its folder. */
  _gatherOption() {
    return menuEntry({
      label: "ADMAPS_BROWSER.sceneMap.toSubfolder", icon: '<i class="fa-solid fa-folder-tree"></i>',
      onClick: (card) => {
        const id = card.dataset.entryId;
        this._toSubfolder(this.selected.has(id) ? [...this.selected] : [id], game.scenes.get(id)?.folder?.id ?? null);
      },
    });
  }

  async _toSubfolder(ids, parent) {
    const choice = await askSubfolder(parent, this._menuAt);
    if (!choice || !this.isOpen) return;
    let into = choice.id, made;
    const done = this.history.start(this.layout);
    if (!into) {
      const name = choice.name || Folder.implementation.defaultName();
      made = await Folder.implementation.create({ name, type: "Scene", folder: parent }).catch((err) => {
        console.error(`${MODULE_ID} |`, err);                  // Foundry has told the user already
      });
      into = made?.id;
    }
    if (!into || !this.isOpen || !game.folders.has(into)) return;
    const { layout } = this;
    const items = ids.filter((id) => game.scenes.has(id) && game.scenes.get(id).folder?.id !== into)
      .map((id) => ({ id, before: { ...layout.scenes[id] }, to: into }));
    for (const it of items) layout.pending.set(it.id, into);
    layout.readTree();
    layout.gather(into, items.map((it) => it.id), items.map((it) => it.before), !choice.id);
    layout.settle(into);
    done(made);
    this._select([]);
    this._save();
    this.requestSync();
    this._sendMove(Scene, items);
  }

  /** The menu of an empty place on the open board: what is created appears there. */
  _boardOptions() {
    return [
      menuEntry({ label: "ADMAPS_BROWSER.sceneMap.createFolder", icon: FOLDER_ICON, onClick: () => this._create(Folder, null, this._menuAt) }),
      menuEntry({
        label: "ADMAPS_BROWSER.sceneMap.createScene", icon: `<i class="${CONFIG.Scene.sidebarIcon}"></i>`,
        onClick: () => this._create(Scene, null, this._menuAt),
      }),
    ];
  }

  /** Foundry's own dialog, at the given point of the screen. */
  _create(cls, folder, at) {
    // Not from the promise of the dialog: the one of a folder never resolves
    this._spot = folder ? null : { cls: cls.documentName, ...this._toWorld(at) };
    createDialog(cls, folder, at);
  }

  /** Something has been created in the world: made from the menu of an empty place, it stands there. */
  onCreate(doc, userId) {
    const spot = this._spot;
    if (!this.isOpen || !spot || userId !== game.user.id || doc.documentName !== spot.cls || doc.folder) return;
    this._spot = null;
    const isScene = spot.cls === "Scene", size = isScene ? CARD : { ...this.layout.wholeSize(null, 0, 0), isFrame: true };
    const [at] = this.layout.nearestFree(null, [{ x: spot.x, y: spot.y, ...size }], [doc.id]);
    if (isScene) this.layout.scenes[doc.id] = { p: null, ...at };
    else this.layout.folders[doc.id] = { p: null, w: size.w, h: size.h, ...at };
    this._save();
  }

  close() {
    if (!this.isOpen) return;
    this._spot = null;
    this._resumeCanvas?.();
    clearTimeout(this._still);
    this._isMoving = false;
    this._onCancel();
    this.preview.hide();
    ui.context?.close({ animate: false });
    window.removeEventListener("keydown", this._onKey, { capture: true });
    if (this._dirty) this._save();
    this.root.remove();
    this.root = this.world = null;
    this.frames.clear();
    this.cards.clear();
    this.selected.clear();
    this.found = null;
  }

  toggle() { this.isOpen ? this.close() : this.open(); }

  /* ---------------------------------------- data ----------------------------------------- */

  _save() {
    this._dirty = false;
    return save("sceneMapLayout", foundry.utils.deepClone(this.layout.toObject()));
  }

  /** The layout setting has changed (our own save or another GM). */
  onLayoutSetting(value, userId) {
    if (!this.isOpen || userId === game.user.id) return;
    this.layout.load(value);
    this._dirty = false;
    this.requestSync();
  }

  onFavoritesSetting(value, userId) {
    if (this.isOpen && userId !== game.user.id) this.favorites.load(value);
  }

  /** Something about scenes or folders has changed in the world. */
  requestSync() {
    if (!this.isOpen) return;
    this._syncSoon ??= requestAnimationFrame(() => { this._syncSoon = null; if (this.isOpen) this.sync(); });
  }

  /** Brings the elements in line with the documents and the layout. */
  sync() {
    if (this._press?.moved && this._press.kind !== "pan") { this._syncAfterDrag = true; return; }
    if (this.layout.refresh()) this._dirty = true;

    const folders = game.folders.filter((f) => f.type === "Scene");
    for (const [id, el] of this.frames) if (!game.folders.has(id)) { el.remove(); this.frames.delete(id); }
    for (const [id, el] of this.cards) if (!game.scenes.has(id)) { el.remove(); this.cards.delete(id); this.selected.delete(id); }
    for (const f of folders) if (!this.frames.has(f.id)) this.frames.set(f.id, this._makeFrame(f));
    for (const s of game.scenes) if (!this.cards.has(s.id)) this.cards.set(s.id, this._makeCard(s));

    for (const f of folders) {
      const el = this.frames.get(f.id);
      this._attach(el, this.layout.parentOf(f));
      if (el.title_.textContent !== f.name) { el.title_.textContent = f.name; el.titleW_ = 0; }
      if (f.color) el.style.setProperty("--asm-color", f.color.css ?? String(f.color));
      else el.style.removeProperty("--asm-color");
    }
    for (const s of game.scenes) {
      const el = this.cards.get(s.id);
      this._attach(el, this.layout.parentOf(s));
      this._paintCard(el, s);
    }
    this._paintStars();
    this.favorites.paint();
    this._position();
    if (this.search.isActive) this.search.refresh();
  }

  /** The search: the cards that do not match are not there — neither to see nor to select. */
  _filter(ids, isTyped) {
    this.found = ids;
    for (const [id, el] of this.cards) el.classList.toggle("is-out", !!ids && !ids.has(id));
    this.favorites.filter(ids);
    if (ids) this._select([...this.selected].filter((id) => ids.has(id)));
    this.preview.hover(null);
    if (isTyped && ids?.size) this._fitCards(ids);
  }

  /** Moves the camera so that all these cards are seen, right of the search and the favorites. */
  _fitCards(ids) {
    const rects = [...ids].map((id) => this.layout.scenes[id]).filter(Boolean).map((r) => {
      const o = this.layout.origin(r.p);
      return { x: o.x + r.x, y: o.y + r.y };
    });
    if (!rects.length) return;
    const x = Math.min(...rects.map((r) => r.x)), y = Math.min(...rects.map((r) => r.y));
    const w = Math.max(...rects.map((r) => r.x)) + CARD.w - x, h = Math.max(...rects.map((r) => r.y)) + CARD.h - y;
    this._fitView({ x, y, w, h }, SIDE_WIDTH, SHOW_ZOOM);
    this._applyCamera(true);
  }

  /** A card of the board or of the favorites panel. */
  _paintCard(el, s) {
    if (el.name_.textContent !== s.name) el.name_.textContent = s.name;
    el.classList.toggle("is-active", s.active);
    const thumb = s.thumb || "";
    if (el.src_ === thumb) return;
    el.src_ = thumb;
    el.img_.hidden = !thumb;
    if (thumb) el.img_.src = foundry.utils.getRoute(thumb); else el.img_.removeAttribute("src");
  }

  _paintStars() {
    for (const [id, el] of this.cards) el.classList.toggle("is-favorite", this.favorites.has(id));
  }

  _attach(el, parentId) {
    const parent = parentId ? this.frames.get(parentId) : this.world;
    if (parent && el.parentElement !== parent) parent.appendChild(el);
  }

  _position() {
    const px = (el, r, size) => {
      el.style.left = `${r.x}px`;
      el.style.top = `${r.y}px`;
      if (size) { el.style.width = `${r.w}px`; el.style.height = `${r.h}px`; }
    };
    for (const [id, el] of this.frames) if (this.layout.folders[id]) px(el, this.layout.folders[id], true);
    for (const [id, el] of this.cards) if (this.layout.scenes[id]) px(el, this.layout.scenes[id]);
    this._fitTitles();
  }

  _makeFrame(folder) {
    // The classes and the data of a folder in the scene directory: the entries of its menu look for them
    const el = _el("div", "asm-frame directory-item folder");
    el.dataset.folderId = folder.id;
    el.dataset.uuid = folder.uuid;
    // The rect of the frame takes in the tab: the panel starts TAB px lower
    el.title_ = _el("div", "asm-tab folder-header", el);
    _el("div", "asm-panel", el).style.top = `${TAB}px`;
    el.title_.style.bottom = `calc(100% - ${TAB + 2}px)`;    // 2px — over the panel's border: one outline
    _el("div", "asm-resize", el);
    return el;
  }

  _makeCard(scene) {
    // The classes of a row of the scene directory: the entries of its menu look for them
    const el = _el("div", "asm-card directory-item entry document scene");
    el.dataset.entryId = el.dataset.documentId = scene.id;     // the second — for the menu of Foundry 12
    const box = _el("div", "asm-thumb", el);
    el.img_ = _el("img", "", box);
    el.img_.draggable = false;
    el.img_.decoding = "async";
    el.img_.alt = "";
    el.img_.hidden = true;
    el.img_.addEventListener("error", () => { el.img_.hidden = true; });   // the file is gone
    el.src_ = "";
    el.name_ = _el("span", "", _el("div", "asm-name", el));
    _el("i", "asm-star fa-solid fa-star", el);
    return el;
  }

  /* --------------------------------------- camera ---------------------------------------- */

  _toWorld(p) { return { x: (p.x - this.cam.x) / this.cam.z, y: (p.y - this.cam.y) / this.cam.z }; }

  /** The wheel or the mouse moves the camera: painted once a frame. Until it stands the board is moved as a finished
   *  picture and not drawn anew at every step. */
  _moveCamera(p) {
    if (!this._isMoving) {
      this._isMoving = true;
      this._pictureAt = this.cam.z;
      this.root.classList.add("is-moving");
      this.preview.pause();
    }
    this._paintSoon ??= requestAnimationFrame(() => {
      this._paintSoon = null;
      if (this.isOpen) this._applyCamera();
    });
    clearTimeout(this._still);
    this._still = setTimeout(() => {
      this._isMoving = false;
      this.root.classList.remove("is-moving", "is-redrawn");
      this._applyCamera();
      const card = this._press ? null : document.elementFromPoint(p.x, p.y)?.closest("#adm-scene-map .asm-card");
      this._hover(card);
      this.preview.resume();
    }, STILL);
  }

  _applyCamera(isSmooth = false) {
    this.root.classList.toggle("is-gliding", isSmooth);
    const { x, y, z } = this.cam;
    this.world.style.transform = `translate(${x}px, ${y}px) scale(${z})`;
    const step = 40 * z * (z < 0.4 ? 4 : 1);
    this.root.style.backgroundSize = `${step}px ${step}px`;
    this.root.style.backgroundPosition = `${x}px ${y}px`;
    // On the way the board is drawn anew only when the picture has become too coarse
    let isDrawn = true;
    if (this._isMoving) {
      isDrawn = Math.max(z / this._pictureAt, this._pictureAt / z) > 1.8;
      if (isDrawn) this._pictureAt = z;
      this.root.classList.toggle("is-redrawn", isDrawn);
    }
    if (isDrawn && this._ringsAt !== z) {
      this._ringsAt = z;
      for (const id of this.selected) this._paintRing(this.cards.get(id));
      for (const it of this._press?.items ?? []) this._paintRing(it.slot);
    }
  }

  /** All names are of one size; only one wider than its frame is smaller. */
  _fitTitles() {
    // Width in em: everything in the tab is sized by its font
    for (const el of this.frames.values()) el.titleW_ ||= el.title_.offsetWidth / parseFloat(getComputedStyle(el.title_).fontSize);
    for (const [id, el] of this.frames) {
      const size = Math.min(TITLE_SIZE, ((this.layout.folders[id]?.w ?? 0) - 20) / (el.titleW_ || 1));
      el.title_.style.fontSize = `${size}px`;
      el.tabW_ = size * el.titleW_;
    }
  }

  /** Not for the whole board at once: that would restyle every card at every step of the zoom. */
  _paintRing(el) { el?.style.setProperty("--asm-ring", `${Math.clamp(SELECT_RING / this.cam.z, 3, 16)}px`); }

  _fitView(b = this.layout.bounds(), left = this.favorites.width, zoomMax = 1) {
    const W = this.root.clientWidth - left, H = this.root.clientHeight, m = 60;
    const z = Math.clamp(Math.min((W - m * 2) / b.w, (H - m * 2) / b.h), ZOOM_MIN, zoomMax);
    this.cam = { x: left + (W - b.w * z) / 2 - b.x * z, y: (H - b.h * z) / 2 - b.y * z, z };
  }

  /** The card in the middle of the screen, large enough to read its name. */
  _showCard(id) {
    const r = this.layout.scenes[id];
    if (!r) return;
    const o = this.layout.origin(r.p), z = Math.max(this.cam.z, SHOW_ZOOM);
    this.cam = {
      x: (this.root.clientWidth + this.favorites.width) / 2 - (o.x + r.x + CARD.w / 2) * z,
      y: this.root.clientHeight / 2 - (o.y + r.y + CARD.h / 2) * z, z,
    };
    this._applyCamera(true);
  }

  _anythingInView() {
    const a = this._toWorld({ x: 0, y: 0 }), b = this._toWorld({ x: this.root.clientWidth, y: this.root.clientHeight });
    return this.layout.siblings(null).some((r) => r.x < b.x && r.x + r.w > a.x && r.y < b.y && r.y + r.h > a.y);
  }

  _onWheel(ev) {
    if (ev.target.closest(".asm-search, .asm-favorites")) return;       // their lists scroll
    ev.preventDefault();
    ev.stopPropagation();
    const p = { x: ev.clientX, y: ev.clientY }, at = this._toWorld(p);
    const delta = ev.deltaMode === 1 ? ev.deltaY * 33 : ev.deltaY;
    const z = Math.clamp(this.cam.z * Math.exp(-delta * 0.0014), ZOOM_MIN, ZOOM_MAX);
    this.cam = { x: p.x - at.x * z, y: p.y - at.y * z, z };
    if (this._press?.kind === "pan") Object.assign(this._press, { start: p, cam: { ...this.cam } });
    this._moveCamera(p);
    if (this._press?.moved && this._press.kind !== "pan") this._drag(p);
  }

  /* ---------------------------------------- mouse ---------------------------------------- */

  _onOver(ev) {
    if (!this._press && !this._isMoving) this._hover(ev.target.closest(".asm-card"));
  }

  _hover(card) { this.preview.hover(card, card && mapOf(game.scenes.get(card.dataset.entryId))); }

  _onDown(ev) {
    this.preview.hide();
    this._panned = false;
    if (this._press || ev.target.closest(".asm-close, .asm-search, .asm-favorites")) return;
    if (ev.button === 0 && ev.target.closest(".asm-star")) return;
    // A menu open: this click only closes it (Foundry does that on click), the right button opens it elsewhere
    const p = { x: ev.clientX, y: ev.clientY };
    const card = ev.target.closest(".asm-card"), frame = ev.target.closest(".asm-frame");
    const press = { button: ev.button, pointer: ev.pointerId, start: p, moved: false, card };

    if (ev.button === 0 && ev.shiftKey) Object.assign(press, { kind: "select", id: card?.dataset.entryId, base: new Set(this.selected) });
    else if (ev.button !== 0 || (!card && !frame)) Object.assign(press, { kind: "pan", cam: { ...this.cam } });
    else if (card) Object.assign(press, { kind: "card", id: card.dataset.entryId, el: card });
    else Object.assign(press, { kind: ev.target.closest(".asm-resize") ? "resize" : "frame", id: frame.dataset.folderId, el: frame });
    if (ev.button === 1) ev.preventDefault();   // no autoscroll
    this._press = press;
  }

  _onMove(ev) {
    const d = this._press;
    if (!d || ev.pointerId !== d.pointer) return;
    const p = { x: ev.clientX, y: ev.clientY };
    if (!d.moved) {
      if (Math.hypot(p.x - d.start.x, p.y - d.start.y) < DRAG_START) return;
      this._startDrag(d);
    }
    this._drag(p);
  }

  _startDrag(d) {
    d.moved = true;
    this.root.setPointerCapture(d.pointer);
    this.root.classList.add(`is-${d.kind}`);
    if (d.kind === "pan") { this._panned = d.button === 2; return; }
    const at = this._toWorld(d.start);
    if (d.kind === "select") {
      d.corner = at;
      d.box = _el("div", "asm-select", this.root);
      return;
    }
    if (d.kind === "resize") {
      const r = this.layout.folders[d.id];
      d.grab = { x: at.x - r.w, y: at.y - r.h };
      d.el.classList.add("is-held");
      d.before = foundry.utils.deepClone(this.layout.toObject());
      d.done = this.history.start(this.layout);
      return;
    }
    if (d.kind === "card" && !this.selected.has(d.id)) this._select([]);
    const rect = d.kind === "card" ? this.layout.scenes[d.id] : this.layout.folders[d.id];
    const o = this.layout.origin(rect.p);
    d.grab = { x: at.x - o.x - rect.x, y: at.y - o.y - rect.y };
    d.size = d.kind === "card" ? CARD : { w: rect.w, h: rect.h };
    d.from = rect.p;
    // Everything that moves: the frame, the card, or all the selected cards at their distances from the grabbed one
    const ids = d.kind === "card" && this.selected.size ? [...this.selected] : [d.id];
    d.items = ids.map((id) => {
      if (d.kind === "frame") return { id, el: d.el, from: d.from, dx: 0, dy: 0 };
      const r = this.layout.scenes[id], c = this.layout.origin(r.p);
      return { id, el: this.cards.get(id), from: r.p, dx: c.x + r.x - o.x - rect.x, dy: c.y + r.y - o.y - rect.y };
    });
    for (const it of d.items) {
      it.el.classList.add("is-dragged");
      this.world.appendChild(it.el);            // above everything, in board coordinates
      it.slot = _el("div", "asm-slot", this.world);
      this._paintRing(it.slot);
    }
    d.items.sort((a, b) => a.dy - b.dy || a.dx - b.dx);
  }

  _drag(p) {
    const d = this._press;
    if (d.kind === "pan") {
      this.cam.x = d.cam.x + p.x - d.start.x;
      this.cam.y = d.cam.y + p.y - d.start.y;
      this._moveCamera(p);
      return;
    }
    const at = this._toWorld(p);
    if (d.kind === "select") {
      const x = Math.min(at.x, d.corner.x), y = Math.min(at.y, d.corner.y);
      const w = Math.abs(at.x - d.corner.x), h = Math.abs(at.y - d.corner.y), { cam } = this;
      Object.assign(d.box.style, {
        left: `${x * cam.z + cam.x}px`, top: `${y * cam.z + cam.y}px`, width: `${w * cam.z}px`, height: `${h * cam.z}px`,
      });
      this._select([...d.base, ...this._cardsIn({ x, y, w, h })]);
      return;
    }
    if (d.kind === "resize") {
      // Always from what it was at the start: narrower and back again leaves everything in its place
      this.layout.load(d.before);
      resizeFolder(this.layout, d.id, at.x - d.grab.x, at.y - d.grab.y);
      this._position();
      return;
    }
    d.at = { x: at.x - d.grab.x, y: at.y - d.grab.y };
    for (const it of d.items) {
      it.el.style.left = `${d.at.x + it.dx}px`;
      it.el.style.top = `${d.at.y + it.dy}px`;
    }
    d.target = d.kind === "card" ? { into: this._frameAt(at) } : this._frameTarget(d, at);
    const { into } = d.target;
    if (into !== d.into) {
      this.frames.get(d.into)?.classList.remove("is-target");
      // The home frame is not lit: nothing changes there
      if (into && d.items.some((it) => it.from !== into)) this.frames.get(into)?.classList.add("is-target");
      d.into = into;
    }
    const swap = this._swapWith(d, d.items, into);
    if (swap !== d.swap) {
      this._putCard(d.swap, this.layout.scenes[d.swap]);     // back
      this._putCard(swap, this.layout.scenes[d.id]);
      d.swap = swap;
    }
    if (d.target.to) { this._showBeside(d); return; }
    // The cells it will all go to
    d.besideKey = null;
    const o = this.layout.origin(into), spots = swap ? [this.layout.scenes[swap]] : this._spots(d, d.items, into);
    d.items.forEach((it, i) => Object.assign(it.slot.style, {
      left: `${o.x + spots[i].x}px`, top: `${o.y + spots[i].y}px`, width: `${d.size.w}px`, height: `${d.size.h}px`,
    }));
  }

  /** Where a dragged folder goes; the mouse decides.
   *  @returns {{into: string|null, to?: object}}   to — beside which subfolder of `into`, see putBeside; without it —
   *           the free place nearest to where the folder is held */
  _frameTarget(d, at) {
    const { layout } = this, maxDepth = CONST.FOLDER_MAX_DEPTH ?? 4, height = layout.height(d.id);
    let id = this._frameAt(at);
    while (id && layout.depth(id) + height > maxDepth) id = layout.parentFolder(id);
    if (!id) return { into: null };
    const into = layout.parentFolder(id);
    const isHome = id === d.from;
    if (into && !(isHome && this._isRoomFor(d, id))) {
      // Near the edge of a subfolder — beside it. In the folder it comes from, the edges for that are narrower
      const r = layout.folders[id], o = layout.origin(id), x = at.x - o.x, y = at.y - o.y;
      const besideX = Math.min(r.w * (isHome ? 0.15 : 0.3), isHome ? 150 : 300), below = isHome ? PAD : Math.min((r.h - TAB) * 0.25, 90);
      const side = x < besideX ? "left" : x > r.w - besideX ? "right" : y < TAB ? "above" : y > r.h - below ? "below" : null;
      if (side) return { into, to: { id, side } };
    }
    return this._insideOf(d, id, at);
  }

  /** Whether the dragged folder can stay about where it is held. */
  _isRoomFor(d, into) {
    if (d.size.w > this.layout.folders[into].w - PAD * 2) return false;
    const o = this.layout.origin(into), [spot] = this._spots(d, d.items, into);
    return Math.abs(spot.x + o.x - d.at.x) < CARD.w / 2 && Math.abs(spot.y + o.y - d.at.y) < CARD.h;
  }

  /** In the folder: where it is held if there is room, otherwise beside the nearest subfolder. */
  _insideOf(d, into, at) {
    if (this._isRoomFor(d, into)) return { into };
    const { layout } = this, o = layout.origin(into), x = at.x - o.x, y = at.y - o.y;
    const far = (r) => Math.hypot(Math.max(r.x - x, 0, x - r.x - r.w), Math.max(r.y - y, 0, y - r.y - r.h));
    const others = layout.contents(into).folders.filter((id) => id !== d.id).map((id) => ({ id, ...layout.folders[id] }));
    if (!others.length) return { into, to: { id: null, side: "below" } };
    const r = others.reduce((a, b) => far(b) < far(a) ? b : a), isLevel = y >= r.y && y <= r.y + r.h;
    if (isLevel) return { into, to: { id: r.id, side: x < r.x + r.w / 2 ? "left" : "right" } };
    return { into, to: { id: r.id, side: y < r.y ? "above" : "below", isBand: true } };
  }

  /** Marks the place beside another subfolder: a column over it or a strip above or below. */
  _showBeside(d) {
    const { into, to } = d.target, key = `${into} ${to.id} ${to.side} ${!!to.isBand}`;
    if (key === d.besideKey) return;
    d.besideKey = key;
    const trial = new Layout(this.layout.toObject());
    trial.pending = new Map(this.layout.pending);
    trial.readTree();
    putBeside(trial, d.id, into, to);
    const { x, w } = trial.folders[d.id], o = this.layout.origin(into), r = this.layout.folders[to.id];
    const strip = 40;
    let y = this.layout.minSize(into).h - PAD, h = strip;
    if (r && (to.side === "left" || to.side === "right")) { y = r.y + TAB; h = r.h - TAB; }
    else if (r) y = to.side === "above" ? r.y - (GAP + strip) / 2 : r.y + r.h + (GAP - strip) / 2;
    Object.assign(d.items[0].slot.style, { left: `${o.x + x}px`, top: `${o.y + y}px`, width: `${w}px`, height: `${h}px` });
  }

  _putCard(id, at) {
    const el = this.cards.get(id);
    if (!el || !at) return;
    this._attach(el, at.p);
    Object.assign(el.style, { left: `${at.x}px`, top: `${at.y}px` });
  }

  /** The card the dragged one changes places with: the one it is held over, unless the search hides it. */
  _swapWith(d, items, into) {
    if (d.kind !== "card" || items.length !== 1) return null;
    const o = this.layout.origin(into), id = this.layout.cardAt(into, { x: d.at.x - o.x, y: d.at.y - o.y });
    return id === d.id || (this.found && !this.found.has(id)) ? null : id;
  }

  /** The cells for the dragged items in the folder, each the nearest to where the item is held. */
  _spots(d, items, into) {
    const o = this.layout.origin(into), isFrame = d.kind === "frame";
    const wants = items.map((it) => ({ x: d.at.x + it.dx - o.x, y: d.at.y + it.dy - o.y, ...d.size, isFrame }));
    return this.layout.nearestFree(into, wants, items.map((it) => it.id));
  }

  _select(ids) {
    const next = new Set(ids);
    for (const id of this.selected) if (!next.has(id)) this.cards.get(id)?.classList.remove("is-selected");
    for (const id of next) if (!this.selected.has(id)) {
      const el = this.cards.get(id);
      el?.classList.add("is-selected");
      this._paintRing(el);
    }
    this.selected = next;
  }

  /** The cards the rectangle touches (board coordinates). */
  _cardsIn(box) {
    const origins = new Map(), out = [];
    for (const [id, r] of Object.entries(this.layout.scenes)) {
      if (this.found && !this.found.has(id)) continue;
      if (!origins.has(r.p)) origins.set(r.p, this.layout.origin(r.p));
      const o = origins.get(r.p), x = o.x + r.x, y = o.y + r.y;
      if (x < box.x + box.w && x + CARD.w > box.x && y < box.y + box.h && y + CARD.h > box.y) out.push(id);
    }
    return out;
  }

  /** The innermost frame under the point, the one on top first. */
  _frameAt(at, parent = this.world, x0 = 0, y0 = 0) {
    for (let el = parent.lastElementChild; el; el = el.previousElementSibling) {
      const id = el.dataset.folderId, r = id && this.layout.folders[id];
      if (!r || el.classList.contains("is-dragged")) continue;
      const x = x0 + r.x, y = y0 + r.y;
      // Beside the tab there is no frame yet
      if (at.x >= x && at.y >= y && at.x < x + (at.y < y + TAB ? el.tabW_ : r.w) && at.y < y + r.h) return this._frameAt(at, el, x, y) ?? id;
    }
    return null;
  }

  _onUp(ev) {
    const d = this._press;
    if (!d || ev.pointerId !== d.pointer || ev.button !== d.button) return;
    this._endPress();
    if (!d.moved) {
      if (d.kind === "select") {
        if (!d.id) return;
        if (d.base.has(d.id)) d.base.delete(d.id); else d.base.add(d.id);
        this._select(d.base);
        return;
      }
      if (d.button === 0) this._select([]);
      if (d.kind === "card") this._clickCard(d.id);
      return;
    }
    if (d.kind === "card" || d.kind === "frame") this._drop(d);
    else if (d.kind === "resize") {
      this.layout.resized(d.id);
      d.done();
      this._save();
    }
    if (d.kind !== "pan") this.sync();
  }

  /** Esc, a lost pointer: the item goes back. */
  _onCancel() {
    const d = this._press;
    if (!d) return;
    this._endPress();
    if (d.kind === "select") this._select(d.base);
    if (d.before) this.layout.load(d.before);
    this.sync();
  }

  _endPress() {
    const d = this._press;
    this._press = null;
    this.root.classList.remove(`is-${d.kind}`);
    if (this.root.hasPointerCapture(d.pointer)) this.root.releasePointerCapture(d.pointer);
    for (const it of d.items ?? []) { it.el.classList.remove("is-dragged"); it.slot.remove(); }
    d.box?.remove();
    d.el?.classList.remove("is-held");
    this.frames.get(d.into)?.classList.remove("is-target");
    if (this._syncAfterDrag) { this._syncAfterDrag = false; this.requestSync(); }
  }

  _drop(d) {
    const isCard = d.kind === "card";
    const docs = isCard ? game.scenes : game.folders, store = isCard ? this.layout.scenes : this.layout.folders;
    const items = d.items.filter((it) => docs.has(it.id) && store[it.id]);    // some may be deleted meanwhile
    if (!items.length) return;
    const into = d.into && game.folders.has(d.into) ? d.into : null;
    const swap = this._swapWith(d, items, into), done = this.history.start(this.layout);
    if (swap) {
      const { scenes } = this.layout, mine = scenes[d.id], other = scenes[swap];
      scenes[d.id] = other;
      scenes[swap] = mine;
      done();
      this._save();
      if (mine.p !== other.p) {
        this._sendMove(Scene, [{ id: d.id, before: { ...mine }, to: other.p }, { id: swap, before: { ...other }, to: mine.p }]);
      }
      return;
    }
    const moved = items.filter((it) => this.layout.parentOf(docs.get(it.id)) !== into);
    for (const it of items) it.before = { ...store[it.id] };
    if (into && d.target.to) {
      putBeside(this.layout, d.id, into, d.target.to);
      for (const it of moved) it.to = into;
    } else {
      const spots = this._spots(d, items, into);
      if (!isCard) closeUp(this.layout, d.id, into);
      for (const it of moved) this.layout.pending.set(it.id, it.to = into);
      items.forEach((it, i) => Object.assign(store[it.id], { p: into, ...spots[i] }));
    }
    this.layout.refresh();
    this.layout.settle(into);
    done();
    this._save();
    if (moved.length) this._sendMove(isCard ? Scene : Folder, moved);
  }

  /** The documents follow what is already on the board; if they cannot, everything goes back.
   *  @param {{id: string, before: object, to: string|null}[]} moved */
  _sendMove(cls, moved) {
    for (const it of moved) { this.layout.pending.set(it.id, it.to); this._moves.set(it.id, it); }
    const isLatest = (it) => this._moves.get(it.id) === it;
    const isCard = cls === Scene, docs = isCard ? game.scenes : game.folders;
    const store = isCard ? this.layout.scenes : this.layout.folders;
    // One after another: Foundry compares with what the document is now and would drop a way back sent too early
    this._sending = this._sending.then(() => {
      const there = moved.filter((it) => docs.has(it.id));
      return cls.implementation.updateDocuments(there.map((it) => ({ _id: it.id, folder: it.to })));
    }).catch((err) => {
      console.error(`${MODULE_ID} |`, err);
      const name = moved.map((it) => docs.get(it.id)?.name).join(", ");
      ui.notifications.error(game.i18n.format("ADMAPS_BROWSER.sceneMap.moveFailed", { name }));
      for (const it of moved) if (store[it.id] && isLatest(it)) store[it.id] = it.before;
      this._save();
    }).finally(() => {
      for (const it of moved) if (isLatest(it)) { this.layout.pending.delete(it.id); this._moves.delete(it.id); }
      this.requestSync();
    });
  }

  /** Takes back the last change made on the board, or makes it again. */
  async _step(isBack) {
    if (this._press || this._isStepping) return;
    const step = this.history.take(isBack);
    if (!step) return;
    const { layout } = this, { made, places } = step;
    this._isStepping = true;
    try {
      if (made && !isBack && !game.folders.has(made._id)) {
        await Folder.implementation.create(made, { keepId: true });
        if (!this.isOpen) return;
      }
      const moved = { folders: [], scenes: [] }, docs = { folders: game.folders, scenes: game.scenes };
      for (const { store, id, to } of places) {
        const doc = docs[store].get(id), p = to?.p ?? null;
        // Deleted since, or its folder is, or that folder now lies in this one
        if (!doc || !to || (p && !game.folders.has(p)) || (store === "folders" && layout.isInside(p, id))) continue;
        if (layout.parentOf(doc) !== p) moved[store].push({ id, before: { ...layout[store][id] }, to: p });
        layout.pending.set(id, p);
        layout[store][id] = { ...to };
      }
      layout.readTree();
      // The folder made for these cards goes, unless something else has come into it
      const isEmpty = made && isBack && game.folders.has(made._id) && !layout.siblings(made._id).length;
      if (isEmpty) { layout.gone.add(made._id); delete layout.folders[made._id]; }
      layout.refresh();
      this._save();
      if (moved.folders.length) this._sendMove(Folder, moved.folders);
      if (moved.scenes.length) this._sendMove(Scene, moved.scenes);
      for (const { id } of places) if (!this._moves.has(id)) layout.pending.delete(id);
      this.sync();
      if (isEmpty) {
        await this._sending;
        const isIn = (doc) => doc.folder?.id === made._id;
        if (!game.scenes.some(isIn) && !game.folders.some(isIn)) await game.folders.get(made._id)?.delete();
      }
    } catch (err) {
      console.error(`${MODULE_ID} |`, err);
    } finally {
      if (made) layout.gone.delete(made._id);
      this._isStepping = false;
      this.requestSync();
    }
  }

  _clickCard(id) {
    const now = performance.now(), last = this._lastClick;
    this._lastClick = { id, now };
    if (last?.id !== id || now - last.now > DOUBLE_CLICK) return;
    this._lastClick = null;
    this._viewScene(id);
  }

  _viewScene(id) {
    const scene = game.scenes.get(id);
    this.close();
    scene?.view();
  }

  /* --------------------------------------- keyboard -------------------------------------- */

  /** The game under the board must not get the keys: arrows would move the selected token, Delete would delete it. */
  _onKey(ev) {
    if (ev.target.closest?.(".application, .app, input, textarea, [contenteditable=true]")) return;
    if (ev.key === "Escape") {
      if (this._press?.moved) this._onCancel();
      else if (this.favorites.isDragging) this.favorites.cancelDrag();
      else if (this.selected.size && !ui.context?.element) this._select([]);
      else if (ui.context?.element || ui.menu?.rendered) return;
      else if (openWindows().some((app) => !this._windowsAtOpen.has(app))) return;
      else if (this.search.isActive) this.search.clear();
      else this.close();
      ev.preventDefault();
    } else if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && (ev.code === "KeyZ" || ev.code === "KeyY")) {
      this._step(ev.code === "KeyZ" && !ev.shiftKey);           // by the key, not the letter: any keyboard layout
      ev.preventDefault();
    }
    ev.stopImmediatePropagation();
  }

  /** Another scene is shown (menu «View», «Activate», another GM) — the board has done its job. */
  onCanvasInit() {
    if (this.isOpen && (canvas.scene?.id ?? null) !== this._sceneAtOpen) this.close();
  }
}

export const board = new Board();
