// Full-track waveform with zoomable detail view and an overview strip.
//
// Decode the whole file once, reduce it to a min/max "peak pyramid"
// (block sizes 32, 256, 2048, ...), then render any zoom level by picking the
// pyramid level that has roughly one bin per screen pixel.

import { clamp, fmtTime, store } from './util.js';

const BASE_BLOCK = 32;
const FACTOR = 8;
const MIN_SPAN = 0.2; // seconds visible at maximum zoom

async function analyze(buf, onProgress, cancelled) {
  const len = buf.length, nch = buf.numberOfChannels;
  const chans = Array.from({ length: nch }, (_, i) => buf.getChannelData(i));
  const n = Math.ceil(len / BASE_BLOCK);
  const min = new Float32Array(n), max = new Float32Array(n);
  const CHUNK = 200_000;
  for (let b0 = 0; b0 < n; b0 += CHUNK) {
    const b1 = Math.min(n, b0 + CHUNK);
    for (let b = b0; b < b1; b++) {
      let mn = 1, mx = -1;
      const s = b * BASE_BLOCK, e = Math.min(len, s + BASE_BLOCK);
      for (let c = 0; c < nch; c++) {
        const d = chans[c];
        for (let i = s; i < e; i++) {
          const v = d[i];
          if (v < mn) mn = v;
          if (v > mx) mx = v;
        }
      }
      min[b] = mn; max[b] = mx;
    }
    onProgress(b1 / n);
    await new Promise(r => setTimeout(r)); // keep the UI responsive
    if (cancelled()) return null;
  }
  const levels = [{ block: BASE_BLOCK, n, min, max }];
  while (levels[levels.length - 1].n > 256) {
    const p = levels[levels.length - 1];
    const m = Math.ceil(p.n / FACTOR);
    const mn = new Float32Array(m), mx = new Float32Array(m);
    for (let i = 0; i < m; i++) {
      let a = 1, z = -1;
      const e = Math.min(p.n, (i + 1) * FACTOR);
      for (let j = i * FACTOR; j < e; j++) {
        if (p.min[j] < a) a = p.min[j];
        if (p.max[j] > z) z = p.max[j];
      }
      mn[i] = a; mx[i] = z;
    }
    levels.push({ block: p.block * FACTOR, n: m, min: mn, max: mx });
  }
  let peak = 0.0001;
  const top = levels[levels.length - 1];
  for (let i = 0; i < top.n; i++) peak = Math.max(peak, -top.min[i], top.max[i]);
  return { levels, duration: buf.duration, sampleRate: buf.sampleRate, peak };
}

const STEPS = [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600];
function fmtRuler(t, step) {
  const m = Math.floor(t / 60), s = t - m * 60;
  return step < 1 ? `${m}:${s.toFixed(2).padStart(5, '0')}` : `${m}:${String(Math.floor(s)).padStart(2, '0')}`;
}

