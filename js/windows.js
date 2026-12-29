// Window manager: draggable, snapping, stackable, shade-able, persistent windows.
// Windows are scaled with a CSS transform (--s) so the whole UI can be sized 1x..2x.

import { clamp, store } from './util.js';

const SNAP = 12;

export function defaultScale() {
  const w = window.innerWidth;
  return w >= 2200 ? 2 : w >= 1500 ? 1.5 : 1;
}

export class WindowManager extends EventTarget {
  constructor() {
    super();
    this.wins = new Map();
    this.z = 10;
    this.scale = store.get('scale', defaultScale());
    this.saved = store.get('layout', {});
    document.documentElement.style.setProperty('--s', this.scale);
    this._saveT = 0;
    window.addEventListener('resize', () => this._keepOnScreen());
  }

  allWindows() { return [window]; }

  defaults() {
    const s = this.scale, g = 8, x1 = 16, x2 = x1 + 275 * s + g;
    const mainH = 134 * s, eqH = 116 * s;
    const waveW = clamp(Math.floor((window.innerWidth - x2 - 16) / s), 420, 900);
    const visH = 190;
    return {
      main: { x: x1, y: 16, open: true },
      eq: { x: x1, y: 16 + mainH + g, open: true },
      pl: { x: x1, y: 16 + mainH + eqH + 2 * g, open: true, w: 275, h: 190 },
      vis: { x: x2, y: 16, open: true, w: Math.min(waveW, 380), h: visH },
      wave: { x: x2, y: 16 + visH * s + g, open: true, w: waveW, h: 250 },
      opts: { x: x2 + 40, y: 60, open: false, w: 330, h: 400 },
    };
  }

  add(id, el, { resizable = false } = {}) {
    const w = { id, el, open: true, shade: false, resizable };
    this.wins.set(id, w);
    this._apply(w, { ...this.defaults()[id], ...(this.saved[id] || {}) });

    el.addEventListener('pointerdown', () => this.focus(id), true);
    const tb = el.querySelector('.titlebar');
    tb.addEventListener('pointerdown', e => this._startDrag(e, w, tb));
    tb.addEventListener('dblclick', e => { if (!e.target.closest('button')) this.toggleShade(id); });
    el.querySelectorAll('[data-act="close"]').forEach(b => b.addEventListener('click', () => this.setOpen(id, false)));
    el.querySelectorAll('[data-act="shade"]').forEach(b => b.addEventListener('click', () => this.toggleShade(id)));

    if (resizable) {
      new ResizeObserver(() => {
        if (w.shade || !w.open) return;
        w.w = el.offsetWidth;
        w.h = el.offsetHeight;
        this._saveSoon();
      }).observe(el);
    }
    return w;
  }

  _apply(w, st) {
    w.open = st.open !== false;
    w.shade = !!st.shade;
    w.w = st.w; w.h = st.h;
    const el = w.el;
    el.style.left = st.x + 'px';
    el.style.top = st.y + 'px';
    if (w.resizable) {
      if (st.w) el.style.width = st.w + 'px';
      if (st.h) el.style.height = st.h + 'px';
    }
    el.classList.toggle('hidden', !w.open);
    el.classList.toggle('shade', w.shade);
  }

  _save() {
    const out = {};
    for (const w of this.wins.values()) {
      out[w.id] = {
        x: parseFloat(w.el.style.left) || 0, y: parseFloat(w.el.style.top) || 0,
        open: w.open, shade: w.shade, w: w.w, h: w.h,
      };
    }
    this.saved = out;
    store.set('layout', out);
  }
  _saveSoon() { clearTimeout(this._saveT); this._saveT = setTimeout(() => this._save(), 300); }

  focus(id) { const w = this.wins.get(id); if (w) w.el.style.zIndex = ++this.z; }
  isOpen(id) { const w = this.wins.get(id); return !!w && w.open; }
  isVisible(id) { const w = this.wins.get(id); return !!w && w.open && !w.shade; }

