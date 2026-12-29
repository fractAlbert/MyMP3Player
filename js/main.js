import { $, clamp, fmtTime, store, toast, toastHooks } from './util.js';
import { applySkin, resolveSkin, addWszSkin } from './skins.js';
import { AudioEngine, EQ_FREQS } from './audio.js';
import { Playlist, PlaylistView } from './playlist.js';
import { WindowManager } from './windows.js';
import { Slider, SegTime, Marquee, BitmapLabel, popupMenu } from './widgets.js';
import { WaveformView } from './waveform.js';
import { VisualizerHost } from './visualizer.js';
import { createBars, createScope, createRadial, createSpectrogram } from './visualizers/builtin.js';
import { initOptions } from './options.js';
import { native, pathToUrl } from './native.js';
import { NativeWindowManager } from './nativewin.js';

const engine = new AudioEngine();
const playlist = new Playlist();
const wm = native ? new NativeWindowManager(native, await native.win.getState()) : new WindowManager();

// -------------------- skins
let skinId = store.get('skin', 'classic');
let initialSkin;
try { initialSkin = await resolveSkin(skinId); } catch (e) { console.warn('Could not load skin', skinId, e); initialSkin = await resolveSkin('classic'); }
applySkin(initialSkin);

// -------------------- windows
wm.add('main', $('#win-main'));
wm.add('eq', $('#win-eq'));
wm.add('pl', $('#win-pl'), { resizable: true });
wm.add('vis', $('#win-vis'), { resizable: true });
wm.add('wave', $('#win-wave'), { resizable: true });
wm.add('opts', $('#win-opts'), { resizable: true });

const toggles = { eq: '#btn-eq', pl: '#btn-pl', vis: '#btn-vis', wave: '#btn-wave' };
const syncToggles = () => {
  for (const [id, sel] of Object.entries(toggles)) $(sel).classList.toggle('on', wm.isOpen(id));
};
wm.addEventListener('change', syncToggles);
syncToggles();
for (const [id, sel] of Object.entries(toggles)) $(sel).addEventListener('click', () => wm.toggle(id));
document.querySelectorAll('[data-act="opts"]').forEach(b => b.addEventListener('click', () => wm.toggle('opts')));

// -------------------- main-window widgets
const segTime = new SegTime($('#seg-time'));
const marquee = new Marquee($('#marquee'));
const kbpsLabel = new BitmapLabel($('#bt-kbps'), 3), khzLabel = new BitmapLabel($('#bt-khz'), 2);
let remainingMode = store.get('remaining', false);
$('#time-lcd').addEventListener('click', () => { remainingMode = !remainingMode; store.set('remaining', remainingMode); });

engine.volume = store.get('volume', 0.8);
engine.balance = store.get('balance', 0);
const volume = new Slider($('#vol'), {
  value: engine.volume, reset: 0.8,
  onInput: v => { engine.setVolume(v); store.set('volume', v); },
});
new Slider($('#bal'), {
  min: -1, max: 1, value: engine.balance, reset: 0,
  snap: v => (Math.abs(v) < 0.12 ? 0 : v),
  onInput: v => { engine.setBalance(v); store.set('balance', v); },
});

let seeking = false;
const seek = new Slider($('#seek'), {
  value: 0,
  onInput: v => { seeking = true; segTime.set(v * (engine.el.duration || 0), remainingMode ? true : false); },
  onChange: v => { engine.seek(v * (engine.el.duration || 0)); seeking = false; },
});
$('#seek').classList.add('empty');