export class WaveformView {
  /**
   * @param {HTMLElement} root  container to build the UI into
   * @param {{onSeek:(t:number)=>void}} o
   */
  constructor(root, { onSeek }) {
    this.onSeek = onSeek;
    this.peaks = null;
    this.message = 'No track loaded';
    this.progress = null; // { frac: number | null } while decoding/analysing; null otherwise
    this.job = 0;
    this.start = 0;
    this.span = 10;
    this.follow = true;
    this.norm = true;
    this.cur = 0;
    this._hoverT = null;
    this._colorsV = 0;

    root.innerHTML = `
      <div class="wf-bar">
        <button class="btn" data-z="out" title="Zoom out (-)">−</button>
        <input type="range" class="wf-zoom" min="0" max="1000" value="0" title="Zoom">
        <button class="btn" data-z="in" title="Zoom in (+)">+</button>
        <button class="btn" data-z="fit" title="Show the whole track">FIT</button>
        <button class="btn on" data-z="follow" title="Keep the playhead centred">FOLLOW</button>
        <button class="btn on" data-z="norm" title="Normalise height to the loudest peak">NORM</button>
        <span class="wf-info"></span>
      </div>
      <div class="wf-stage"><canvas class="wf-main"></canvas></div>
      <canvas class="wf-over" title="Overview — click or drag to move the view"></canvas>`;
    this.bar = root.querySelector('.wf-bar');
    this.zoomSlider = root.querySelector('.wf-zoom');
    this.info = root.querySelector('.wf-info');
    this.cv = root.querySelector('.wf-main');
    this.ov = root.querySelector('.wf-over');
    this.c = this.cv.getContext('2d');
    this.oc = this.ov.getContext('2d');
    this.layerA = document.createElement('canvas');
    this.layerB = document.createElement('canvas');
    this.layerO = document.createElement('canvas');
    this._key = ''; this._okey = '';

    this._wireUI(root);
    const ro = new ResizeObserver(() => this._resize());
    ro.observe(this.cv); ro.observe(this.ov);
    window.addEventListener('ui-rescale', () => this._resize());
    window.addEventListener('skinchange', () => { this._colorsV++; this._readColors(); });
    this._readColors();
    this._resize();
  }

  _readColors() {
    const cs = getComputedStyle(document.documentElement);
    const g = k => cs.getPropertyValue(k).trim() || '#888';
    this.col = { bg: g('--wave-bg'), fg: g('--wave-fg'), played: g('--wave-played'), cursor: g('--wave-cursor'),
      text: g('--text-dim'), accent: g('--accent') };
  }

  // ---- loading --------------------

  clear(msg = 'No track loaded') {
    this.job++;
    this.peaks = null;
    this.progress = null;
    this.message = msg;
    this.start = 0;
    this._key = this._okey = '';
  }

  async load(file, audioCtx) {
    this.clear('Loading waveform…');
    this._t0 = performance.now();
    const id = this.job;
    // decodeAudioData() reports no progress, so the bar is driven by an estimate: file size x the speed
    // measured on previous loads of this file type (remembered). It eases toward, but never reaches,
    // the end of the decode share until decoding really finishes; analysis then reports true progress.
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    const speeds = store.get('wfSpeed', {});
    const sp = speeds[ext] || { d: 40, a: 4 }; // ms per MB of file
    const mb = Math.max(0.05, file.size / 1048576);
    const estD = Math.max(250, mb * sp.d), estA = Math.max(100, mb * sp.a);
    this._shown = 0; this._shownT = performance.now();
    this.progress = { phase: 'decode', t0: performance.now(), estD, share: estD / (estD + estA), frac: 0 };
    try {
      const ab = await file.arrayBuffer();
      if (id !== this.job) return;
      const buf = await audioCtx.decodeAudioData(ab);
      if (id !== this.job) return;
      const tDecoded = performance.now();
      this.progress = { phase: 'analyze', share: this.progress.share, frac: 0 };
      const peaks = await analyze(buf, p => { if (id === this.job) this.progress.frac = p; }, () => id !== this.job);
      if (!peaks || id !== this.job) return;
      const aMs = performance.now() - tDecoded;
      speeds[ext] = { d: this._blend(sp.d, (tDecoded - this._t0) / mb), a: this._blend(sp.a, aMs / mb) };
      store.set('wfSpeed', speeds);
      // finishing sweep: let the bar glide to 100% before the wave replaces it
      this.progress = { phase: 'finish', share: 1, frac: 1 };
      await new Promise(r => setTimeout(r, 450));
      if (id !== this.job) return;
      this.progress = null;
      this.peaks = peaks;
      this.fit();
    } catch (e) {
      if (id === this.job) { this.progress = null; this.message = 'Waveform unavailable: ' + (e && e.message ? e.message : 'decode failed'); }
    }
  }

  _blend(old, measured) { return isFinite(measured) && measured > 0 ? old * 0.5 + measured * 0.5 : old; }

