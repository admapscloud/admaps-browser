// ADMaps Browser, the scene map — what the GM has done on the board, to be undone and redone. No DOM here.
//
// A step keeps only what it has changed: the places of the cards and the frames before and after. A place names the
// folder it is in (see layout.mjs), so the step also tells which documents went to another folder. What has changed
// in the world since — other cards, another GM's work — stays as it is.

const STEPS_MAX = 100;
const STORES = ["folders", "scenes"];

const _isSame = (a, b) => a === b || (!!a && !!b && ["p", "x", "y", "w", "h"].every((k) => a[k] === b[k]));

export class History {
  _done = [];
  _undone = [];

  /** Call it before a change. @returns {(folder?: Folder) => void}   to be called after it; folder — made for it */
  start(layout) {
    const before = foundry.utils.deepClone(layout.toObject());
    return (folder) => {
      const step = { made: folder?.toObject() ?? null, places: [] };
      for (const store of STORES) {
        const was = before[store], now = layout[store];
        for (const id of new Set([...Object.keys(was), ...Object.keys(now)])) {
          if (!_isSame(was[id], now[id])) step.places.push({ store, id, before: was[id] && { ...was[id] }, after: now[id] && { ...now[id] } });
        }
      }
      if (!step.places.length) return;
      this._done = [...this._done.slice(1 - STEPS_MAX), step];
      this._undone = [];
    };
  }

  /** The step to go back over, or forward; it is taken as done.
   *  @returns {{made: object|null, places: {store: string, id: string, to: object|undefined}[]}|null} */
  take(isBack) {
    const step = (isBack ? this._done : this._undone).pop();
    if (!step) return null;
    (isBack ? this._undone : this._done).push(step);
    return { made: step.made, places: step.places.map(({ store, id, before, after }) => ({ store, id, to: isBack ? before : after })) };
  }
}