// -------------------- equalizer UI
const EQ_PRESETS = {
  Flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  Rock: [5, 4, 3, 1, -1, -1, 1, 3, 4, 5],
  Pop: [-1, 2, 4, 5, 3, 0, -1, -1, -1, -1],
  'Bass boost': [6, 5, 4, 2, 0, 0, 0, 0, 0, 0],
  'Treble boost': [0, 0, 0, 0, 0, 1, 3, 5, 6, 7],
  Vocal: [-2, -3, -2, 1, 4, 4, 3, 1, 0, -1],
  Dance: [6, 5, 3, 0, 0, -3, -4, -4, 0, 0],
  Classical: [0, 0, 0, 0, 0, 0, -3, -3, -3, -5],
};
const eqState = store.get('eq', { on: true, pre: 0, gains: new Array(10).fill(0) });
engine.eq = eqState;
const eqSliders = [];
let preSlider;
(function buildEq() {
  const root = $('#eq-body');
  root.innerHTML = `
    <div class="eq-top">
      <button class="btn toggle${eqState.on ? ' on' : ''}" id="eq-on">ON</button>
      <select id="eq-presets"><option value="">Presets…</option>${Object.keys(EQ_PRESETS).map(n => `<option>${n}</option>`).join('')}</select>
    </div>
    <div class="eq-grid">
      <div class="eq-db"><span>+12</span><span>0</span><span>-12</span></div>
      <div class="eq-col pre"><div id="eq-pre"></div><span>PRE</span></div>
      ${EQ_FREQS.map((f, i) => `<div class="eq-col"><div data-i="${i}"></div><span>${f >= 1000 ? f / 1000 + 'k' : f}</span></div>`).join('')}
    </div>`;
  const apply = () => { engine.setEq(eqState); store.set('eq', eqState); };
  preSlider = new Slider(root.querySelector('#eq-pre'), {
    min: -12, max: 12, value: eqState.pre, vertical: true, reset: 0,
    snap: v => Math.round(v * 2) / 2,
    onInput: v => { eqState.pre = v; apply(); },
  });
  root.querySelectorAll('[data-i]').forEach(el => {
    const i = +el.dataset.i;
    eqSliders[i] = new Slider(el, {
      min: -12, max: 12, value: eqState.gains[i], vertical: true, reset: 0,
      snap: v => Math.round(v * 2) / 2,
      onInput: v => { eqState.gains[i] = v; apply(); },
    });
  });
  const onBtn = root.querySelector('#eq-on');
  onBtn.addEventListener('click', () => { eqState.on = !eqState.on; onBtn.classList.toggle('on', eqState.on); apply(); });
  root.querySelector('#eq-presets').addEventListener('change', e => {
    const g = EQ_PRESETS[e.target.value];
    if (!g) return;
    g.forEach((v, i) => { eqState.gains[i] = v; eqSliders[i].value = v; });
    eqState.pre = 0; preSlider.value = 0;
    apply();
    e.target.value = '';
  });
})();

// -------------------- playlist UI
const plView = new PlaylistView($('#pl-list'), $('#pl-total'), playlist, { onPlay: i => playIndex(i) });
const fileInput = $('#file-input'), dirInput = $('#dir-input');
// Electron: native open dialogs return real paths (so the playlist can be saved). Browser: <input type=file>.
const openFiles = native ? async () => addPathsMaybePlay(await native.dialog.openFiles()) : () => fileInput.click();
const openFolder = native ? async () => addPathsMaybePlay(await native.dialog.openFolder()) : () => dirInput.click();
const isWsz = () => document.documentElement.dataset.skinType === 'wsz';
// With a classic skin the playlist art has ADD / REM / SEL / MISC buttons; ADD and MISC open small menus.
$('#pl-addf').onclick = e => (isWsz() ? popupMenu(e.currentTarget, [{ label: 'Files…', run: openFiles }, { label: 'Folder…', run: openFolder }]) : openFiles());
$('#pl-sel').onclick = () => plView.selectAll();
$('#pl-misc').onclick = e => popupMenu(e.currentTarget, [{ label: 'Clear playlist', run: () => $('#pl-clr').onclick() }, { label: 'Add folder…', run: openFolder }]);
$('#b-eject').onclick = openFiles;
$('#pl-addd').onclick = openFolder;
$('#pl-rem').onclick = () => plView.removeSelected();
$('#pl-clr').onclick = () => { playlist.clear(); stopPlayback(); setNoTrack(); };
playlist.addEventListener('change', () => document.body.classList.toggle('has-tracks', playlist.items.length > 0));
playlist.addEventListener('meta', () => { if (playlist.current) updateInfo(); });

async function addAndMaybePlay(files) {
  const wasEmpty = !playlist.current;
  const added = await playlist.add(files);
  if (!added.length) { toast('No audio files found'); return; }
  if (wasEmpty || engine.el.paused) { if (wasEmpty) playIndex(playlist.items.indexOf(added[0])); }
}
async function addPathsMaybePlay(paths) {
  if (!paths || !paths.length) return;
  const wasEmpty = !playlist.current;
  const added = await playlist.addPaths(paths);
  if (!added.length) { toast('No audio files found'); return; }
  if (wasEmpty) playIndex(playlist.items.indexOf(added[0]));
}
fileInput.addEventListener('change', () => { addAndMaybePlay(fileInput.files); fileInput.value = ''; });
dirInput.addEventListener('change', () => { addAndMaybePlay(dirInput.files); dirInput.value = ''; });

