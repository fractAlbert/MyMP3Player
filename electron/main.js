// Electron shell.
//  - serves the web app over app://app/ and local audio over app://app/__file/<path> (same origin, Range-capable)
//  - every player window (main, equalizer, playlist, visualizer, waveform, options) is its own frameless OS window,
//    like the original Winamp. The extra windows are opened by the main renderer with window.open() so that all of
//    them share one JS context (one audio engine, one playlist).
//  - window layout persistence, edge snapping between windows, files opened from Explorer, media keys.
const { app, BrowserWindow, protocol, net, ipcMain, globalShortcut, Menu, dialog, screen, Tray, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const { Readable } = require('stream');

const ROOT = path.join(__dirname, '..');
const ICON = path.join(ROOT, 'build', 'icon.png');
const AUDIO_RE = /\.(mp3|ogg|oga|opus|wav|flac|m4a|aac|weba|webm)$/i;
const MEDIA_RE = /\.(mp3|ogg|oga|opus|wav|flac|m4a|aac|weba|webm|wsz)$/i;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const AUDIO_MIME = { '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.oga': 'audio/ogg', '.opus': 'audio/ogg', '.wav': 'audio/wav',
  '.flac': 'audio/flac', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.weba': 'audio/webm', '.webm': 'audio/webm' };

// Chromium's own media-session handling grabs the hardware media keys before globalShortcut sees them.
app.commandLine.appendSwitch('disable-features', 'HardwareMediaKeyHandling,MediaSessionService');

protocol.registerSchemesAsPrivileged([{
  scheme: 'app',
  privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true },
}]);

// --------------------
// Window layout
// --------------------

// Base (unscaled) outer sizes in CSS px. Real size = base * scale (applied as Chromium zoom).
const BASE = {
  main: { w: 275, h: 134, resizable: false },
  eq: { w: 275, h: 116, resizable: false },
  pl: { w: 275, h: 190, resizable: true },
  vis: { w: 380, h: 190, resizable: true },
  wave: { w: 800, h: 250, resizable: true },
  opts: { w: 330, h: 400, resizable: true },
};
const TITLE_H = 14;
const SNAP = 14;

let layout = { scale: null, wins: {} };
let layoutFile = null;
let saveTimer = 0;

const wins = new Map(); // id -> BrowserWindow
let mainWin = null;
let tray = null;
let quitting = false;
let pending = []; // files given before the renderer is ready

function loadLayout() {
  try { layout = JSON.parse(fs.readFileSync(layoutFile, 'utf8')); } catch { /* first run */ }
  layout.wins = layout.wins || {};
  if (!layout.scale) {
    const w = screen.getPrimaryDisplay().workAreaSize.width;
    layout.scale = w >= 2200 ? 2 : w >= 1500 ? 1.5 : 1;
  }
}
function saveLayoutSoon() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { try { fs.writeFileSync(layoutFile, JSON.stringify(layout)); } catch { /* ignore */ } }, 300);
}

function defaults(id) {
  const s = layout.scale, wa = screen.getPrimaryDisplay().workArea;
  const x1 = wa.x + 16, y1 = wa.y + 16, x2 = x1 + Math.round(275 * s);
  const hh = k => Math.round(BASE[k].h * s);
  const size = k => ({ w: Math.round(BASE[k].w * s), h: hh(k) });
  const pos = {
    main: [x1, y1],
    eq: [x1, y1 + hh('main')],
    pl: [x1, y1 + hh('main') + hh('eq')],
    vis: [x2, y1],
    wave: [x2, y1 + hh('vis')],
    opts: [x2 + 40, y1 + 60],
  }[id];
  return { x: pos[0], y: pos[1], ...size(id), open: id !== 'opts', shade: false };
}

function st(id) {
  if (!layout.wins[id]) layout.wins[id] = defaults(id);
  return layout.wins[id];
}

function onScreen(b) {
  return screen.getAllDisplays().some(d => {
    const a = d.workArea;
    return b.x + 60 < a.x + a.width && b.x + b.w - 60 > a.x && b.y < a.y + a.height - 20 && b.y > a.y - 5;
  });
}

function boundsFor(id) {
  let s = st(id);
  if (!onScreen(s)) { layout.wins[id] = defaults(id); s = layout.wins[id]; }
  return { x: Math.round(s.x), y: Math.round(s.y), width: Math.round(s.w), height: Math.round(s.shade ? TITLE_H * layout.scale : s.h) };
}