  /** Overall load fraction 0..1 (estimated while decoding, real while analysing). */
  _progressFrac() {
    const p = this.progress;
    if (!p) return 0;
    const now = performance.now(), dt = Math.min(100, now - this._shownT);
    this._shownT = now;
    let target;
    if (p.phase === 'decode') target = p.share * (1 - Math.exp((-2.2 * (now - p.t0)) / p.estD));
    else target = p.share + (1 - p.share) * p.frac;
    // never move backwards; chase the target smoothly (fast enough to finish within the sweep)
    const tau = p.phase === 'decode' ? 1 : p.phase === 'finish' ? 90 : 160;
    this._shown = Math.max(this._shown, this._shown + (target - this._shown) * (1 - Math.exp(-dt / tau)));
    return this._shown;
  }

  // ---- view state --------------------

  get duration() { return this.peaks ? this.peaks.duration : 0; }

  _setView(start, span) {
    const dur = this.duration;
    if (!dur) return;
    this.span = clamp(span, Math.min(MIN_SPAN, dur), dur);
    this.start = clamp(start, 0, Math.max(0, dur - this.span));
  }

  fit() { this._setView(0, this.duration); }

  /** Zoom so `anchorT` stays at horizontal fraction `frac` of the view. */
  zoomBy(factor, anchorT, frac) {
    this._setView(anchorT - frac * this.span * factor, this.span * factor);
  }

  _zoomCentre(factor) {
    if (!this.peaks) return;
    const t = this.follow ? this.cur : this.start + this.span / 2;
    const frac = this.follow ? 0.5 : 0.5;
    this.zoomBy(factor, t, frac);
  }

  zoomIn() { this._zoomCentre(1 / 1.5); }
  zoomOut() { this._zoomCentre(1.5); }

  _wireUI(root) {
    this.bar.addEventListener('click', e => {
      const b = e.target.closest('[data-z]');
      if (!b) return;
      const z = b.dataset.z;
      if (z === 'in') this.zoomIn();
      else if (z === 'out') this.zoomOut();
      else if (z === 'fit') this.fit();
      else if (z === 'follow') { this.follow = !this.follow; b.classList.toggle('on', this.follow); }
      else if (z === 'norm') { this.norm = !this.norm; b.classList.toggle('on', this.norm); this._key = this._okey = ''; }
    });
    this.zoomSlider.addEventListener('input', () => {
      const dur = this.duration;
      if (!dur) return;
      const minS = Math.min(MIN_SPAN, dur);
      const t = +this.zoomSlider.value / 1000;
      const span = dur * Math.pow(minS / dur, t);
      const anchor = this.follow ? this.cur : this.start + this.span / 2;
      this.zoomBy(span / this.span, anchor, 0.5);
    });

    // detail canvas: wheel = zoom at cursor, shift/horizontal wheel = pan, drag = pan, click = seek
    this.cv.addEventListener('wheel', e => {
      if (!this.peaks) return;
      e.preventDefault();
      const r = this.cv.getBoundingClientRect();
      const frac = clamp((e.clientX - r.left) / r.width, 0, 1);
      if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        this.follow = false; this._syncFollow();
        const d = (e.deltaX || e.deltaY) / r.width * this.span;
        this._setView(this.start + d, this.span);
      } else {
        const t = this.follow ? this.cur : this.start + frac * this.span;
        const f = this.follow ? 0.5 : frac;
        this.zoomBy(Math.exp(e.deltaY * 0.0016), t, f);
      }
    }, { passive: false });

