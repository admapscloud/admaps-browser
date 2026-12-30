// ADMaps Browser, the scene map — world settings are written strictly one at a time. A setting that has never been saved has no
// document yet; two writes at once would create two documents for it, and Foundry would go on reading the first one.

import { MODULE_ID } from "../site.mjs";

const waiting = new Map();         // key → the latest value that is not written yet
const sent = new Map();            // key → the value being written
const writing = new Map();         // key → promise

export function save(key, value) {
  waiting.set(key, value);
  if (!writing.has(key)) writing.set(key, write(key).finally(() => { writing.delete(key); sent.delete(key); }));
  return writing.get(key);
}

async function write(key) {
  while (waiting.has(key)) {
    const value = waiting.get(key);
    waiting.delete(key);
    sent.set(key, value);
    try { await game.settings.set(MODULE_ID, key, value); }
    catch (err) { console.error(`${MODULE_ID} |`, err); }
  }
}

/** What is to be read: the value on its way to the world, if there is one. */
export const read = (key) => waiting.get(key) ?? sent.get(key) ?? game.settings.get(MODULE_ID, key);