function broadcast(id) {
  const s = st(id);
  if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('win-state', { id, open: s.open, shade: s.shade });
}

function applyWindow(id) {
  const w = wins.get(id);
  if (!w || w.isDestroyed()) return;
  const s = st(id), sc = layout.scale;
  w.webContents.setZoomFactor(sc);
  w.setMinimumSize(1, 1);
  const b = boundsFor(id);
  w.setBounds(b);
  if (BASE[id].resizable && !s.shade) w.setMinimumSize(Math.round(220 * sc), Math.round(90 * sc));
  if (id === 'main' || s.open) { if (!w.isVisible()) w.show(); } else w.hide();
}

function remember(id) {
  const w = wins.get(id);
  if (!w || w.isDestroyed() || w.isMinimized()) return;
  const b = w.getBounds(), s = st(id);
  s.x = b.x; s.y = b.y;
  if (!s.shade) { s.w = b.width; s.h = b.height; }
  saveLayoutSoon();
}

function setOpen(id, open) {
  const s = st(id);
  s.open = open;
  const w = wins.get(id);
  if (w && !w.isDestroyed()) { if (open) { w.show(); w.focus(); } else w.hide(); }
  saveLayoutSoon();
  broadcast(id);
}

function toggleShade(id) {
  const s = st(id), w = wins.get(id);
  s.shade = !s.shade;
  if (w && !w.isDestroyed()) {
    const b = w.getBounds();
    if (s.shade) { s.h = b.height; w.setMinimumSize(1, 1); w.setBounds({ ...b, height: Math.round(TITLE_H * layout.scale) }); }
    else { w.setBounds({ ...b, height: Math.round(s.h) }); if (BASE[id].resizable) w.setMinimumSize(Math.round(220 * layout.scale), Math.round(90 * layout.scale)); }
  }
  saveLayoutSoon();
  broadcast(id);
}

function resetLayout() {
  const open = {};
  for (const id of Object.keys(BASE)) open[id] = st(id).open;
  layout.wins = {};
  for (const id of Object.keys(BASE)) { layout.wins[id] = defaults(id); layout.wins[id].open = open[id]; }
  for (const id of wins.keys()) { applyWindow(id); broadcast(id); }
  saveLayoutSoon();
}

// Snap a window being dragged to screen edges and to the other visible windows.
function snapBounds(id, nb, exclude = new Set()) {
  const others = [...wins].filter(([k, w]) => k !== id && !exclude.has(k) && !w.isDestroyed() && w.isVisible()).map(([, w]) => w.getBounds());
  const wa = screen.getDisplayMatching(nb).workArea;
  const { x, y, width: w, height: h } = nb;
  let nx = x, ny = y, dx = SNAP + 1, dy = SNAP + 1;
  const tx = (v, t) => { const d = Math.abs(v - t); if (d < dx) { dx = d; nx = x + (t - v); } };
  const ty = (v, t) => { const d = Math.abs(v - t); if (d < dy) { dy = d; ny = y + (t - v); } };
  tx(x, wa.x); tx(x + w, wa.x + wa.width); ty(y, wa.y); ty(y + h, wa.y + wa.height);
  for (const o of others) {
    const yOver = y < o.y + o.height + SNAP && y + h > o.y - SNAP;
    const xOver = x < o.x + o.width + SNAP && x + w > o.x - SNAP;
    if (yOver) { tx(x, o.x + o.width); tx(x + w, o.x); tx(x, o.x); tx(x + w, o.x + o.width); }
    if (xOver) { ty(y, o.y + o.height); ty(y + h, o.y); ty(y, o.y); ty(y + h, o.y + o.height); }
  }
  return { x: dx <= SNAP ? nx : x, y: dy <= SNAP ? ny : y, width: w, height: h };
}

