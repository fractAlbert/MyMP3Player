// Skins are plain JSON: { id, name, vars: { "--css-var": "value" }, css?: "extra css" }.
// The base look lives in css/app.css; a skin only overrides what it wants to change.
// See docs/SKINS.md for the full variable list.

import { store, mirrorAll } from './util.js';
import { wszState, buildWszSkin } from './wsz.js';

export const SKIN_VARS = [
  '--chrome', '--chrome-hi', '--chrome-lo', '--title-a', '--title-b', '--title-text',
  '--text', '--text-dim', '--lcd-bg', '--lcd-on', '--lcd-off', '--lcd-text',
  '--btn-a', '--btn-b', '--btn-text', '--btn-on', '--accent',
  '--list-bg', '--list-text', '--list-cur', '--list-sel',
  '--wave-bg', '--wave-fg', '--wave-played', '--wave-cursor',
  '--vis-a', '--vis-b', '--vis-c', '--desktop-bg',
];

export const BUILTIN_SKINS = [
  {
    id: 'classic', name: 'Classic Dark',
    vars: {
      '--chrome': '#2d3040', '--chrome-hi': '#5e6480', '--chrome-lo': '#0b0c12',
      '--title-a': '#5a6a98', '--title-b': '#1a2038', '--title-text': '#d8def0',
      '--text': '#c8cee0', '--text-dim': '#7d8499',
      '--lcd-bg': '#000000', '--lcd-on': '#1dff1d', '--lcd-off': '#082408', '--lcd-text': '#2cff2c',
      '--btn-a': '#4b5068', '--btn-b': '#2a2d3e', '--btn-text': '#dfe3f2', '--btn-on': '#1dff1d',
      '--accent': '#2cff2c',
      '--list-bg': '#000000', '--list-text': '#2cff2c', '--list-cur': '#ffffff', '--list-sel': '#0b2bb0',
      '--wave-bg': '#02060a', '--wave-fg': '#1f8f3a', '--wave-played': '#4dff6a', '--wave-cursor': '#ffffff',
      '--vis-a': '#18e018', '--vis-b': '#e8e020', '--vis-c': '#ff2a1a',
      '--desktop-bg': '#0d0e14',
    },
  },
  {
    id: 'amber', name: 'Amber Terminal',
    vars: {
      '--chrome': '#3a2a1c', '--chrome-hi': '#7a5a3a', '--chrome-lo': '#120a04',
      '--title-a': '#9a6a2a', '--title-b': '#2a1608', '--title-text': '#ffd9a0',
      '--text': '#e8c89a', '--text-dim': '#9a7a50',
      '--lcd-bg': '#0e0700', '--lcd-on': '#ffb000', '--lcd-off': '#2a1a00', '--lcd-text': '#ffb000',
      '--btn-a': '#6a4a2a', '--btn-b': '#3a2610', '--btn-text': '#ffe2b8', '--btn-on': '#ffb000',
      '--accent': '#ffb000',
      '--list-bg': '#0e0700', '--list-text': '#ffb000', '--list-cur': '#ffffff', '--list-sel': '#6a3a00',
      '--wave-bg': '#0e0700', '--wave-fg': '#9a6000', '--wave-played': '#ffb000', '--wave-cursor': '#ffffff',
      '--vis-a': '#ffb000', '--vis-b': '#ff7a00', '--vis-c': '#ff2a00',
      '--desktop-bg': '#120c08',
    },
  },
  {
    id: 'ice', name: 'Ice Blue',
    vars: {
      '--chrome': '#c9d6e6', '--chrome-hi': '#f4f8ff', '--chrome-lo': '#6d7f99',
      '--title-a': '#4f7fc0', '--title-b': '#a9c4ea', '--title-text': '#ffffff',
      '--text': '#1d2a3f', '--text-dim': '#4a5d7a',
      '--lcd-bg': '#0a1830', '--lcd-on': '#58d0ff', '--lcd-off': '#0e2444', '--lcd-text': '#7fdcff',
      '--btn-a': '#eef4fc', '--btn-b': '#b4c6de', '--btn-text': '#1d2a3f', '--btn-on': '#1a6fd0',
      '--accent': '#2f9bff',
      '--list-bg': '#0a1830', '--list-text': '#9fdcff', '--list-cur': '#ffffff', '--list-sel': '#2a5aa8',
      '--wave-bg': '#0a1830', '--wave-fg': '#2f6fb0', '--wave-played': '#7fd6ff', '--wave-cursor': '#ffffff',
      '--vis-a': '#2f9bff', '--vis-b': '#7fe0ff', '--vis-c': '#ffffff',
      '--desktop-bg': '#8fa6c4',
    },
  },
  {
    id: 'neon', name: 'Neon Night',
    vars: {
      '--chrome': '#1a1026', '--chrome-hi': '#6a2fa8', '--chrome-lo': '#07030c',
      '--title-a': '#ff2fb0', '--title-b': '#3a0f5a', '--title-text': '#ffe0f6',
      '--text': '#e6cfff', '--text-dim': '#8a6aa8',
      '--lcd-bg': '#05020a', '--lcd-on': '#00f0ff', '--lcd-off': '#062a30', '--lcd-text': '#00f0ff',
      '--btn-a': '#4a2070', '--btn-b': '#241038', '--btn-text': '#ffd9f4', '--btn-on': '#ff2fb0',
      '--accent': '#ff2fb0',
      '--list-bg': '#05020a', '--list-text': '#ff7be0', '--list-cur': '#00f0ff', '--list-sel': '#5a1a8a',
      '--wave-bg': '#05020a', '--wave-fg': '#7a2fc0', '--wave-played': '#ff2fb0', '--wave-cursor': '#00f0ff',
      '--vis-a': '#00f0ff', '--vis-b': '#a040ff', '--vis-c': '#ff2fb0',
      '--desktop-bg': '#08040e',
    },
  },
  {
    id: 'paper', name: 'Paper LCD',
    vars: {
      '--chrome': '#d6d3cb', '--chrome-hi': '#ffffff', '--chrome-lo': '#7b776c',
      '--title-a': '#3b3b3b', '--title-b': '#7a7a7a', '--title-text': '#f4f2ea',
      '--text': '#222222', '--text-dim': '#6a675e',
      '--lcd-bg': '#b7c4a0', '--lcd-on': '#1c2a10', '--lcd-off': '#a6b38f', '--lcd-text': '#1c2a10',
      '--btn-a': '#ecebe6', '--btn-b': '#c5c2b8', '--btn-text': '#222222', '--btn-on': '#d02020',
      '--accent': '#d02020',
      '--list-bg': '#f4f2ea', '--list-text': '#222222', '--list-cur': '#c01010', '--list-sel': '#b6c8e8',
      '--wave-bg': '#f4f2ea', '--wave-fg': '#8a8678', '--wave-played': '#c01010', '--wave-cursor': '#222222',
      '--vis-a': '#2a6a2a', '--vis-b': '#c0a000', '--vis-c': '#c01010',
      '--desktop-bg': '#a8a498',
    },
  },
];