let dragDepth = 0;
for (const w of wm.allWindows()) {
  const body = () => w.document.body;
  w.addEventListener('dragenter', e => { e.preventDefault(); dragDepth++; body().classList.add('dragging-over'); });
  w.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; body().classList.remove('dragging-over'); } });
  w.addEventListener('dragover', e => e.preventDefault());
  w.addEventListener('drop', async e => {
    e.preventDefault();
    dragDepth = 0;
    body().classList.remove('dragging-over');
    const files = [...(e.dataTransfer ? e.dataTransfer.files : [])];
    for (const f of files.filter(f => /\.wsz$/i.test(f.name))) loadWszBytes(new Uint8Array(await f.arrayBuffer()), f.name);
    const audio = files.filter(f => !/\.wsz$/i.test(f.name));
    if (audio.length) addAndMaybePlay(audio);
  });
}

async function loadWszBytes(bytes, name) {
  try {
    const skin = await addWszSkin(bytes, name);
    await options.selectSkin(skin.id);
    toast(`Skin "${skin.name}" loaded`);
  } catch (err) { toast('Could not load skin: ' + err.message); }
}

// -------------------- waveform
const wave = new WaveformView($('#wave-body'), { onSeek: t => { if (playlist.current) engine.seek(t); } });

// -------------------- visualizers
const host = new VisualizerHost($('#vis'));
host.register(createBars());
host.register(createScope());
host.register(createRadial());
host.register(createSpectrogram());
const savedVis = store.get('vis', null);
if (savedVis && host.plugins.has(savedVis)) host.activate(savedVis);

const mini = new VisualizerHost($('#minivis'));
mini.register(createBars({ id: 'mini-bars', name: 'Mini bars', barPx: 3, rowPx: 2 }));
mini.register(createScope({ id: 'mini-scope', name: 'Mini scope' }));
$('#minivis-box').addEventListener('click', () => mini.cycle());

const visSelect = $('#vis-select');
function renderVisSelect() {
  visSelect.innerHTML = host.list().map(p => `<option value="${p.id}">${p.name}</option>`).join('');
  visSelect.value = host.activeId;
}
host.addEventListener('change', renderVisSelect);
host.addEventListener('active', () => { renderVisSelect(); if (host.activeId) store.set('vis', host.activeId); });
visSelect.addEventListener('change', () => host.activate(visSelect.value));
$('#vis-prev').onclick = () => host.cycle(-1);
$('#vis-next').onclick = () => host.cycle(1);
const goFull = () => { if (document.fullscreenElement) document.exitFullscreen(); else $('#vis').requestFullscreen?.(); };
$('#vis-full').onclick = goFull;
$('#vis').addEventListener('click', () => host.cycle(1));
$('#vis').addEventListener('dblclick', goFull);
renderVisSelect();

// Public API for <script>-style plugins.
// Extension hook: frame providers add extra analysis (beat detection, BPM, loudness, ...) to every
// `frame` before visualizers render, so plugins can use it without changing the host.
const frameProviders = [];
window.MyMP3Player = {
  version: '0.2.0',
  registerVisualizer: def => host.register(def, { custom: true }),
  /** The audio engine (el, ctx, analyser, ...) for advanced plugins / frame providers. */
  audio: engine,
  /** The waveform view, for advanced plugins and testing. */
  waveform: wave,
  /** fn(frame) may add fields to `frame` (e.g. frame.beat). Returns an unregister function. */
  addFrameProvider(fn) { frameProviders.push(fn); return () => frameProviders.splice(frameProviders.indexOf(fn), 1); },
};

// -------------------- options
const options = initOptions({
  root: $('#opts-body'), host, wm, skinId,
  setSkinId: id => { skinId = id; store.set('skin', id); },
});
options.restorePlugins().then(() => {
  if (savedVis && host.plugins.has(savedVis)) host.activate(savedVis);
});

// -------------------- transport
let loadedIndex = -1;

function setNoTrack() {
  loadedIndex = -1;
  marquee.set('MyMP3Player');
  $('#i-kbps').textContent = '---';
  $('#i-khz').textContent = '--';
  $('#i-ch').textContent = '----';
  kbpsLabel.set('---'); khzLabel.set('--');
  $('#ind-mono').classList.remove('on'); $('#ind-stereo').classList.remove('on');
  $('#seek').classList.add('empty');
  seek.value = 0;
  wave.clear('No track loaded');
  engine.el.removeAttribute('src');
  segTime.set(0, false);
}

