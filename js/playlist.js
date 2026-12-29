// Playlist model + view.

import { readTags } from './id3.js';
import { fmtTime } from './util.js';
import { native, PathFile } from './native.js';

let uid = 0;
const AUDIO_RE = /\.(mp3|ogg|oga|opus|wav|flac|m4a|aac|weba|webm)$/i;
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

export class Playlist extends EventTarget {
  constructor() {
    super();
    this.items = [];
    this.index = -1;
    this.shuffle = false;
    this.repeat = 'off'; // 'off' | 'all' | 'one'
    this.history = [];
  }

  get current() { return this.items[this.index] || null; }
  emit(type = 'change') { this.dispatchEvent(new Event(type)); }

  async add(files) {
    const added = [];
    const list = [...files].filter(f => f.type.startsWith('audio/') || AUDIO_RE.test(f.name));
    list.sort((a, b) => collator.compare(a.webkitRelativePath || a.name, b.webkitRelativePath || b.name));
    for (const f of list) {
      const it = {
        id: ++uid, file: f, path: f.path || (native && native.getPath(f)) || null,
        url: f instanceof PathFile ? f.url : URL.createObjectURL(f),
        name: f.name.replace(/\.[^.]+$/, ''),
        title: null, artist: null, album: null, duration: NaN,
        sampleRate: 0, channels: 0,
      };
      this.items.push(it);
      added.push(it);
    }
    this.emit();
    this._enrich(added);
    return added;
  }

  /** Add files by absolute path (Electron only). Returns the added items. */
  async addPaths(paths) {
    if (!native) return [];
    const stats = (await native.stat(paths)).filter(Boolean);
    return this.add(stats.map(s => new PathFile(s.path, s.size)));
  }

  async _enrich(items) {
    for (const it of items) {
      const tags = await readTags(it.file);
      Object.assign(it, { title: tags.title || null, artist: tags.artist || null, album: tags.album || null,
        sampleRate: tags.sampleRate || 0, channels: tags.channels || 0 });
      it.duration = await probeDuration(it.url);
      if (this.items.includes(it)) this.emit('meta');
    }
  }

  remove(ids) {
    const set = new Set(ids);
    const cur = this.current;
    for (const it of this.items) if (set.has(it.id)) revoke(it);
    this.items = this.items.filter(it => !set.has(it.id));
    this.index = cur ? this.items.indexOf(cur) : -1;
    this.emit();
  }

  clear() {
    for (const it of this.items) revoke(it);
    this.items = [];
    this.index = -1;
    this.history = [];
    this.emit();
  }

  setCurrent(i) {
    if (this.index >= 0 && this.index !== i) this.history.push(this.index);
    if (this.history.length > 200) this.history.shift();
    this.index = i;
    this.emit('current');
  }

  /** Index to play after `current`, or -1 for "stop". `ended` = natural end of track. */
  nextIndex(ended) {
    const n = this.items.length;
    if (!n) return -1;
    if (ended && this.repeat === 'one') return this.index;
    if (this.shuffle) {
      if (n === 1) return ended && this.repeat !== 'all' ? -1 : 0;
      let i;
      do { i = Math.floor(Math.random() * n); } while (i === this.index);
      return i;
    }
    const i = this.index + 1;
    return i >= n ? (this.repeat === 'all' ? 0 : -1) : i;
  }

  prevIndex() {
    if (!this.items.length) return -1;
    if (this.shuffle && this.history.length) return this.history.pop();
    const i = this.index - 1;
    return i < 0 ? (this.repeat === 'all' ? this.items.length - 1 : 0) : i;
  }

  label(it) {
    return (it.artist ? it.artist + ' - ' : '') + (it.title || it.name);
  }
}

const revoke = it => { if (it.url.startsWith('blob:')) URL.revokeObjectURL(it.url); };

function probeDuration(url) {
  return new Promise(resolve => {
    const a = new Audio();
    a.preload = 'metadata';
    const done = d => { a.removeAttribute('src'); a.load(); resolve(d); };
    a.onloadedmetadata = () => done(a.duration);
    a.onerror = () => done(NaN);
    setTimeout(() => done(NaN), 8000);
    a.src = url;
  });
}

export class PlaylistView {
  constructor(listEl, totalEl, playlist, { onPlay }) {
    this.list = listEl;
    this.total = totalEl;
    this.pl = playlist;
    this.onPlay = onPlay;
    this.sel = new Set();
    this.anchor = -1;
    this._raf = 0;
    playlist.addEventListener('change', () => this.render());
    playlist.addEventListener('meta', () => this.render());
    playlist.addEventListener('current', () => { this.render(); this.scrollToCurrent(); });

    listEl.tabIndex = 0;
    listEl.addEventListener('click', e => this._click(e));
    listEl.addEventListener('dblclick', e => {
      const row = e.target.closest('.row');
      if (row) this.onPlay(+row.dataset.i);
    });
    listEl.addEventListener('keydown', e => {
      if (e.key === 'Delete') { this.removeSelected(); e.preventDefault(); }
      else if (e.key === 'Enter' && this.anchor >= 0) this.onPlay(this.anchor);
      else if (e.key === 'a' && (e.ctrlKey || e.metaKey)) {
        this.sel = new Set(this.pl.items.map(it => it.id)); this.render(); e.preventDefault();
      }
    });
  }

  _click(e) {
    const row = e.target.closest('.row');
    if (!row) return;
    const i = +row.dataset.i, id = this.pl.items[i].id;
    if (e.shiftKey && this.anchor >= 0) {
      const [a, b] = [Math.min(i, this.anchor), Math.max(i, this.anchor)];
      this.sel = new Set(this.pl.items.slice(a, b + 1).map(it => it.id));
    } else if (e.ctrlKey || e.metaKey) {
      this.sel.has(id) ? this.sel.delete(id) : this.sel.add(id);
      this.anchor = i;
    } else {
      this.sel = new Set([id]);
      this.anchor = i;
    }
    this.render();
  }

  selectAll() {
    this.sel = new Set(this.pl.items.map(it => it.id));
    this.render();
  }

  removeSelected() {
    if (this.sel.size) this.pl.remove([...this.sel]);
    this.sel.clear();
    this.anchor = -1;
  }

  scrollToCurrent() {
    const row = this.list.querySelector('.row.cur');
    if (row) row.scrollIntoView({ block: 'nearest' });
  }

  render() {
    if (this._raf) return;
    this._raf = requestAnimationFrame(() => { this._raf = 0; this._render(); });
  }

  _render() {
    const { items, index } = this.pl;
    const frag = document.createDocumentFragment();
    let total = 0, unknown = false;
    items.forEach((it, i) => {
      const row = document.createElement('div');
      row.className = 'row' + (i === index ? ' cur' : '') + (this.sel.has(it.id) ? ' sel' : '');
      row.dataset.i = i;
      const t = document.createElement('span');
      t.className = 't';
      t.textContent = `${i + 1}. ${this.pl.label(it)}`;
      const d = document.createElement('span');
      d.className = 'd';
      d.textContent = isFinite(it.duration) ? fmtTime(it.duration) : '';
      if (isFinite(it.duration)) total += it.duration; else unknown = true;
      row.append(t, d);
      frag.appendChild(row);
    });
    this.list.replaceChildren(frag);
    this.total.textContent = items.length
      ? `${items.length} track${items.length === 1 ? '' : 's'} · ${fmtTime(total)}${unknown ? '+' : ''}`
      : 'empty';
  }
}