const applied = new Set();

/** Strip anything that could phone home: @import and non-data: urls. */
function safeValue(v) {
  return String(v).replace(/url\(\s*(['"]?)(?!data:image\/)[^)]*\)/gi, 'none');
}
function safeCss(css) {
  return String(css || '')
    .replace(/@import[^;]*;?/gi, '')
    .replace(/url\(\s*(['"]?)(?!data:image\/)[^)]*\)/gi, 'none');
}

export function applySkin(skin) {
  const root = document.documentElement;
  for (const k of applied) root.style.removeProperty(k);
  applied.clear();
  for (const [k, v] of Object.entries(skin.vars || {})) {
    if (!/^--[\w-]+$/.test(k)) continue;
    root.style.setProperty(k, safeValue(v));
    applied.add(k);
  }
  let st = document.getElementById('skin-css');
  if (!st) {
    st = document.createElement('style');
    st.id = 'skin-css';
    document.head.appendChild(st);
  }
  st.textContent = safeCss(skin.css);
  root.dataset.skin = skin.id;
  root.dataset.skinType = skin.type || 'json';
  wszState.sheets = skin.sheets || null;
  mirrorAll();
  window.dispatchEvent(new CustomEvent('skinchange', { detail: skin }));
}

/** Validate/normalise a user-supplied skin object. Throws with a readable message. */
export function parseSkin(obj) {
  if (!obj || typeof obj !== 'object') throw new Error('Skin must be a JSON object');
  if (!obj.vars || typeof obj.vars !== 'object') throw new Error('Skin needs a "vars" object');
  const name = String(obj.name || 'Custom skin').slice(0, 40);
  const id = String(obj.id || 'custom-' + name.toLowerCase().replace(/[^a-z0-9]+/g, '-')).slice(0, 60);
  const vars = {};
  for (const [k, v] of Object.entries(obj.vars)) {
    if (/^--[\w-]+$/.test(k) && typeof v === 'string') vars[k] = v;
  }
  if (!Object.keys(vars).length) throw new Error('Skin has no valid "--variables"');
  return { id, name, vars, css: typeof obj.css === 'string' ? obj.css : '' };
}

export const getCustomSkins = () => store.get('skins', []);

export function addCustomSkin(skin) {
  const list = getCustomSkins().filter(s => s.id !== skin.id);
  list.push(skin);
  store.set('skins', list);
}

export function removeCustomSkin(id) {
  store.set('skins', getCustomSkins().filter(s => s.id !== id));
}

export const allSkins = () => [...BUILTIN_SKINS, ...getCustomSkins()];

// ---- classic Winamp (.wsz) skins: stored as base64 zips, rebuilt on demand
const wszCache = new Map();
const toB64 = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };
const fromB64 = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0));

/** Resolve any skin id to an applicable skin object (decoding .wsz skins on first use). */
export async function resolveSkin(id) {
  const s = allSkins().find(x => x.id === id);
  if (!s) return BUILTIN_SKINS[0];
  if (s.type !== 'wsz') return s;
  if (!wszCache.has(id)) wszCache.set(id, await buildWszSkin(fromB64(s.b64), { id, name: s.name }));
  return wszCache.get(id);
}

export async function addWszSkin(bytes, fileName) {
  const skin = await buildWszSkin(bytes, { name: fileName.replace(/\.(wsz|zip)$/i, '') });
  wszCache.set(skin.id, skin);
  const list = getCustomSkins().filter(x => x.id !== skin.id);
  list.push({ id: skin.id, name: skin.name, type: 'wsz', b64: toB64(bytes) });
  store.set('skins', list);
  return skin;
}

/** Snapshot the currently computed skin variables (for export). */
export function snapshotSkin(id, name) {  // JSON skins only
  const cs = getComputedStyle(document.documentElement);
  const vars = {};
  for (const k of SKIN_VARS) vars[k] = cs.getPropertyValue(k).trim();
  return { id, name, vars };
}
