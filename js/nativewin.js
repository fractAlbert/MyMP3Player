// Window manager for the Electron build: each player window is a separate frameless OS window.
// The main renderer opens the extra windows with window.open('about:blank', 'mmp3-<id>') and moves
// the window's DOM into the new document, so all windows keep sharing one JS context
// (one audio engine, one playlist, one set of widgets). electron/main.js owns size/position/snapping.

import { docs, mirrorStyles } from './util.js';

export class NativeWindowManager extends EventTarget {
  constructor(native, state) {
    super();
    this.n = native;
    this.wins = new Map();
    this.state = state.wins;
    this.scale = state.scale;
    native.win.onState(s => {
      const w = this.wins.get(s.id);
      if (!w) return;
      w.open = s.open;
      w.shade = s.shade;
      w.el.classList.toggle('shade', s.shade);
      this._changed(s.id);
    });
  }

  _changed(id) {
    this.dispatchEvent(new CustomEvent('change', { detail: { id, open: this.isOpen(id) } }));
    window.dispatchEvent(new Event('ui-rescale'));
  }

  _prepare(doc, id) {
    doc.title = 'MyMP3Player - ' + id;
    doc.documentElement.classList.add('nw');
    const link = doc.createElement('link');
    link.rel = 'stylesheet';
    link.href = new URL('css/app.css', location.href).href;
    doc.head.appendChild(link);
    const desktop = doc.createElement('div');
    desktop.id = 'desktop';
    doc.body.appendChild(desktop);
    docs.add(doc);
    mirrorStyles(doc);
    return desktop;
  }

  add(id, el) {
    let win = window;
    const st = this.state[id] || { open: true, shade: false };
    if (id === 'main') {
      document.documentElement.classList.add('nw');
      document.title = 'MyMP3Player';
      this._mainButtons(el);
    } else {
      win = window.open('about:blank', 'mmp3-' + id);
      if (!win) throw new Error('Could not open window ' + id);
      const desktop = this._prepare(win.document, id);
      desktop.appendChild(win.document.adoptNode(el));
      win.addEventListener('beforeunload', () => docs.delete(win.document));
    }
    el.classList.remove('hidden');
    el.classList.toggle('shade', st.shade);
    const w = { id, el, win, open: st.open, shade: st.shade };
    this.wins.set(id, w);
    el.querySelectorAll('[data-act="close"]').forEach(b => b.addEventListener('click', () => this.setOpen(id, false)));
    el.querySelectorAll('[data-act="shade"]').forEach(b => b.addEventListener('click', () => this.toggleShade(id)));
    if (['pl', 'vis', 'wave', 'opts'].includes(id)) this._grip(win, el, id);
    this.n.win.ready(id);
    return w;
  }

  /** Visible resize grip (bottom-right). Pointer movement is forwarded; main reads the cursor and resizes. */
  _grip(win, el, id) {
    const g = win.document.createElement('div');
    g.className = 'grip';
    g.title = 'Drag to resize';
    g.addEventListener('pointerdown', e => {
      g.setPointerCapture(e.pointerId);
      this.n.win.resizeStart(id);
      e.preventDefault();
    });
    g.addEventListener('pointermove', e => { if (g.hasPointerCapture(e.pointerId)) this.n.win.resizeMove(); });
    const end = e => { if (g.hasPointerCapture(e.pointerId)) { g.releasePointerCapture(e.pointerId); this.n.win.resizeEnd(); } };
    g.addEventListener('pointerup', end);
    g.addEventListener('pointercancel', end);
    el.appendChild(g);
  }

  _mainButtons(el) {
    const bar = el.querySelector('.titlebar');
    const mk = (txt, title, act, fn) => {
      const b = document.createElement('button');
      b.className = 'tb-btn'; b.textContent = txt; b.title = title; b.dataset.act = act;
      b.addEventListener('click', fn);
      bar.appendChild(b);
    };
    mk('_', 'Minimize all', 'minimize', () => this.n.win.minimizeAll());
    mk('✕', 'Quit', 'quit', () => this.n.win.quit());
  }

  allWindows() { return [...this.wins.values()].map(w => w.win); }
  focus(id) { const w = this.wins.get(id); if (w) w.win.focus(); }
  isOpen(id) { const w = this.wins.get(id); return !!w && w.open; }
  isVisible(id) { const w = this.wins.get(id); return !!w && w.open && !w.shade; }
  setOpen(id, open) {
    const w = this.wins.get(id);
    if (!w || id === 'main') return;
    w.open = open;
    this.n.win.setOpen(id, open);
    this._changed(id);
  }
  toggle(id) { this.setOpen(id, !this.isOpen(id)); }
  toggleShade(id) { this.n.win.toggleShade(id); }
  resetLayout() { this.n.win.resetLayout(); }
  setScale(s) { this.scale = s; this.n.win.setScale(s); }
}
