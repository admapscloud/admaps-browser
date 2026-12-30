// ADMaps Browser, the scene map — the board covers the whole scene: there is no need to draw it meanwhile. On a weak video card that
// is most of the work. The game itself goes on: tokens move, vision is updated, it is only not painted.

/** @returns {() => void}   call it to draw again */
export function pauseCanvas() {
  if (!canvas?.ready) return () => {};
  const { app } = canvas, videos = _videos().filter((v) => !v.paused && _isSilent(v));       // one with sound plays on
  app.ticker.remove(app.render, app);
  for (const v of videos) {
    v.pause();
    v.addEventListener("play", _pauseAgain);       // the token reanimator of ADMaps Tools starts paused videos every 2 s
  }
  return () => {
    app.ticker.remove(app.render, app);
    app.ticker.add(app.render, app, PIXI.UPDATE_PRIORITY.LOW);        // as PIXI's own ticker plugin does
    const left = new Set(_videos());
    for (const v of videos) {
      v.removeEventListener("play", _pauseAgain);
      if (left.has(v)) v.play().catch(() => {});
    }
  };
}

const _videos = () => [...canvas.primary?.videoMeshes ?? []].map((m) => m.sourceElement).filter(Boolean);
const _pauseAgain = (ev) => ev.target.pause();
const _isSilent = (v) => v.muted || !v.volume || v.webkitAudioDecodedByteCount === 0;