function updateInfo() {
  const it = playlist.current;
  if (!it) return;
  marquee.set(`${playlist.index + 1}. ${playlist.label(it)}${isFinite(it.duration) ? ` (${fmtTime(it.duration)})` : ''}`);
  const dur = engine.el.duration;
  $('#i-kbps').textContent = isFinite(dur) && dur > 0 ? String(Math.round((it.file.size * 8) / dur / 1000)) : '---';
  $('#i-khz').textContent = it.sampleRate ? String(Math.round(it.sampleRate / 1000)) : '--';
  $('#i-ch').textContent = it.channels === 1 ? 'MONO' : it.channels === 2 ? 'STEREO' : '----';
  kbpsLabel.set($('#i-kbps').textContent.slice(0, 3)); // the skin field is 3 characters wide
  khzLabel.set($('#i-khz').textContent);
  $('#ind-mono').classList.toggle('on', it.channels === 1);
  $('#ind-stereo').classList.toggle('on', it.channels === 2);
}

async function loadIndex(i) {
  const it = playlist.items[i];
  if (!it) return false;
  playlist.setCurrent(i);
  loadedIndex = i;
  engine.load(it.url);
  $('#seek').classList.remove('empty');
  updateInfo();
  wave.load(it.file, engine.ensure());
  return true;
}

async function playIndex(i) {
  if (!(await loadIndex(i))) return;
  try { await engine.play(); } catch (e) { if (e.name !== 'AbortError') toast('Playback failed: ' + e.message); }
}

function stopPlayback() { engine.stop(); }

function play() {
  if (!playlist.items.length) { openFiles(); return; }
  if (loadedIndex < 0 || !engine.el.src) { playIndex(Math.max(0, playlist.index)); return; }
  if (engine.el.ended) engine.seek(0);
  engine.play().catch(() => {});
}
function pauseToggle() {
  if (!engine.el.src) return;
  if (engine.el.paused) play(); else engine.pause();
}
function next(ended = false) {
  const i = playlist.nextIndex(ended);
  if (i >= 0) playIndex(i);
  else if (ended) { engine.pause(); engine.seek(0); }
}
function prev() {
  if (engine.el.currentTime > 3) { engine.seek(0); return; }
  const i = playlist.prevIndex();
  if (i >= 0) playIndex(i);
}

$('#b-play').onclick = play;
$('#b-pause').onclick = pauseToggle;
$('#b-stop').onclick = stopPlayback;
$('#b-next').onclick = () => next(false);
$('#b-prev').onclick = prev;
engine.el.addEventListener('ended', () => next(true));
engine.el.addEventListener('loadedmetadata', updateInfo);
engine.el.addEventListener('error', () => { if (engine.el.src) toast('Could not play this file'); });

const shufBtn = $('#btn-shuf'), repBtn = $('#btn-rep');
function syncModes() {
  shufBtn.classList.toggle('on', playlist.shuffle);
  repBtn.classList.toggle('on', playlist.repeat !== 'off');
  repBtn.textContent = playlist.repeat === 'one' ? 'REPEAT 1' : 'REPEAT';
  store.set('modes', { shuffle: playlist.shuffle, repeat: playlist.repeat });
}
const modes = store.get('modes', {});
playlist.shuffle = !!modes.shuffle;
playlist.repeat = modes.repeat || 'off';
const toggleShuffle = () => { playlist.shuffle = !playlist.shuffle; syncModes(); };
const cycleRepeat = () => { playlist.repeat = { off: 'all', all: 'one', one: 'off' }[playlist.repeat]; syncModes(); };
shufBtn.onclick = toggleShuffle;
repBtn.onclick = cycleRepeat;
syncModes();

// -------------------- keyboard
function onKey(e) {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const tag = (e.target.tagName || '').toLowerCase();
  if (tag === 'input' || tag === 'select' || tag === 'textarea') return;
  const k = e.key.toLowerCase();
  const act = {
    x: play, c: pauseToggle, ' ': pauseToggle, v: stopPlayback, z: prev, b: () => next(false),
    s: toggleShuffle, r: cycleRepeat, l: openFiles,
    e: () => wm.toggle('eq'), p: () => wm.toggle('pl'), w: () => wm.toggle('wave'), g: () => wm.toggle('vis'),
    f: goFull,
    '+': () => wave.zoomIn(), '=': () => wave.zoomIn(), '-': () => wave.zoomOut(), _: () => wave.zoomOut(),
    arrowleft: () => engine.seek(engine.el.currentTime - 5),
    arrowright: () => engine.seek(engine.el.currentTime + 5),
    arrowup: () => nudgeVolume(0.05),
    arrowdown: () => nudgeVolume(-0.05),
  }[k];
  if (!act) return;
  e.preventDefault();
  act();
}
for (const w of wm.allWindows()) w.addEventListener('keydown', onKey);
function nudgeVolume(d) {
  const v = clamp(engine.volume + d, 0, 1);
  engine.setVolume(v);
  store.set('volume', v);
  volume.value = v;
}

