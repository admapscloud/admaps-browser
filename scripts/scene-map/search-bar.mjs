// ADMaps Browser, the scene map — the search field in the column on the left of the board and the list of suggestions
// under it: the scenes found, then up to three maps of admaps.cloud that suit the text (shop.mjs).

import { MODULE_ID } from "../site.mjs";
import { namedTags, search } from "./search.mjs";
import { loadShop, offers, tagsOf } from "./shop.mjs";

const _el = (tag, cls, parent) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  parent.appendChild(e);
  return e;
};

export class SearchBar {
  /** @param {HTMLElement} root
   *  @param {{onFilter: (ids: Set<string>|null, isTyped: boolean) => void, onPick: (id: string) => void,
   *           onOffer: (release: string) => void}} actions */
  constructor(root, { onFilter, onPick, onOffer }) {
    this.onFilter = onFilter;
    this.onPick = onPick;
    this.onOffer = onOffer;
    const el = _el("div", "asm-search", root), field = _el("div", "asm-field", el);
    _el("i", "fa-solid fa-magnifying-glass", field);
    const input = this.input = _el("input", "", field);
    Object.assign(input, { type: "text", autocomplete: "off", spellcheck: false });
    input.placeholder = game.i18n.localize("ADMAPS_BROWSER.sceneMap.search");
    this.x = _el("button", "asm-clear", field);
    this.x.type = "button";
    this.x.hidden = true;
    this.x.setAttribute("aria-label", game.i18n.localize("ADMAPS_BROWSER.sceneMap.clear"));
    this.x.innerHTML = '<i class="fa-solid fa-xmark"></i>';
    this.list = _el("div", "asm-list", el);
    this.list.hidden = true;
    this.own = _el("div", "asm-own", this.list);
    this.shop = _el("div", "asm-shop", this.list);     // does not scroll away under a long list of scenes

    input.addEventListener("input", () => { this.active = 0; this.refresh(true); this._open(true); });
    input.addEventListener("focus", () => {
      this._open(true);
      loadShop().then((isLoaded) => {
        if (!isLoaded || this._hasShop) return;
        this._hasShop = true;
        if (this.isActive && this.input.isConnected) this.refresh(true);     // typed before the tags were here
      });
    });
    input.addEventListener("blur", () => this._open(false));
    input.addEventListener("keydown", (ev) => this._onKey(ev));
    this.x.addEventListener("click", () => { this.clear(); input.focus(); });
    this.list.addEventListener("pointerdown", (ev) => ev.preventDefault());    // the field keeps the focus
    this.list.addEventListener("mousedown", (ev) => ev.preventDefault());
    this.list.addEventListener("click", (ev) => {
      const row = ev.target.closest(".asm-row");
      if (row) this._take(row);
    });
  }
  active = 0;                      // the row Enter takes
  ids = null;

  get isActive() { return !!this.ids; }

  clear() {
    this.input.value = "";
    this.refresh();
    this._open(false);
  }

  /** After the text or the scenes have changed. */
  refresh(isTyped = false) {
    this.tags = new Map(game.scenes.map((s) => [s.id, tagsOf(s)]));
    this.ids = search(this.input.value, game.scenes.map((s) => ({ id: s.id, name: s.name, tags: this.tags.get(s.id) })));
    this.x.hidden = !this.input.value;
    this._paint();
    this.onFilter(this.ids && new Set(this.ids), isTyped);
  }

  _open(on) {
    this.list.hidden = !on || !this.ids;
    if (!this.list.hidden) this._mark();
  }

  _paint() {
    this.own.replaceChildren();
    this.shop.replaceChildren();
    if (!this.ids) { this.list.hidden = true; return; }
    if (!this.ids.length) _el("div", "asm-none", this.own).textContent = game.i18n.localize("ADMAPS_BROWSER.sceneMap.nothing");
    for (const id of this.ids) {
      const scene = game.scenes.get(id), row = _el("div", "asm-row", this.own);
      row.dataset.id = id;
      _el("span", "", row).textContent = scene.name;
      // The tags it is found by: the name may have nothing in common with the query
      const why = namedTags(this.input.value, this.tags.get(id) ?? []);
      _el("small", "", row).textContent = [scene.folder?.name, ...why].filter(Boolean).join(" · ");
    }
    for (const { release, title, tags } of offers(this.input.value)) {
      const row = _el("div", "asm-row", this.shop), icon = _el("img", "", row);
      row.dataset.release = release;
      icon.src = foundry.utils.getRoute(`modules/${MODULE_ID}/assets/admaps.svg`);
      icon.alt = "";
      _el("span", "", row).textContent = title;
      _el("small", "", row).textContent = (tags ?? []).slice(0, 3).join(" · ");
    }
    this._mark();
  }

  _mark() {
    const { rows } = this;
    this.active = Math.clamp(this.active, 0, Math.max(0, rows.length - 1));
    rows.forEach((row, i) => row.classList.toggle("is-on", i === this.active));
  }

  get rows() { return [...this.list.querySelectorAll(".asm-row")]; }

  _take(row) {
    if (row.dataset.id) { this._pick(row.dataset.id); return; }
    this.input.blur();
    this.onOffer(row.dataset.release);
  }

  _pick(id) {
    const scene = game.scenes.get(id);
    if (!scene) return;
    this.input.value = scene.name;
    this.active = 0;
    this.refresh();
    this.input.blur();
    this.onPick(id);
  }

  _onKey(ev) {
    ev.stopPropagation();
    if (ev.isComposing) return;
    if (ev.key === "Escape") { if (this.input.value) this.clear(); else this.input.blur(); }
    else if (ev.key === "Enter") { if (this.rows[this.active]) this._take(this.rows[this.active]); }
    else if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
      this.active += ev.key === "ArrowDown" ? 1 : -1;
      this._open(true);
      this.rows[this.active]?.scrollIntoView({ block: "nearest" });
    } else return;
    ev.preventDefault();
  }
}
