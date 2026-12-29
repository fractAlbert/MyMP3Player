// Small UI widgets: Slider, SegTime (7-segment LCD clock), Marquee.

import { clamp } from './util.js';
import { drawBitmapText, wszState } from './wsz.js';

export class Slider {
  /**
   * @param {HTMLElement} el
   * @param {{min?:number,max?:number,value?:number,vertical?:boolean,reset?:number,
   *          snap?:(v:number)=>number,onInput?:(v:number)=>void,onChange?:(v:number)=>void}} o
   */
  constructor(el, o = {}) {
    this.el = el;
    this.min = o.min ?? 0;
    this.max = o.max ?? 1;
    this.vertical = !!o.vertical;
    this.snap = o.snap;
    this.onInput = o.onInput || (() => {});
    this.onChange = o.onChange || (() => {});
    this.dragging = false;
    el.classList.add('slider');
    if (this.vertical) el.classList.add('v');
    el.innerHTML = '<div class="track"></div><div class="fill"></div><div class="thumb"></div>';
    this.thumb = el.querySelector('.thumb');
    this.value = o.value ?? this.min;

    el.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      el.setPointerCapture(e.pointerId);
      this.dragging = true;
      el.classList.add('dragging');
      this._move(e);
    });
    el.addEventListener('pointermove', e => { if (this.dragging) this._move(e); });
    const end = () => {
      if (!this.dragging) return;
      this.dragging = false;
      el.classList.remove('dragging');
      this.onChange(this._v);
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    if (o.reset !== undefined) {
      el.addEventListener('dblclick', () => { this.value = o.reset; this.onInput(o.reset); this.onChange(o.reset); });
    }
  }

  get value() { return this._v; }
  set value(v) {
    this._v = clamp(v, this.min, this.max);
    const p = (this._v - this.min) / (this.max - this.min);
    const st = this.el.style;
    st.setProperty('--p', p);
    // Frame indices for bitmap (.wsz) skins: 28-frame strips, plus a column/row split for the EQ sheet.
    const f = Math.round(p * 27);
    st.setProperty('--f', f);
    st.setProperty('--fb', Math.round(Math.abs(p * 2 - 1) * 27));
    st.setProperty('--fc', f % 14);
    st.setProperty('--fr', Math.floor(f / 14));
  }

  _move(e) {
    const r = this.el.getBoundingClientRect();
    const t = this.thumb.getBoundingClientRect();
    let p;
    if (this.vertical) {
      const th = t.height;
      p = 1 - (e.clientY - r.top - th / 2) / Math.max(1, r.height - th);
    } else {
      const tw = t.width;
      p = (e.clientX - r.left - tw / 2) / Math.max(1, r.width - tw);
    }
    let v = this.min + clamp(p, 0, 1) * (this.max - this.min);
    if (this.snap) v = this.snap(v);
    this.value = v;
    this.onInput(this._v);
  }
}

// ---- 7-segment time display --------------------

function hseg(cx, cy, len, t) {
  const h = len / 2, q = t / 2;
  return `${cx - h},${cy} ${cx - h + q},${cy - q} ${cx + h - q},${cy - q} ${cx + h},${cy} ${cx + h - q},${cy + q} ${cx - h + q},${cy + q}`;
}
function vseg(cx, cy, len, t) {
  const h = len / 2, q = t / 2;
  return `${cx},${cy - h} ${cx + q},${cy - h + q} ${cx + q},${cy + h - q} ${cx},${cy + h} ${cx - q},${cy + h - q} ${cx - q},${cy - h + q}`;
}
const SEGS = {
  a: hseg(5, 1.2, 7, 2), g: hseg(5, 9, 7, 2), d: hseg(5, 16.8, 7, 2),
  f: vseg(1.2, 5.1, 7, 2), b: vseg(8.8, 5.1, 7, 2), e: vseg(1.2, 12.9, 7, 2), c: vseg(8.8, 12.9, 7, 2),
};
const DIGITS = ['abcdef', 'bc', 'abdeg', 'abcdg', 'bcfg', 'acdfg', 'acdefg', 'abc', 'abcdefg', 'abcdfg'];

