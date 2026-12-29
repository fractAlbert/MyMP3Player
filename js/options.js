// Options window: skins, visualizer plugins, UI size, layout, shortcuts.

import { store, toast, download } from './util.js';
import { native } from './native.js';
import { allSkins, applySkin, parseSkin, addCustomSkin, removeCustomSkin, getCustomSkins, snapshotSkin, resolveSkin, addWszSkin, BUILTIN_SKINS } from './skins.js';

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** Pick a file (skin .json/.wsz, plugin .js): native dialog in Electron, <input type=file> in a browser. Resolves {name, bytes} or null. */
function pickText(kind, input) {
  if (native) return native.dialog.readFile(kind);
  return new Promise(resolve => {
    input.onchange = async () => {
      const f = input.files[0];
      input.value = '';
      resolve(f ? { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) } : null);
    };
    input.click();
  });
}

export function initOptions({ root, host, wm, skinId, setSkinId }) {
  const skinInput = document.getElementById('skin-input');
  const pluginInput = document.getElementById('plugin-input');

  root.innerHTML = `
    <h3>SKINS</h3>
    <div class="list" id="o-skins"></div>
    <div class="row">
      <button class="btn" id="o-skin-load">LOAD SKIN (.wsz / .json)…</button>
      <button class="btn" id="o-skin-export">EXPORT CURRENT</button>
    </div>
    <p>Classic Winamp 2 <kbd>.wsz</kbd> skins, or a small JSON colour skin. See <kbd>docs/SKINS.md</kbd>.</p>

    <h3>VISUALIZERS</h3>
    <div class="list" id="o-vis"></div>
    <div class="row">
      <button class="btn" id="o-plug-load">LOAD PLUGIN (.js)…</button>
    </div>
    <div class="row">
      <input type="text" id="o-plug-url" placeholder="https://…/my-visualizer.js">
      <button class="btn" id="o-plug-add">ADD URL</button>
    </div>
    <p class="warn">Plugins are JavaScript and run with full access to this page. Only load code you trust. See <kbd>docs/PLUGINS.md</kbd>.</p>

    <h3>WINDOW</h3>
    <div class="row" id="o-scale"></div>
    <div class="row"><button class="btn" id="o-reset">RESET WINDOW LAYOUT</button></div>

    <h3>KEYS</h3>
    <p><kbd>X</kbd> play · <kbd>C</kbd>/<kbd>Space</kbd> pause · <kbd>V</kbd> stop · <kbd>Z</kbd> prev · <kbd>B</kbd> next<br>
    <kbd>←</kbd><kbd>→</kbd> seek 5s · <kbd>↑</kbd><kbd>↓</kbd> volume · <kbd>S</kbd> shuffle · <kbd>R</kbd> repeat<br>
    <kbd>E</kbd> equalizer · <kbd>P</kbd> playlist · <kbd>W</kbd> waveform · <kbd>G</kbd> visualizer · <kbd>F</kbd> fullscreen vis<br>
    <kbd>+</kbd>/<kbd>-</kbd> waveform zoom · <kbd>L</kbd> open files</p>`;

  const $o = id => root.querySelector(id);

  // ---- skins ----
  let currentSkin = skinId;
  function renderSkins() {
    const custom = new Set(getCustomSkins().map(s => s.id));
    $o('#o-skins').innerHTML = allSkins().map(s =>
      `<button class="item${s.id === currentSkin ? ' on' : ''}" data-id="${esc(s.id)}">
         <span class="nm">${esc(s.name)} <small>${custom.has(s.id) ? 'custom' : 'built-in'}</small></span>
         ${custom.has(s.id) ? '<span class="x" data-rm title="Remove">✕</span>' : ''}</button>`).join('');
  }
  $o('#o-skins').addEventListener('click', e => {
    const item = e.target.closest('.item');
    if (!item) return;
    const id = item.dataset.id;
    if (e.target.closest('[data-rm]')) {
      removeCustomSkin(id);
      if (id === currentSkin) selectSkin('classic');
      renderSkins();
      return;
    }
    selectSkin(id);
  });
  async function selectSkin(id) {
    let skin;
    try { skin = await resolveSkin(id); } catch (err) { toast('Could not load skin: ' + err.message); skin = BUILTIN_SKINS[0]; }
    currentSkin = skin.id;
    applySkin(skin);
    setSkinId(skin.id);
    renderSkins();
  }
  $o('#o-skin-load').onclick = async () => {
    try {
      const f = await pickText('skin', skinInput);
      if (!f) return;
      let skin;
      if (/\.(wsz|zip)$/i.test(f.name)) skin = await addWszSkin(f.bytes, f.name);
      else { skin = parseSkin(JSON.parse(new TextDecoder().decode(f.bytes))); addCustomSkin(skin); }
      await selectSkin(skin.id);
      toast(`Skin "${skin.name}" loaded`);
    } catch (err) { toast('Could not load skin: ' + err.message); }
  };
  $o('#o-skin-export').onclick = () => {
    const s = allSkins().find(x => x.id === currentSkin) || BUILTIN_SKINS[0];
    if (s.type === 'wsz') { toast('Classic .wsz skins are already a file; export applies to JSON skins.'); return; }
    const snap = snapshotSkin('my-' + s.id, 'My ' + s.name);
    download(`${snap.id}.skin.json`, JSON.stringify(snap, null, 2));
  };

  // ---- visualizers ----
  function renderVis() {
    $o('#o-vis').innerHTML = host.list().map(p =>
      `<button class="item${p.id === host.activeId ? ' on' : ''}" data-id="${esc(p.id)}">
         <span class="nm">${esc(p.name)} <small>${p.custom ? 'plugin' : 'built-in'}</small></span>
         ${p.custom ? '<span class="x" data-rm title="Remove plugin">✕</span>' : ''}</button>`).join('');
  }
  host.addEventListener('change', renderVis);
  host.addEventListener('active', renderVis);
  $o('#o-vis').addEventListener('click', e => {
    const item = e.target.closest('.item');
    if (!item) return;
    const id = item.dataset.id;
    if (e.target.closest('[data-rm]')) { removePlugin(id); return; }
    host.activate(id);
    wm.setOpen('vis', true);
  });

  const saved = () => store.get('plugins', []);
  function removePlugin(id) {
    const p = host.plugins.get(id);
    host.unregister(id);
    if (p && p.source) store.set('plugins', saved().filter(s => s.key !== p.source));
  }

  async function loadText(code, name) {
    const key = 'file:' + name;
    const ids = await host.loadFromText(code, { source: key });
    store.set('plugins', [...saved().filter(s => s.key !== key), { key, type: 'text', name, code }]);
    host.activate(ids[0]);
    wm.setOpen('vis', true);
    toast(`Loaded visualizer plugin: ${host.plugins.get(ids[0]).name}`);
  }
  async function loadUrl(url) {
    const key = 'url:' + url;
    const ids = await host.loadFromUrl(url, { source: key });
    store.set('plugins', [...saved().filter(s => s.key !== key), { key, type: 'url', url }]);
    host.activate(ids[0]);
    wm.setOpen('vis', true);
    toast(`Loaded visualizer plugin: ${host.plugins.get(ids[0]).name}`);
  }

  $o('#o-plug-load').onclick = async () => {
    try {
      const f = await pickText('plugin', pluginInput);
      if (f) await loadText(new TextDecoder().decode(f.bytes), f.name);
    } catch (err) { toast('Plugin failed to load: ' + err.message); }
  };
  $o('#o-plug-add').onclick = async () => {
    const url = $o('#o-plug-url').value.trim();
    if (!url) return;
    try { await loadUrl(new URL(url, location.href).href); $o('#o-plug-url').value = ''; }
    catch (err) { toast('Plugin failed to load: ' + err.message); }
  };

  /** Re-register persisted plugins on startup. */
  async function restorePlugins() {
    for (const p of saved()) {
      try {
        if (p.type === 'text') await host.loadFromText(p.code, { source: p.key });
        else if (p.type === 'url') await host.loadFromUrl(p.url, { source: p.key });
      } catch (err) { console.warn('Could not restore plugin', p.key, err); }
    }
  }

  // ---- scale / layout ----
  function renderScale() {
    $o('#o-scale').innerHTML = '<span>UI size:</span>' + [1, 1.25, 1.5, 2].map(s =>
      `<button class="btn${wm.scale === s ? ' on' : ''}" data-s="${s}">${s}×</button>`).join('');
  }
  $o('#o-scale').addEventListener('click', e => {
    const b = e.target.closest('[data-s]');
    if (!b) return;
    wm.setScale(+b.dataset.s);
    renderScale();
  });
  $o('#o-reset').onclick = () => wm.resetLayout();

  renderSkins(); renderVis(); renderScale();
  return { selectSkin, restorePlugins };
}
