// ADMaps Browser, the scene map — what differs between Foundry 12, 13 and 14: the menus, the dialogs, the windows.

const is12 = () => game.release.generation < 13;
const _dom = (target) => (target instanceof HTMLElement ? target : target[0]);       // 12 hands jQuery to the menus

/** An entry of a context menu; 14 has renamed its fields, the old names are for 12 and 13.
 *  @param {{label: string, icon: string, visible?: (el: HTMLElement) => boolean, onClick: (el: HTMLElement) => void}} entry */
export const menuEntry = ({ label, icon, visible = () => true, onClick }) => ({
  icon,
  name: label, condition: (target) => visible(_dom(target)), callback: (target) => onClick(_dom(target)),
  label, visible: (target) => visible(_dom(target)), onClick: (_event, target) => onClick(_dom(target)),
});

/** The menu of the scene directory itself, for its scenes or its folders: the same entries, the same hooks for modules.
 *  @param {HTMLElement} root
 *  @param {string} selector
 *  @param {"Scene"|"Folder"} kind
 *  @param {() => object[]} own      our entries, on top */
export function directoryMenu(root, selector, kind, own) {
  const isScene = kind === "Scene";
  const entries = () => [...own(), ...(isScene ? ui.scenes._getEntryContextOptions() : ui.scenes._getFolderContextOptions())];
  if (!is12()) {
    ui.scenes._createContextMenu(entries, selector, {
      container: root, fixed: true, hookName: `get${kind}ContextOptions`, parentClassHooks: false,
    });
    return;
  }
  const items = entries();
  ui.scenes._callHooks((className) => `get${className}${isScene ? "EntryContext" : "FolderContext"}`, items);
  _menu12(root, selector, items);
}

export function boardMenu(root, selector, items) {
  if (is12()) _menu12(root, selector, items);
  else new foundry.applications.ux.ContextMenu.implementation(root, selector, items, { jQuery: false, fixed: true });
}

/** 12 puts a menu into the element it belongs to: there it would be cut off and zoomed with the board. */
function _menu12(root, selector, items) {
  const Menu = class extends ContextMenu {
    _setPosition(html, target, { event } = {}) {
      const el = html[0];
      document.body.append(el);
      Object.assign(el.style, { position: "fixed", inset: "auto", width: "max-content", zIndex: "10000" });
      const { width, height } = el.getBoundingClientRect();
      el.style.left = `${Math.max(0, Math.min(event.clientX, window.innerWidth - width - 8))}px`;
      el.style.top = `${Math.max(0, Math.min(event.clientY, window.innerHeight - height - 8))}px`;
      target.addClass("context");
    }
  };
  return new Menu(root, selector, items);
}

/** Foundry's own dialog that creates a scene or a folder of scenes, at the given point of the screen. */
export function createDialog(cls, folder, { x: left, y: top }) {
  const data = cls.documentName === "Scene" ? { folder } : { folder, type: "Scene" };
  if (is12()) cls.implementation.createDialog(data, { left, top });
  else cls.implementation.createDialog(data, {}, { position: { left, top } });
}

/** The open windows, of both kinds. */
export const openWindows = () => [
  ...[...foundry.applications.instances.values()].filter((app) => app.hasFrame), ...Object.values(ui.windows ?? {}),
];

/** The map of the scene; in 14 it belongs to a level. */
export const mapOf = (scene) => (scene?.initialLevel ?? scene)?.background?.src;