export class SegTime {
  constructor(el) {
    this.el = el;
    el.classList.add('seg');
    const digit = () => {
      const svg = `<svg class="digit" viewBox="0 0 10 18">${Object.entries(SEGS)
        .map(([k, pts]) => `<polygon data-s="${k}" points="${pts}"/>`).join('')}</svg>`;
      return svg;
    };
    el.innerHTML =
      `<svg class="sign" viewBox="0 0 8 18"><polygon points="${hseg(4, 9, 6, 2)}"/></svg>` +
      digit() + digit() +
      '<svg class="colon" viewBox="0 0 4 18"><circle cx="2" cy="6" r="1.1"/><circle cx="2" cy="12" r="1.1"/></svg>' +
      digit() + digit();
    this.digits = [...el.querySelectorAll('.digit')];
    this.sign = el.querySelector('.sign');
    // Bitmap digits, used (and only visible) with .wsz skins.
    this.bm = document.createElement('div');
    this.bm.className = 'bm-time';
    this.bm.innerHTML = '<i class="bd"></i><i class="bd"></i><i class="bd"></i><i class="bd"></i><i class="bm-minus"></i>';
    el.parentElement.appendChild(this.bm);
    this.bmDigits = [...this.bm.querySelectorAll('.bd')];
    this.bmMinus = this.bm.querySelector('.bm-minus');
    this._last = '';
    this.set(0, false);
  }

  set(seconds, remaining) {
    seconds = Math.max(0, Math.floor(isFinite(seconds) ? seconds : 0));
    const m = Math.min(99, Math.floor(seconds / 60));
    const s = seconds % 60;
    const str = (remaining ? '-' : '+') + String(m).padStart(2, '0') + String(s).padStart(2, '0');
    if (str === this._last) return;
    this._last = str;
    this.sign.classList.toggle('on', remaining);
    this.bmMinus.classList.toggle('on', remaining);
    for (let i = 0; i < 4; i++) this.bmDigits[i].style.setProperty('--d', str[i + 1]);
    for (let i = 0; i < 4; i++) {
      const on = DIGITS[+str[i + 1]];
      for (const poly of this.digits[i].querySelectorAll('polygon')) {
        poly.classList.toggle('on', on.includes(poly.dataset.s));
      }
    }
  }
}

// ---- Scrolling title --------------------

/** Small popup menu anchored above `anchor`. items: [{label, run}]. Closes on any outside click. */
export function popupMenu(anchor, items) {
  const doc = anchor.ownerDocument, win = doc.defaultView;
  doc.querySelectorAll('.menu').forEach(m => m.remove());
  const m = doc.createElement('div');
  m.className = 'menu';
  for (const it of items) {
    const row = doc.createElement('div');
    row.textContent = it.label;
    row.addEventListener('click', () => { m.remove(); it.run(); });
    m.appendChild(row);
  }
  doc.body.appendChild(m);
  const r = anchor.getBoundingClientRect();
  m.style.left = Math.max(0, Math.min(r.left, win.innerWidth - m.offsetWidth)) + 'px';
  m.style.top = Math.max(0, r.top - m.offsetHeight) + 'px';
  const close = e => { if (!m.contains(e.target)) { m.remove(); doc.removeEventListener('pointerdown', close, true); } };
  setTimeout(() => doc.addEventListener('pointerdown', close, true), 0);
}

export class Marquee {
  constructor(el) {
    this.el = el;
    this.span = el.querySelector('span');
    this.bm = el.querySelector('.bm-text');
    this.text = '';
    window.addEventListener('skinchange', () => this.set(this.text));
  }
  set(text) {
    this.text = text;
    this.el.classList.remove('scroll');
    this.span.style.animationDuration = '';
    this.bm.style.animationDuration = '';
    if (wszState.sheets && wszState.sheets.text) { this._setBitmap(text); return; }
    this.span.textContent = text;
    requestAnimationFrame(() => {
      if (this.span.scrollWidth > this.el.clientWidth) {
        const loop = `${text}   ***   `;
        this.span.textContent = loop + loop;
        this.span.style.animationDuration = Math.max(8, loop.length * 0.3) + 's';
        this.el.classList.add('scroll');
      }
    });
  }

  _setBitmap(text) {
    const visible = 153;
    let w = drawBitmapText(this.bm, text);
    if (w > visible) {
      w = drawBitmapText(this.bm, `${text}   ***   ${text}   ***   `);
      this.bm.style.animationDuration = Math.max(8, w / 2 / 18) + 's'; // ~18px/s
      this.el.classList.add('scroll');
    }
  }
}

/** A tiny canvas label drawn with the skin's bitmap font (kbps / kHz readouts). */
export class BitmapLabel {
  constructor(canvas, minChars) {
    this.c = canvas;
    this.min = minChars;
    this.text = '';
    window.addEventListener('skinchange', () => this.set(this.text));
  }
  set(text) {
    this.text = text;
    drawBitmapText(this.c, text, this.min);
  }
}
