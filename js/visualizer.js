// Visualizer host + plugin registry.
//
// A visualizer plugin is a plain object (see docs/PLUGINS.md):
//   { id, name, init?(api), resize?(w,h,api), render(frame), destroy?(), noClear? }
// The host owns the canvas, feeds each plugin a `frame` of audio data every
// animation frame, and isolates plugin errors so one bad plugin can't kill the player.

import { toast } from './util.js';

function toRGB(str) {
  const c = document.createElement('canvas').getContext('2d');
  c.fillStyle = '#000';
  c.fillStyle = str;
  const s = c.fillStyle;
  if (s[0] === '#') return [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16));
  const m = s.match(/[\d.]+/g) || [0, 0, 0];
  return [+m[0], +m[1], +m[2]];
}

export class VisualizerHost extends EventTarget {
  constructor(canvas, { dpr = true } = {}) {
    super();
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.plugins = new Map();
    this.activeId = null;
    this.active = null;
    this.w = 0; this.h = 0;
    this.useDpr = dpr;
    this.colors = {};
    this.refreshColors();
    const ro = new ResizeObserver(() => this.resize());
    ro.observe(canvas);
    window.addEventListener('ui-rescale', () => this.resize());
    window.addEventListener('skinchange', () => this.refreshColors());
  }

  refreshColors() {
    const cs = getComputedStyle(document.documentElement);
    const g = (k, d) => cs.getPropertyValue(k).trim() || d;
    const c = {
      a: g('--vis-a', '#18e018'), b: g('--vis-b', '#e8e020'), c: g('--vis-c', '#ff2a1a'),
      bg: g('--lcd-bg', '#000'), accent: g('--accent', '#2cff2c'), text: g('--lcd-text', '#2cff2c'),
    };
    const rgb = { a: toRGB(c.a), b: toRGB(c.b), c: toRGB(c.c) };
    /** ramp(0..1) -> css color: a -> b -> c */
    const ramp = (t, alpha = 1) => {
      t = Math.min(1, Math.max(0, t));
      const [p, q, u] = t < 0.5 ? [rgb.a, rgb.b, t * 2] : [rgb.b, rgb.c, (t - 0.5) * 2];
      const m = i => Math.round(p[i] + (q[i] - p[i]) * u);
      return alpha >= 1 ? `rgb(${m(0)},${m(1)},${m(2)})` : `rgba(${m(0)},${m(1)},${m(2)},${alpha})`;
    };
    this.colors = { ...c, rgb, ramp };
  }

  // ---- registry --------------------

  register(def, meta = {}) {
    if (!def || typeof def !== 'object') throw new Error('Visualizer must be an object');
    if (typeof def.render !== 'function') throw new Error('Visualizer needs a render(frame) function');
    const name = String(def.name || def.id || 'Unnamed visualizer');
    const id = String(def.id || name.toLowerCase().replace(/[^a-z0-9]+/g, '-'));
    this.plugins.set(id, { id, name, def, ...meta });
    this.dispatchEvent(new Event('change'));
    if (!this.activeId) this.activate(id);
    return id;
  }

  unregister(id) {
    if (!this.plugins.has(id)) return;
    if (this.activeId === id) {
      this._destroy();
      this.activeId = null;
    }
    this.plugins.delete(id);
    if (!this.activeId) {
      const first = this.plugins.keys().next().value;
      if (first) this.activate(first);
    }
    this.dispatchEvent(new Event('change'));
  }

  list() { return [...this.plugins.values()]; }

  async loadFromText(code, meta = {}) {
    const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
    try {
      return this._registerModule(await import(/* webpackIgnore: true */ url), meta);
    } finally { URL.revokeObjectURL(url); }
  }

  async loadFromUrl(url, meta = {}) {
    return this._registerModule(await import(/* webpackIgnore: true */ url), meta);
  }

  _registerModule(mod, meta) {
    const exp = mod.default ?? mod.plugin ?? mod.visualizer ?? mod.visualizers;
    if (!exp) throw new Error('Module has no default export (export default { id, name, render(frame) {…} })');
    const ids = (Array.isArray(exp) ? exp : [exp]).map(d => this.register(d, { custom: true, ...meta }));
    return ids;
  }

  // ---- lifecycle --------------------

  _api() {
    return { canvas: this.canvas, ctx: this.ctx, width: this.w, height: this.h,
      dpr: this.dpr, colors: this.colors };
  }

  _destroy() {
    const p = this.active;
    this.active = null;
    try { p && p.destroy && p.destroy(); } catch (e) { console.warn('visualizer destroy failed', e); }
  }

  activate(id) {
    const entry = this.plugins.get(id);
    if (!entry) return;
    this._destroy();
    this.activeId = id;
    this.ctx.clearRect(0, 0, this.w, this.h);
    try {
      entry.def.init && entry.def.init(this._api());
      this.active = entry.def;
    } catch (e) { this._fail(entry, e); }
    this.dispatchEvent(new Event('active'));
  }

  cycle(dir = 1) {
    const ids = [...this.plugins.keys()];
    if (!ids.length) return;
    this.activate(ids[(ids.indexOf(this.activeId) + dir + ids.length) % ids.length]);
  }

  _fail(entry, e) {
    console.error(`Visualizer "${entry.name}" failed`, e);
    toast(`Visualizer "${entry.name}" crashed: ${e && e.message ? e.message : e}`);
    this._destroy();
    const fallback = [...this.plugins.values()].find(p => !p.custom && p.id !== entry.id);
    if (entry.custom) this.plugins.delete(entry.id);
    this.activeId = null;
    this.dispatchEvent(new Event('change'));
    if (fallback) this.activate(fallback.id);
  }

  resize() {
    const r = this.canvas.getBoundingClientRect();
    this.dpr = this.useDpr ? (this.canvas.ownerDocument.defaultView || window).devicePixelRatio || 1 : 1;
    const w = Math.max(1, Math.round(r.width * this.dpr)), h = Math.max(1, Math.round(r.height * this.dpr));
    if (w === this.w && h === this.h && this.canvas.width === w) return;
    this.w = this.canvas.width = w;
    this.h = this.canvas.height = h;
    const entry = this.plugins.get(this.activeId);
    try { this.active && this.active.resize && this.active.resize(w, h, this._api()); } catch (e) { entry && this._fail(entry, e); }
  }

  /** Draw one frame. `frame` is the shared audio-data object built by main.js. */
  render(frame) {
    const entry = this.plugins.get(this.activeId);
    if (!entry || !this.active) return;
    this.resize(); // cheap; keeps the canvas sized even if ResizeObserver misses cross-window moves
    frame.ctx = this.ctx;
    frame.width = this.w;
    frame.height = this.h;
    frame.dpr = this.dpr;
    frame.colors = this.colors;
    if (!this.active.noClear) {
      this.ctx.clearRect(0, 0, this.w, this.h);
      this.ctx.fillStyle = this.colors.bg;
      this.ctx.fillRect(0, 0, this.w, this.h);
    }
    this.ctx.save();
    try { this.active.render(frame); } catch (e) { this.ctx.restore(); this._fail(entry, e); return; }
    this.ctx.restore();
  }
}
