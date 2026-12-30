/** Paramètres : une copie en mémoire, une source de vérité dans storage.local. */
import { defaults, dropExpired, sanitize } from '../core/settings.js';

let current = null;
const listeners = new Set();

export async function settings() {
  if (!current) {
    const { settings: raw } = await chrome.storage.local.get('settings');
    current ??= raw ? sanitize(raw) : defaults();
  }
  return current;
}

/** @param {(s: object) => object} change fonction pure : anciens paramètres → nouveaux */
export async function updateSettings(change) {
  const before = await settings();
  const after = dropExpired(sanitize(change(structuredClone(before))));
  if (JSON.stringify(before) === JSON.stringify(after)) return after;
  current = after;
  await chrome.storage.local.set({ settings: after });
  for (const fn of listeners) await fn(after, before);
  return after;
}

export const onSettings = (fn) => listeners.add(fn);