// Windows whose edges touch (directly or through other windows) the given one: they travel with the main window.
function dockedGroup(rootId) {
  const vis = [...wins].filter(([, w]) => !w.isDestroyed() && w.isVisible()).map(([k, w]) => [k, w.getBounds()]);
  const touch = (a, b) => {
    const t = 3;
    const xo = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
    const yo = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
    return (xo > 0 && (Math.abs(a.y + a.height - b.y) <= t || Math.abs(b.y + b.height - a.y) <= t)) ||
           (yo > 0 && (Math.abs(a.x + a.width - b.x) <= t || Math.abs(b.x + b.width - a.x) <= t));
  };
  const group = new Map([[rootId, vis.find(([k]) => k === rootId)[1]]]);
  for (let grew = true; grew;) {
    grew = false;
    for (const [k, b] of vis) {
      if (group.has(k)) continue;
      if ([...group.values()].some(g => touch(g, b))) { group.set(k, b); grew = true; }
    }
  }
  return group;
}

let drag = null; // main-window drag in progress: { origin, group }

function wire(id, w) {
  wins.set(id, w);
  w.setMenuBarVisibility(false);
  // The OS runs the drag; docked windows follow on every move event, and edge snapping happens on drop.
  // (Cancelling will-move to snap live stalls the OS move loop, so it is not used.)
  w.on('will-move', () => { if (id === 'main' && !drag) drag = { origin: w.getBounds(), group: dockedGroup('main') }; });
  w.on('move', () => {
    if (id !== 'main' || !drag) return;
    const b = w.getBounds(), dx = b.x - drag.origin.x, dy = b.y - drag.origin.y;
    for (const [k, gb] of drag.group) {
      const gw = wins.get(k);
      if (k !== 'main' && gw && !gw.isDestroyed()) gw.setBounds({ x: gb.x + dx, y: gb.y + dy, width: gb.width, height: gb.height });
    }
  });
  w.on('moved', () => {
    if (w.isDestroyed()) return;
    const cur = w.getBounds();
    if (id === 'main' && drag) {
      const g = drag.group, o = drag.origin; drag = null;
      const sb = snapBounds('main', cur, new Set(g.keys()));
      const dx = sb.x - o.x, dy = sb.y - o.y;
      for (const [k, gb] of g) {
        const gw = wins.get(k);
        if (gw && !gw.isDestroyed()) gw.setBounds({ x: gb.x + dx, y: gb.y + dy, width: gb.width, height: gb.height });
        remember(k);
      }
      return;
    }
    const sb = snapBounds(id, cur);
    if (sb.x !== cur.x || sb.y !== cur.y) w.setBounds(sb);
    remember(id);
  });
  w.on('resized', () => remember(id));
  if (id !== 'main') {
    w.on('close', e => { if (!quitting) { e.preventDefault(); setOpen(id, false); } });
    w.on('closed', () => wins.delete(id));
  }
}

// --------------------
// Files
// --------------------

/** Serve a local file with proper HTTP Range support (media elements need it for duration + seeking). */
function serveFile(p, req) {
  const size = fs.statSync(p).size;
  const type = AUDIO_MIME[path.extname(p).toLowerCase()] || 'application/octet-stream';
  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.get('range') || '');
  let start = 0, end = size - 1, status = 200;
  if (m && (m[1] || m[2])) {
    if (m[1]) { start = +m[1]; if (m[2]) end = Math.min(+m[2], size - 1); }
    else { start = Math.max(0, size - +m[2]); }
    if (start > end || start >= size) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
    status = 206;
  }
  const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': String(end - start + 1) };
  if (status === 206) headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
  const body = size === 0 ? null : Readable.toWeb(fs.createReadStream(p, { start, end }));
  return new Response(body, { status, headers });
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
async function scanFolder(dir, out = []) {
  let entries = [];
  try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { return out; }
  entries.sort((a, b) => collator.compare(a.name, b.name));
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) await scanFolder(p, out);
    else if (AUDIO_RE.test(e.name)) out.push(p);
  }
  return out;
}

const filesFromArgv = argv => argv.slice(app.isPackaged ? 1 : 2)
  .filter(a => MEDIA_RE.test(a) && fs.existsSync(a)).map(a => path.resolve(a));

function deliver(files) {
  if (!files.length) return;
  if (mainWin && !mainWin.isDestroyed() && mainWin.__ready) {
    mainWin.webContents.send('open-files', files);
    for (const w of wins.values()) if (w.isMinimized()) w.restore();
    mainWin.focus();
  } else pending.push(...files);
}