// -------------------- main loop
const frame = {
  ctx: null, width: 0, height: 0, dpr: 1, time: 0, dt: 0,
  freq: engine.freq, wave: engine.wave,
  level: 0, bass: 0, mid: 0, treble: 0,
  sampleRate: 44100, playing: false, colors: null,
};
const avg = (a, i0, i1) => { let s = 0; for (let i = i0; i < i1; i++) s += a[i]; return s / ((i1 - i0) * 255); };
let last = performance.now();
let lastLevel = [0, 0, 0, 0];

function tick(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const el = engine.el;
  const cur = el.currentTime || 0, dur = el.duration;
  const playing = engine.playing;

  // state indicator + time
  $('#state').className = 'state ' + (playing ? 'play' : el.src && el.currentTime > 0 ? 'pause' : 'stop');
  if (!seeking) {
    segTime.set(remainingMode && isFinite(dur) ? dur - cur : cur, remainingMode);
    if (isFinite(dur) && dur > 0 && !seek.dragging) seek.value = cur / dur;
  }

  // audio analysis
  engine.readData();
  const f = engine.freq;
  const bass = avg(f, 1, 9), mid = avg(f, 9, 80), treble = avg(f, 80, 400);
  const sm = (prev, v) => Math.max(v, prev - dt * 2);
  frame.bass = lastLevel[0] = sm(lastLevel[0], bass);
  frame.mid = lastLevel[1] = sm(lastLevel[1], mid);
  frame.treble = lastLevel[2] = sm(lastLevel[2], treble);
  frame.level = lastLevel[3] = sm(lastLevel[3], avg(f, 1, 512));
  frame.time = now / 1000;
  frame.dt = dt;
  frame.playing = playing;
  frame.sampleRate = engine.sampleRate;

  for (const p of frameProviders) { try { p(frame); } catch (e) { console.warn('frame provider failed', e); } }
  if (wm.isVisible('main')) mini.render(frame);
  if (wm.isVisible('vis')) host.render(frame);
  if (wm.isVisible('wave')) wave.draw(cur);

  requestAnimationFrame(tick);
}

// -------------------- Electron integration
let restoring = false;
function savePlaylist() {
  if (!native || restoring) return;
  const items = playlist.items.filter(it => it.path);
  store.set('playlist', { paths: items.map(it => it.path), current: playlist.current ? items.indexOf(playlist.current) : -1 });
}
async function openPaths(paths) {
  const skins = paths.filter(p => /\.wsz$/i.test(p)), audio = paths.filter(p => !/\.wsz$/i.test(p));
  if (audio.length) {
    const added = await playlist.addPaths(audio);
    if (added.length) playIndex(playlist.items.indexOf(added[0]));
  }
  for (const p of skins) {
    try { loadWszBytes(new Uint8Array(await (await fetch(pathToUrl(p))).arrayBuffer()), p.split(/[\\/]/).pop()); }
    catch (err) { toast('Could not load skin: ' + err.message); }
  }
}
if (native) {
  document.body.classList.add('native');
  let t = 0;
  playlist.addEventListener('change', () => { clearTimeout(t); t = setTimeout(savePlaylist, 500); });
  playlist.addEventListener('current', () => { clearTimeout(t); t = setTimeout(savePlaylist, 500); });
  native.onOpenFiles(openPaths);
  native.onMediaKey(k => ({ playpause: pauseToggleOrPlay, next: () => next(false), prev, stop: stopPlayback }[k] || (() => {}))());
  (async () => {
    const saved = store.get('playlist', null);
    if (saved && saved.paths && saved.paths.length) {
      restoring = true;
      const added = await playlist.addPaths(saved.paths);
      restoring = false;
      if (added.length && saved.current >= 0) {
        const it = saved.paths[saved.current] && added.find(a => a.path === saved.paths[saved.current]);
        if (it) loadIndex(playlist.items.indexOf(it));
      }
      const missing = saved.paths.length - added.length;
      if (missing > 0) toast(`${missing} file${missing === 1 ? '' : 's'} from your last session could not be found`);
      savePlaylist();
    }
  })();
}
// Toasts would be clipped inside the narrow main window, so show them in its title display.
let toastTimer = 0;
if (native) {
  toastHooks.fn = (msg, ms) => {
    marquee.set(msg);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (playlist.current ? updateInfo() : marquee.set('MyMP3Player')), ms);
  };
}
function pauseToggleOrPlay() { if (engine.playing) engine.pause(); else play(); }

setNoTrack();
requestAnimationFrame(tick);
