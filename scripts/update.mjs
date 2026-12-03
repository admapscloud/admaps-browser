// modules/admaps-browser/scripts/update.mjs
// «Update notice»: when a newer ADMaps Browser release is out, the GM gets a window on load. Since 03.12.2026 it is the
// window shared by the ADMaps modules (admaps-update.mjs — the same file in ADMaps Tools and ADMaps Pathfinder): one
// window for all of them, with an «Update» button that installs the new versions right from the world (the world
// restarts for it — Foundry installs packages only from Setup). «Don't show these versions again» hides it for THAT
// version only; the next release shows it again. The module setting «Update notice» takes Browser out of it.

import { MODULE_ID } from "./site.mjs";
import { admapsUpdateRegister } from "./admaps-update.mjs";

/** Into the shared window (called on «ready» for a GM with «Update notice» on). */
export async function checkUpdate() {
  admapsUpdateRegister({
    id: MODULE_ID,
    enabled: () => { try { return !!game.settings.get(MODULE_ID, "updateNotice"); } catch (_e) { return true; } },
    getSkip: () => { try { return game.settings.get(MODULE_ID, "updateSkip"); } catch (_e) { return ""; } },
    setSkip: (v) => game.settings.set(MODULE_ID, "updateSkip", v).catch(() => {}),
  });
}