// --------------------
// App
// --------------------

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => deliver(filesFromArgv(argv)));
  pending = filesFromArgv(process.argv);

  app.whenReady().then(() => {
    layoutFile = path.join(app.getPath('userData'), 'layout.json');
    loadLayout();

    protocol.handle('app', async req => {
      const u = new URL(req.url);
      let p;
      const isLocal = u.pathname.startsWith('/__file/');
      if (isLocal) {
        p = decodeURIComponent(u.pathname).replace(/^\/__file\//, '');
        if (!MEDIA_RE.test(p)) return new Response('Forbidden', { status: 403 });
      } else {
        p = path.normalize(path.join(ROOT, decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname)));
        if (!p.startsWith(ROOT) || /[\\/](node_modules|electron|dist)[\\/]/.test(p.slice(ROOT.length))) {
          return new Response('Forbidden', { status: 403 });
        }
      }
      try {
        if (isLocal) return serveFile(p, req);
        const res = await net.fetch(pathToFileURL(p).toString(), { bypassCustomProtocolHandlers: true });
        const type = MIME[path.extname(p).toLowerCase()];
        if (!type) return res;
        const h = new Headers(res.headers); h.set('content-type', type);
        return new Response(res.body, { status: res.status, headers: h });
      } catch { return new Response('Not found', { status: 404 }); }
    });

    // ---- IPC: files & dialogs
    ipcMain.handle('stat', (_e, paths) => paths.map(p => {
      try { const s = fs.statSync(p); return s.isFile() ? { path: p, size: s.size } : null; } catch { return null; }
    }));
    ipcMain.handle('dialog:open-files', async () => {
      const r = await dialog.showOpenDialog({ title: 'Add files', properties: ['openFile', 'multiSelections'],
        filters: [{ name: 'Audio', extensions: ['mp3', 'ogg', 'oga', 'opus', 'wav', 'flac', 'm4a', 'aac', 'weba'] }, { name: 'All files', extensions: ['*'] }] });
      return r.canceled ? [] : r.filePaths;
    });
    ipcMain.handle('dialog:open-folder', async () => {
      const r = await dialog.showOpenDialog({ title: 'Add folder', properties: ['openDirectory'] });
      return r.canceled ? [] : scanFolder(r.filePaths[0]);
    });
    ipcMain.handle('dialog:read-file', async (_e, kind) => {
      const filters = kind === 'skin' ? [{ name: 'Skins', extensions: ['wsz', 'zip', 'json'] }] : [{ name: 'Visualizer plugin', extensions: ['js', 'mjs'] }];
      const r = await dialog.showOpenDialog({ title: kind === 'skin' ? 'Load skin' : 'Load visualizer plugin', properties: ['openFile'], filters });
      if (r.canceled) return null;
      const p = r.filePaths[0];
      if (fs.statSync(p).size > 20_000_000) throw new Error('File too large');
      return { name: path.basename(p), bytes: new Uint8Array(fs.readFileSync(p)) };
    });

    // ---- IPC: windows
    ipcMain.handle('win:get-state', () => {
      const out = {};
      for (const id of Object.keys(BASE)) out[id] = { open: st(id).open, shade: st(id).shade };
      return { scale: layout.scale, wins: out };
    });
    ipcMain.handle('win:ready', (_e, id) => {
      applyWindow(id);
      if (id === 'main') {
        mainWin.__ready = true;
        const f = pending; pending = [];
        if (f.length) mainWin.webContents.send('open-files', f);
      }
    });
    ipcMain.on('win:set-open', (_e, id, open) => { if (BASE[id] && id !== 'main') setOpen(id, !!open); });
    ipcMain.on('win:toggle-shade', (_e, id) => { if (BASE[id]) toggleShade(id); });
    ipcMain.on('win:set-scale', (_e, s) => {
      layout.scale = Math.min(3, Math.max(0.75, +s || 1));
      resetLayout();
    });
    ipcMain.on('win:reset-layout', () => resetLayout());
    ipcMain.on('win:minimize-all', () => { for (const w of wins.values()) if (!w.isDestroyed()) w.minimize(); });
    ipcMain.on('win:quit', () => app.quit());
    // resize grip: the renderer reports pointer movement, the cursor position is read here (same units as bounds)
    let rs = null;
    ipcMain.on('win:resize-start', (_e, id) => {
      const w = wins.get(id);
      if (w && BASE[id] && BASE[id].resizable && !st(id).shade) rs = { id, w, b: w.getBounds(), p: screen.getCursorScreenPoint() };
    });
    ipcMain.on('win:resize-move', () => {
      if (!rs || rs.w.isDestroyed()) return;
      const p = screen.getCursorScreenPoint(), sc = layout.scale;
      rs.w.setBounds({ x: rs.b.x, y: rs.b.y,
        width: Math.max(Math.round(220 * sc), rs.b.width + p.x - rs.p.x), height: Math.max(Math.round(90 * sc), rs.b.height + p.y - rs.p.y) });
    });
    ipcMain.on('win:resize-end', () => { if (rs) { remember(rs.id); rs = null; } });

    // ---- main window
    Menu.setApplicationMenu(null);
    const common = {
      icon: ICON, frame: false, maximizable: false, fullscreenable: true, backgroundColor: '#0d0e14',
      webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: false,
        nodeIntegration: false, backgroundThrottling: false },
    };
    const mb = boundsFor('main');
    mainWin = new BrowserWindow({ ...common, ...mb, title: 'MyMP3Player', resizable: false, show: false });
    wire('main', mainWin);
    mainWin.on('closed', () => { mainWin = null; app.quit(); });
    mainWin.on('restore', () => { for (const w of wins.values()) if (!w.isDestroyed() && w.isMinimized()) w.restore(); });

    // Secondary windows are created by the renderer via window.open('about:blank', 'mmp3-<id>').
    mainWin.webContents.setWindowOpenHandler(({ frameName }) => {
      const id = String(frameName).replace(/^mmp3-/, '');
      if (!frameName.startsWith('mmp3-') || !BASE[id] || id === 'main') return { action: 'deny' };
      return {
        action: 'allow',
        overrideBrowserWindowOptions: { ...common, ...boundsFor(id), title: 'MyMP3Player - ' + id, show: false,
          skipTaskbar: true, resizable: BASE[id].resizable },
      };
    });
    mainWin.webContents.on('did-create-window', (child, { frameName }) => wire(String(frameName).replace(/^mmp3-/, ''), child));

    mainWin.loadURL('app://app/');

    // ---- tray icon: the extra windows are hidden from the taskbar, so the tray is the way back to them
    try {
      tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 16, height: 16 }));
      tray.setToolTip('MyMP3Player');
      const showAll = () => { for (const w of wins.values()) if (!w.isDestroyed() && (w === mainWin || w.isVisible() || w.isMinimized())) { if (w.isMinimized()) w.restore(); } mainWin.show(); mainWin.focus(); };
      const send = n => mainWin && mainWin.webContents.send('media-key', n);
      tray.setContextMenu(Menu.buildFromTemplate([
        { label: 'Show player', click: showAll },
        { type: 'separator' },
        { label: 'Play / Pause', click: () => send('playpause') }, { label: 'Next', click: () => send('next') },
        { label: 'Previous', click: () => send('prev') }, { label: 'Stop', click: () => send('stop') },
        { type: 'separator' },
        { label: 'Quit', click: () => app.quit() },
      ]));
      tray.on('click', showAll);
    } catch { /* no tray available */ }

    // ---- auto-update (installed builds only): checks GitHub releases, installs on next quit
    if (app.isPackaged) {
      try {
        const { autoUpdater } = require('electron-updater');
        autoUpdater.autoDownload = true;
        autoUpdater.autoInstallOnAppQuit = true;
        autoUpdater.on('error', () => { /* offline or no release yet */ });
        autoUpdater.checkForUpdates().catch(() => {});
      } catch { /* updater not bundled */ }
    }

    for (const [key, name] of [['MediaPlayPause', 'playpause'], ['MediaNextTrack', 'next'], ['MediaPreviousTrack', 'prev'], ['MediaStop', 'stop']]) {
      try {
        const ok = globalShortcut.register(key, () => { if (process.env.MMP3_DEBUG) console.log('[media key]', name); if (mainWin) mainWin.webContents.send('media-key', name); });
        if (!ok) console.warn('[media keys] could not register', key, '(another app may own it)');
      } catch (e) { console.warn('[media keys] error registering', key, e.message); }
    }
  });
  app.on('before-quit', () => { quitting = true; try { fs.writeFileSync(layoutFile, JSON.stringify(layout)); } catch { /* ignore */ } });
  app.on('will-quit', () => globalShortcut.unregisterAll());
  app.on('window-all-closed', () => app.quit());
}