  setOpen(id, open) {
    const w = this.wins.get(id);
    if (!w) return;
    w.open = open;
    w.el.classList.toggle('hidden', !open);
    if (open) this.focus(id);
    this._save();
    this.dispatchEvent(new CustomEvent('change', { detail: { id, open } }));
    window.dispatchEvent(new Event('ui-rescale')); // canvases re-measure
  }
  toggle(id) { this.setOpen(id, !this.isOpen(id)); }

  toggleShade(id) {
    const w = this.wins.get(id);
    if (!w) return;
    w.shade = !w.shade;
    w.el.classList.toggle('shade', w.shade);
    this._save();
    this.dispatchEvent(new CustomEvent('change', { detail: { id, open: w.open } }));
  }

  resetLayout() {
    const d = this.defaults();
    for (const w of this.wins.values()) {
      if (w.resizable) { w.el.style.width = ''; w.el.style.height = ''; }
      this._apply(w, d[w.id]);
    }
    this._save();
    for (const w of this.wins.values()) this.dispatchEvent(new CustomEvent('change', { detail: { id: w.id, open: w.open } }));
    window.dispatchEvent(new Event('ui-rescale'));
  }

  setScale(s) {
    this.scale = s;
    store.set('scale', s);
    document.documentElement.style.setProperty('--s', s);
    this.resetLayout();
  }

  _keepOnScreen() {
    for (const w of this.wins.values()) {
      const r = w.el.getBoundingClientRect();
      if (r.left > window.innerWidth - 40) w.el.style.left = Math.max(0, window.innerWidth - r.width) + 'px';
      if (r.top > window.innerHeight - 20) w.el.style.top = Math.max(0, window.innerHeight - r.height) + 'px';
    }
  }

  _startDrag(e, w, tb) {
    if (e.button !== 0 || e.target.closest('button')) return;
    const r = w.el.getBoundingClientRect();
    const sx = e.clientX, sy = e.clientY, ox = r.left, oy = r.top;
    tb.setPointerCapture(e.pointerId);
    const move = ev => {
      const rr = w.el.getBoundingClientRect();
      let [x, y] = this._snap(w, ox + ev.clientX - sx, oy + ev.clientY - sy, rr.width, rr.height);
      x = clamp(x, -rr.width + 60, window.innerWidth - 60);
      y = clamp(y, 0, window.innerHeight - 14 * this.scale);
      w.el.style.left = x + 'px';
      w.el.style.top = y + 'px';
    };
    const up = () => {
      tb.removeEventListener('pointermove', move);
      tb.removeEventListener('pointerup', up);
      tb.removeEventListener('pointercancel', up);
      this._save();
    };
    tb.addEventListener('pointermove', move);
    tb.addEventListener('pointerup', up);
    tb.addEventListener('pointercancel', up);
  }

  _snap(self, x, y, w, h) {
    let nx = x, ny = y, dx = SNAP + 1, dy = SNAP + 1;
    const tx = (v, target) => { const d = Math.abs(v - target); if (d < dx) { dx = d; nx = x + (target - v); } };
    const ty = (v, target) => { const d = Math.abs(v - target); if (d < dy) { dy = d; ny = y + (target - v); } };
    tx(x, 0); tx(x + w, window.innerWidth); ty(y, 0); ty(y + h, window.innerHeight);
    for (const o of this.wins.values()) {
      if (o === self || !o.open) continue;
      const r = o.el.getBoundingClientRect();
      const yOver = y < r.bottom + SNAP && y + h > r.top - SNAP;
      const xOver = x < r.right + SNAP && x + w > r.left - SNAP;
      if (yOver) { tx(x, r.right); tx(x + w, r.left); tx(x, r.left); tx(x + w, r.right); }
      if (xOver) { ty(y, r.bottom); ty(y + h, r.top); ty(y, r.top); ty(y + h, r.bottom); }
    }
    return [dx <= SNAP ? nx : x, dy <= SNAP ? ny : y];
  }
}
