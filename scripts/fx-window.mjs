// modules/admaps-browser/scripts/fx-window.mjs
// The effect's window — the site's own (site/assets/vfx.js), over the shelf inside the browser window: the demo on a
// map with a grid, playing in a loop (a click pauses it), the name, and under it what the site cannot give — the
// Sequencer key the effect plays by, the Automated Animations preset it comes with, and «Download» into Foundry
// (browser.mjs paints and runs the button, data-dl="fx:<id>"). ← → walk the shelf as it is filtered now, Escape or a
// click beside it closes.

import { L, esc } from "./text.mjs";
import { primaryHome, fxTierNeeded } from "./offer.mjs";
import { DL_ICON, fmtSize, NAV_PREV, NAV_NEXT } from "./cards.mjs";
import { fxMedia } from "./site.mjs";

const SHARE_ICON = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" '
  + 'stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
  + '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/>'
  + '<path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/></svg>';
const BACK_ICON = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" '
  + 'stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/></svg>';

/**
 * The window over host (the browser's root). ctx: base, me(), access(), soonAccess() — may download «soon» effects
 * too (Big Boss), minUsd(), state(r) — "none" | "done" |
 * "update", preset(r) — the preset's name or null (no Automated Animations), sequencer() — is Sequencer active,
 * onRevert(r) — an animated token (kind "token"): the selected tokens back to their own image,
 * isTagOn(t), onTag(t), onStep(r, delta), onOpen(over), onClose(). Returns { open(r), close(), isOpen(), current(), repaint() }.
 */
