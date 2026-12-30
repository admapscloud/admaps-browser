// ADMaps Browser, the scene map — the scene directory as a full-screen board: folders are frames, scenes are cards.
// Settings, hooks, the buttons.

import { MODULE_ID } from "../site.mjs";
import { board } from "./board.mjs";

const OPEN = "ADMAPS_BROWSER.sceneMap.open";
const ICON = "fa-solid fa-map-location-dot";

Hooks.once("init", () => {
  // Shared by all GMs: where the frames and the cards lie (see layout.mjs)
  game.settings.register(MODULE_ID, "sceneMapLayout", {
    scope: "world", config: false, type: Object, default: {},
    onChange: (value, _options, userId) => board.onLayoutSetting(value, userId),
  });
  // Scene ids in the order they were added, shared by all GMs as well
  game.settings.register(MODULE_ID, "sceneMapFavorites", {
    scope: "world", config: false, type: Array, default: [],
    onChange: (value, _options, userId) => board.onFavoritesSetting(value, userId),
  });
  game.settings.register(MODULE_ID, "sceneMapNavButton", {
    name: "ADMAPS_BROWSER.sceneMap.navButton", hint: "ADMAPS_BROWSER.sceneMap.navButtonHint",
    scope: "world", config: true, type: Boolean, default: false, onChange: () => ui.nav?.render(),
  });
  game.settings.register(MODULE_ID, "sceneMapFavoritesOpen", { scope: "client", config: false, type: Boolean, default: true });
});

const _root = (html) => (html instanceof HTMLElement ? html : html?.[0]);      // 12 hands jQuery to the hooks

Hooks.on("renderSceneDirectory", (_app, html) => {
  if (!game.user.isGM) return;
  const actions = _root(html)?.querySelector(".directory-header .header-actions");
  if (!actions || actions.querySelector(".asm-open")) return;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "asm-open";
  button.innerHTML = `<i class="${ICON}" inert></i><span></span>`;
  button.querySelector("span").textContent = game.i18n.localize(OPEN);
  button.addEventListener("click", () => board.open());
  actions.append(button);
});

// The same button beside the tabs of the scene navigation, if the setting is on
Hooks.on("renderSceneNavigation", (_app, html) => {
  const nav = _root(html);
  nav?.querySelector(".asm-nav")?.remove();
  if (!nav || !game.user.isGM || !game.settings.get(MODULE_ID, "sceneMapNavButton")) return;
  const list12 = nav.querySelector("#scene-list");
  if (list12) {
    const item = document.createElement("li");
    item.className = "asm-nav nav-item";
    item.setAttribute("aria-label", game.i18n.localize(OPEN));
    item.innerHTML = `<i class="${ICON}"></i>`;
    item.addEventListener("click", () => board.open());
    list12.append(item);
    return;
  }
  const tab = nav.querySelector(".scene-navigation-menu .scene");      // of the top row
  if (!tab) return;
  const button = document.createElement("button");
  button.type = "button";
  button.className = `asm-nav ui-control icon ${ICON}`;
  button.setAttribute("aria-label", game.i18n.localize(OPEN));
  button.addEventListener("click", () => board.open());
  nav.append(button);
  // After everything in that row; the interface may be scaled
  const from = nav.getBoundingClientRect(), scale = from.width / nav.offsetWidth || 1, row = tab.getBoundingClientRect();
  const right = Math.max(...[...nav.querySelectorAll(".scene-navigation-menu .scene, #scene-navigation-expand")]
    .map((el) => el.getBoundingClientRect()).filter((r) => r.width && r.top < row.bottom && r.bottom > row.top).map((r) => r.right));
  const size = `${tab.offsetHeight}px`;
  Object.assign(button.style, {
    width: size, height: size, left: `${(right - from.left) / scale + 6}px`, top: `${(row.top - from.top) / scale}px`,
  });
});

// Before the redrawing below
for (const hook of ["createScene", "createFolder"]) Hooks.on(hook, (doc, _options, userId) => board.onCreate(doc, userId));
for (const hook of ["createScene", "updateScene", "deleteScene"]) Hooks.on(hook, () => board.requestSync());
for (const hook of ["createFolder", "updateFolder", "deleteFolder"]) {
  Hooks.on(hook, (folder) => { if (folder.type === "Scene") board.requestSync(); });
}
Hooks.on("canvasInit", () => board.onCanvasInit());
