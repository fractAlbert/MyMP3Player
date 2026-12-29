# Visualizer plugins

A plugin is an ES module whose **default export** is a visualizer object (or an array of them).
Load one from **◆ Options ▸ Visualizers ▸ Load plugin (.js)…**, from a URL (must be served with CORS
headers), or from your own `<script>` tag by calling `window.MyMP3Player.registerVisualizer(def)`.
Loaded plugins are remembered between visits.

> Plugins are arbitrary JavaScript and run with full access to the page. Only load code you trust.

```js
export default {
  id: 'my-vis',            // unique; defaults to a slug of `name`
  name: 'My Visualizer',   // shown in menus
  noClear: false,          // true = host will NOT clear the canvas before each frame

  init(api) {},            // optional. Called when activated.
  resize(w, h, api) {},    // optional. Canvas size changed (device pixels).
  render(frame) {},        // REQUIRED. Called every animation frame while visible.
  destroy() {},            // optional. Called when deactivated/removed.
};
```

`this` inside the hooks is the plugin object, so you can keep state on it (see
`plugins/examples/starfield.js`).

## `api` (init / resize)

| field | meaning |
|---|---|
| `canvas`, `ctx` | the 2D canvas and its context |
| `width`, `height` | size in **device pixels** |
| `dpr` | device-pixel ratio (multiply CSS-pixel sizes by this) |
| `colors` | see below |

## `frame` (render)

| field | meaning |
|---|---|
| `ctx`, `width`, `height`, `dpr` | as above (already cleared + filled with `colors.bg` unless `noClear`) |
| `time` | seconds since page load (monotonic) |
| `dt` | seconds since the previous frame (≤ 0.1) |
| `freq` | `Uint8Array(1024)` magnitude spectrum, 0–255, bin width = `sampleRate/2048` Hz |
| `wave` | `Uint8Array(2048)` time-domain samples, 128 = silence |
| `sampleRate` | audio context sample rate |
| `level` `bass` `mid` `treble` | smoothed 0–1 energy (all / ≲190 Hz / ≲1.7 kHz / ≲8.6 kHz) |
| `playing` | whether audio is currently playing |
| `colors` | skin-derived colours (below) |

`freq`/`wave` arrays are reused between frames — copy them if you need to keep history.

## `colors`

`a`, `b`, `c` (low → mid → high ramp), `bg`, `accent`, `text` — CSS colour strings from the active skin —
and `ramp(t, alpha = 1)` which returns a CSS colour interpolated along a → b → c for `t` in 0..1.
Using these makes your visualizer follow the skin automatically.

## Errors

If `init`, `render`, or `resize` throws, the host shows a toast, removes the plugin and falls back to a built-in
visualizer. Check the browser console for the stack trace.

## Multiple visualizers in one file

```js
export default [ { id: 'a', name: 'A', render(f) {…} }, { id: 'b', name: 'B', render(f) {…} } ];
```
