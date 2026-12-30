// ADMaps Browser, the scene map — the map of the scene under the mouse, playing, in the bottom right corner of the board. The look and the delay
// are those of the file picker preview in ADMaps Tools (file-preview.mjs).

const HOVER_DELAY = 500;           // ms
const VIDEO = /\.(webm|mp4|m4v|ogv)(\?|$)/i;

const _time = (s) => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}` : "—");

export class Preview {
  constructor(root) { this.root = root; }
  _card = null;                    // the card under the mouse
  _timer = null;
  _el = null;

  /** The mouse is over this card (null — over none). */
  hover(card, src) {
    if (card === this._card) return;
    this.hide();
    this._card = card;
    if (card && src) this._timer = setTimeout(() => this._show(card, src), HOVER_DELAY);
  }

  /** While the board moves: no new one, the shown one stands still. */
  pause() {
    clearTimeout(this._timer);
    if (this._el) this._el.querySelector("video")?.pause();
    else this._card = null;
  }

  resume() { this._el?.querySelector("video")?.play().catch(() => {}); }

  /** Until the mouse comes to another card. */
  hide() {
    clearTimeout(this._timer);
    if (!this._el) return;
    const video = this._el.querySelector("video");
    if (video) { video.pause(); video.removeAttribute("src"); video.load(); }   // stops the download
    this._el.remove();
    this._el = null;
  }

  _show(card, src) {
    if (!card.isConnected) return;
    const isVideo = VIDEO.test(src);
    const box = this._el = document.createElement("div");
    box.className = "asm-preview";
    const media = document.createElement(isVideo ? "video" : "img");
    if (isVideo) {
      Object.assign(media, { muted: true, loop: true, autoplay: true, playsInline: true });
      const time = document.createElement("div");
      time.className = "asm-time";
      const update = () => { time.textContent = `${_time(media.currentTime)} / ${_time(media.duration)}`; };
      media.addEventListener("loadedmetadata", update);
      media.addEventListener("timeupdate", update);
      box.append(media, time);
    } else box.append(media);
    // Shown once there is a picture
    media.addEventListener(isVideo ? "loadeddata" : "load", () => {
      if (this._el === box) box.classList.add("is-ready");
    }, { once: true });
    media.addEventListener("error", () => { if (this._el === box) this.hide(); });
    media.src = src;
    this.root.append(box);
  }
}