export function fxWindow(host, ctx) {
  const over = document.createElement("div");
  over.className = "ab-tkover ab-fxover";
  over.hidden = true;
  over.innerHTML = `
    <div class="tkrow">
    <button type="button" class="tknav prev" aria-label="${esc(L("nav.prev"))}">${NAV_PREV}</button>
    <div class="tkwin fxwin" role="dialog" aria-modal="true" tabindex="-1">
      <div class="tkbox">
        <button type="button" class="tkclose" aria-label="${esc(L("close"))}">&times;</button>
        <div class="tkart fxart">
          <video class="fxvideo" muted loop playsinline preload="auto"></video>
        </div>
        <div class="tkinfo">
          <h2 class="tkname fxname"></h2>
          <ul class="tags"></ul>
          <div class="fxnote"></div>
          <div class="tkbtns"></div>
        </div>
      </div>
    </div>
    <button type="button" class="tknav next" aria-label="${esc(L("nav.next"))}">${NAV_NEXT}</button>
    </div>`;
  host.append(over);
  const $ = (s) => over.querySelector(s);
  const video = $(".fxvideo");
  let cur = null;

  const close = () => {
    if (!cur) return;
    cur = null;
    over.hidden = true;
    video.pause();
    video.removeAttribute("src");
    video.removeAttribute("poster");
    video.load();
    ctx.onClose?.();
  };
  $(".tkclose").addEventListener("click", close);
  // The arrows at the sides walk the shelf, as ← → do.
  $(".tknav.prev").addEventListener("click", () => { if (cur) ctx.onStep?.(cur, -1); });
  $(".tknav.next").addEventListener("click", () => { if (cur) ctx.onStep?.(cur, 1); });
  // A click on the dimmed shelf around the box (or between the box and an arrow) closes it.
  over.addEventListener("click", (e) => { if (e.target === over || e.target === $(".tkrow")) close(); });
  over.addEventListener("keydown", (e) => {
    if (!cur) return;
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); ctx.onStep?.(cur, e.key === "ArrowRight" ? 1 : -1); }
  });
  // A click on the demo pauses it and plays it again. The focus stays in the window: the arrows listen there.
  video.addEventListener("click", () => {
    if (video.paused) video.play().catch(() => {}); else video.pause();
    $(".tkwin").focus({ preventScroll: true });
  });

  /** The words under the name and the buttons — again whenever the effect was downloaded or the visitor changed. */
  const paint = () => {
    const r = cur;
    if (!r) return;
    const me = ctx.me();
    const preset = ctx.preset?.(r);
    // анимированный токен — не анимация для Sequencer/AA: вместо ключа и пресета — что делает его кнопка
    $(".fxnote").innerHTML = (r.kind === "token" ? `<p>${esc(L("fx.tokenNote"))}</p>` : `<p><span>Sequencer</span><code>${esc(r.key)}</code></p>`
      + (preset ? `<p><span>Automated Animations</span><code>${esc(preset)}</code></p>` : "")
      + (ctx.sequencer?.() === false ? `<p class="fxwarn">${esc(L("fx.noSequencer"))}</p>` : ""))
      // «Soon» (the owner, 20.11.2026): when it comes to subscribers, and that Big Boss can download it right now —
      // the last lines, over the disabled button.
      + (r.soon ? `<p>${esc(L("fx.soonNote"))}</p><p>${esc(L("fx.soonBoss"))}</p>` : "");
    const bytes = Object.values(r.files ?? {}).reduce((s, f) => s + (Number(f.bytes) || 0), 0);
    // A tier below the bar: the maps' own button — «Join <tier> tier to download», to that tier's checkout.
    const need = ctx.access() ? null : fxTierNeeded(me, ctx.minUsd(), ctx.base);
    // «Soon» (r.soon, the owner 18.11.2026): on the shelf, not downloadable yet — the site refuses its files; to
    // Big Boss it gives them, and he gets the button as for any effect (the owner, 20.11.2026).
    const take = r.soon && !ctx.soonAccess?.()
      ? `<button type="button" class="dl wide fxsoon" disabled>${esc(L("fx.soonBtn"))}</button>`
      : ctx.access()
      ? `<button type="button" class="dl" data-ab="take" data-dl="fx:${esc(r.id)}">${DL_ICON}`
        + `<span>${esc(L(ctx.state(r) === "update" ? "fx.update" : "download"))}</span><em>(${fmtSize(bytes)})</em></button>`
      // A guest (the shelf is open to everyone since 30.11.2026): signing in first, as in a token's window.
      : !me.signedIn
        ? `<button type="button" class="dl wide" data-ab="signin">${esc(L("signInDownload"))}</button>`
      : need
        ? `<a class="dl wide" href="${esc(need.url)}" target="_blank" rel="noopener">${esc(L("joinTier", { tier: need.tier.name }))}</a>`
        : `<a class="dl wide" href="${esc(primaryHome(me))}" target="_blank" rel="noopener">${esc(L("fx.need", { usd: ctx.minUsd() }))}</a>`;
    const btns = $(".tkbtns");
    // «Download» first, «Share» after it (the owner, 16.11.2026).
    // Анимированный токен, уже скачанный: «Скачать» стало «Применить на токен» (browser.mjs), рядом — «Вернуть картинку».
    // Только в паре с ней: у «скоро» с серой «Скоро» её нет (владелец 23.11.2026: «у скоро не было кнопки этой»).
    const back = r.kind === "token" && ctx.state(r) === "done" && ctx.access() && !(r.soon && !ctx.soonAccess?.())
      ? `<button type="button" class="dl tkback">${BACK_ICON}<span>${esc(L("fx.revert"))}</span></button>` : "";
    btns.innerHTML = `${take}${back}<button type="button" class="dl tkshare">${SHARE_ICON}<span>${esc(L("share"))}</span></button>`;
    btns.querySelector(".tkshare").addEventListener("click", () => share(`${ctx.base}/vfx/${r.slug}`));
    btns.querySelector(".tkback")?.addEventListener("click", () => ctx.onRevert?.(r));
    // «Sign in» closes the window first: the code panel sits above the shelf.
    btns.querySelector('[data-ab="signin"]')?.addEventListener("click", close);
    ctx.onOpen?.(over);
  };

  const open = (r) => {
    cur = r;
    const art = $(".fxart");
    const mine = () => cur === r;
    // While the demo loads the cover stands in — the same one the card shows.
    art.classList.add("wait");
    video.pause();
    video.removeAttribute("src");
    video.removeAttribute("poster");
    video.load();
    video.setAttribute("aria-label", r.name);
    fxMedia(r, "cover.webp").then((url) => { if (url && mine() && !video.getAttribute("src")) video.poster = url; });
    fxMedia(r, "demo.webm").then((url) => {
      if (!mine()) return;
      if (!url) { art.classList.remove("wait"); return; }
      video.onloadeddata = () => { if (mine()) art.classList.remove("wait"); };
      video.onerror = () => { if (mine()) art.classList.remove("wait"); };
      video.src = url;
      video.play().catch(() => {});
    });
    $(".fxname").textContent = r.name;
    // The tags, as in a token's window: a click closes it and filters the shelf.
    $(".tags").innerHTML = (r.tags ?? []).map((t) =>
      `<button type="button" data-tktag="${esc(t)}"${ctx.isTagOn?.(t) ? " data-on" : ""}>${esc(t)}</button>`).join("");
    for (const b of over.querySelectorAll(".tags button")) {
      b.addEventListener("click", () => { const t = b.dataset.tktag; close(); ctx.onTag?.(t); });
    }
    paint();
    // Nowhere to go (one effect on the shelf): the arrows hide, their room stays.
    for (const b of over.querySelectorAll(".tknav")) b.classList.toggle("off", !(ctx.canStep?.() ?? true));
    over.hidden = false;
    $(".tkclose").focus({ preventScroll: true });
  };

  // The link on the clipboard (Foundry's own helper: the browser's clipboard wants a secure page, Foundry is often
  // opened by a plain http address); the answer on the button itself.
  async function share(url) {
    try {
      if (game.clipboard?.copyPlainText) await game.clipboard.copyPlainText(url);
      else await navigator.clipboard.writeText(url);
      const label = $(".tkshare span");
      label.textContent = L("linkCopied");
      setTimeout(() => { if (label.isConnected) label.textContent = L("share"); }, 2000);
    } catch (_e) {
      ui.notifications.info(url);
    }
  }

  return { open, close, isOpen: () => !!cur, current: () => cur, repaint: paint };
}
