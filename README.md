# MyMP3Player

A client-side, Winamp-style MP3 player that runs entirely in the browser. No server, no uploads, no build step.

- **Classic look**: main window, equalizer, playlist, draggable/snapping/shade-able windows, 7-segment LCD clock, scrolling title.
- **Skins**: classic Winamp 2 `.wsz` skins (main, EQ and playlist windows), plus JSON colour skins (5 built in) — [docs/SKINS.md](docs/SKINS.md).
- **Visualizations**: spectrum bars, oscilloscope, radial burst, spectrogram, plus a **plugin API** — [docs/PLUGINS.md](docs/PLUGINS.md).
- **Waveform**: whole-track waveform (with a loading progress bar) with zoom (wheel / slider / `+` `-`), pan (drag), click-to-seek, overview strip, follow-playhead.
- 10-band EQ with presets, balance, shuffle/repeat, ID3 tags, drag-and-drop files and folders.

## Run it

**Desktop app (Electron)** — every window (main, EQ, playlist, visualizer, waveform, options) is its own frameless window, like Winamp; windows snap to each other and screen edges, and layout is remembered.

```sh
npm install
npm start                 # run
npm run dist              # Windows installer in dist/ (registers .mp3/.ogg/.wav/.flac/.m4a for "Open with")
```

Desktop extras: playlist is saved between sessions, files open from Explorer (double-click / Open with), media keys (play/pause, next, previous, stop) work even when another app has focus.

**Browser** — no install; windows live inside one page. ES modules need http, not `file://`:

```sh
npm run web               # or: python -m http.server 8080  → http://localhost:8080
```

`.github/workflows/pages.yml` deploys the browser build to GitHub Pages (Settings ▸ Pages ▸ Source = GitHub Actions).

## Keys

`X` play · `C`/`Space` pause · `V` stop · `Z` prev · `B` next · `←` `→` seek · `↑` `↓` volume · `S` shuffle · `R` repeat ·
`E` EQ · `P` playlist · `W` waveform · `G` visualizer · `F` fullscreen vis · `+`/`-` waveform zoom · `L` open files.

## Notes

- **Not affiliated.** MyMP3Player is an independent project. It is not affiliated with, endorsed by, or sponsored by Winamp, Nullsoft or Llama Group. "Winamp" is a trademark of its owner and is used here only to describe compatibility with the classic `.wsz` skin format. All code and artwork in this repository (including the icon and built-in skins) is original.
- **Skins are not bundled.** Classic `.wsz` skins are the work of their authors and are not included here; load your own. Please respect each skin's licence if you redistribute one.

- Files never leave your machine. Skins, plugins, layout, volume and EQ are saved; the playlist is saved in the desktop app only (browsers can't reopen local files without you picking them again).
- Plugin hook: `MyMP3Player.addFrameProvider(fn)` lets code add analysis (beat detection, etc.) to every visualizer `frame`; `MyMP3Player.audio` exposes the audio engine.
- The waveform decodes the whole file in memory, so very long tracks (hours) use a lot of RAM.
- Layout: `index.html`, `css/app.css`, `js/` (engine, UI, waveform, visualizer host), `skins/`, `plugins/examples/`.