    let drag = null;
    this.cv.addEventListener('pointerdown', e => {
      if (!this.peaks || e.button !== 0) return;
      this.cv.setPointerCapture(e.pointerId);
      drag = { x: e.clientX, start: this.start, moved: false };
    });
    this.cv.addEventListener('pointermove', e => {
      const r = this.cv.getBoundingClientRect();
      this._hoverT = this.peaks ? this.start + clamp((e.clientX - r.left) / r.width, 0, 1) * this.span : null;
      if (!drag) return;
      const dx = e.clientX - drag.x;
      if (Math.abs(dx) > 3) drag.moved = true;
      if (drag.moved) {
        if (this.follow) { this.follow = false; this._syncFollow(); }
        this._setView(drag.start - dx / r.width * this.span, this.span);
        this.cv.classList.add('grabbing');
      }
    });
    const up = e => {
      if (!drag) return;
      if (!drag.moved && e.type === 'pointerup') {
        const r = this.cv.getBoundingClientRect();
        this.onSeek(this.start + clamp((e.clientX - r.left) / r.width, 0, 1) * this.span);
      }
      drag = null;
      this.cv.classList.remove('grabbing');
    };
    this.cv.addEventListener('pointerup', up);
    this.cv.addEventListener('pointercancel', up);
    this.cv.addEventListener('pointerleave', () => { this._hoverT = null; });

