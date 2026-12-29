// Small shared helpers.

/** Every document that hosts player UI (the main page, plus one per extra OS window in the Electron build). */
export const docs = new Set([document]);

/** Query the given root, or (by default) every player document. */
export const $ = (sel, root) => {
  if (root) return root.querySelector(sel);
  for (const d of docs) { const e = d.querySelector(sel); if (e) return e; }
  return null;
};
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export function fmtTime(sec) {
  if (!isFinite(sec) || sec < 0) sec = 0;
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

/** localStorage wrapper (JSON, namespaced, never throws). */
export const store = {
  get(key, fallback) {
    try {
      const v = localStorage.getItem('mmp3.' + key);
      return v == null ? fallback : JSON.parse(v);
    } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem('mmp3.' + key, JSON.stringify(value)); } catch { /* quota / private mode */ }
  },
};

/** The Electron build shows toasts in the main window's title marquee instead (see main.js). */
export const toastHooks = { fn: null };

/** Copy skin variables / skin CSS from the main document into another document. */
export function mirrorStyles(doc) {
  doc.documentElement.style.cssText = document.documentElement.style.cssText;
  doc.documentElement.dataset.skinType = document.documentElement.dataset.skinType || '';
  const src = document.getElementById('skin-css');
  let st = doc.getElementById('skin-css');
  if (!st) { st = doc.createElement('style'); st.id = 'skin-css'; doc.head.appendChild(st); }
  st.textContent = src ? src.textContent : '';
}
export function mirrorAll() { for (const d of docs) if (d !== document) mirrorStyles(d); }

export function toast(msg, ms = 3500) {
  if (toastHooks.fn) return toastHooks.fn(msg, ms);
  let t = document.getElementById('toast');
  if (!t) {
    t = document.createElement('div');
    t.id = 'toast';
    document.body.appendChild(t);
  }
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.remove('show'), ms);
}

export function download(filename, text, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function readFileText(file) {
  return file.text();
}