    // overview: click/drag centres the view
    let od = false;
    const ovMove = e => {
      if (!this.peaks) return;
      const r = this.ov.getBoundingClientRect();
      const t = clamp((e.clientX - r.left) / r.width, 0, 1) * this.duration;
      if (this.follow) { this.follow = false; this._syncFollow(); }
      this._setView(t - this.span / 2, this.span);
    };
    this.ov.addEventListener('pointerdown', e => { if (e.button !== 0) return; this.ov.setPointerCapture(e.pointerId); od = true; ovMove(e); });
    this.ov.addEventListener('pointermove', e => { if (od) ovMove(e); });
    this.ov.addEventListener('pointerup', () => { od = false; });
    this.ov.addEventListener('pointercancel', () => { od = false; });
    this.ov.addEventListener('dblclick', e => {
      if (!this.peaks) return;
      const r = this.ov.getBoundingClientRect();
      this.onSeek(clamp((e.clientX - r.left) / r.width, 0, 1) * this.duration);
    });
  }

  _syncFollow() {
    this.bar.querySelector('[data-z="follow"]').classList.toggle('on', this.follow);
  }

  // ---- rendering --------------------

  _fitCanvas(cv) {
    const r = cv.getBoundingClientRect();
    const dpr = (cv.ownerDocument.defaultView || window).devicePixelRatio || 1;
    const w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; return true; }
    return false;
  }

  _resize() {
    const a = this._fitCanvas(this.cv), b = this._fitCanvas(this.ov);
    if (a || b) this._key = this._okey = '';
  }

  /** Min/max over bins [i0,i1) of a level. */
  _range(L, i0, i1, out) {
    i0 = Math.max(0, i0); i1 = Math.min(L.n, i1);
    if (i1 <= i0) return false;
    let mn = 1, mx = -1;
    for (let i = i0; i < i1; i++) {
      if (L.min[i] < mn) mn = L.min[i];
      if (L.max[i] > mx) mx = L.max[i];
    }
    out[0] = mn; out[1] = mx;
    return true;
  }

  _level(secPerPx) {
    const { levels, sampleRate } = this.peaks;
    for (let k = levels.length - 1; k >= 0; k--) if (levels[k].block / sampleRate <= secPerPx) return levels[k];
    return levels[0];
  }

  _renderLayers(w, h, k) {
    const { sampleRate } = this.peaks;
    const rulerH = Math.round(18 * k);
    for (const l of [this.layerA, this.layerB]) { l.width = w; l.height = h; }
    const a = this.layerA.getContext('2d'), b = this.layerB.getContext('2d');
    a.fillStyle = this.col.bg; a.fillRect(0, 0, w, h);

    // ruler
    const secPerPx = this.span / w;
    const step = STEPS.find(s => s / secPerPx >= 90 * k) || 3600;
    a.font = `${Math.round(10 * k)}px ui-monospace, Consolas, monospace`;
    a.textBaseline = 'middle';
    a.fillStyle = this.col.text; a.strokeStyle = this.col.text;
    a.lineWidth = 1;
    a.beginPath();
    for (let t = Math.ceil(this.start / step) * step; t < this.start + this.span; t += step) {
      const x = Math.round((t - this.start) / secPerPx) + 0.5;
      a.moveTo(x, rulerH - 5 * k); a.lineTo(x, rulerH);
      a.fillText(fmtRuler(t, step), x + 3 * k, rulerH / 2 - 1);
    }
    a.globalAlpha = 0.5; a.stroke(); a.globalAlpha = 1;

    // waveform
    const top = rulerH + 2, mid = top + (h - top) / 2, half = (h - top) / 2 - 2 * k;
    const amp = half * (this.norm ? 1 / this.peaks.peak : 1) * 0.98;
    const L = this._level(secPerPx);
    const bps = sampleRate / L.block; // bins per second
    const r = [0, 0];
    a.fillStyle = this.col.fg; b.fillStyle = this.col.played;
    for (let x = 0; x < w; x++) {
      const t0 = this.start + x * secPerPx;
      const i0 = Math.floor(t0 * bps);
      const i1 = Math.max(i0 + 1, Math.ceil((t0 + secPerPx) * bps));
      if (!this._range(L, i0, i1, r)) continue;
      const y0 = mid - clamp(r[1] * amp, -half, half), y1 = mid - clamp(r[0] * amp, -half, half);
      const hh = Math.max(1, y1 - y0);
      a.fillRect(x, y0, 1, hh);
      b.fillRect(x, y0, 1, hh);
    }
    a.globalAlpha = 0.35; a.fillStyle = this.col.text;
    a.fillRect(0, Math.round(mid), w, 1); a.globalAlpha = 1;
    return rulerH;
  }

  _renderOverview(w, h) {
    const l = this.layerO; l.width = w; l.height = h;
    const o = l.getContext('2d');
    o.fillStyle = this.col.bg; o.fillRect(0, 0, w, h);
    const { levels, duration, sampleRate } = this.peaks;
    let L = levels[0];
    for (let k = levels.length - 1; k >= 0; k--) if (levels[k].n >= w) { L = levels[k]; break; }
    const mid = h / 2, amp = (h / 2 - 2) * (this.norm ? 1 / this.peaks.peak : 1);
    const bps = sampleRate / L.block, r = [0, 0];
    o.fillStyle = this.col.fg;
    for (let x = 0; x < w; x++) {
      const i0 = Math.floor((x / w) * duration * bps), i1 = Math.max(i0 + 1, Math.ceil(((x + 1) / w) * duration * bps));
      if (!this._range(L, i0, i1, r)) continue;
      const y0 = mid - r[1] * amp, y1 = mid - r[0] * amp;
      o.fillRect(x, y0, 1, Math.max(1, y1 - y0));
    }
  }

  _drawProgress(c, w, h, k, frac) {
    const bw = Math.min(w * 0.6, 360 * k), bh = Math.max(4, 8 * k);
    const x = (w - bw) / 2, y = h / 2 + 10 * k;
    c.strokeStyle = this.col.text; c.lineWidth = Math.max(1, k * 0.8);
    c.strokeRect(x + 0.5, y + 0.5, bw - 1, bh - 1);
    c.save();
    c.beginPath(); c.rect(x + 2, y + 2, bw - 4, bh - 4); c.clip();
    c.fillStyle = this.col.accent;
    c.fillRect(x, y, bw * frac, bh);
    c.restore();
  }

  /** Call every animation frame. */
  draw(cur) {
    this.cur = cur;
    const dur = this.duration;
    if (this.peaks && this.follow && this.span < dur - 1e-6) this._setView(cur - this.span / 2, this.span);
    this._resize();

    const c = this.c, w = this.cv.width, h = this.cv.height;
    const k = w / Math.max(1, this.cv.clientWidth);
    if (!this.peaks) {
      c.fillStyle = this.col.bg; c.fillRect(0, 0, w, h);
      c.fillStyle = this.col.text; c.font = `${12 * k}px sans-serif`;
      c.textAlign = 'center'; c.textBaseline = 'middle';
      const frac = this.progress ? this._progressFrac() : null;
      const label = this.progress ? `Loading waveform… ${Math.min(99, Math.floor(frac * 100))}%` : this.message;
      c.fillText(label, w / 2, h / 2 - (this.progress ? 8 * k : 0));
      c.textAlign = 'left';
      if (this.progress) this._drawProgress(c, w, h, k, frac);
      this.oc.fillStyle = this.col.bg; this.oc.fillRect(0, 0, this.ov.width, this.ov.height);
      this.info.textContent = '';
      return;
    }

    const key = `${w}x${h}|${this.start.toFixed(6)}|${this.span.toFixed(6)}|${this.norm}|${this._colorsV}|${this.peaks.duration}`;
    let rulerH = Math.round(18 * k);
    if (key !== this._key) { rulerH = this._renderLayers(w, h, k); this._key = key; }
    c.drawImage(this.layerA, 0, 0);
    const px = ((cur - this.start) / this.span) * w;
    if (px > 0) {
      c.save(); c.beginPath(); c.rect(0, 0, Math.min(px, w), h); c.clip();
      c.drawImage(this.layerB, 0, 0); c.restore();
    }
    if (px >= 0 && px <= w) {
      c.fillStyle = this.col.cursor;
      c.fillRect(Math.round(px) - Math.floor(k / 2), rulerH, Math.max(1, Math.round(k)), h - rulerH);
      c.beginPath(); c.moveTo(px - 5 * k, rulerH); c.lineTo(px + 5 * k, rulerH); c.lineTo(px, rulerH + 6 * k); c.fill();
    }
    if (this._hoverT != null) {
      const hx = ((this._hoverT - this.start) / this.span) * w;
      c.globalAlpha = 0.4; c.fillStyle = this.col.cursor; c.fillRect(Math.round(hx), rulerH, 1, h - rulerH); c.globalAlpha = 1;
    }

    // overview
    const ow = this.ov.width, oh = this.ov.height;
    const okey = `${ow}x${oh}|${this.norm}|${this._colorsV}|${this.peaks.duration}`;
    if (okey !== this._okey) { this._renderOverview(ow, oh); this._okey = okey; }
    const o = this.oc;
    o.drawImage(this.layerO, 0, 0);
    const vx = (this.start / dur) * ow, vw = Math.max(2, (this.span / dur) * ow);
    o.fillStyle = this.col.accent; o.globalAlpha = 0.22; o.fillRect(vx, 0, vw, oh);
    o.globalAlpha = 0.9; o.strokeStyle = this.col.accent; o.lineWidth = Math.max(1, k * 0.8);
    o.strokeRect(vx + 0.5, 0.5, vw - 1, oh - 1); o.globalAlpha = 1;
    o.fillStyle = this.col.cursor; o.fillRect(Math.round((cur / dur) * ow), 0, Math.max(1, Math.round(k)), oh);

    // zoom slider + readout
    const minS = Math.min(MIN_SPAN, dur);
    if (this.zoomSlider.ownerDocument.activeElement !== this.zoomSlider) {
      this.zoomSlider.value = dur > minS ? Math.round(1000 * Math.log(this.span / dur) / Math.log(minS / dur)) : 0;
    }
    const txt = `${fmtTime(this.start)}–${fmtTime(this.start + this.span)} · ${this.span >= 10 ? this.span.toFixed(0) : this.span.toFixed(2)}s shown` +
      (this._hoverT != null ? ` · ${this._hoverT.toFixed(2)}s` : '');
    if (txt !== this._info) { this._info = txt; this.info.textContent = txt; }
  }
}
